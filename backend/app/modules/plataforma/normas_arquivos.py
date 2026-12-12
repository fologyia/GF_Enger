"""Biblioteca de PDFs e índices separados por conta."""

import json
import re
from contextlib import suppress
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from typing import Any, cast

from app.calculo import normas
from app.erros import FalhaDaApi
from app.schemas.bibliotecas import (
    ArquivoDeNorma,
    BibliotecaNormativa,
    BuscaEmNormas,
    ResultadoDeBusca,
)

_MAXIMO_ARQUIVOS = 500
_TRAVA_DA_PASTA = Lock()


def _pasta(raiz: Path, conta: str) -> Path:
    return raiz / "normas" / conta


def _item(caminho: Path, *, completo: bool = False) -> dict[str, Any] | None:
    try:
        return cast(dict[str, Any], json.loads((caminho / ("indice.json" if completo else "ficha.json")).read_text(encoding="utf-8")))
    except FileNotFoundError:
        return None


def _indices(raiz: Path, conta: str, *, completos: bool = False) -> list[dict[str, Any]]:
    return [
        indice for caminho in _pasta(raiz, conta).glob("[0-9a-f]*")
        if re.fullmatch(r"[0-9a-f]{64}", caminho.name) and (indice := _item(caminho, completo=completos)) is not None
    ]


def _publico(indice: dict[str, Any]) -> ArquivoDeNorma:
    return ArquivoDeNorma(
        id=indice["sha256"], nome=indice["nome"], tamanho_bytes=indice["tamanho_bytes"],
        norma_id=indice["norma_id"], codigo=indice["codigo"], segmento=indice["segmento"],
        paginas=indice["numero_paginas"], cobertura=indice["cobertura_texto"],
        necessita_ocr=indice["necessita_ocr"], sha256=indice["sha256"],
    )


def visao(raiz: Path, conta: str) -> BibliotecaNormativa:
    fichas = list(normas.referencias())
    arquivos = sorted((_publico(i) for i in _indices(raiz, conta)), key=lambda x: x.nome.casefold())
    grupos: dict[str, list[str]] = {}
    for arquivo in arquivos:
        if arquivo.norma_id:
            grupos.setdefault(arquivo.norma_id, []).append(arquivo.nome)
    return BibliotecaNormativa(
        catalogo=fichas, segmentos=sorted({r.segmento for r in fichas} | {a.segmento for a in arquivos}),
        arquivos=arquivos, duplicados={chave: nomes for chave, nomes in grupos.items() if len(nomes) > 1},
    )


def receber(raiz: Path, conta: str, *, nome: str, dados: bytes, limite: int) -> ArquivoDeNorma:
    arquivo = Path(nome.replace("\\", "/")).name
    if not arquivo.casefold().endswith(".pdf") or not dados.startswith(b"%PDF-"):
        raise FalhaDaApi(422, "norma_pdf_invalido", "Selecione um PDF válido.")
    if len(dados) > limite:
        raise FalhaDaApi(413, "norma_pdf_grande", "O PDF excedeu o limite de envio.")
    arquivo = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", arquivo)[:160].rstrip(". ")
    id_ = sha256(dados).hexdigest()
    pasta = _pasta(raiz, conta)
    pasta.mkdir(parents=True, exist_ok=True)
    destino = pasta / id_
    if existente := _item(destino):
        return _publico(existente)

    # O caminho temporário mantém o nome da norma para a classificação pelo Núcleo.
    with TemporaryDirectory(prefix="indexacao-", dir=pasta) as temporario:
        preparo = Path(temporario) / "pronto"
        preparo.mkdir()
        original = preparo / f"doc-{arquivo}.pdf"
        original.write_bytes(dados)
        try:
            indice = normas.indexar(original, limite)
        except ValueError as erro:
            raise FalhaDaApi(422, "norma_pdf_invalido", str(erro)) from erro
        original.rename(preparo / "original.pdf")
        indice.update(nome=arquivo, caminho=id_)
        (preparo / "indice.json").write_text(json.dumps(indice, ensure_ascii=False), encoding="utf-8")
        metadados = {chave: valor for chave, valor in indice.items() if chave != "paginas"}
        (preparo / "ficha.json").write_text(json.dumps(metadados, ensure_ascii=False), encoding="utf-8")
        with _TRAVA_DA_PASTA:
            if existente := _item(destino):
                return _publico(existente)
            if len(_indices(raiz, conta)) >= _MAXIMO_ARQUIVOS:
                raise FalhaDaApi(422, "norma_biblioteca_cheia", "A biblioteca atingiu o limite de PDFs.")
            preparo.rename(destino)
    return _publico(indice)


def obter(raiz: Path, conta: str, id_: str) -> tuple[Path, ArquivoDeNorma]:
    if re.fullmatch(r"[0-9a-f]{64}", id_):
        pasta = _pasta(raiz, conta) / id_
        if (indice := _item(pasta)) is not None and (pasta / "original.pdf").is_file():
            return pasta / "original.pdf", _publico(indice)
    raise FalhaDaApi(404, "norma_pdf_ausente", "PDF não encontrado nesta biblioteca.")


def remover(raiz: Path, conta: str, id_: str) -> None:
    with _TRAVA_DA_PASTA:
        arquivo, _ = obter(raiz, conta, id_)
        arquivo.unlink()
        with suppress(FileNotFoundError):
            (arquivo.parent / "indice.json").unlink()
        with suppress(FileNotFoundError):
            (arquivo.parent / "ficha.json").unlink()
        arquivo.parent.rmdir()


def pesquisar(raiz: Path, conta: str, pedido: BuscaEmNormas) -> list[ResultadoDeBusca]:
    return [
        ResultadoDeBusca(arquivo_id=x["caminho"], nome=x["arquivo"], **{
            chave: x[chave] for chave in ("norma_id", "codigo", "segmento", "pagina", "ocorrencias", "trecho")
        }) for x in normas.busca(_indices(raiz, conta, completos=True), pedido.consulta, pedido.segmentos)
    ]
