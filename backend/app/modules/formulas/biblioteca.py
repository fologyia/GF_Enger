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


def _todas(raiz: Path, parte: str) -> list[dict[str, Any]]:
    fichas = (_ler(c) for c in sorted(_pasta(raiz).glob("*.json")))
    return [f for f in fichas if f is not None and f.get("parte") == parte]


def _pode(ficha: dict[str, Any], conta: Usuario) -> bool:
    return conta.papel == "admin" or ficha["autor_id"] == conta.id


def _ultima(ficha: dict[str, Any]) -> dict[str, Any]:
    return {**ficha["versoes"][-1], "id": ficha["id"], "versao": len(ficha["versoes"])}


def _publica(ficha: dict[str, Any], conta: Usuario) -> s.FormulaSalva:
    ultima = _ultima(ficha)
    return s.FormulaSalva(
        **{k: ultima[k] for k in (*salva.IDENTIDADE, "id", "versao", "autor", "salva_em", "formulas")},
        parte=ficha["parte"], pode_alterar=_pode(ficha, conta),
    )


def listar(raiz: Path, parte: str, conta: Usuario) -> list[s.FormulaSalva]:
    itens = [_publica(f, conta) for f in _todas(raiz, parte)]
    return sorted(itens, key=lambda x: (x.assunto.casefold(), x.subtitulo.casefold()))


def para_o_montador(raiz: Path, parte: str) -> list[dict[str, Any]]:
    """A última versão de cada fórmula, como bloco. A que não fecha mais fica de fora."""
    blocos = []
    for ficha in _todas(raiz, parte):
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


def obter(raiz: Path, id_: str, conta: Usuario) -> s.FormulaSalvaCompleta:
    ficha = _obter(raiz, id_)
    ultima = _ultima(ficha)
    return s.FormulaSalvaCompleta(
        **_publica(ficha, conta).model_dump(), grafo=ultima["grafo"], unidades=ultima["unidades"],
    )


def salvar(raiz: Path, pedido: s.PedidoDeSalvamento, conta: Usuario) -> s.FormulaSalva:
    dados = {k: " ".join(getattr(pedido, k).split()) for k in salva.IDENTIDADE}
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
