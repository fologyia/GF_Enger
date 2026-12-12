"""Ferramentas de consulta e dados versionados da biblioteca."""

import json
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, cast
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo import bibliotecas as motor
from app.calculo import normas, nucleo, roteiro_assistido
from app.calculo import projeto as motor_projeto
from app.dependencias_de_conta import Administrador, Configuracao, UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.liberacao import exigir_modulo
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma import normas_arquivos, projeto_api
from app.repositories.banco import Banco
from app.schemas import bibliotecas as s
from app.schemas.cenas import CenaParaVisualizar
from app.schemas.projetos import Projeto, ResumoDeDocumento

router = APIRouter(tags=["bibliotecas"], dependencies=[Depends(exigir_modulo("plataforma"))])


def _executar[**P, T](fn: Callable[P, T], *args: P.args, **kw: P.kwargs) -> T:
    try:
        return nucleo.executar(fn, *args, **kw)
    except (ValueError, OverflowError) as erro:
        raise FalhaDaApi(422, "biblioteca_dados_invalidos", str(erro)) from erro


@router.get("/platform/library/catalogs/{tipo}", response_model=s.CatalogoPublico)
def catalogo(tipo: s.TipoCatalogo) -> s.CatalogoPublico:
    return _executar(motor.catalogo, tipo)


@router.get("/platform/library/catalogs/{tipo}/csv", response_class=Response,
            responses={200: {"content": {"text/csv": {}}}})
def baixar_catalogo(tipo: s.TipoCatalogo) -> Response:
    return Response(
        _executar(motor.arquivo_catalogo, tipo), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="catalogo-{tipo}.csv"'},
    )


@router.get("/platform/library/profile-drawing", response_class=Response,
            responses={200: {"content": {"image/png": {}}}})
def desenho_do_perfil(nome: str) -> Response:
    return Response(_executar(motor.desenho_de_perfil, nome), media_type="image/png")


@router.put("/platform/library/catalogs/{tipo}", response_model=s.ResultadoCatalogo)
def gravar_item(tipo: s.TipoCatalogo, pedido: s.EdicaoCatalogo, admin: Administrador) -> s.ResultadoCatalogo:
    return _executar(motor.gravar_item, tipo, pedido.dados)


@router.post("/platform/library/catalogs/{tipo}/batch", response_model=s.ResultadoCatalogo)
def importar_lote(tipo: s.TipoCatalogo, pedido: s.LoteCatalogo, admin: Administrador) -> s.ResultadoCatalogo:
    return _executar(motor.gravar_lote, tipo, pedido.tabela, pedido.origem)


@router.delete("/platform/library/catalogs/{tipo}", status_code=204)
def remover_item(tipo: s.TipoCatalogo, nome: str, admin: Administrador) -> Response:
    _executar(motor.remover_item, tipo, nome)
    return Response(status_code=204)


@router.get("/platform/library/units", response_model=list[s.CategoriaDeUnidade])
def unidades() -> list[s.CategoriaDeUnidade]:
    return motor.categorias_de_unidade()


@router.post("/platform/library/units/convert", response_model=s.ConversaoDeUnidade)
def converter(pedido: s.PedidoDeConversao) -> s.ConversaoDeUnidade:
    return _executar(motor.conversao, pedido)


def _componentes(projeto: t.Projeto) -> list[s.ComponenteDeMaterial]:
    return [
        s.ComponenteDeMaterial(id=comp["id"], nome=str(comp.get("tag") or comp.get("descricao") or comp["id"]))
        for comp in dp.mapa(projeto).get("componentes", []) if isinstance(comp.get("id"), str) and comp["id"]
    ]


def _vista_material(projeto: t.Projeto) -> s.MateriaisDoProjeto:
    doc = dp.do_tipo(projeto, dp.MATERIAIS)
    return s.MateriaisDoProjeto(
        documento=ResumoDeDocumento.model_validate(doc) if doc else None,
        materiais=[s.MaterialDoProjeto.model_validate(item) for item in (doc.conteudo.get("materiais") or [])] if doc else [],
        referencia=motor.referencia_de_materiais(), campos=motor.CAMPOS_RASTREABILIDADE,
        tipos_origem=motor.opcoes_de_material(), componentes=_componentes(projeto),
    )


def _salvar_material(
    banco: Session, projeto: t.Projeto, versao: int, id_: str | None, dados: s.DadosDeMaterial | None,
) -> s.MateriaisDoProjeto:
    doc = dp.do_tipo(projeto, dp.MATERIAIS)
    dp.conferir_versao(doc, versao)
    materiais = list(doc.conteudo.get("materiais", [])) if doc else []
    anterior = next((i for i, item in enumerate(materiais) if item["id"] == id_), None)
    if id_ is not None and anterior is None:
        raise FalhaDaApi(404, "material_projeto_ausente", "Material do projeto não encontrado.")
    if dados is not None:
        validos = {c.id for c in _componentes(projeto)}
        if set(dados.vinculacoes).difference(validos):
            raise FalhaDaApi(422, "material_componente_invalido", "Selecione componentes do próprio projeto.")
        item = _executar(motor.material_rastreavel, dados, id_).model_dump(mode="json")
        if anterior is None:
            materiais.append(item)
        else:
            materiais[anterior] = item
    elif anterior is not None:
        materiais.pop(anterior)
    dp.salvar(banco, projeto, dp.MATERIAIS, doc, versao, {"materiais": materiais},
              motivo="Atualização dos materiais do projeto")
    banco.commit()
    return _vista_material(projeto)


@router.get("/projects/{projeto_id}/project-materials", response_model=s.MateriaisDoProjeto)
def materiais_do_projeto(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.MateriaisDoProjeto:
    return _vista_material(_projeto(banco, projeto_id, conta))


@router.post("/projects/{projeto_id}/project-materials", response_model=s.MateriaisDoProjeto)
def cadastrar_material(
    projeto_id: str, pedido: s.EdicaoMaterial, banco: Banco, conta: UsuarioAtual,
) -> s.MateriaisDoProjeto:
    return _salvar_material(banco, _projeto(banco, projeto_id, conta), pedido.versao, None, pedido.material)


@router.put("/projects/{projeto_id}/project-materials/{material_id}", response_model=s.MateriaisDoProjeto)
def alterar_material(
    projeto_id: str, material_id: str, pedido: s.EdicaoMaterial, banco: Banco, conta: UsuarioAtual,
) -> s.MateriaisDoProjeto:
    return _salvar_material(banco, _projeto(banco, projeto_id, conta), pedido.versao, material_id, pedido.material)


@router.delete("/projects/{projeto_id}/project-materials/{material_id}", response_model=s.MateriaisDoProjeto)
def apagar_material(
    projeto_id: str, material_id: str, versao: int, banco: Banco, conta: UsuarioAtual,
) -> s.MateriaisDoProjeto:
    return _salvar_material(banco, _projeto(banco, projeto_id, conta), versao, material_id, None)


@router.get("/platform/library/assistant", response_model=s.OpcoesDoAssistente)
def opcoes_do_assistente() -> s.OpcoesDoAssistente:
    return roteiro_assistido.opcoes()


@router.post("/platform/library/assistant/evaluate", response_model=s.RoteiroDoAssistente)
def avaliar_roteiro(pedido: s.PedidoDeRoteiro) -> s.RoteiroDoAssistente:
    return _executar(roteiro_assistido.avaliar, pedido)


@router.post("/platform/library/assistant/projects", response_model=s.ProjetoAssistido, status_code=201)
def criar_projeto_assistido(
    pedido: s.NovoProjetoAssistido, banco: Banco, conta: UsuarioAtual,
) -> s.ProjetoAssistido:
    roteiro = avaliar_roteiro(pedido)
    projeto = t.Projeto(dono_id=conta.id, nome=pedido.nome, descricao=pedido.descricao)
    banco.add(projeto)
    banco.flush()
    itens = [{
        "id": uuid4().hex, "item": item, "categoria": "Roteiro inicial",
        "status": "Concluído" if item in pedido.conferidos else "Aberto", "critico": item in ("Casos de carga", "Norma aplicável"),
    } for item in roteiro_assistido.CHECKLIST]
    componentes = [{"id": uuid4().hex, "tag": pedido.componente, "descricao": pedido.descricao or pedido.componente}] if pedido.componente else []
    entradas = ", ".join(f"{chave}: {valor}" for chave, valor in roteiro.resumo.items())
    dp.salvar(banco, projeto, dp.CADASTRO, None, 0, {
        "objetivo": pedido.objetivo, "processo": pedido.dados_disponiveis, "regime_operacao": pedido.regime,
        "tag_equipamento": pedido.componente or "", "componentes": componentes, "checklist": itens,
        "base_projeto": {"base_carregamentos": entradas},
        "roteiro_assistido": roteiro.model_dump(mode="json"),
    }, motivo="Criação pelo assistente de projeto")
    banco.commit()
    return s.ProjetoAssistido(projeto=Projeto.model_validate(projeto), roteiro=roteiro)


@router.get("/projects/{projeto_id}/assistant-plan", response_model=s.RoteiroDoAssistente | None)
def plano_assistido(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.RoteiroDoAssistente | None:
    dados = dp.mapa(_projeto(banco, projeto_id, conta)).get("roteiro_assistido")
    return s.RoteiroDoAssistente.model_validate(dados) if dados else None


@lru_cache(maxsize=1)
def _guia() -> dict[str, Any]:
    arquivo = Path(motor.__file__).with_name("dados") / "guia_original.json"
    return cast(dict[str, Any], json.loads(arquivo.read_text(encoding="utf-8")))


@router.get("/platform/library/guide")
def guia() -> dict[str, Any]:
    return _guia()


@router.get("/platform/library/guide/scene", response_model=CenaParaVisualizar)
def cena_do_guia() -> CenaParaVisualizar:
    # Exemplo do capítulo Base técnica, com as mesmas primitivas que o Word da frente B.
    base = motor_projeto.visao_base(None)["padroes"]["anglo"]
    cena = _executar(motor_projeto.visao_base, base)["cena"]
    return CenaParaVisualizar.model_validate(cena)


@router.get("/platform/library/standards", response_model=s.BibliotecaNormativa)
def biblioteca_normativa(config: Configuracao, conta: UsuarioAtual) -> s.BibliotecaNormativa:
    return normas_arquivos.visao(config.data_dir, conta.id)


@router.post("/platform/library/standards/pdfs", response_model=s.ArquivoDeNorma, status_code=201)
def incluir_pdf(config: Configuracao, conta: UsuarioAtual, arquivo: Annotated[UploadFile, File()]) -> s.ArquivoDeNorma:
    return normas_arquivos.receber(
        config.data_dir, conta.id, nome=arquivo.filename or "", dados=arquivo.file.read(config.max_upload + 1),
        limite=config.max_upload,
    )


@router.get("/platform/library/standards/pdfs/{arquivo_id}", response_class=FileResponse,
            responses={200: {"content": {"application/pdf": {}}}})
def abrir_pdf(arquivo_id: str, config: Configuracao, conta: UsuarioAtual) -> FileResponse:
    caminho, arquivo = normas_arquivos.obter(config.data_dir, conta.id, arquivo_id)
    return FileResponse(caminho, media_type="application/pdf", filename=arquivo.nome, content_disposition_type="inline")


@router.delete("/platform/library/standards/pdfs/{arquivo_id}", status_code=204)
def excluir_pdf(arquivo_id: str, config: Configuracao, conta: UsuarioAtual) -> Response:
    normas_arquivos.remover(config.data_dir, conta.id, arquivo_id)
    return Response(status_code=204)


@router.post("/platform/library/standards/search", response_model=list[s.ResultadoDeBusca])
def buscar_normas(pedido: s.BuscaEmNormas, config: Configuracao, conta: UsuarioAtual) -> list[s.ResultadoDeBusca]:
    return normas_arquivos.pesquisar(config.data_dir, conta.id, pedido)


@router.post("/projects/{projeto_id}/normative-references", response_model=ResumoDeDocumento)
def vincular_norma(
    projeto_id: str, pedido: s.VinculoNormativo, banco: Banco, conta: UsuarioAtual,
) -> ResumoDeDocumento:
    projeto = _projeto(banco, projeto_id, conta)
    ficha = next((r for r in normas.referencias() if r.id == pedido.norma_id), None)
    if ficha is None:
        raise FalhaDaApi(404, "referencia_normativa_ausente", "Referência normativa não encontrada.")
    doc = dp.do_tipo(projeto, dp.CADASTRO)
    dados = projeto_api._conteudo(projeto)
    matriz = list(dados.get("normas", []))
    if doc and any(str(item.get("codigo", "")).strip().casefold() == ficha.codigo.casefold() for item in matriz):
        return ResumoDeDocumento.model_validate(doc)
    matriz.append({
        "id": uuid4().hex, "codigo": ficha.codigo, "edicao": "", "escopo": ficha.aplicacao,
        "obrigatoria": False, "conferida": False, "fonte": ficha.fonte_url,
    })
    salvo = dp.salvar(
        banco, projeto, dp.CADASTRO, doc, pedido.versao, {**dados, "normas": matriz},
        motivo=f"Referência {ficha.codigo} incluída na matriz normativa",
    )
    banco.commit()
    return ResumoDeDocumento.model_validate(salvo)
