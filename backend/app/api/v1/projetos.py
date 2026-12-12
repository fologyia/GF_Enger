"""Projetos e documentos do Studio."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import ColumnElement, select, true
from sqlalchemy.orm import Session

from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.liberacao import RESPOSTA_DE_BLOQUEIO, Acesso
from app.modules.plataforma.documentos_projeto import GERENCIADOS
from app.repositories.banco import Banco
from app.schemas import projetos as s

router = APIRouter(tags=["projetos"])


def _visivel(conta: t.Usuario) -> ColumnElement[bool]:
    return true() if conta.papel == "admin" else t.Projeto.dono_id == conta.id


def _projeto(banco: Session, projeto_id: str, conta: t.Usuario) -> t.Projeto:
    projeto = banco.scalar(select(t.Projeto).where(t.Projeto.id == projeto_id, _visivel(conta)))
    if projeto is None:
        raise FalhaDaApi(404, "projeto_nao_encontrado", "Projeto não encontrado.")
    return projeto


def _documento(banco: Session, documento_id: str, conta: t.Usuario) -> t.Documento:
    documento = banco.scalar(
        select(t.Documento).join(t.Projeto).where(t.Documento.id == documento_id, _visivel(conta))
    )
    if documento is None:
        raise FalhaDaApi(404, "documento_nao_encontrado", "Documento não encontrado.")
    return documento


def _exigir_editor_generico(tipo: str) -> None:
    if tipo in GERENCIADOS:
        raise FalhaDaApi(422, "editor_projeto", "Use a ferramenta de projeto para alterar este documento.")


@router.get("/projects", response_model=list[s.Projeto])
def listar_projetos(banco: Banco, conta: UsuarioAtual) -> list[t.Projeto]:
    return list(banco.scalars(select(t.Projeto).where(_visivel(conta)).order_by(t.Projeto.atualizado_em.desc())))


@router.post("/projects", response_model=s.Projeto, status_code=status.HTTP_201_CREATED)
def criar_projeto(dados: s.ProjetoNovo, banco: Banco, conta: UsuarioAtual) -> t.Projeto:
    projeto = t.Projeto(dono_id=conta.id, **dados.model_dump())
    banco.add(projeto)
    banco.commit()
    banco.refresh(projeto)
    return projeto


@router.post("/projects/import", response_model=s.ProjetoImportado, status_code=status.HTTP_201_CREATED)
def importar_projeto(pacote: s.PacoteDeProjeto, banco: Banco, conta: UsuarioAtual) -> dict[str, object]:
    """Restaura um projeto exportado como projeto novo (ids novos, vínculos refeitos)."""
    from app.modules import pacote as modulo

    try:
        projeto, avisos = modulo.importar(banco, pacote, dono_id=conta.id)
    except ValueError as erro:
        raise FalhaDaApi(422, "pacote_invalido", str(erro)) from erro
    return {"projeto": projeto, "avisos": avisos}


@router.get("/projects/{projeto_id}/export", response_model=s.PacoteDeProjeto)
def exportar_projeto(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.PacoteDeProjeto:
    """O projeto inteiro num arquivo: documentos com versão e revisões e as seções salvas que eles usam."""
    from app.modules import pacote as modulo
    from app.modules.registros import listar as listar_registros

    return modulo.exportar(_projeto(banco, projeto_id, conta), listar_registros(banco, projeto_id))


@router.get("/projects/{projeto_id}", response_model=s.Projeto)
def obter_projeto(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> t.Projeto:
    return _projeto(banco, projeto_id, conta)


@router.patch("/projects/{projeto_id}", response_model=s.Projeto)
def alterar_projeto(projeto_id: str, dados: s.ProjetoAlterado, banco: Banco, conta: UsuarioAtual) -> t.Projeto:
    projeto = _projeto(banco, projeto_id, conta)
    for campo, valor in dados.model_dump(exclude_none=True).items():
        setattr(projeto, campo, valor)
    banco.commit()
    banco.refresh(projeto)
    return projeto


@router.delete("/projects/{projeto_id}", status_code=status.HTTP_204_NO_CONTENT)
def apagar_projeto(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    banco.delete(_projeto(banco, projeto_id, conta))
    banco.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/projects/{projeto_id}/documents",
    response_model=s.Documento,
    status_code=status.HTTP_201_CREATED,
)
def criar_documento(projeto_id: str, dados: s.DocumentoNovo, banco: Banco, conta: UsuarioAtual) -> t.Documento:
    projeto = _projeto(banco, projeto_id, conta)
    _exigir_editor_generico(dados.tipo)
    if dados.tipo == "variables" and any(d.tipo == "variables" for d in projeto.documentos):
        # Uma tabela por projeto: o nome da variável vale para todos os documentos.
        raise FalhaDaApi(409, "variaveis_existentes", "O projeto já tem as variáveis: abra o documento que existe.")
    documento = t.Documento(projeto_id=projeto.id, **dados.model_dump())
    banco.add(documento)
    banco.commit()
    banco.refresh(documento)
    return documento


@router.get("/documents/{documento_id}", response_model=s.Documento)
def obter_documento(documento_id: str, banco: Banco, conta: UsuarioAtual) -> t.Documento:
    return _documento(banco, documento_id, conta)


@router.put("/documents/{documento_id}", response_model=s.Documento)
def gravar_documento(documento_id: str, dados: s.DocumentoGravado, banco: Banco, conta: UsuarioAtual) -> t.Documento:
    documento = _documento(banco, documento_id, conta)
    _exigir_editor_generico(documento.tipo)
    if dados.versao != documento.versao:
        raise FalhaDaApi(
            409, "versao_do_documento",
            f"O documento mudou desde a leitura (versão {documento.versao}, lida {dados.versao}). "
            "Nada foi gravado.",
            atual=documento.versao, lida=dados.versao,
        )
    documento.conteudo = dados.conteudo
    if dados.nome:
        documento.nome = dados.nome
    documento.versao += 1
    if dados.revisao is not None:
        numero = len(documento.revisoes) + 1
        documento.revisoes.append(
            t.RevisaoDeDocumento(numero=numero, motivo=dados.revisao, conteudo=dados.conteudo)
        )
    banco.commit()
    banco.refresh(documento)
    return documento


@router.patch("/documents/{documento_id}", response_model=s.Documento)
def renomear_documento(documento_id: str, dados: s.DocumentoRenomeado, banco: Banco, conta: UsuarioAtual) -> t.Documento:
    """Troca o nome sem mexer na versão: o editor aberto continua gravando sem conflito."""
    documento = _documento(banco, documento_id, conta)
    _exigir_editor_generico(documento.tipo)
    nome = dados.nome.strip()
    if not nome:
        raise FalhaDaApi(422, "nome_vazio", "O nome não pode ficar vazio.")
    documento.nome = nome
    banco.commit()
    banco.refresh(documento)
    return documento


@router.delete("/documents/{documento_id}", status_code=status.HTTP_204_NO_CONTENT)
def apagar_documento(documento_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    documento = _documento(banco, documento_id, conta)
    _exigir_editor_generico(documento.tipo)
    banco.delete(documento)
    banco.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/documents/{documento_id}/revisions", response_model=list[s.Revisao])
def listar_revisoes(documento_id: str, banco: Banco, conta: UsuarioAtual) -> list[t.RevisaoDeDocumento]:
    return list(_documento(banco, documento_id, conta).revisoes)


@router.get("/projects/{projeto_id}/variables/usage", response_model=list[s.UsoDeVariavel])
def usos_das_variaveis(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[dict[str, object]]:
    """Onde cada variável do projeto é usada, e se o campo está em dia com o valor de agora."""
    from app.modules import variaveis

    return variaveis.usos(list(_projeto(banco, projeto_id, conta).documentos))


@router.post("/projects/{projeto_id}/memorial", response_class=Response, responses={
    200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}},
    403: RESPOSTA_DE_BLOQUEIO,
})
def memorial_consolidado(projeto_id: str, banco: Banco, conta: UsuarioAtual, acesso: Acesso) -> Response:
    """O memorial consolidado (ZIP com índice e o memorial de cada documento).

    Recusado (409) se algum vínculo entre documentos estiver desatualizado ou quebrado.
    """
    from app.modules import memorial

    projeto = _projeto(banco, projeto_id, conta)
    documentos = list(projeto.documentos)
    # Emitir um ZIP novo executa os motores. Os documentos e o backup continuam acessíveis.
    for documento in documentos:
        if modulo := acesso.modulo_do_documento(documento.tipo):
            acesso.exigir(modulo)
    try:
        conteudo = memorial.consolidado(projeto, documentos)
    except memorial.ErroDeEmissao as erro:
        raise HTTPException(status.HTTP_409_CONFLICT, str(erro)) from erro
    except ValueError as erro:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(erro)) from erro
    return Response(
        conteudo,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="memorial-consolidado.zip"'},
    )
