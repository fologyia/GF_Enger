"""Publica os cálculos de ações e os documentos versionados do projeto."""

import json
from base64 import b64encode
from typing import Annotated, Any

from fastapi import APIRouter, File, Form, Response, UploadFile
from fastapi.encoders import jsonable_encoder

from app.api.v1.projetos import _projeto
from app.calculo import cargas as motor
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.modelo.sequencia import eixos_do_plano, esqueleto_do_projeto
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import cargas as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/loads", tags=["cargas e vento"])
MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _base(projeto: t.Projeto) -> tuple[int, dict[str, Any] | None]:
    atual = dp.do_tipo(projeto, dp.BASE)
    return (atual.versao, atual.conteudo["base"]) if atual else (0, None)


def _vista(projeto: t.Projeto, ferramenta: s.Ferramenta) -> s.DocumentoDeCargas:
    base_versao, base = _base(projeto)
    doc = dp.do_tipo(projeto, s.TIPOS[ferramenta])
    plano = dp.do_tipo(projeto, s.TIPOS["plano_cargas"])
    conteudo = doc.conteudo if doc else {}
    origem_base = conteudo.get("base_versao")
    dados = conteudo["entrada"] if doc else _executar(motor.catalogo, ferramenta).padrao
    modelo = dp.mapa(projeto, incluir_modelo=True)
    if not doc and ferramenta == "plano_cargas":
        dados = {**dados, "eixos": eixos_do_plano(modelo)}
    geometria, eixo = esqueleto_do_projeto(modelo)
    trazido = motor.com_o_esqueleto(ferramenta, dados, geometria, eixo) if geometria else dados
    if not doc:
        dados = trazido
    return s.DocumentoDeCargas(
        documento=ResumoDeDocumento.model_validate(doc) if doc else None,
        dados=dados, esqueleto={k: v for k, v in trazido.items() if v != dados.get(k)} or None,
        resultado=conteudo.get("resultado"), versao_plano=plano.versao if plano else 0,
        base_versao=base_versao, base_disponivel=base is not None, usar_base=origem_base is not None,
        base_desatualizada=bool(doc and dp.fonte_de_carga_desatualizada(doc)),
    )


def _preparar(calculo: motor.Calculo, base_versao: int | None) -> dict[str, Any]:
    registro = calculo.registro
    if base_versao is not None:
        registro["versao_base_tecnica_studio"] = base_versao
    return {
        "entrada": jsonable_encoder(calculo.dados),
        "resultado": calculo.resultado.model_dump(mode="json", exclude={"cena", "imagens_2d", "edicao"}),
        "registro": jsonable_encoder(registro), "base_versao": base_versao,
    }


@router.get("/catalog/{ferramenta}", response_model=s.Catalogo)
def catalogo(ferramenta: s.Ferramenta) -> s.Catalogo:
    return _executar(motor.catalogo, ferramenta)


@router.post("/preview/{ferramenta}", response_model=s.Resultado)
def previa(ferramenta: s.Ferramenta, pedido: s.Entrada) -> s.Resultado:
    return _executar(motor.calcular, ferramenta, pedido.dados, pedido.opcao).resultado


@router.post("/model", response_model=dict[str, Any])
def importar_modelo(arquivo: Annotated[UploadFile, File()]) -> dict[str, Any]:
    limite = 20 * 1024 * 1024
    dados = arquivo.file.read(limite + 1)
    if len(dados) > limite:
        raise FalhaDaApi(413, "arquivo_grande", "O arquivo de geometria precisa ter até 20 MB.")
    return _executar(motor.geometria_importada, dados, arquivo.filename or "modelo.json")


@router.post("/solidworks/fill", response_model=s.ArquivoSolidWorks)
def preencher_solidworks(arquivo: Annotated[UploadFile, File()], plano: Annotated[str, Form()]) -> s.ArquivoSolidWorks:
    conteudo = arquivo.file.read(5 * 1024 * 1024 + 1)
    if len(conteudo) > 5 * 1024 * 1024:
        raise FalhaDaApi(413, "arquivo_grande", "A planilha de cargas precisa ter até 5 MB.")
    try:
        dados = json.loads(plano)
        if not isinstance(dados, dict):
            raise ValueError
    except ValueError as erro:
        raise FalhaDaApi(422, "dados_de_projeto_invalidos", "Informe um plano válido.") from erro
    ligacoes, avisos, csv = _executar(motor.preencher_solidworks, conteudo, dados)
    return s.ArquivoSolidWorks(ligacoes=ligacoes, avisos=avisos, conteudo=b64encode(csv).decode("ascii"))


@router.get("/projects/{projeto_id}/{ferramenta}", response_model=s.DocumentoDeCargas)
def ler(projeto_id: str, ferramenta: s.Ferramenta, banco: Banco, conta: UsuarioAtual) -> s.DocumentoDeCargas:
    return _vista(_projeto(banco, projeto_id, conta), ferramenta)


@router.post("/projects/{projeto_id}/{ferramenta}/preview", response_model=s.Resultado)
def previa_do_projeto(
    projeto_id: str, ferramenta: s.Ferramenta, pedido: s.Gravacao, banco: Banco, conta: UsuarioAtual,
) -> s.Resultado:
    projeto = _projeto(banco, projeto_id, conta)
    versao, base = _base(projeto)
    if pedido.usar_base and (base is None or versao != pedido.base_versao):
        raise FalhaDaApi(409, "dados_projeto_alterados", "A base técnica mudou. Reabra sua versão atual.")
    return _executar(motor.calcular, ferramenta, pedido.dados, pedido.opcao, base if pedido.usar_base else None).resultado


@router.put("/projects/{projeto_id}/{ferramenta}", response_model=s.DocumentoDeCargas)
def gravar(
    projeto_id: str, ferramenta: s.Ferramenta, pedido: s.Gravacao, banco: Banco, conta: UsuarioAtual,
) -> s.DocumentoDeCargas:
    projeto = _projeto(banco, projeto_id, conta)
    tipo = s.TIPOS[ferramenta]
    atual = dp.do_tipo(projeto, tipo)
    dp.conferir_versao(atual, pedido.versao)
    base_versao, base = _base(projeto)
    if pedido.usar_base and (base is None or base_versao != pedido.base_versao):
        raise FalhaDaApi(409, "dados_projeto_alterados", "A base técnica mudou. Reabra sua versão atual.")
    usar = base_versao if pedido.usar_base else None
    calculo = _executar(motor.calcular, ferramenta, pedido.dados, pedido.opcao, base if usar else None)
    conteudo = _preparar(calculo, usar)
    if tipo == "load_plan" and atual:
        antes = {a["codigo"]: a for a in atual.conteudo["entrada"]["plano"]["acoes"]}
        depois = {a["codigo"]: a for a in conteudo["entrada"]["plano"]["acoes"]}
        codigos = {codigo for codigo in antes.keys() & depois.keys()
                   if dp.mesma_acao(antes[codigo], depois[codigo])}
        conteudo["fontes"] = {c: f for c, f in atual.conteudo.get("fontes", {}).items() if c in codigos}
    dp.salvar(banco, projeto, tipo, atual, pedido.versao, conteudo, motivo="Cálculo de ações atualizado")
    banco.commit()
    vista = _vista(projeto, ferramenta)
    vista.resultado = calculo.resultado
    return vista


@router.post("/projects/{projeto_id}/{ferramenta}/plan", response_model=s.DocumentoDeCargas)
def enviar(
    projeto_id: str, ferramenta: s.Ferramenta, pedido: s.EnvioAoPlano, banco: Banco, conta: UsuarioAtual,
) -> s.DocumentoDeCargas:
    projeto = _projeto(banco, projeto_id, conta)
    fonte = dp.do_tipo(projeto, s.TIPOS[ferramenta])
    if fonte is None or fonte.versao != pedido.versao or dp.fonte_de_carga_desatualizada(fonte):
        raise FalhaDaApi(409, "dados_projeto_alterados", "Recalcule e salve as ações antes de enviar ao plano.")
    atual = dp.do_tipo(projeto, "load_plan")
    dp.conferir_versao(atual, pedido.versao_plano)
    anteriores = atual.conteudo if atual else {"entrada": {"eixos": eixos_do_plano(dp.mapa(projeto, incluir_modelo=True))}}
    dados, codigos = _executar(
        motor.enviar_ao_plano, ferramenta, fonte.conteudo["entrada"], anteriores.get("entrada", {}), pedido.forma,
    )
    versao, base = _base(projeto)
    calculo = _executar(motor.calcular, "plano_cargas", dados, "", base)
    conteudo = _preparar(calculo, versao or None)
    presentes = {a["codigo"] for a in calculo.dados["plano"]["acoes"]}
    fontes = {c: ref for c, ref in anteriores.get("fontes", {}).items() if c in presentes}
    fontes.update({codigo: {"documento": fonte.id, "versao": fonte.versao} for codigo in codigos})
    conteudo["fontes"] = fontes
    dp.salvar(banco, projeto, "load_plan", atual, pedido.versao_plano, conteudo, motivo=f"Ações de {fonte.nome}")
    banco.commit()
    return _vista(projeto, "plano_cargas")


@router.post("/files/{ferramenta}/{nome}", response_class=Response,
             responses={200: {"content": {"text/csv": {}, MIME_XLSX: {}}}})
def arquivo(ferramenta: s.Ferramenta, nome: str, pedido: s.Entrada) -> Response:
    calculo = _executar(motor.calcular, ferramenta, pedido.dados)
    if nome not in calculo.arquivos:
        raise FalhaDaApi(404, "arquivo_ausente", "Arquivo indisponível para este cálculo.")
    return Response(calculo.arquivos[nome], media_type=MIME_XLSX if nome.endswith(".xlsx") else "text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{nome}"'})
