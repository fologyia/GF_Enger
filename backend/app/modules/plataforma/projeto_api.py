"""Carteira, cadastro, validação e revisões do projeto."""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto, listar_projetos
from app.calculo import nucleo
from app.calculo import projeto as motor
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import registros
from app.modules.liberacao import exigir_modulo
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma import projeto_schemas as s
from app.modules.plataforma import vinculos
from app.repositories.banco import Banco
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(tags=["gestão de projetos"], dependencies=[Depends(exigir_modulo("plataforma"))])


def _executar[**P, T](fn: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    try:
        return nucleo.executar(fn, *args, **kwargs)
    except ValueError as erro:
        raise FalhaDaApi(422, "dados_de_projeto_invalidos", str(erro)) from erro


def _original(banco: Session, projeto: t.Projeto) -> dict[str, Any]:
    dados = dp.mapa(projeto)
    docs = registros.listar(banco, projeto.id)
    atuais = registros.resumir(docs, projeto.documentos)
    dados["registros_tecnicos"] = [
        reg.conteudo for reg, resumo in zip(docs, atuais, strict=True) if resumo.situacao == "atual"
    ]
    grafo = vinculos.estados(projeto, docs)
    docs_pendentes = {id_ for id_, resultado in grafo["resultados"].items() if resultado["desatualizado"]}
    docs_pendentes.update(v.destino for v in grafo["vinculos"] if v.situacao in {"quebrado", "desatualizado", "ciclo"})
    dados["vinculos_pendentes"] = {d.id: d.nome for d in projeto.documentos if d.id in docs_pendentes}
    return dados


def _visao(banco: Session, projeto: t.Projeto) -> s.PainelDoProjeto:
    documento = dp.do_tipo(projeto, dp.CADASTRO)
    dados = _original(banco, projeto)
    cadastro = {chave: dados[chave] for chave in s.Cadastro.model_fields if chave in dados}
    cadastro.setdefault("criterios_projeto", motor.criterios_iniciais())
    return s.PainelDoProjeto(
        documento=ResumoDeDocumento.model_validate(documento) if documento else None,
        cadastro=s.Cadastro(**cadastro), **_executar(motor.painel, dados),
    )


def _gravar(
    banco: Session, projeto: t.Projeto, versao: int, dados: dict[str, Any], *, motivo: str = "", revisao: bool = False,
) -> s.PainelDoProjeto:
    doc = dp.do_tipo(projeto, dp.CADASTRO)
    if revisao:
        projeto.revisao = str(dp.mapa(projeto)["revisao"] + 1)
        base = dp.do_tipo(projeto, dp.BASE)
        # A revisão controlada inclui a base que estava vigente, além dos dados da carteira.
        dados = {
            **dados, "snapshot": {
                "base": base.conteudo if base else None, "nome": projeto.nome, "responsavel": projeto.responsavel,
                "descricao": projeto.descricao, "revisao": int(projeto.revisao),
            },
        }
    dp.salvar(banco, projeto, dp.CADASTRO, doc, versao, dados, motivo=motivo)
    banco.commit()
    return _visao(banco, projeto)


def _conteudo(projeto: t.Projeto) -> dict[str, Any]:
    doc = dp.do_tipo(projeto, dp.CADASTRO)
    return {chave: valor for chave, valor in (doc.conteudo.items() if doc else []) if chave != "snapshot"}


@router.get("/projects/portfolio", response_model=s.Carteira)
def carteira(banco: Banco, conta: UsuarioAtual, responsavel: str = "") -> s.Carteira:
    projetos = listar_projetos(banco, conta)
    docs = sorted((d for p in projetos for d in p.documentos), key=lambda d: d.atualizado_em, reverse=True)
    return s.Carteira(
        recentes=[ResumoDeDocumento.model_validate(d) for d in docs[:10]],
        **_executar(motor.visao_carteira, [_original(banco, p) for p in projetos], responsavel),
    )


@router.get("/platform/project-calculation-acceptance")
def aceite(conta: UsuarioAtual) -> dict[str, Any]:
    return _executar(motor.aceite)


@router.get("/projects/{projeto_id}/dashboard", response_model=s.PainelDoProjeto)
def painel(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.PainelDoProjeto:
    return _visao(banco, _projeto(banco, projeto_id, conta))


@router.put("/projects/{projeto_id}/project-data", response_model=s.PainelDoProjeto)
def cadastro(projeto_id: str, pedido: s.EdicaoCadastro, banco: Banco, conta: UsuarioAtual) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    dp.conferir_versao(dp.do_tipo(projeto, dp.CADASTRO), pedido.versao)
    for chave in ("nome", "descricao", "responsavel"):
        if (valor := getattr(pedido, chave)) is not None:
            setattr(projeto, chave, valor)
    dados = _executar(motor.cadastro, pedido.cadastro.model_dump())
    return _gravar(banco, projeto, pedido.versao, {**_conteudo(projeto), **dados}, motivo=pedido.motivo)


@router.put("/projects/{projeto_id}/planning", response_model=s.PainelDoProjeto)
def planejamento(
    projeto_id: str, pedido: s.EdicaoPlanejamento, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    dados = _conteudo(projeto)
    editado = _executar(motor.estado_original, "planejamento", dados, pedido.planejamento.model_dump())
    return _gravar(banco, projeto, pedido.versao, editado)


@router.post("/projects/{projeto_id}/tasks", response_model=s.PainelDoProjeto)
def criar_tarefa(projeto_id: str, pedido: s.EdicaoTarefa, banco: Banco, conta: UsuarioAtual) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    editado = _executar(motor.estado_original, "nova_tarefa", _conteudo(projeto), pedido.tarefa.model_dump())
    return _gravar(banco, projeto, pedido.versao, editado)


@router.put("/projects/{projeto_id}/tasks/{tarefa_id}", response_model=s.PainelDoProjeto)
def editar_tarefa(
    projeto_id: str, tarefa_id: str, pedido: s.EdicaoTarefa, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    dados = {"id": tarefa_id, **pedido.tarefa.model_dump()}
    editado = _executar(motor.estado_original, "editar_tarefa", _conteudo(projeto), dados)
    return _gravar(banco, projeto, pedido.versao, editado)


@router.delete("/projects/{projeto_id}/tasks/{tarefa_id}", response_model=s.PainelDoProjeto)
def apagar_tarefa(projeto_id: str, tarefa_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    editado = _executar(motor.estado_original, "apagar_tarefa", _conteudo(projeto), {"id": tarefa_id})
    return _gravar(banco, projeto, versao, editado)


def _editar_checklist(
    banco: Session, projeto: t.Projeto, versao: int, item: dict[str, Any] | None, id_: str | None,
) -> s.PainelDoProjeto:
    dados = _conteudo(projeto)
    itens = dados.get("checklist", [])
    agora = datetime.now(UTC).isoformat(timespec="seconds")
    if id_ is None:
        itens = [*itens, {"id": str(uuid4()), "criado_em": agora, **(item or {})}]
    else:
        if not any(i.get("id") == id_ for i in itens):
            raise FalhaDaApi(404, "item_checklist_ausente", "Item do checklist não encontrado.")
        itens = [
            {**i, **(item or {}), "atualizado_em": agora} if i.get("id") == id_ else i
            for i in itens if i.get("id") != id_ or item is not None
        ]
    return _gravar(banco, projeto, versao, {**dados, "checklist": itens})


def _campos_checklist(pedido: s.EdicaoChecklist) -> dict[str, Any]:
    dados = pedido.item.model_dump()
    _executar(motor.conferir_checklist, dados)
    return dados


@router.post("/projects/{projeto_id}/checklist", response_model=s.PainelDoProjeto)
def criar_item(
    projeto_id: str, pedido: s.EdicaoChecklist, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    return _editar_checklist(banco, _projeto(banco, projeto_id, conta), pedido.versao, _campos_checklist(pedido), None)


@router.put("/projects/{projeto_id}/checklist/{item_id}", response_model=s.PainelDoProjeto)
def editar_item(
    projeto_id: str, item_id: str, pedido: s.EdicaoChecklist, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    return _editar_checklist(banco, _projeto(banco, projeto_id, conta), pedido.versao, _campos_checklist(pedido), item_id)


@router.delete("/projects/{projeto_id}/checklist/{item_id}", response_model=s.PainelDoProjeto)
def apagar_item(projeto_id: str, item_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.PainelDoProjeto:
    return _editar_checklist(banco, _projeto(banco, projeto_id, conta), versao, None, item_id)


@router.post("/projects/{projeto_id}/checklist/templates", response_model=s.PainelDoProjeto)
def modelo_checklist(
    projeto_id: str, pedido: s.ModeloChecklist, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    novo = _executar(motor.estado_original, "modelo_checklist", _original(banco, projeto), {"modelo": pedido.modelo})
    return _gravar(banco, projeto, pedido.versao, {**_conteudo(projeto), "checklist": novo["checklist"]})


@router.post("/projects/{projeto_id}/checklist/findings", response_model=s.PainelDoProjeto)
def achado_checklist(
    projeto_id: str, pedido: s.AchadoParaChecklist, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    dados = _original(banco, projeto)
    dp.conferir_versao(dp.do_tipo(projeto, dp.CADASTRO), pedido.versao)
    if any(i.get("origem_validacao") == pedido.chave for i in dados.get("checklist", [])):
        return _visao(banco, projeto)
    item = _executar(motor.item_de_achado, dados, pedido.chave)
    return _editar_checklist(banco, projeto, pedido.versao, item, None)


@router.put("/projects/{projeto_id}/workflow", response_model=s.PainelDoProjeto)
def transicao(projeto_id: str, pedido: s.MudancaDeSituacao, banco: Banco, conta: UsuarioAtual) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    dp.conferir_versao(dp.do_tipo(projeto, dp.CADASTRO), pedido.versao)
    decisao = _executar(motor.estado_original, "transicao", _original(banco, projeto), {"destino": pedido.destino})
    if not decisao["permitida"]:
        raise FalhaDaApi(409, "mudanca_de_situacao_impedida", " ".join(decisao["impedimentos"]))
    return _gravar(
        banco, projeto, pedido.versao, {**_conteudo(projeto), "status": pedido.destino},
        motivo=pedido.motivo.strip() or decisao["motivo"], revisao=decisao["cria_revisao"],
    )


def _revisao(projeto: t.Projeto, numero: int) -> t.RevisaoDeDocumento:
    doc = dp.do_tipo(projeto, dp.CADASTRO)
    revisao = next((r for r in doc.revisoes if r.numero == numero), None) if doc else None
    if revisao is None:
        raise FalhaDaApi(404, "revisao_ausente", "Revisão não encontrada.")
    return revisao


@router.post("/projects/{projeto_id}/project-revisions", response_model=s.PainelDoProjeto)
def registrar_revisao(
    projeto_id: str, pedido: s.RevisaoDoProjeto, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar(banco, projeto, pedido.versao, _conteudo(projeto), motivo=pedido.motivo, revisao=True)


@router.get("/projects/{projeto_id}/project-revisions/{numero}/compare")
def comparar_revisao(projeto_id: str, numero: int, banco: Banco, conta: UsuarioAtual) -> dict[str, Any]:
    projeto = _projeto(banco, projeto_id, conta)
    anterior = _revisao(projeto, numero).conteudo
    snapshot = anterior.get("snapshot", {})
    comparacao = {
        **anterior, **snapshot, "base_tecnica": (snapshot.get("base") or {}).get("base"),
    }
    return _executar(motor.comparar, comparacao, dp.mapa(projeto))


@router.post("/projects/{projeto_id}/project-revisions/restore", response_model=s.PainelDoProjeto)
def restaurar_revisao(
    projeto_id: str, pedido: s.RestauracaoDoProjeto, banco: Banco, conta: UsuarioAtual,
) -> s.PainelDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    dp.conferir_versao(dp.do_tipo(projeto, dp.CADASTRO), pedido.versao)
    revisao = _revisao(projeto, pedido.numero)
    if not (snapshot := revisao.conteudo.get("snapshot")):
        raise FalhaDaApi(422, "revisao_sem_foto", "Esta entrada do histórico não é uma revisão controlada.")
    base = dp.do_tipo(projeto, dp.BASE)
    if snapshot["base"]:
        dp.salvar(banco, projeto, dp.BASE, base, base.versao if base else 0,
                  snapshot["base"], motivo=pedido.motivo)
    elif base:
        # Guarda o histórico do documento de base ao restaurar uma revisão anterior ao seu preenchimento.
        dp.salvar(banco, projeto, dp.BASE, base, base.versao, {"base": None}, motivo=pedido.motivo)
    for chave in ("nome", "descricao", "responsavel"):
        setattr(projeto, chave, snapshot[chave])
    dados = {chave: valor for chave, valor in revisao.conteudo.items() if chave != "snapshot"}
    return _gravar(banco, projeto, pedido.versao, dados, motivo=pedido.motivo, revisao=True)
