"""Os cadernos de cada conta, um arquivo por caderno em ``data_dir/cadernos/<conta>``.

Não é tabela: mudar a estrutura do banco mandaria o banco inteiro para ``descartados``. O excluído vai
para a subpasta ``excluidos``, e a tela pode desfazer.
"""

import json
import re
import secrets
from datetime import UTC, datetime
from pathlib import Path
from threading import RLock

from app.erros import FalhaDaApi
from app.models.tabelas import Usuario
from app.schemas import cadernos as s

_MAXIMO = 3000
_ID = re.compile(r"[0-9a-f]{16}")
_TRAVA = RLock()


def _pasta(raiz: Path, conta: Usuario) -> Path:
    return raiz / "cadernos" / str(conta.id)


def _arquivo(raiz: Path, conta: Usuario, id_: str, *, excluido: bool = False) -> Path:
    if not _ID.fullmatch(id_):
        raise _nao_achado()
    pasta = _pasta(raiz, conta)
    return (pasta / "excluidos" if excluido else pasta) / f"{id_}.json"


def _nao_achado() -> FalhaDaApi:
    return FalhaDaApi(404, "caderno_nao_encontrado", "Caderno não encontrado.")


def _ler(caminho: Path) -> s.Caderno | None:
    """Arquivo estragado não derruba a lista: some dela e fica no disco."""
    try:
        return s.Caderno.model_validate_json(caminho.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _gravar(caminho: Path, caderno: s.Caderno) -> None:
    caminho.parent.mkdir(parents=True, exist_ok=True)
    provisorio = caminho.with_name(f"{caminho.stem}.{secrets.token_hex(4)}.novo")
    provisorio.write_text(json.dumps(caderno.model_dump(mode="json"), ensure_ascii=False), encoding="utf-8")
    provisorio.replace(caminho)


def _na_lista(caderno: s.Caderno) -> s.CadernoNaLista:
    return s.CadernoNaLista(**caderno.model_dump(exclude={"conteudo"}))


def listar(raiz: Path, conta: Usuario) -> list[s.CadernoNaLista]:
    """Do último mexido para o primeiro."""
    achados = (_ler(c) for c in _pasta(raiz, conta).glob("*.json"))
    return sorted((_na_lista(c) for c in achados if c is not None), key=lambda c: c.atualizado_em, reverse=True)


def obter(raiz: Path, conta: Usuario, id_: str) -> s.Caderno:
    caderno = _ler(_arquivo(raiz, conta, id_))
    if caderno is None:
        raise _nao_achado()
    return caderno


def criar(raiz: Path, conta: Usuario, pedido: s.NovoCaderno) -> s.Caderno:
    with _TRAVA:
        if len(list(_pasta(raiz, conta).glob("*.json"))) >= _MAXIMO:
            raise FalhaDaApi(422, "cadernos_demais", f"O limite é de {_MAXIMO} cadernos. Exclua os que não usa.")
        agora = datetime.now(UTC)
        caderno = s.Caderno(id=secrets.token_hex(8), nome=pedido.nome, pasta=pedido.pasta, resumo=pedido.resumo,
                            versao=1, criado_em=agora, atualizado_em=agora, conteudo=pedido.conteudo)
        _gravar(_arquivo(raiz, conta, caderno.id), caderno)
    return caderno


def salvar(raiz: Path, conta: Usuario, id_: str, pedido: s.SalvarCaderno) -> s.CadernoNaLista:
    with _TRAVA:
        atual = obter(raiz, conta, id_)
        if atual.versao != pedido.versao:
            raise FalhaDaApi(409, "caderno_mudou", "Este caderno foi salvo em outra janela. Abra de novo para continuar.")
        novo = atual.model_copy(update={
            "nome": pedido.nome, "pasta": pedido.pasta, "resumo": pedido.resumo, "conteudo": pedido.conteudo,
            "versao": atual.versao + 1, "atualizado_em": datetime.now(UTC)})
        _gravar(_arquivo(raiz, conta, id_), novo)
    return _na_lista(novo)


def mudar(raiz: Path, conta: Usuario, id_: str, pedido: s.MudarCaderno) -> s.CadernoNaLista:
    """Renomear e trocar de pasta não contam como mudança nas contas: a data fica."""
    with _TRAVA:
        novo = obter(raiz, conta, id_).model_copy(update=pedido.model_dump(exclude_none=True))
        _gravar(_arquivo(raiz, conta, id_), novo)
    return _na_lista(novo)


def excluir(raiz: Path, conta: Usuario, id_: str) -> None:
    with _TRAVA:
        origem, destino = _arquivo(raiz, conta, id_), _arquivo(raiz, conta, id_, excluido=True)
        if not origem.exists():
            raise _nao_achado()
        destino.parent.mkdir(parents=True, exist_ok=True)
        origem.replace(destino)


def restaurar(raiz: Path, conta: Usuario, id_: str) -> s.CadernoNaLista:
    with _TRAVA:
        origem, destino = _arquivo(raiz, conta, id_, excluido=True), _arquivo(raiz, conta, id_)
        if not origem.exists() or destino.exists():
            raise _nao_achado()
        origem.replace(destino)
        return _na_lista(obter(raiz, conta, id_))
