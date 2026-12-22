"""Biblioteca de fórmulas de artigos, comum a todas as contas, em arquivos.

Fica em ``data_dir/formulas``, um arquivo por fórmula com todas as versões dela. Não é tabela: mudar
a estrutura do banco mandaria o banco inteiro para ``descartados``.
"""

import json
import re
import secrets
from datetime import UTC, datetime
from pathlib import Path
from threading import RLock
from typing import Any, cast

from app.calculo.formulas.artigos import folha, salva
from app.erros import FalhaDaApi
from app.models.tabelas import Usuario
from app.schemas import formulas_de_artigos as s

_MAXIMO = 2000
_MAXIMO_DE_VERSOES = 100
_TRAVA = RLock()


def _pasta(raiz: Path) -> Path:
    return raiz / "formulas"


def _ler(caminho: Path) -> dict[str, Any] | None:
    """Arquivo estragado não derruba a biblioteca: some da lista e fica no disco."""
    try:
        ficha = json.loads(caminho.read_text(encoding="utf-8"))
        return cast(dict[str, Any], ficha) if ficha["versoes"] and ficha["id"] else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _gravar(raiz: Path, ficha: dict[str, Any]) -> None:
    pasta = _pasta(raiz)
    pasta.mkdir(parents=True, exist_ok=True)
    provisorio = pasta / f"{ficha['id']}.{secrets.token_hex(4)}.novo"
    provisorio.write_text(json.dumps(ficha, ensure_ascii=False), encoding="utf-8")
    provisorio.replace(pasta / f"{ficha['id']}.json")


def _todas(raiz: Path, parte: str | None) -> list[dict[str, Any]]:
    fichas = (_ler(c) for c in sorted(_pasta(raiz).glob("*.json")))
    return [f for f in fichas if f is not None and parte in (None, f.get("parte"))]


#: Os módulos que recebem fórmulas, além do Montador e da Geral.
MODULOS_QUE_RECEBEM = ("maquinas", "fluidos", "termica", "estruturas", "metalica")
MONTADOR, GERAL = "montador", "geral"
AREAS_DO_PROGRAMA = (MONTADOR, *MODULOS_QUE_RECEBEM, GERAL)
#: Fórmula salva antes de haver destino: vai para o Montador e para a área da parte dela.
_DA_PARTE = {
    "solidos": (MONTADOR, "maquinas"), "fluidos": (MONTADOR, "fluidos"), "termico": (MONTADOR, "termica"),
    "processos": (MONTADOR, "fluidos", "termica"), "geral": (GERAL,),
}


def areas_de(ficha: dict[str, Any]) -> list[str]:
    guardadas = ficha["versoes"][-1].get("areas")
    return list(guardadas) if guardadas else list(_DA_PARTE.get(ficha["parte"], (MONTADOR,)))


def _chave(area: str) -> str:
    return " ".join(area.split()).casefold()


def _areas_pedidas(pedido: s.PedidoDeSalvamento, titulos: dict[str, str], escritas: list[str]) -> list[str]:
    """As do programa pelo id; a escrita com o nome de uma conhecida vira ela; o resto, como veio."""
    conhecidas = {_chave(t): id_ for id_, t in titulos.items()} | {_chave(a): a for a in escritas}
    conhecidas |= {id_: id_ for id_ in AREAS_DO_PROGRAMA}
    areas: list[str] = []
    for texto in pedido.areas:
        limpo = " ".join(texto.split())
        area = conhecidas.setdefault(_chave(limpo), limpo)
        if area and area not in areas:
            areas.append(area)
    if not areas:
        return list(_DA_PARTE.get(pedido.parte, (MONTADOR,)))
    if MONTADOR in areas and pedido.parte == "geral":
        raise FalhaDaApi(
            422, "geral_no_montador",
            "O Montador não tem a parte Geral: envie a fórmula a uma área, como Geral ou Contabilidade.",
        )
    return areas


def areas(raiz: Path, titulos: dict[str, tuple[str, str]]) -> list[s.AreaDeDestino]:
    """As do programa, na ordem do menu, e depois as escritas à mão, com quantas fórmulas há em cada."""
    contagem: dict[str, int] = {}
    for ficha in _todas(raiz, None):
        for area in areas_de(ficha):
            contagem[area] = contagem.get(area, 0) + 1
    lista = [
        s.AreaDeDestino(id=id_, titulo_pt_br=titulos[id_][0], titulo_en=titulos[id_][1],
                        modulo=id_ if id_ in MODULOS_QUE_RECEBEM else None, quantas=contagem.get(id_, 0))
        for id_ in AREAS_DO_PROGRAMA if id_ in titulos
    ]
    escritas = sorted((a for a in contagem if a not in titulos), key=str.casefold)
    return lista + [s.AreaDeDestino(id=a, titulo_pt_br=a, titulo_en=a, modulo=None, quantas=contagem[a])
                    for a in escritas]


def recebidas(raiz: Path, area: str, conta: Usuario) -> list[s.FormulaSalva]:
    """As fórmulas enviadas a uma área, de todas as partes."""
    itens = [_publica(f, conta) for f in _todas(raiz, None) if area in areas_de(f)]
    return sorted(itens, key=lambda x: (x.assunto.casefold(), x.subtitulo.casefold()))


def _pode(ficha: dict[str, Any], conta: Usuario) -> bool:
    return conta.papel == "admin" or ficha["autor_id"] == conta.id


def _ultima(ficha: dict[str, Any]) -> dict[str, Any]:
    return {**ficha["versoes"][-1], "id": ficha["id"], "versao": len(ficha["versoes"])}


def _publica(ficha: dict[str, Any], conta: Usuario) -> s.FormulaSalva:
    ultima = _ultima(ficha)
    return s.FormulaSalva(
        **{k: ultima[k] for k in (*salva.IDENTIDADE, "id", "versao", "autor", "salva_em", "formulas")},
        parte=ficha["parte"], areas=areas_de(ficha), pode_alterar=_pode(ficha, conta),
    )


def listar(raiz: Path, parte: str, conta: Usuario) -> list[s.FormulaSalva]:
    itens = [_publica(f, conta) for f in _todas(raiz, parte)]
    return sorted(itens, key=lambda x: (x.assunto.casefold(), x.subtitulo.casefold()))


def todas(raiz: Path, conta: Usuario) -> list[s.FormulaSalva]:
    return sorted((_publica(f, conta) for f in _todas(raiz, None)), key=lambda x: x.salva_em, reverse=True)


def para_o_montador(raiz: Path, parte: str) -> list[dict[str, Any]]:
    """A última versão de cada fórmula, como bloco. A que não fecha mais fica de fora."""
    blocos = []
    for ficha in _todas(raiz, parte):
        if MONTADOR not in areas_de(ficha):
            continue
        try:
            blocos.append(salva.para_o_catalogo(_ultima(ficha)))
        except (ValueError, KeyError, TypeError):
            continue
    return sorted(blocos, key=lambda b: (b["categoria"].casefold(), b["nome"].casefold()))


def _obter(raiz: Path, id_: str) -> dict[str, Any]:
    ficha = _ler(_pasta(raiz) / f"{id_}.json") if re.fullmatch(r"[0-9a-f]{16}", id_) else None
    if ficha is None:
        raise FalhaDaApi(404, "formula_ausente", "Essa fórmula não está mais na biblioteca.")
    return ficha


def obter(raiz: Path, id_: str, conta: Usuario, area: str | None = None) -> s.FormulaSalvaCompleta:
    ficha = _obter(raiz, id_)
    if area is not None and area not in areas_de(ficha):
        raise FalhaDaApi(404, "formula_ausente", "Essa fórmula não foi enviada a esta área.")
    ultima = _ultima(ficha)
    return s.FormulaSalvaCompleta(
        **_publica(ficha, conta).model_dump(), grafo=ultima["grafo"], unidades=ultima["unidades"],
    )


def salvar(
    raiz: Path, pedido: s.PedidoDeSalvamento, conta: Usuario, titulos: dict[str, str] | None = None,
) -> s.FormulaSalva:
    dados: dict[str, Any] = {k: " ".join(getattr(pedido, k).split()) for k in salva.IDENTIDADE}
    for campo, pergunta in (
        ("assunto", "Diga o que a fórmula verifica, como Pino ou Solda."),
        ("subtitulo", "Diga o que ela atende, como Esmagamento na chapa."),
    ):
        if not dados[campo]:
            raise FalhaDaApi(422, f"formula_sem_{campo}", pergunta)
    try:
        grafo = salva.conferir(pedido.estado)
    except folha.ErroDaFolha as erro:
        raise FalhaDaApi(422, "formula_invalida", str(erro)) from erro
    with _TRAVA:
        escritas = [a for f in _todas(raiz, None) for a in areas_de(f) if a not in AREAS_DO_PROGRAMA]
        dados["areas"] = _areas_pedidas(pedido, titulos or {}, escritas)
        fichas = _todas(raiz, pedido.parte)
        # "pino" e "Pinos" vão para o grupo que já existe, com o nome dele.
        igual = salva.assunto_igual(dados["assunto"])
        for ficha in fichas:
            if salva.assunto_igual(_ultima(ficha)["assunto"]) == igual:
                dados["assunto"] = _ultima(ficha)["assunto"]
                break
        mesma = next((
            f for f in fichas if _ultima(f)["assunto"] == dados["assunto"]
            and _ultima(f)["subtitulo"].casefold() == dados["subtitulo"].casefold()
        ), None)
        if mesma is not None and not _pode(mesma, conta):
            raise FalhaDaApi(
                403, "formula_de_outra_conta",
                f"{dados['assunto']}: {dados['subtitulo']} foi salva por {_ultima(mesma)['autor']}. "
                "Use outro subtítulo para salvar a sua.",
            )
        if mesma is None and len(fichas) >= _MAXIMO:
            raise FalhaDaApi(422, "formulas_demais", "A biblioteca de fórmulas está cheia.")
        ficha = mesma or {
            "id": secrets.token_hex(8), "parte": pedido.parte, "autor_id": conta.id, "versoes": [],
        }
        if len(ficha["versoes"]) >= _MAXIMO_DE_VERSOES:
            raise FalhaDaApi(422, "versoes_demais", "Essa fórmula já tem versões demais.")
        ficha["versoes"].append({
            **dados, "autor": conta.email.split("@")[0], "salva_em": datetime.now(UTC).isoformat(),
            "formulas": salva.formulas(grafo), "grafo": grafo,
            "unidades": [str(u) for u in pedido.estado.get("unidades") or ()],
        })
        _gravar(raiz, ficha)
        return _publica(ficha, conta)


def apagar(raiz: Path, id_: str, conta: Usuario) -> None:
    with _TRAVA:
        if not _pode(_obter(raiz, id_), conta):
            raise FalhaDaApi(403, "formula_de_outra_conta", "Só quem salvou a fórmula pode apagá-la.")
        (_pasta(raiz) / f"{id_}.json").unlink(missing_ok=True)
