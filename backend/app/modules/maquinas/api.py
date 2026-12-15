"""Cálculos e documentos versionados de elementos de máquinas."""

from typing import Literal

from fastapi import APIRouter, Response, status

from app.api.v1.projetos import _projeto
from app.calculo import maquinas as motor
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules.maquinas import juntas_api
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import maquinas as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/machines", tags=["elementos de máquinas"])
# As rotas fixas das juntas vêm antes das genéricas "/{ferramenta}/...", que as engoliriam.
router.include_router(juntas_api.router)
_MIME = {"csv": "text/csv", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


@router.get("/catalog")
def catalogo() -> s.CatalogoMaquinas:
    return _executar(motor.catalogo)


@router.get("/parts/{caso}")
def modelo(caso: str) -> s.ModeloMaquina:
    return _executar(motor.modelo, caso)


@router.post("/sketch")
def croqui(pedido: s.PedidoMaquina) -> s.CroquiMaquina:
    return _executar(motor.croqui, pedido)


@router.post("/study")
def estudo(pedido: s.PedidoEstudoMaquina) -> s.EstudoMaquina:
    return _executar(motor.estudo, pedido)


@router.post("/{ferramenta}/preview")
def calcular(ferramenta: s.FerramentaMaquina, pedido: s.PedidoMaquina) -> s.ResultadoMaquina:
    return _executar(lambda: motor.executar(ferramenta, pedido).resultado)


@router.post("/{ferramenta}/report/{formato}", response_class=Response,
             responses={200: {"content": {mime: {} for mime in _MIME.values()}}})
def emitir(ferramenta: s.FerramentaMaquina, formato: Literal["csv", "docx"], pedido: s.PedidoMaquina) -> Response:
    renderizar = motor.csv if formato == "csv" else motor.word
    dados = _executar(lambda: renderizar(motor.executar(ferramenta, pedido)))
    return Response(dados, media_type=_MIME[formato],
                    headers={"Content-Disposition": f'attachment; filename="{ferramenta}.{formato}"'})


def _vista(doc: t.Documento) -> s.MaquinaGravada:
    return s.MaquinaGravada(documento=ResumoDeDocumento.model_validate(doc),
                            pedido=s.PedidoMaquina.model_validate(doc.conteudo))


@router.get("/{ferramenta}/projects/{projeto_id}")
def documentos(ferramenta: s.FerramentaMaquina, projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[s.MaquinaGravada]:
    projeto = _projeto(banco, projeto_id, conta)
    return [_vista(doc) for doc in dp.todos_do_tipo(banco, projeto.id, s.TIPOS[ferramenta])]


def _salvar(
    banco: Banco, projeto: t.Projeto, ferramenta: s.FerramentaMaquina, pedido: s.GuardarMaquina,
    doc: t.Documento | None = None,
) -> s.MaquinaGravada:
    dp.conferir_versao(doc, pedido.versao)
    dados = pedido.model_dump(include={"modo", "entrada"})
    if doc is not None and doc.nome == pedido.nome.strip() and all(doc.conteudo.get(k) == v for k, v in dados.items()):
        return _vista(doc)
    calculo = _executar(motor.executar, ferramenta, pedido)
    conteudo = {**dados, "registro": calculo.registro}
    salvo = dp.salvar(banco, projeto, s.TIPOS[ferramenta], doc, pedido.versao, conteudo,
                      motivo=s.NOMES[s.TIPOS[ferramenta]], nome=pedido.nome.strip())
    banco.commit()
    return _vista(salvo)


@router.post("/{ferramenta}/projects/{projeto_id}", status_code=status.HTTP_201_CREATED)
def criar(ferramenta: s.FerramentaMaquina, projeto_id: str, pedido: s.GuardarMaquina,
          banco: Banco, conta: UsuarioAtual) -> s.MaquinaGravada:
    return _salvar(banco, _projeto(banco, projeto_id, conta), ferramenta, pedido)


@router.put("/{ferramenta}/projects/{projeto_id}/{doc_id}")
def atualizar(ferramenta: s.FerramentaMaquina, projeto_id: str, doc_id: str, pedido: s.GuardarMaquina,
              banco: Banco, conta: UsuarioAtual) -> s.MaquinaGravada:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.TIPOS[ferramenta])
    return _salvar(banco, projeto, ferramenta, pedido, doc)
