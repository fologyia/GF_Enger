"""Análises, referências de projeto e emissão de memoriais."""

from typing import Literal

from fastapi import APIRouter, Response, status

from app.api.v1.projetos import _projeto
from app.calculo.analises import calculo, sensibilidade
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import registros
from app.modules.analises import fea_api
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import analises as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/analysis", tags=["análises avançadas"])
# As rotas fixas dos resultados do SolidWorks vêm antes das genéricas "/{ferramenta}/...".
router.include_router(fea_api.router)
_MIMES = {"csv": "text/csv", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf": "application/pdf"}


@router.get("/sensitivity/models")
def modelos() -> list[s.ModeloSensibilidade]:
    return _executar(sensibilidade.catalogo)


@router.get("/projects/{projeto_id}/sensitivity/sources")
def origens(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[s.OrigemSensibilidade]:
    projeto = _projeto(banco, projeto_id, conta)
    registros_do_projeto = registros.listar(banco, projeto.id)
    atuais = {r.id for r in registros.resumir(registros_do_projeto, projeto.documentos) if r.situacao == "atual"}
    return [
        fonte for r in registros_do_projeto if r.id in atuais
        if (fonte := _executar(sensibilidade.sugestao, r.conteudo, r.id, str(r.conteudo.get("titulo", "")))) is not None
    ]


@router.post("/{ferramenta}/preview")
def calcular(ferramenta: s.FerramentaAnalise, pedido: s.PedidoAnalise) -> s.ResultadoAnalise:
    return _executar(lambda: calculo.executar(ferramenta, pedido).resultado)


@router.post("/{ferramenta}/report/{formato}", response_class=Response,
             responses={200: {"content": {tipo: {} for tipo in _MIMES.values()}}})
def emitir(ferramenta: s.FerramentaAnalise, formato: Literal["csv", "docx", "pdf"], pedido: s.PedidoAnalise) -> Response:
    if formato == "pdf" and ferramenta != "analise_fadiga":
        raise FalhaDaApi(422, "dados_de_projeto_invalidos", "A emissão direta em PDF está disponível para fadiga.")
    resultado = _executar(calculo.executar, ferramenta, pedido)
    match formato:
        case "csv":
            bytes_ = calculo.csv(resultado)
        case "pdf":
            bytes_ = _executar(calculo.pdf, resultado)
        case "docx":
            bytes_ = _executar(calculo.word, ferramenta, resultado)
    return Response(bytes_, media_type=_MIMES[formato],
                    headers={"Content-Disposition": f'attachment; filename="{ferramenta}.{formato}"'})


def _vista(doc: t.Documento) -> s.AnaliseGravada:
    return s.AnaliseGravada(documento=ResumoDeDocumento.model_validate(doc),
                            pedido=s.PedidoAnalise.model_validate(doc.conteudo))


@router.get("/{ferramenta}/projects/{projeto_id}")
def documentos(ferramenta: s.FerramentaAnalise, projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[s.AnaliseGravada]:
    projeto = _projeto(banco, projeto_id, conta)
    return [_vista(d) for d in dp.todos_do_tipo(banco, projeto.id, s.TIPOS[ferramenta])]


def _salvar(banco: Banco, projeto: t.Projeto, ferramenta: s.FerramentaAnalise,
            pedido: s.GuardarAnalise, atual: t.Documento | None = None) -> s.AnaliseGravada:
    dp.conferir_versao(atual, pedido.versao)
    if pedido.origem:
        origem = banco.get(t.Registro, pedido.origem)
        if origem is None or origem.projeto_id != projeto.id:
            raise FalhaDaApi(422, "dados_de_projeto_invalidos", "O registro de origem não está neste projeto.")
    dados = pedido.model_dump(include={"entrada", "origem"})
    nome = pedido.nome.strip()
    if atual is not None and atual.nome == nome and all(atual.conteudo.get(k) == v for k, v in dados.items()):
        return _vista(atual)
    r = _executar(calculo.executar, ferramenta, pedido)
    salvo = dp.salvar(banco, projeto, s.TIPOS[ferramenta], atual, pedido.versao,
                      {**dados, "registro": r.registro}, motivo=s.NOMES[s.TIPOS[ferramenta]], nome=nome)
    banco.commit()
    return _vista(salvo)


@router.post("/{ferramenta}/projects/{projeto_id}", status_code=status.HTTP_201_CREATED)
def criar(ferramenta: s.FerramentaAnalise, projeto_id: str, pedido: s.GuardarAnalise,
          banco: Banco, conta: UsuarioAtual) -> s.AnaliseGravada:
    return _salvar(banco, _projeto(banco, projeto_id, conta), ferramenta, pedido)


@router.put("/{ferramenta}/projects/{projeto_id}/{doc_id}")
def atualizar(ferramenta: s.FerramentaAnalise, projeto_id: str, doc_id: str, pedido: s.GuardarAnalise,
              banco: Banco, conta: UsuarioAtual) -> s.AnaliseGravada:
    projeto = _projeto(banco, projeto_id, conta)
    return _salvar(banco, projeto, ferramenta, pedido, dp.encontrar(projeto, doc_id, s.TIPOS[ferramenta]))
