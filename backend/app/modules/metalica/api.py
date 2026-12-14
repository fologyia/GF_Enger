"""Verificações, repasses do modelo e documentos de ligações e bases."""

from fastapi import APIRouter, Response, status

from app.api.v1.projetos import _projeto
from app.calculo import ligacoes_metalicas as motor
from app.calculo import memoriais, nucleo
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import verificacoes_metalicas as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/steel/checks", tags=["verificações da estrutura metálica"])
_MIME_WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@router.get("/{ferramenta}/catalog")
def catalogo(ferramenta: s.Ferramenta) -> list[s.ModoDaVerificacao]:
    return _executar(motor.catalogo, ferramenta)


@router.post("/{ferramenta}/preview")
def calcular(ferramenta: s.Ferramenta, pedido: s.PedidoDaVerificacaoMetalica) -> s.ResultadoDaVerificacaoMetalica:
    return _executar(lambda: motor.apresentar(motor.executar(ferramenta, pedido)))


@router.post("/{ferramenta}/csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
def csv(ferramenta: s.Ferramenta, pedido: s.PedidoDaVerificacaoMetalica) -> Response:
    dados = _executar(lambda: motor.csv(motor.executar(ferramenta, pedido)))
    return Response(dados, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{ferramenta}.csv"'})


@router.post("/{ferramenta}/word", response_class=Response, responses={200: {"content": {_MIME_WORD: {}}}})
def word(ferramenta: s.Ferramenta, pedido: s.PedidoDaVerificacaoMetalica) -> Response:
    calculo = _executar(motor.executar, ferramenta, pedido)
    dados = nucleo.executar(memoriais.trecho, motor.serializar(calculo.registro))
    return Response(dados, media_type=_MIME_WORD,
                    headers={"Content-Disposition": f'attachment; filename="{ferramenta}.docx"'})


def _fontes(projeto: t.Projeto) -> dict[str, int]:
    return {d.tipo: d.versao for d in dp.fontes_do_modelo(projeto)}


@router.get("/{ferramenta}/projects/{projeto_id}/sources")
def fontes(ferramenta: s.Ferramenta, projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.FontesDaVerificacaoMetalica:
    projeto = _projeto(banco, projeto_id, conta)
    dados = dp.mapa(projeto, incluir_modelo=True)
    return s.FontesDaVerificacaoMetalica(fontes=_fontes(projeto), repasses=_executar(motor.repasses, ferramenta, dados))


def _vista(doc: t.Documento) -> s.VerificacaoMetalicaGravada:
    conteudo = doc.conteudo
    return s.VerificacaoMetalicaGravada(
        documento=ResumoDeDocumento.model_validate(doc), pedido=s.PedidoDaVerificacaoMetalica.model_validate(conteudo),
        repasse=conteudo.get("repasse", ""), atual=not dp.fonte_de_verificacao_metalica_desatualizada(doc),
    )


@router.get("/{ferramenta}/projects/{projeto_id}")
def documentos(ferramenta: s.Ferramenta, projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[s.VerificacaoMetalicaGravada]:
    projeto = _projeto(banco, projeto_id, conta)
    return [_vista(doc) for doc in dp.todos_do_tipo(banco, projeto.id, s.TIPOS[ferramenta])]


def _salvar(
    banco: Banco, projeto: t.Projeto, ferramenta: s.Ferramenta, doc: t.Documento | None, pedido: s.GravacaoDaVerificacaoMetalica,
) -> s.VerificacaoMetalicaGravada:
    dp.conferir_versao(doc, pedido.versao)
    fontes_gravadas = []
    entrada = pedido.entrada
    if pedido.repasse:
        if pedido.fontes != _fontes(projeto) or any(
            dp.fonte_de_carga_desatualizada(d) for d in dp.fontes_do_modelo(projeto) if d.tipo == "load_plan"
        ):
            raise FalhaDaApi(409, "dados_projeto_alterados", "Atualize as fontes do modelo antes de gravar.")
        modelo = dp.mapa(projeto, incluir_modelo=True)
        repasses = _executar(motor.repasses, ferramenta, modelo)
        repasse = next((r for r in repasses if r.chave == pedido.repasse), None)
        if repasse is None:
            raise FalhaDaApi(422, "dados_de_projeto_invalidos", "O componente já não está disponível no modelo.")
        if repasse.motivo:
            raise FalhaDaApi(422, "dados_de_projeto_invalidos", repasse.motivo)
        entrada = {**entrada, **repasse.campos}
        fontes_gravadas = [{"documento": d.id, "versao": d.versao} for d in dp.fontes_do_modelo(projeto)]
    dados = s.PedidoDaVerificacaoMetalica(modo=pedido.modo, entrada=entrada)
    calculo = _executar(motor.executar, ferramenta, dados)
    conteudo = {**dados.model_dump(), "registro": motor.serializar(calculo.registro),
                "repasse": pedido.repasse, "fontes_modelo": fontes_gravadas}
    salvo = dp.salvar(banco, projeto, s.TIPOS[ferramenta], doc, pedido.versao, conteudo,
                      motivo="Verificação da estrutura metálica", nome=pedido.nome.strip())
    banco.commit()
    return _vista(salvo)


@router.post("/{ferramenta}/projects/{projeto_id}", status_code=status.HTTP_201_CREATED)
def criar(ferramenta: s.Ferramenta, projeto_id: str, pedido: s.GravacaoDaVerificacaoMetalica, banco: Banco, conta: UsuarioAtual) -> s.VerificacaoMetalicaGravada:
    return _salvar(banco, _projeto(banco, projeto_id, conta), ferramenta, None, pedido)


@router.put("/{ferramenta}/projects/{projeto_id}/{documento_id}")
def atualizar(
    ferramenta: s.Ferramenta, projeto_id: str, documento_id: str, pedido: s.GravacaoDaVerificacaoMetalica, banco: Banco, conta: UsuarioAtual,
) -> s.VerificacaoMetalicaGravada:
    projeto = _projeto(banco, projeto_id, conta)
    return _salvar(banco, projeto, ferramenta, dp.encontrar(projeto, documento_id, s.TIPOS[ferramenta]), pedido)

from app.calculo.metalica import contencao_lateral
from app.modules.metalica import colunas_api, vigas_de_piso_api
from app.modules.metalica.padrao_api import rotas as rotas_padrao

rotas_verificacoes = router
router = APIRouter()
router.include_router(vigas_de_piso_api.router)
router.include_router(colunas_api.router)
router.include_router(rotas_padrao(contencao_lateral.FERRAMENTA, "/steel/lateral-restraint", "ContencaoLateral"))
router.include_router(rotas_verificacoes)
