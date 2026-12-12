"""Base técnica, capítulos externos e execução de vínculos."""


from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo import projeto as motor
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import registros
from app.modules.liberacao import exigir_modulo
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma import projeto_schemas as s
from app.modules.plataforma import vinculos
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(tags=["dados técnicos de projeto"], dependencies=[Depends(exigir_modulo("plataforma"))])


def _base(projeto: t.Projeto) -> s.VisaoDaBase:
    doc = dp.do_tipo(projeto, dp.BASE)
    return s.VisaoDaBase(
        documento=ResumoDeDocumento.model_validate(doc) if doc else None,
        **_executar(motor.visao_base, doc.conteudo["base"] if doc else None),
    )


@router.get("/projects/{projeto_id}/design-basis", response_model=s.VisaoDaBase)
def ler_base(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.VisaoDaBase:
    return _base(_projeto(banco, projeto_id, conta))


@router.put("/projects/{projeto_id}/design-basis", response_model=s.VisaoDaBase)
def gravar_base(projeto_id: str, pedido: s.EdicaoBase, banco: Banco, conta: UsuarioAtual) -> s.VisaoDaBase:
    projeto = _projeto(banco, projeto_id, conta)
    base = _executar(motor.validar_base, pedido.base.model_dump())
    dp.salvar(banco, projeto, dp.BASE, dp.do_tipo(projeto, dp.BASE), pedido.versao,
              {"base": base}, motivo="Atualização da base técnica")
    banco.commit()
    return _base(projeto)


@router.get("/projects/{projeto_id}/design-basis/report/docx", response_class=Response,
            responses={200: {"content": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document": {}}}})
def memorial_base(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    doc = dp.do_tipo(_projeto(banco, projeto_id, conta), dp.BASE)
    return Response(
        _executar(motor.word_da_base, doc.conteudo["base"] if doc else None),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="base-tecnica.docx"'},
    )


@router.post("/projects/{projeto_id}/design-basis/vibration")
def vibracao(
    projeto_id: str, pedido: s.VibracaoAnglo, banco: Banco, conta: UsuarioAtual,
) -> dict[str, Any]:
    _projeto(banco, projeto_id, conta)
    return _executar(motor.vibracao, pedido.ne_hz, pedido.nm_hz, pedido.rotacao_rpm)


def _externos(banco: Session, projeto: t.Projeto) -> s.VisaoDosExternos:
    rascunhos = dp.todos_do_tipo(banco, projeto.id, dp.EXTERNO)
    atuais = {(r.documento_id, r.versao_documento): r.id for r in registros.listar(banco, projeto.id)}
    return s.VisaoDosExternos(
        documentos=[
            s.ExternoPublicado(
                documento=ResumoDeDocumento.model_validate(doc), capitulo=s.CapituloExterno(**doc.conteudo["capitulo"]),
                registro_id=atuais.get((doc.id, doc.versao)),
            ) for doc in rascunhos
        ],
        modelos=motor.modelos_externos(), escopo=dp.mapa(projeto).get("componentes", []),
    )


@router.get("/projects/{projeto_id}/external-calculations", response_model=s.VisaoDosExternos)
def externos(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.VisaoDosExternos:
    return _externos(banco, _projeto(banco, projeto_id, conta))


def _gravar_externo(
    banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: s.EdicaoExterno, *, duplicar: bool = False,
) -> s.VisaoDosExternos:
    original = pedido.capitulo.model_dump()
    registro = _executar(motor.preparar_externo, original, duplicar=duplicar)
    if duplicar:
        original.update(
            preenchimento=registro["preenchimento"], resultado_tecnico=registro["resultado_tecnico"],
            conclusao="", resultados=registro["resultados"]["grandezas"],
        )
    dp.salvar(banco, projeto, dp.EXTERNO, doc, pedido.versao,
              {"capitulo": original, "tecnico": registro}, nome=registro["titulo"])
    banco.commit()
    return _externos(banco, projeto)


@router.post("/projects/{projeto_id}/external-calculations", response_model=s.VisaoDosExternos)
def criar_externo(projeto_id: str, pedido: s.EdicaoExterno, banco: Banco, conta: UsuarioAtual) -> s.VisaoDosExternos:
    return _gravar_externo(banco, _projeto(banco, projeto_id, conta), None, pedido)


@router.put("/projects/{projeto_id}/external-calculations/{documento_id}", response_model=s.VisaoDosExternos)
def editar_externo(
    projeto_id: str, documento_id: str, pedido: s.EdicaoExterno, banco: Banco, conta: UsuarioAtual,
) -> s.VisaoDosExternos:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar_externo(banco, projeto, dp.encontrar(projeto, documento_id, dp.EXTERNO), pedido)


@router.post("/projects/{projeto_id}/external-calculations/{documento_id}/duplicate", response_model=s.VisaoDosExternos)
def duplicar_externo(
    projeto_id: str, documento_id: str, pedido: s.EdicaoExterno, banco: Banco, conta: UsuarioAtual,
) -> s.VisaoDosExternos:
    projeto = _projeto(banco, projeto_id, conta)
    dp.conferir_versao(dp.encontrar(projeto, documento_id, dp.EXTERNO), pedido.versao)
    return _gravar_externo(banco, projeto, None, pedido.model_copy(update={"versao": 0}), duplicar=True)


@router.delete("/projects/{projeto_id}/external-calculations/{documento_id}", response_model=s.VisaoDosExternos)
def apagar_externo(
    projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual,
) -> s.VisaoDosExternos:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, documento_id, dp.EXTERNO)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
    return _externos(banco, projeto)


def _grafo(projeto: t.Projeto, salvos: list[t.Registro]) -> s.ExecucaoDeDocumentos:
    dados = vinculos.estados(projeto, salvos)
    if dados["documento"]:
        dados["documento"] = ResumoDeDocumento.model_validate(dados["documento"])
    return s.ExecucaoDeDocumentos(**dados)


def _gravar_grafo(
    banco: Session, projeto: t.Projeto, doc: t.Documento | None, versao: int, novos: list[s.Vinculo],
) -> s.ExecucaoDeDocumentos:
    dp.salvar(banco, projeto, dp.GRAFO, doc, versao, {"vinculos": [v.model_dump(mode="json") for v in novos]})
    banco.commit()
    return _grafo(projeto, registros.listar(banco, projeto.id))


@router.get("/projects/{projeto_id}/document-links", response_model=s.ExecucaoDeDocumentos)
def grafo(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.ExecucaoDeDocumentos:
    return _grafo(_projeto(banco, projeto_id, conta), registros.listar(banco, projeto_id))


@router.post("/projects/{projeto_id}/linked-checks", response_model=s.ExecucaoDeDocumentos)
def criar_verificacao(
    projeto_id: str, pedido: s.CriacaoDeVerificacao, banco: Banco, conta: UsuarioAtual,
) -> s.ExecucaoDeDocumentos:
    projeto = _projeto(banco, projeto_id, conta)
    grafo, atuais = vinculos.ler(projeto)
    dp.conferir_versao(grafo, pedido.versao)
    dp.salvar(banco, projeto, dp.VERIFICACAO, None, 0,
              {"entradas": {"altura_m": pedido.altura_m, "pisos": pedido.pisos}}, nome=pedido.nome)
    return _gravar_grafo(banco, projeto, grafo, pedido.versao, atuais)


@router.post("/projects/{projeto_id}/document-links", response_model=s.ExecucaoDeDocumentos)
def novo_vinculo(projeto_id: str, pedido: s.PedidoDeVinculo, banco: Banco, conta: UsuarioAtual) -> s.ExecucaoDeDocumentos:
    projeto = _projeto(banco, projeto_id, conta)
    grafo, atuais = vinculos.ler(projeto)
    dp.conferir_versao(grafo, pedido.versao)
    alvo = dp.encontrar(projeto, pedido.destino, dp.VERIFICACAO)
    novos = vinculos.novo(projeto, registros.listar(banco, projeto.id), atuais, pedido)
    vinculos.invalidar(banco, projeto, alvo)
    return _gravar_grafo(banco, projeto, grafo, pedido.versao, novos)


@router.delete("/projects/{projeto_id}/document-links/{vinculo_id}", response_model=s.ExecucaoDeDocumentos)
def remover_vinculo(
    projeto_id: str, vinculo_id: str, versao: int, banco: Banco, conta: UsuarioAtual,
) -> s.ExecucaoDeDocumentos:
    projeto = _projeto(banco, projeto_id, conta)
    grafo, atuais = vinculos.ler(projeto)
    dp.conferir_versao(grafo, versao)
    item = next((v for v in atuais if v.id == vinculo_id), None)
    if item is None:
        raise FalhaDaApi(404, "vinculo_ausente", "Vínculo não encontrado.")
    alvo = dp.encontrar(projeto, item.destino, dp.VERIFICACAO)
    vinculos.invalidar(banco, projeto, alvo)
    return _gravar_grafo(banco, projeto, grafo, versao, [v for v in atuais if v.id != vinculo_id])


@router.post("/projects/{projeto_id}/document-links/run", response_model=s.ExecucaoDeDocumentos)
def executar(
    projeto_id: str, pedido: s.ExecucaoDeVerificacao, banco: Banco, conta: UsuarioAtual,
) -> s.ExecucaoDeDocumentos:
    projeto = _projeto(banco, projeto_id, conta)
    grafo, atuais = vinculos.ler(projeto)
    dp.conferir_versao(grafo, pedido.versao)
    alvo = dp.encontrar(projeto, pedido.documento_id, dp.VERIFICACAO)
    try:
        novos = vinculos.executar(banco, projeto, registros.listar(banco, projeto.id), atuais, alvo)
    except ValueError as erro:
        raise FalhaDaApi(422, "execucao_de_documento_invalida", str(erro)) from erro
    return _gravar_grafo(banco, projeto, grafo, pedido.versao, novos)
