"""Verificações, repasses do modelo e documentos de ligações e bases."""

from typing import Any

from fastapi import APIRouter, Response, status

from app.api.v1.projetos import _projeto
from app.calculo import ligacoes_metalicas as motor
from app.calculo import memoriais, nucleo
from app.calculo.metalica import contencao_lateral, fontes_do_projeto
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.metalica import colunas_api, vigas_de_piso_api
from app.modules.metalica.padrao_api import rotas as rotas_padrao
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


def _modelo(projeto: t.Projeto) -> dict[str, Any]:
    dados = dp.mapa(projeto, incluir_modelo=True)
    if esqueleto := dp.do_tipo(projeto, "frame_loads"):
        dados["cargas_do_esqueleto"] = esqueleto.conteudo.get("entrada", {})
    return dados


def _repasses(ferramenta: s.Ferramenta, modelo: dict[str, Any]) -> list[s.Repasse]:
    if ferramenta in fontes_do_projeto.VINCULADAS:
        return fontes_do_projeto.repasses(ferramenta, modelo)
    return motor.repasses(ferramenta, modelo)


@router.get("/{ferramenta}/projects/{projeto_id}/sources")
def fontes(ferramenta: s.Ferramenta, projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.FontesDaVerificacaoMetalica:
    projeto = _projeto(banco, projeto_id, conta)
    fontes = dp.fontes_do_modelo(projeto, incluir_esqueleto=ferramenta == fontes_do_projeto.CONTRAVENTAMENTO)
    return s.FontesDaVerificacaoMetalica(
        fontes={d.tipo: d.versao for d in fontes}, repasses=_executar(_repasses, ferramenta, _modelo(projeto)),
    )


def _calcular_vinculado(
    projeto: t.Projeto, ferramenta: s.Ferramenta, pedido: s.PedidoComFonte,
) -> tuple[motor.Calculo, dict[str, Any], list[dict[str, Any]]]:
    if not pedido.repasse:
        return _executar(motor.executar, ferramenta, pedido), pedido.entrada, []
    dados, entrada, origem, fontes_gravadas, repasse = _entrada_vinculada(projeto, ferramenta, pedido)
    calculo = _executar(motor.executar, ferramenta, s.PedidoDaVerificacaoMetalica(modo=pedido.modo, entrada=dados))
    if origem:
        calculo.registro = fontes_do_projeto.registrar(calculo.registro, origem)
    if ferramenta == fontes_do_projeto.CONTRAVENTAMENTO:
        calculo.registro["entradas"]["fonte_do_projeto"] = repasse.chave
    return calculo, entrada, fontes_gravadas


def _entrada_vinculada(
    projeto: t.Projeto, ferramenta: s.Ferramenta, pedido: s.PedidoComFonte,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], list[dict[str, Any]], s.Repasse]:
    """A entrada com os campos do repasse, depois de conferir que as fontes não mudaram."""
    consulta_esqueleto = ferramenta == fontes_do_projeto.CONTRAVENTAMENTO
    fontes = dp.fontes_do_modelo(projeto, incluir_esqueleto=consulta_esqueleto)
    if pedido.fontes != {d.tipo: d.versao for d in fontes} or any(
        dp.fonte_de_carga_desatualizada(d) for d in fontes if d.tipo == "load_plan"
    ):
        raise FalhaDaApi(409, "dados_projeto_alterados", "Atualize as fontes do projeto antes de calcular.")
    modelo = _modelo(projeto)
    repasses = _executar(_repasses, ferramenta, modelo)
    repasse = next((r for r in repasses if r.chave == pedido.repasse), None)
    if repasse is None or repasse.motivo:
        motivo = repasse.motivo if repasse else "A fonte escolhida não está disponível no projeto."
        raise FalhaDaApi(422, "dados_de_projeto_invalidos", motivo)
    entrada = {**pedido.entrada, **repasse.campos}
    if ferramenta in fontes_do_projeto.VINCULADAS:
        dados, origem = _executar(fontes_do_projeto.aplicar, ferramenta, modelo, repasse.chave, entrada)
    else:
        dados, origem = entrada, {}
    ler_esqueleto = consulta_esqueleto and pedido.repasse in {"esqueleto", "base-esqueleto"}
    fontes_gravadas = [
        {"documento": d.id, "versao": d.versao} for d in fontes if ler_esqueleto or d.tipo != "frame_loads"
    ]
    return dados, entrada, origem, fontes_gravadas, repasse


@router.post("/{ferramenta}/projects/{projeto_id}/source-preview")
def previa_vinculada(
    ferramenta: s.Ferramenta, projeto_id: str, pedido: s.PedidoComFonte, banco: Banco, conta: UsuarioAtual,
) -> s.ResultadoDaVerificacaoMetalica:
    calculo, _, _ = _calcular_vinculado(_projeto(banco, projeto_id, conta), ferramenta, pedido)
    return _executar(motor.apresentar, calculo)


@router.post("/{ferramenta}/projects/{projeto_id}/source-files/{formato}", response_class=Response)
def arquivo_vinculado(
    ferramenta: s.Ferramenta, projeto_id: str, formato: str,
    pedido: s.PedidoComFonte, banco: Banco, conta: UsuarioAtual,
) -> Response:
    calculo, _, _ = _calcular_vinculado(_projeto(banco, projeto_id, conta), ferramenta, pedido)
    if formato not in {"csv", "word"}:
        return _arquivo_extra(calculo, formato)
    if formato == "csv":
        dados, mime, ext = _executar(motor.csv, calculo), "text/csv", "csv"
    else:
        dados = nucleo.executar(memoriais.trecho, motor.serializar(calculo.registro))
        mime, ext = _MIME_WORD, "docx"
    return Response(dados, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{ferramenta}.{ext}"'})


@router.post("/placa_de_base/lightest")
def base_mais_leve(pedido: s.PedidoDaVerificacaoMetalica) -> s.BaseMaisLeve:
    """A base mais leve que atende todas as combinações informadas."""
    return _executar(lambda: motor.base_mais_leve(motor.entrada_validada("placa_de_base", pedido)))


@router.post("/placa_de_base/projects/{projeto_id}/source-lightest")
def base_mais_leve_vinculada(
    projeto_id: str, pedido: s.PedidoComFonte, banco: Banco, conta: UsuarioAtual,
) -> s.BaseMaisLeve:
    """A base mais leve com as combinações do pé (ou de todos os pés da placa padronizada)."""
    if not pedido.repasse:
        return base_mais_leve(pedido)
    dados, *_ = _entrada_vinculada(_projeto(banco, projeto_id, conta), "placa_de_base", pedido)
    validado = s.PedidoDaVerificacaoMetalica(modo=pedido.modo, entrada=dados)
    return _executar(lambda: motor.base_mais_leve(motor.entrada_validada("placa_de_base", validado)))


def _arquivo_extra(calculo: motor.Calculo, nome: str) -> Response:
    gerar = calculo.arquivos.get(nome)
    if gerar is None:
        raise FalhaDaApi(404, "arquivo_ausente", "Arquivo indisponível para este cálculo.")
    dados = _executar(gerar)
    mime = "application/pdf" if nome.endswith(".pdf") else "text/csv"
    return Response(dados, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{nome}"'})


@router.post("/{ferramenta}/files/{nome}", response_class=Response)
def arquivo_extra(ferramenta: s.Ferramenta, nome: str, pedido: s.PedidoDaVerificacaoMetalica) -> Response:
    return _arquivo_extra(_executar(motor.executar, ferramenta, pedido), nome)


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
    calculo, entrada, fontes_gravadas = _calcular_vinculado(projeto, ferramenta, pedido)
    conteudo = {"modo": pedido.modo, "entrada": entrada, "registro": motor.serializar(calculo.registro),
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


rotas_verificacoes = router
router = APIRouter()
router.include_router(vigas_de_piso_api.router)
router.include_router(colunas_api.router)
router.include_router(rotas_padrao(contencao_lateral.FERRAMENTA, "/steel/lateral-restraint", "ContencaoLateral"))
router.include_router(rotas_verificacoes)
