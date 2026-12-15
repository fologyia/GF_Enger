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
from uuid import uuid4

from sqlalchemy.orm import Session

from app.calculo import memoriais, nucleo, secoes
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.schemas import projetos as s
from app.schemas.registros import RegistroNoPacote


def _secoes_citadas(documentos: Sequence[t.Documento]) -> list[s.SecaoNoPacote]:
    texto = json.dumps([d.conteudo for d in documentos], ensure_ascii=False)
    cadastradas = nucleo.executar(secoes.esbocos_cadastrados, editaveis=True)
    return [
        s.SecaoNoPacote(nome=nome, esboco=esboco)
        for nome, esboco in sorted(cadastradas.items())
        if esboco and json.dumps(nome, ensure_ascii=False)[1:-1] in texto
    ]


def exportar(projeto: t.Projeto, registros: Sequence[t.Registro] = ()) -> s.PacoteDeProjeto:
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
        registros=[RegistroNoPacote.model_validate(r, from_attributes=True) for r in registros],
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


def preparar_importacao(
    banco: Session, pacote: s.PacoteDeProjeto, *, dono_id: str, projeto_id: str | None = None,
) -> t.Projeto:
    ids_documentos = {d.id for d in pacote.documentos}
    unicos = [d.tipo for d in pacote.documentos if d.tipo in dp.UNICOS]
    if len(ids_documentos) != len(pacote.documentos) or len(unicos) != len(set(unicos)):
        raise ValueError("O pacote contém documentos repetidos.")
    projeto = t.Projeto(**pacote.projeto.model_dump(), revisao=pacote.revisao, dono_id=dono_id)
    if projeto_id is not None:
        projeto.id = projeto_id
    banco.add(projeto)
    banco.flush()
    novos = {d.id: t.Documento(projeto_id=projeto.id, tipo=d.tipo, nome=d.nome, versao=d.versao) for d in pacote.documentos}
    for doc in novos.values():
        banco.add(doc)
    banco.flush()
    ids = {antigo: doc.id for antigo, doc in novos.items()}
    ids_registros = {r.id: str(uuid4()) for r in pacote.registros}
    if len(ids_registros) != len(pacote.registros):
        raise ValueError("O pacote contém identificadores de registro repetidos.")
    for r in pacote.registros:
        if r.documento_id not in ids:
            ids[r.documento_id] = uuid4().hex
    referencias = ids | ids_registros
    for dados in pacote.documentos:
        doc = novos[dados.id]
        doc.conteudo = _trocar_ids(dados.conteudo, referencias)
        for revisao in dados.revisoes:
            doc.revisoes.append(t.RevisaoDeDocumento(
                numero=revisao.numero, motivo=revisao.motivo, conteudo=_trocar_ids(revisao.conteudo, referencias),
                criado_em=revisao.criado_em,
            ))
    chaves: set[tuple[str, int, str, str]] = set()
    for r in pacote.registros:
        documento = ids[r.documento_id]
        chave = (documento, r.versao_documento, r.capacidade, r.componente)
        if chave in chaves:
            raise ValueError("O pacote contém registros repetidos para a mesma versão e componente.")
        chaves.add(chave)
        id_ = ids_registros[r.id]
        conteudo = memoriais.restaurar_registro(
            _trocar_ids(r.conteudo, referencias), id_,
            memoriais.componente_do_registro(r.capacidade, documento, r.componente),
        )
        banco.add(t.Registro(
            id=id_, projeto_id=projeto.id, documento_id=documento, versao_documento=r.versao_documento,
            modulo=r.modulo, capacidade=r.capacidade, componente=r.componente, conteudo=conteudo,
            criado_em=r.criado_em,
        ))
    return projeto


def importar(banco: Session, pacote: s.PacoteDeProjeto, *, dono_id: str) -> tuple[t.Projeto, list[str]]:
    projeto = preparar_importacao(banco, pacote, dono_id=dono_id)
    banco.flush()
    avisos = devolver_secoes(pacote.secoes)
    banco.commit()
    banco.refresh(projeto)
    return projeto, avisos


def devolver_secoes(lista: Sequence[s.SecaoNoPacote]) -> list[str]:
    avisos = []
    with nucleo.TRAVA:
        nucleo.preparar()
        for secao in lista:
            existente = secoes.esbocos_cadastrados().get(secao.nome)
            if existente is not None:
                if existente != secao.esboco:
                    avisos.append(f"A seção {secao.nome} já existe no catálogo com outro desenho: ficou a de lá.")
                continue
            esboco = dict(secao.esboco)
            configuracoes = esboco.pop("configuracoes", [])
            erro = secoes.salvar_no_catalogo(secao.nome, esboco, configuracoes)
            if erro:
                avisos.append(f"A seção {secao.nome} não voltou ao catálogo: {erro}")
    return avisos
