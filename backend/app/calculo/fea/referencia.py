"""Casos de referência: arquivos no formato do SolidWorks com resposta exata, rodados pela versão atual do programa.

Cada pasta de ``casos_de_referencia`` tem os arquivos e um ``caso.json`` com o que o estudo precisa (material, escopo,
critérios, tamanho do elemento) e os números esperados, cada um com a conta que o justifica. Os testes exigem que todos
atendam; o memorial cita o resultado para dizer com que versão foi feito.
"""

from __future__ import annotations

import json
import math
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.calculo.fea import analise, entrada, leitura
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

PASTA = Path(__file__).with_name("casos_de_referencia")

Medida = Callable[[s.ResultadoFea, s.ResultadoDaRodada, str], float | str | tuple[float, float] | None]


def _conv(qual: str) -> Medida:
    def medir(resultado: s.ResultadoFea, _r: s.ResultadoDaRodada, _arg: str) -> float | str | None:
        conv = resultado.convergencia
        x = next((y for y in conv.resultados if y.grandeza == "maximo"), None) if conv else None
        return None if x is None else getattr(x, qual)
    return medir


def _status(_res: s.ResultadoFea, r: s.ResultadoDaRodada, codigo: str) -> str | None:
    return next((v.status for v in r.verificacoes if v.codigo == codigo), None)


def _unidade_da_tensao(_res: s.ResultadoFea, r: s.ResultadoDaRodada, _arg: str) -> str | None:
    for linha in r.inventario:
        if "tensao_vm" in linha.grandezas:
            return linha.unidades[linha.grandezas.index("tensao_vm")]
    return None


def _deslocamento_maximo(_res: s.ResultadoFea, r: s.ResultadoDaRodada, _arg: str) -> float | None:
    return max((c.maximo.valor for c in r.campos if c.grandeza == "ures"), default=None)


def _peca(r: s.ResultadoDaRodada) -> s.PecaLida | None:
    return next((p for p in r.pecas if p.verificada), None)


def _plastica(_res: s.ResultadoFea, r: s.ResultadoDaRodada, _arg: str) -> tuple[float, float] | None:
    p = _peca(r)
    pares = [(a, b) for a, b in zip(p.plastica_min_pct, p.plastica_max_pct, strict=True) if a is not None and b is not None] if p else []
    return max(pares, key=lambda x: x[1]) if pares else None


def _do_ciclo(campo: str) -> Medida:
    def medir(_res: s.ResultadoFea, r: s.ResultadoDaRodada, arg: str) -> float | None:
        i = int(arg) - 1
        return getattr(r.ciclos[i], campo) if 0 <= i < len(r.ciclos) else None
    return medir


def _da_fadiga(ler: Callable[[s.FadigaDoSolid], float | str | None]) -> Medida:
    return lambda _res, r, _arg: ler(r.fadigas[0]) if r.fadigas else None


MEDIDAS: dict[str, Medida] = {
    "extrapolado": _conv("extrapolado"),
    "ordem_p": _conv("ordem_p"),
    "comportamento": _conv("comportamento"),
    "tensao_maxima": lambda _res, r, _a: r.tensao_maxima_MPa,
    "raio_do_pico": lambda _res, r, _a: math.hypot(r.pico.ponto[0], r.pico.ponto[1]) if r.pico else None,
    "x_do_pico": lambda _res, r, _a: r.pico.ponto[0] if r.pico else None,
    "unidade_da_tensao": _unidade_da_tensao,
    "deslocamento_maximo": _deslocamento_maximo,
    "status": _status,
    "carga_do_escoamento": lambda _res, r, _a: (p.carga_do_escoamento if (p := _peca(r)) else None),
    "plastica": _plastica,
    "residual": _do_ciclo("deformacao_residual_pct"),
    "deslocamento_residual": _do_ciclo("deslocamento_residual_mm"),
    "acomodou_pct": lambda _res, r, _a: r.regime.pecas[0].acomodou_pct if r.regime and r.regime.pecas else None,
    "vida": _da_fadiga(lambda f: f.vida.valor if f.vida else None),
    "dano_exigido": _da_fadiga(lambda f: f.dano_exigido_pct),
    "tensao_na_curva": _da_fadiga(lambda f: f.conferencia.sigma_eq_MPa if f.conferencia else None),
    "vida_pela_curva": _da_fadiga(lambda f: f.conferencia.vida_pela_curva if f.conferencia else None),
    "unidade_do_dano": _da_fadiga(lambda f: f.unidade_do_dano),
}


_LEGIVEL = {"PASS": "atende", "FAIL": "não atende", "NOT_EVALUATED": "não avaliado", "NOT_APPLICABLE": "não se aplica",
            "monotona": "converge", "oscilante": "oscila", "diverge": "não converge", "insuficiente": "faltam malhas"}


def _conferir(e: dict[str, Any], resultado: s.ResultadoFea, r: s.ResultadoDaRodada) -> s.ItemDeReferencia:
    nome, _, arg = str(e["medir"]).partition(":")
    obtido = MEDIDAS[nome](resultado, r, arg)
    base = {"o_que": e["o_que"], "conta": e.get("conta", "")}
    if "texto" in e:
        return s.ItemDeReferencia(**base, esperado=_LEGIVEL.get(e["texto"], e["texto"]),
                                  obtido="—" if obtido is None else _LEGIVEL.get(str(obtido), str(obtido)), atende=obtido == e["texto"])
    valor, unidade = float(e["valor"]), e.get("unidade", "")
    folga = abs(valor) * float(e["tolerancia_pct"]) / 100 if "tolerancia_pct" in e else float(e.get("tolerancia_abs", 0))
    tolerancia = f"± {pct(e['tolerancia_pct'], 2)}" if "tolerancia_pct" in e else f"± {num(folga, 3)} {unidade}".rstrip()
    esperado = f"{num(valor, 4)} {unidade}".rstrip()
    if obtido is None or isinstance(obtido, str):
        return s.ItemDeReferencia(**base, esperado=esperado, obtido=obtido or "—", tolerancia=tolerancia, atende=False)
    if isinstance(obtido, tuple):
        baixo, alto = obtido
        texto = f"{num(baixo, 4)} a {num(alto, 4)} {unidade}".rstrip() if alto - baixo > 1e-9 else f"{num(alto, 4)} {unidade}".rstrip()
        desvio = 0.0 if baixo <= valor <= alto else 100 * min(abs(valor - baixo), abs(valor - alto)) / abs(valor) if valor else None
        return s.ItemDeReferencia(**base, esperado=esperado, obtido=texto, desvio_pct=desvio, tolerancia=tolerancia,
                                  atende=baixo - folga <= valor <= alto + folga)
    desvio = 100 * (obtido - valor) / abs(valor) if valor else None
    return s.ItemDeReferencia(**base, esperado=esperado, obtido=f"{num(obtido, 4)} {unidade}".rstrip(), desvio_pct=desvio,
                              tolerancia=tolerancia, atende=abs(obtido - valor) <= folga)


def montar(pasta: Path) -> tuple[s.EstudoFea, Callable[[str], tuple[str, bytes]], dict[str, Any]]:
    """O estudo como a tela o montaria: lê os arquivos, junta as rodadas e aplica o que o caso.json pede."""
    caso = json.loads((pasta / "caso.json").read_text(encoding="utf-8"))
    guardados: dict[str, tuple[str, bytes]] = {}
    metas = []
    for arquivo in sorted(pasta.iterdir()):
        if arquivo.name == "caso.json":
            continue
        dados = arquivo.read_bytes()
        meta = leitura.ler(arquivo.name, dados).meta
        guardados[meta.sha256] = (arquivo.name, dados)
        metas.append(meta)
    estudo, _ = entrada.juntar(s.EstudoFea(), metas, guardados.__getitem__)
    pedido = caso.get("estudo", {})
    estudo = estudo.model_copy(update={
        "material": s.Material(**pedido["material"]) if "material" in pedido else estudo.material,
        "escopo": s.EscopoDoEstudo(**pedido.get("escopo", {})),
        "criterios": estudo.criterios.model_copy(update=pedido.get("criterios", {})),
    })
    rodadas = caso.get("rodadas", {})
    tamanhos = rodadas.get("tamanho_do_elemento_mm", {})
    for rodada in estudo.rodadas:
        rodada.tamanho_do_elemento_mm = next((h for chave, h in tamanhos.items() if rodada.nome.endswith(chave)), rodada.tamanho_do_elemento_mm)
    if "principal" in rodadas:
        estudo.principal = next(r.chave for r in estudo.rodadas if r.nome.endswith(rodadas["principal"]))
    return s.EstudoFea.model_validate(estudo.model_dump()), guardados.__getitem__, caso


def rodar(pasta: Path) -> s.CasoDeReferencia:
    try:
        estudo, carregar, caso = montar(pasta)
        resultado = analise.analisar(estudo, carregar)
        principal = next(r for r in resultado.rodadas if r.chave == resultado.principal)
        itens = [_conferir(e, resultado, principal) for e in caso["esperado"]]
    except Exception as erro:  # noqa: BLE001 - o caso que quebra aparece como não atende, com o motivo
        return s.CasoDeReferencia(pasta=pasta.name, nome=pasta.name, erro=f"{type(erro).__name__}: {erro}")
    return s.CasoDeReferencia(pasta=pasta.name, nome=caso["nome"], origem=caso.get("origem", "sintetico"), descricao=caso.get("descricao", ""),
                              referencia=caso.get("referencia", ""), itens=itens, atende=bool(itens) and all(x.atende for x in itens))


def casos() -> list[Path]:
    return sorted(p for p in PASTA.iterdir() if (p / "caso.json").is_file())


@lru_cache(maxsize=1)
def verificar_programa(versao: str = "") -> s.VerificacaoDoPrograma:
    """Os casos rodam uma vez por processo: os arquivos e o programa não mudam enquanto ele está no ar."""
    from app.calculo.fea import parecer

    lista = [rodar(p) for p in casos()]
    return s.VerificacaoDoPrograma(revisao_das_regras=parecer.REVISAO_DAS_REGRAS, versao=versao, casos=lista,
                                   atende=bool(lista) and all(c.atende for c in lista))
