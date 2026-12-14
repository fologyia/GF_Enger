"""O molde ``components/pagina_padrao`` do original, sem o Streamlit.

Cada página desse molde dá uma :class:`Ferramenta`: a entrada do motor original (a dataclass),
o catálogo das listas e a função ``conta`` que faz o que a página faz entre os campos e o
``mostrar_resultado``: valida, calcula, monta os desenhos e o registro. Daqui saem o resultado da
tela (situação, maior aproveitamento, governante, frase, grupos, gráfico) e o memorial em Word.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field, fields, replace
from typing import Any, cast

from app.calculo import cargas, memoriais, nucleo
from app.calculo.capacidades import REGISTRO
from app.schemas import padrao_metalica as s
from core import cena_3d as c3
from core import verificacao_modulo as vm
from core.technical_records import normalizar_registro_tecnico
from core.verificacao import Verificacao, casas_coerentes, percentual_coerente


@dataclass
class Conta:
    """O que a página mostra depois dos campos (``erros`` param a página, como o ``st.stop``)."""

    erros: list[str] = field(default_factory=list)
    grupos: Sequence[vm.Grupo] = ()
    avisos: Sequence[str] = ()
    desenhos: Sequence[c3.Desenho2D] = ()
    registro: dict[str, Any] | None = None
    #: O sujeito da frase do resultado (``mostrar_resultado`` usa "O elemento").
    objeto: str = "O elemento"
    nome: Callable[[Verificacao], str] = lambda v: v.nome


@dataclass(frozen=True)
class Ferramenta:
    ferramenta: str
    tipo: str
    nome: str
    entrada: type
    conta: Callable[[Any], Conta]
    opcoes: Callable[[], dict[str, list[str]]]
    capacidade: str
    arquivo: str
    normalizar: Callable[[Any], Any] = lambda e: e


def _valor_com_unidade(valor: float | None, unidade: str, casas: int = 2) -> str:
    """``components.verification_table._valor_com_unidade`` do original."""
    if valor is None or (isinstance(valor, float) and math.isnan(valor)):
        return "—"
    if isinstance(valor, float) and math.isinf(valor):
        return "∞"
    numero = f"{valor:.{casas}f}".replace(".", ",")
    return numero if unidade in ("", "—") else f"{numero} {unidade}"


def linha_resumida(v: Verificacao, nome: Callable[[Verificacao], str] = lambda v: v.nome) -> s.LinhaResumida:
    casas = casas_coerentes(v)
    return s.LinhaResumida(
        verificacao=nome(v), solicitante=_valor_com_unidade(v.solicitante, v.unidade, casas),
        resistente=_valor_com_unidade(v.resistente, v.unidade, casas), aproveitamento=percentual_coerente(v),
        status=v.status, formula=v.formula or "", referencia=v.referencia or "",
    )


def svg(desenho: c3.Desenho2D) -> str:
    return cargas._svg_desenho(desenho)


def entrada(f: Ferramenta, dados: Mapping[str, Any]) -> Any:
    """A dataclass do motor com os campos conhecidos (o resto fica no padrão da página)."""
    nomes = {c.name for c in fields(f.entrada)}
    return f.normalizar(replace(f.entrada(), **{k: v for k, v in dados.items() if k in nomes}))


def resultado(conta: Conta) -> s.ResultadoPadrao:
    if conta.erros:
        return s.ResultadoPadrao(erros=list(conta.erros))
    linhas = vm.decisivas(conta.grupos)
    g = vm.governante(linhas)
    barras = [
        s.BarraDoAproveitamento(nome=v.nome, valor=100 * float(v.aproveitamento), status=v.status)
        for v in linhas
        if v.aproveitamento is not None and math.isfinite(v.aproveitamento) and v.status in ("OK", "NÃO OK", "ALERTA")
    ]
    utilizacao = float(vm.utilizacao_maxima(linhas))
    return s.ResultadoPadrao(
        calculado=True, situacao=vm.situacao(linhas), aproveitamento="∞" if math.isinf(utilizacao) else utilizacao,
        governa=g.nome if g else None, frase=vm.frase_do_resultado(linhas, conta.objeto), avisos=list(conta.avisos),
        grupos=[s.GrupoDeVerificacoes(nome=gr.nome, linhas=[linha_resumida(v, conta.nome) for v in gr.linhas])
                for gr in conta.grupos if gr.linhas],
        figuras=[
            s.FiguraDaPagina(titulo=d.titulo, svg=svg(d), dados=c3.desenho_para_dicionario(d))
            for d in conta.desenhos if d.itens and not d.vazio
        ],
        grafico=sorted(barras, key=lambda b: -b.valor) if len(barras) >= 2 else [],
    )


def calcular(f: Ferramenta, dados: Any) -> s.ResultadoPadrao:
    return resultado(f.conta(entrada(f, _dict(dados))))


def _dict(dados: Any) -> dict[str, Any]:
    return dict(dados) if isinstance(dados, Mapping) else asdict(dados)


def registrar(f: Ferramenta, dados: Mapping[str, Any]) -> dict[str, Any]:
    conta = f.conta(entrada(f, dados))
    if conta.erros or conta.registro is None:
        raise ValueError(conta.erros[0] if conta.erros else "O cálculo não tem resultado.")
    capacidade = REGISTRO[f.capacidade]
    registro = {**conta.registro, "capacidade_id": capacidade.id, "metodo_versao": capacidade.versao}
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))


def word(f: Ferramenta, dados: Any) -> bytes:
    return nucleo.executar(memoriais.trecho, registrar(f, _dict(dados)))


def pdf(f: Ferramenta, dados: Any) -> bytes:
    return cast(bytes, nucleo.executar(
        vm.memorial, registrar(f, _dict(dados)), formato="pdf", nome_padrao=f.nome,
    ))


def resumo(f: Ferramenta, dados: Mapping[str, Any]) -> s.ResumoPadrao | None:
    conta = f.conta(entrada(f, dados))
    if conta.erros or conta.registro is None:
        return None
    r = resultado(conta)
    return s.ResumoPadrao(situacao=r.situacao, aproveitamento=r.aproveitamento, titulo=str(conta.registro.get("titulo", "")))


def catalogo(f: Ferramenta) -> s.CatalogoPadrao:
    return s.CatalogoPadrao(padrao=asdict(f.entrada()), opcoes=f.opcoes())


#: As ferramentas do molde, pelo tipo do documento (para o registro e os documentos do projeto).
#: Cada módulo de ferramenta se inscreve ao ser importado; :func:`ferramentas` importa todos.
FERRAMENTAS: dict[str, Ferramenta] = {}
MODULOS = ("contencao_lateral",)


def ferramentas() -> dict[str, Ferramenta]:
    from importlib import import_module

    for nome in MODULOS:
        import_module(f"app.calculo.metalica.{nome}")
    return FERRAMENTAS


def registrar_ferramenta(f: Ferramenta) -> Ferramenta:
    FERRAMENTAS[f.tipo] = f
    return f
