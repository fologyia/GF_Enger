"""Cópia do projeto em arquivo (E7: importação e exportação; E8: backup e restauração no uso local).

A exportação leva o projeto, cada documento com a versão e as revisões gravadas, e as seções salvas
do catálogo que algum documento cita pelo nome: sem elas, a montagem ou o conjunto reabertos noutro
computador não achariam a seção. A importação cria um projeto novo (nunca sobrescreve o que existe),
troca os ids dos documentos em todos os vínculos entre eles e devolve a seção salva ao catálogo
quando ela ainda não está lá.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.orm import Session

from app.engines import nucleo
from app.models import tabelas as t
from app.modules import secoes
from app.schemas import projetos as s


def _secoes_citadas(documentos: Sequence[t.Documento]) -> list[s.SecaoNoPacote]:
    from core import section_catalog as catalogo

    texto = json.dumps([d.conteudo for d in documentos], ensure_ascii=False)
    with nucleo.TRAVA:
        nucleo.preparar()
        cadastradas = catalogo.listar_cadastrados()
    return [
        s.SecaoNoPacote(nome=nome, esboco=dict(cad.esboco))
        for nome, cad in sorted(cadastradas.items())
        if cad.editavel and cad.esboco and json.dumps(nome, ensure_ascii=False)[1:-1] in texto
    ]


def exportar(projeto: t.Projeto) -> s.PacoteDeProjeto:
    documentos = list(projeto.documentos)
    return s.PacoteDeProjeto(
        exportado_em=datetime.now(UTC),
        motor=dict(nucleo.procedencia()),
        projeto=s.ProjetoNovo(nome=projeto.nome, descricao=projeto.descricao, responsavel=projeto.responsavel),
        revisao=projeto.revisao,
        documentos=[
            s.DocumentoNoPacote(
                id=d.id, tipo=d.tipo, nome=d.nome, versao=d.versao, conteudo=d.conteudo or {},  # type: ignore[arg-type]
                revisoes=[s.RevisaoNoPacote(numero=r.numero, motivo=r.motivo, conteudo=r.conteudo, criado_em=r.criado_em)
                          for r in d.revisoes],
            )
            for d in documentos
        ],
        secoes=_secoes_citadas(documentos),
    )


def _trocar_ids(valor: Any, novos: dict[str, str]) -> Any:
    """Troca, em qualquer lugar do conteúdo, o id antigo de um documento pelo novo."""
    if isinstance(valor, str):
        return novos.get(valor, valor)
    if isinstance(valor, list):
        return [_trocar_ids(v, novos) for v in valor]
    if isinstance(valor, dict):
        return {k: _trocar_ids(v, novos) for k, v in valor.items()}
    return valor


def importar(banco: Session, pacote: s.PacoteDeProjeto) -> tuple[t.Projeto, list[str]]:
    avisos: list[str] = []
    projeto = t.Projeto(**pacote.projeto.model_dump(), revisao=pacote.revisao)
    banco.add(projeto)
    banco.flush()
    novos = {d.id: t.Documento(projeto_id=projeto.id, tipo=d.tipo, nome=d.nome, versao=d.versao) for d in pacote.documentos}
    for doc in novos.values():
        banco.add(doc)
    banco.flush()
    ids = {antigo: doc.id for antigo, doc in novos.items()}
    for dados in pacote.documentos:
        doc = novos[dados.id]
        doc.conteudo = _trocar_ids(dados.conteudo, ids)
        for r in dados.revisoes:
            doc.revisoes.append(t.RevisaoDeDocumento(numero=r.numero, motivo=r.motivo, conteudo=_trocar_ids(r.conteudo, ids)))
    avisos += _devolver_secoes(pacote.secoes)
    banco.commit()
    banco.refresh(projeto)
    return projeto, avisos


def _devolver_secoes(lista: Sequence[s.SecaoNoPacote]) -> list[str]:
    from core import section_catalog as catalogo

    avisos = []
    with nucleo.TRAVA:
        nucleo.preparar()
        for secao in lista:
            existente = catalogo.listar_cadastrados().get(secao.nome)
            if existente is not None:
                if dict(existente.esboco or {}) != secao.esboco:
                    avisos.append(f"A seção {secao.nome} já existe no catálogo com outro desenho: ficou a de lá.")
                continue
            esboco = dict(secao.esboco)
            configuracoes = esboco.pop("configuracoes", [])
            erro = secoes.salvar_no_catalogo(secao.nome, esboco, configuracoes)
            if erro:
                avisos.append(f"A seção {secao.nome} não voltou ao catálogo: {erro}")
    return avisos
