"""Documentos versionados e importação por arquivo do modelo estrutural."""

import json
from pathlib import PurePath
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from fastapi.encoders import jsonable_encoder

from app.api.v1.projetos import _projeto
from app.calculo import modelo, modelo_importacao
from app.calculo.conjuntos import esqueleto
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.liberacao import exigir_modulo
from app.modules.modelo import sequencia
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import modelo as s
from app.schemas import portico as pt
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/modelo/projects/{projeto_id}", tags=["modelo estrutural"])
_MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _vista(projeto: t.Projeto) -> s.VistaModelo:
    doc = dp.do_tipo(projeto, s.TIPO_MODELO)
    resultados = {d.tipo: d for d in projeto.documentos if d.tipo in s.TIPOS_RESULTADO.values()}
    return s.VistaModelo(
        documento=ResumoDeDocumento.model_validate(doc) if doc else None,
        **_executar(modelo.resumo, dp.mapa(projeto, incluir_modelo=True)),
        arquivos=doc.conteudo.get("arquivos", {}) if doc else {},
        estados=modelo.estados(), fontes={d.tipo: d.versao for d in dp.fontes_do_modelo(projeto)},
        resultados={chave: ResumoDeDocumento.model_validate(d) for chave, d in resultados.items()},
        desatualizados=[chave for chave, d in resultados.items() if dp.fonte_de_modelo_desatualizada(d)],
    )


def _salvar(
    banco: Banco, projeto: t.Projeto, doc: t.Documento | None, versao: int, novos: dict[str, Any],
    arquivos: dict[str, str] | None = None,
) -> s.VistaModelo:
    conteudo = doc.conteudo if doc else {}
    dados = {**conteudo.get("modelo", {}), **novos}
    fontes = {**conteudo.get("arquivos", {}), **(arquivos or {})}
    novo = jsonable_encoder({"modelo": dados, "arquivos": fontes})
    if novo != conteudo:
        dp.salvar(banco, projeto, s.TIPO_MODELO, doc, versao, novo, motivo="Modelo estrutural atualizado")
        banco.commit()
    return _vista(projeto)


def _ler_arquivos(arquivos: list[UploadFile]) -> list[tuple[str, bytes]]:
    limite = 20 * 1024 * 1024
    dados = []
    if not arquivos or len(arquivos) > 40:
        raise FalhaDaApi(422, "arquivos_modelo_invalidos", "Escolha entre um e 40 arquivos.")
    for arquivo in arquivos:
        conteudo = arquivo.file.read(limite + 1)
        limite -= len(conteudo)
        if limite < 0:
            raise FalhaDaApi(413, "arquivo_grande", "O envio completo pode ter até 20 MB.")
        nome = PurePath((arquivo.filename or "modelo").replace("\\", "/")).name
        dados.append((nome, conteudo))
    return dados


def _objeto(texto: str) -> dict[str, Any]:
    try:
        dados = json.loads(texto)
        if not isinstance(dados, dict):
            raise ValueError
    except ValueError as erro:
        raise FalhaDaApi(422, "dados_de_projeto_invalidos", "Informe opções válidas para a remessa.") from erro
    return dados


@router.get("")
def ler(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.VistaModelo:
    return _vista(_projeto(banco, projeto_id, conta))


@router.get("/sequence")
def sequencia_da_estrutura(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.SequenciaDaEstrutura:
    return _executar(sequencia.montar, banco, _projeto(banco, projeto_id, conta))


@router.get("/frame-skeleton", dependencies=[Depends(exigir_modulo("estruturas"))])
def esqueleto_para_portico(
    projeto_id: str, banco: Banco, conta: UsuarioAtual,
    plano: pt.EixosDoEsqueleto | None = None, cota_mm: float | None = None, versao: int | None = None,
) -> pt.EsqueletoParaPortico:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.do_tipo(projeto, s.TIPO_MODELO)
    if doc is None:
        raise FalhaDaApi(422, "geometria_ausente", "Importe primeiro um esqueleto em Modelo estrutural.")
    if versao is not None:
        dp.conferir_versao(doc, versao)
    return _executar(esqueleto.extrair, dp.mapa(projeto, incluir_modelo=True), doc.id, doc.versao, plano, cota_mm)


@router.put("")
def alterar(projeto_id: str, pedido: s.Alteracao, banco: Banco, conta: UsuarioAtual) -> s.VistaModelo:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.do_tipo(projeto, s.TIPO_MODELO)
    dp.conferir_versao(doc, pedido.versao)
    novos = _executar(modelo.alterar, dp.mapa(projeto, incluir_modelo=True), pedido)
    if pedido.geometria_de:
        cargas = dp.do_tipo(projeto, pedido.geometria_de)
        entrada = cargas.conteudo.get("entrada", {}) if cargas else {}
        geometria = entrada.get("modelo") or entrada.get("geometria")
        if not geometria or not geometria.get("corpos"):
            raise FalhaDaApi(422, "geometria_ausente", "A fonte de cargas não tem uma geometria importada.")
        novos["geometria_do_modelo"] = geometria
    return _salvar(banco, projeto, doc, pedido.versao, novos)


@router.post("/import/{tipo}")
def importar(
    projeto_id: str, tipo: s.Arquivo, banco: Banco, conta: UsuarioAtual,
    arquivos: Annotated[list[UploadFile], File()], versao: Annotated[int, Form(ge=0)],
    caso: Annotated[str, Form(max_length=160)] = "", nome: Annotated[str, Form(max_length=160)] = "",
    revisao: Annotated[str, Form(max_length=80)] = "", unidade: Annotated[str, Form(max_length=10)] = "mm",
    prever: Annotated[bool, Form()] = False, opcoes_robot: Annotated[str, Form(max_length=10000)] = "{}",
) -> s.VistaModelo | s.ConferenciaRobot:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.do_tipo(projeto, s.TIPO_MODELO)
    dp.conferir_versao(doc, versao)
    dados = _ler_arquivos(arquivos)
    contexto = dp.mapa(projeto, incluir_modelo=True)
    avisos: list[str] = []
    if tipo == "robot":
        opcoes = _objeto(opcoes_robot)
        remessa = _executar(modelo_importacao.robot_ler, dados, opcoes.get("tabelas", {}))
        if prever:
            return _executar(modelo_importacao.conferencia_robot, remessa)
        novos = _executar(modelo_importacao.importar_robot, contexto, remessa, nome, revisao, opcoes.get("unidades", {}))
    elif tipo == "solidworks":
        novos, avisos = _executar(modelo_importacao.importar_solidworks, contexto, dados, caso)
    else:
        if len(dados) != 1:
            raise FalhaDaApi(422, "arquivos_modelo_invalidos", "Escolha um arquivo desta ferramenta.")
        nome_arquivo, bytes_arquivo = dados[0]
        novos, avisos = _executar(modelo_importacao.importar_tabela, contexto, tipo, nome_arquivo, bytes_arquivo, unidade)
    vista = _salvar(banco, projeto, doc, versao, novos, {tipo: ", ".join(n for n, _ in dados)})
    vista.avisos = avisos
    return vista


@router.post("/consult/{consulta}")
def consultar(
    projeto_id: str, consulta: s.Consulta, opcoes: s.Opcoes, banco: Banco, conta: UsuarioAtual,
) -> s.ConsultaModelo:
    projeto = _projeto(banco, projeto_id, conta)
    return _executar(modelo.consultar, dp.mapa(projeto, incluir_modelo=True), consulta, opcoes).resultado


@router.put("/consult/{consulta}")
def salvar_consulta(
    projeto_id: str, consulta: s.Consulta, pedido: s.SalvarConsulta, banco: Banco, conta: UsuarioAtual,
) -> s.VistaModelo:
    projeto = _projeto(banco, projeto_id, conta)
    fontes = dp.fontes_do_modelo(projeto)
    if pedido.fontes != {d.tipo: d.versao for d in fontes}:
        raise FalhaDaApi(409, "dados_projeto_alterados", "As fontes mudaram. Confira os resultados atualizados.")
    if any(dp.fonte_de_carga_desatualizada(d) for d in fontes if d.tipo == "load_plan"):
        raise FalhaDaApi(409, "dados_projeto_alterados", "Atualize as ações no plano de cargas antes de registrar.")
    tipo = s.TIPOS_RESULTADO.get(consulta)
    if tipo is None:
        raise FalhaDaApi(422, "tipo_sem_registro", "Esta consulta não emite registro técnico.")
    anterior = dp.do_tipo(projeto, tipo)
    dp.conferir_versao(anterior, pedido.versao)
    calculo = _executar(modelo.consultar, dp.mapa(projeto, incluir_modelo=True), consulta, pedido.opcoes)
    if calculo.registro is None:
        raise FalhaDaApi(422, "tipo_sem_registro", "O modelo ainda não contém os dados deste registro.")
    conteudo = jsonable_encoder({
        "registro": calculo.registro, "registros_extras": calculo.extras, "opcoes": pedido.opcoes.model_dump(),
        "fontes_modelo": [{"documento": d.id, "versao": d.versao, "tipo": d.tipo} for d in fontes],
    })
    dp.salvar(banco, projeto, tipo, anterior, pedido.versao, conteudo, motivo="Consulta do modelo")
    banco.commit()
    return _vista(projeto)


@router.post("/files/{consulta}/{nome}", response_class=Response,
             responses={200: {"content": {"text/csv": {}, _MIME_XLSX: {}, "application/octet-stream": {}}}})
def arquivo(
    projeto_id: str, consulta: s.Consulta, nome: str, opcoes: s.Opcoes, banco: Banco, conta: UsuarioAtual,
) -> Response:
    projeto = _projeto(banco, projeto_id, conta)
    calculo = _executar(modelo.consultar, dp.mapa(projeto, incluir_modelo=True), consulta, opcoes)
    exportar = calculo.arquivos.get(nome)
    if exportar is None:
        raise FalhaDaApi(404, "arquivo_ausente", "Arquivo indisponível para esta consulta.")
    mime = {".csv": "text/csv", ".xlsx": _MIME_XLSX}.get(PurePath(nome).suffix, "application/octet-stream")
    return Response(_executar(exportar), media_type=mime,
                    headers={"Content-Disposition": f'attachment; filename="{nome}"'})
