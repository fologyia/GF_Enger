"""Ciclo dos registros de documentos e composição do projeto."""

from collections.abc import Sequence
from datetime import UTC
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.calculo import memoriais, nucleo, registros_estruturais, secoes
from app.calculo import projeto as motor_projeto
from app.calculo.fluidos import rede_de_tubos, tanques_e_linhas
from app.calculo.formulas import montador
from app.calculo.metalica import flambagem_colunas, padrao, viga_de_piso
from app.calculo.termica import calor_no_tempo, circuito_fechado
from app.models import tabelas as t
from app.modules import memorial, vigas
from app.modules.conjuntos import memorial as conjuntos
from app.modules.plataforma import documentos_projeto as dp
from app.schemas import cargas, fluidos, metalica, termica
from app.schemas.analises import NOMES as TIPOS_ANALISES
from app.schemas.juntas import NOMES as TIPOS_JUNTAS
from app.schemas.maquinas import NOMES as TIPOS_MAQUINAS
from app.schemas.modelo import TIPOS_RESULTADO
from app.schemas.registros import ResumoDeRegistro
from app.schemas.resultados_fea import NOMES as TIPOS_FEA
from app.schemas.verificacoes_metalicas import NOMES as TIPOS_VERIFICACAO_METALICA


class RegistroInaplicavel(ValueError):
    """A versão pedida não pode ser registrada ou emitida como atual."""


def _avaliar(doc: t.Documento) -> list[tuple[str, dict[str, Any]]]:
    conteudo = doc.conteudo or {}
    if doc.tipo in (cargas.NOMES.keys() | set(TIPOS_RESULTADO.values()) | TIPOS_VERIFICACAO_METALICA.keys() | TIPOS_MAQUINAS.keys() | TIPOS_JUNTAS.keys() | TIPOS_ANALISES.keys() | TIPOS_FEA.keys()) \
            and (registro := conteudo.get("registro")):
        # As consultas do modelo podem gravar mais de um registro (o quadro das fundações, os
        # deslocamentos em serviço): cada um entra com a sua chave.
        extras = conteudo.get("registros_extras") or {}
        return [(doc.tipo, registro), *((f"{doc.tipo}:{chave}", r) for chave, r in extras.items())]
    if doc.tipo == metalica.VIGA_DE_PISO and (entrada := conteudo.get("entrada")):
        return [("viga_de_piso", viga_de_piso.registrar(entrada))]
    if doc.tipo == termica.CALOR and (entrada := conteudo.get("entrada")):
        return [("calor_no_tempo", calor_no_tempo.registrar(entrada))]
    if doc.tipo == termica.CIRCUITO and (entrada := conteudo.get("entrada")):
        return [("circuito_fechado", circuito_fechado.registrar(entrada))]
    if doc.tipo == fluidos.TANQUES and (entrada := conteudo.get("entrada")):
        return [("tanques_e_linhas", tanques_e_linhas.registrar(entrada))]
    if doc.tipo == fluidos.REDE and (entrada := conteudo.get("entrada")):
        return rede_de_tubos.registrar(entrada)
    if (ferramenta := padrao.ferramentas().get(doc.tipo)) and (entrada := conteudo.get("entrada")):
        return [(ferramenta.ferramenta, padrao.registrar(ferramenta, entrada))]
    if doc.tipo == metalica.COLUNA and (entrada := conteudo.get("entrada")):
        materiais = dp.do_tipo(doc.projeto, dp.MATERIAIS)
        return [("flambagem_colunas", flambagem_colunas.registrar(
            entrada, (materiais.conteudo or {}).get("materiais", []) if materiais else [],
        ))]
    if doc.tipo == dp.EXTERNO and conteudo.get("capitulo", {}).get("preenchimento") == "Informado":
        return [("externo", motor_projeto.registro_externo(conteudo["tecnico"]))]
    if doc.tipo == dp.VERIFICACAO and (resultado := conteudo.get("resultado")):
        return [("deslocamento", motor_projeto.registro_deslocamento(
            nome=doc.nome, entradas=conteudo["entradas_executadas"], resultados=resultado,
        ))]
    if doc.tipo == "formula" and (estado := conteudo.get("estado")):
        return [("montagem", montador.registrar(
            conteudo.get("parte") or "solidos", estado, doc.nome,
            (conteudo.get("folha") or {}).get("identificacao"),
        ))]
    if doc.tipo == "section" and (esboco := conteudo.get("esboco")):
        return [("secao", secoes.registrar(esboco, doc.nome))]
    if doc.tipo in {"assembly", "beam"}:
        portico, conjunto = conjuntos.de_conteudo(conteudo)
        registros = []
        if portico and portico.pecas:
            registros = registros_estruturais.registrar_portico(portico, doc.nome, conjuntos.fontes(doc.projeto.documentos))
        elif doc.tipo == "beam" and (modelo := vigas.de_conteudo(conteudo)):
            registros.append(("viga", registros_estruturais.registrar_viga(modelo, doc.nome)))
        if conjunto and conjunto.instancias:
            registros.extend(registros_estruturais.registrar_conjunto(conjunto, doc.nome))
        return registros
    return []


def _da_versao(banco: Session, documento_id: str, versao: int) -> list[t.Registro]:
    return list(banco.scalars(
        select(t.Registro).where(t.Registro.documento_id == documento_id, t.Registro.versao_documento == versao)
        .order_by(t.Registro.criado_em, t.Registro.id)
    ))


def salvar(banco: Session, doc: t.Documento, versao: int, modulo: str) -> list[t.Registro]:
    if doc.versao != versao:
        raise RegistroInaplicavel("A versão do documento mudou. Reabra ou salve a versão atual para registrar.")
    if doc.tipo in cargas.NOMES and dp.fonte_de_carga_desatualizada(doc):
        raise RegistroInaplicavel("Atualize as fontes das cargas antes de registrar o cálculo.")
    if doc.tipo in TIPOS_RESULTADO.values() and dp.fonte_de_modelo_desatualizada(doc):
        raise RegistroInaplicavel("As fontes do modelo mudaram. Salve novamente a consulta para registrar.")
    if doc.tipo in TIPOS_VERIFICACAO_METALICA and dp.fonte_de_verificacao_metalica_desatualizada(doc):
        raise RegistroInaplicavel("As fontes do modelo mudaram. Atualize a verificação para registrar.")
    if problemas := memorial.pendencias(doc.projeto.documentos, documento_id=doc.id):
        raise RegistroInaplicavel(" ".join(problemas))
    if existentes := _da_versao(banco, doc.id, versao):
        return existentes
    avaliados = nucleo.executar(_avaliar, doc)
    if not avaliados:
        raise RegistroInaplicavel("O documento ainda não tem um cálculo gravado para registrar.")
    banco.refresh(doc)
    if doc.versao != versao:
        raise RegistroInaplicavel("O documento mudou durante a conta. Confira a versão atual antes de registrar.")
    novos = []
    for chave, avaliado in avaliados:
        conteudo = memoriais.fechar_registro(avaliado, versao, doc.nome, memoriais.componente_do_registro(str(avaliado.get("capacidade_id", "")), doc.id, chave))
        novos.append(t.Registro(
            id=conteudo["id"], projeto_id=doc.projeto_id, documento_id=doc.id, versao_documento=versao,
            modulo=modulo, capacidade=conteudo["capacidade_id"], componente=chave, conteudo=conteudo,
        ))
    # Uma cópia por versão do documento, compartilhada pelas peças da mesma estrutura.
    novos[0].conteudo["documento_registrado"] = doc.conteudo
    banco.add_all(novos)
    try:
        banco.commit()
    except IntegrityError:
        banco.rollback()
        if existentes := _da_versao(banco, doc.id, versao):
            return existentes
        raise
    return novos


def listar(banco: Session, projeto_id: str) -> list[t.Registro]:
    return list(banco.scalars(
        select(t.Registro).where(t.Registro.projeto_id == projeto_id)
        .order_by(t.Registro.criado_em, t.Registro.id)
    ))


def conteudo_do_trecho(banco: Session, registro: t.Registro) -> dict[str, Any]:
    """O registro com as figuras que ele usa: na mesma estrutura, cada uma fica gravada num registro só."""
    conteudo = registro.conteudo
    if registro.capacidade != "estruturas.portico" or conteudo.get("figura_studio"):
        return conteudo
    da_estrutura = [o.conteudo for o in _da_versao(banco, registro.documento_id, registro.versao_documento)
                    if o.projeto_id == registro.projeto_id]
    if usadas := conteudo.get("figuras_usadas"):
        gravadas = {f["chave"]: f for outro in da_estrutura for f in outro.get("figuras_studio") or []}
        return {**conteudo, "figuras_studio": [gravadas[chave] for chave in usadas if chave in gravadas]}
    # Registros antigos: só o esquema da estrutura, no primeiro deles.
    figura = next((o["figura_studio"] for o in da_estrutura if o.get("figura_studio")), None)
    return {**conteudo, "figura_studio": figura} if figura else conteudo


def resumir(registros: Sequence[t.Registro], documentos: Sequence[t.Documento]) -> list[ResumoDeRegistro]:
    fontes = {doc.id: doc for doc in documentos}
    pendencias: dict[str, str | None] = {}
    saida = []
    for registro in registros:
        fonte = fontes.get(registro.documento_id)
        motivo: str | None
        codigo: Literal["documento_removido", "versao_atual", "vinculos_pendentes"] | None
        if fonte is None:
            motivo = "O documento de origem foi removido."
            codigo = "documento_removido"
        elif fonte.versao != registro.versao_documento:
            motivo = f"O documento de origem está na versão {fonte.versao}."
            codigo = "versao_atual"
        elif fonte.tipo in cargas.NOMES and dp.fonte_de_carga_desatualizada(fonte):
            motivo = "A base técnica ou uma ação de origem mudou. Recalcule as cargas."
            codigo = "vinculos_pendentes"
        elif ((fonte.tipo in TIPOS_RESULTADO.values() and dp.fonte_de_modelo_desatualizada(fonte))
              or (fonte.tipo in TIPOS_VERIFICACAO_METALICA and dp.fonte_de_verificacao_metalica_desatualizada(fonte))):
            motivo = "A revisão do modelo ou de uma fonte de cargas mudou."
            codigo = "vinculos_pendentes"
        else:
            if fonte.id not in pendencias:
                pendencias[fonte.id] = " ".join(memorial.pendencias(documentos, documento_id=fonte.id)) or None
            motivo = pendencias[fonte.id]
            codigo = "vinculos_pendentes" if motivo else None
        saida.append(ResumoDeRegistro(
            id=registro.id, documento_id=registro.documento_id, versao_documento=registro.versao_documento,
            modulo=registro.modulo, capacidade=registro.capacidade, componente=registro.componente,
            titulo=registro.conteudo["titulo"], status=registro.conteudo["status"],
            situacao="superado" if motivo else "atual", motivo=motivo,
            motivo_codigo=codigo, versao_atual=fonte.versao if fonte else None,
            criado_em=registro.criado_em.replace(tzinfo=UTC) if registro.criado_em.tzinfo is None else registro.criado_em,
        ))
    return saida


#: Os itens que o Studio cria no escopo não têm desenho nem criticidade próprios: não são campos a preencher.
_SEM_DADO_DE_CADASTRO = {"material": "—", "desenho": "—", "criticidade": "—"}


def _componentes(vigentes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Os itens do escopo dos cálculos, na ordem do trabalho: as ações, a estrutura do modelo e os demais."""
    saida: list[dict[str, Any]] = []
    acoes = [r for r in vigentes if (r.get("componentes_ids") or [None])[0] == memoriais.ACOES_NA_ESTRUTURA]
    if acoes:
        saida.append({**_SEM_DADO_DE_CADASTRO, "id": memoriais.ACOES_NA_ESTRUTURA, "tag": "Ações",
                      "descricao": "Cargas, vento e plano de cargas",
                      "servico": "O que carrega a estrutura no modelo e nas verificações"})
    do_modelo = [r for r in vigentes if (r.get("componentes_ids") or [None])[0] == memoriais.ESTRUTURA_DO_MODELO]
    if do_modelo:
        entradas = next((r.get("entradas") or {} for r in do_modelo
                         if (r.get("entradas") or {}).get("modelo_robot")
                         or (r.get("entradas") or {}).get("origem_solidworks")), {})
        if entradas.get("modelo_robot"):
            descricao = (f"Estrutura do modelo do Autodesk Robot: {entradas['modelo_robot']}, "
                         f"revisão {entradas.get('revisao_modelo_robot') or '—'}")
        elif entradas.get("origem_solidworks"):
            descricao = f"Estrutura do modelo do SolidWorks: {str(entradas['origem_solidworks']).split(' · ')[0]}"
        else:
            descricao = "Estrutura do modelo estrutural"
        saida.append({**_SEM_DADO_DE_CADASTRO, "id": memoriais.ESTRUTURA_DO_MODELO, "tag": "Modelo", "descricao": descricao,
                      "servico": "Estrutura analisada no modelo estrutural (barras e apoios)"})
    demais = [r for r in vigentes if r not in do_modelo and r not in acoes]
    return saida + [{**_SEM_DADO_DE_CADASTRO, "id": r["componentes_ids"][0], "tag": str(r.get("modulo") or "Cálculo"),
                     "descricao": r["titulo"], "servico": "Verificação registrada no projeto"}
                    for r in sorted(demais, key=memoriais.ordem_da_acao)]


def compor(projeto: t.Projeto, registros: Sequence[t.Registro]) -> dict[str, Any]:
    vigentes = []
    ultimos: dict[tuple[str, str, str], ResumoDeRegistro] = {}
    for item, resumo in zip(registros, resumir(registros, projeto.documentos), strict=True):
        ultimos[item.documento_id, item.capacidade, item.componente] = resumo
        if resumo.situacao == "atual":
            # O Studio confere a atualidade das fontes antes de compor (o superado sai do memorial);
            # o quadro de rastreio do memorial mostra esse estado, fora da assinatura do cálculo.
            vigentes.append({"estado_dependencias": {"status": "Atual", "motivos": []}, **item.conteudo})
    if not vigentes:
        raise RegistroInaplicavel("Registre ao menos um cálculo atual para emitir o memorial geral.")
    return {
        **dp.mapa(projeto, incluir_modelo=True), "revisao": projeto.revisao,
        "componentes": dp.mapa(projeto).get("componentes", []) + _componentes(vigentes),
        "registros_tecnicos": vigentes,
        "avisos_de_registros": [
            f"{r.titulo} (versão {r.versao_documento}). Registro e figuras omitidos. {r.motivo}"
            for r in ultimos.values() if r.motivo
        ],
    }


#: O que o memorial escreve do cadastro e sai "[a preencher]" quando falta: a chave é a do campo na carteira.
_DO_CADASTRO = ("codigo", "cliente", "unidade_industrial", "area", "tag_equipamento", "objetivo", "descricao",
                "processo", "regime_operacao", "responsavel", "verificador", "aprovador")
_DA_BASE = ("referencias_desenho", "base_carregamentos", "condicoes_operacao", "criterio_aceitacao",
            "vida_requerida", "limitacoes")


def campos_a_preencher(projeto: t.Projeto) -> list[str]:
    dados = dp.mapa(projeto)
    base = dados.get("base_projeto") if isinstance(dados.get("base_projeto"), dict) else {}
    return [c for fonte, campos in ((dados, _DO_CADASTRO), (base or {}, _DA_BASE)) for c in campos
            if not str(fonte.get(c) or "").strip()]


def _chave(registro: t.Registro) -> tuple[str, str]:
    """O mesmo cálculo em qualquer versão: o documento e a parte dele."""
    return registro.documento_id, registro.componente


def fora_do_memorial(registros: Sequence[t.Registro], atuais: Sequence[str], escolhidos: Sequence[str] | None) -> list[str]:
    """Os cálculos que a escolha gravada deixa de fora, um id de cada (para reconhecer as versões seguintes)."""
    return [] if escolhidos is None else [r.id for r in registros if r.id in set(atuais) - set(escolhidos)]


def escolha_do_memorial(registros: Sequence[t.Registro], atuais: Sequence[str], configuracao: dict[str, Any]) -> list[str] | None:
    """Os cálculos atuais que entram (None = todos). Registrar de novo cria outro id: vale o que se decidiu para
    aquele cálculo, e o que ainda não existia quando a escolha foi gravada entra."""
    por_id = {r.id: r for r in registros}
    fora, dentro = configuracao.get("registros_fora"), configuracao.get("registros")
    if isinstance(fora, list):
        excluidos = {_chave(por_id[i]) for i in fora if i in por_id}
    elif isinstance(dentro, list):  # escolha gravada antes de guardar o que ficou de fora
        incluidos = {_chave(por_id[i]) for i in dentro if i in por_id}
        excluidos = {_chave(por_id[i]) for i in atuais} - incluidos
    else:
        excluidos = set()
    escolha = [i for i in atuais if _chave(por_id[i]) not in excluidos]
    return None if len(escolha) == len(atuais) else escolha


def configuracao_do_memorial(projeto: t.Projeto) -> dict[str, Any]:
    cadastro = dp.do_tipo(projeto, dp.CADASTRO)
    return dict((cadastro.conteudo if cadastro else {}).get("configuracao_memorial") or {})


def gravar_configuracao_do_memorial(banco: Session, projeto: t.Projeto, configuracao: dict[str, Any]) -> None:
    """As escolhas da emissão no cadastro do projeto (o rascunho da Central de relatórios do original)."""
    doc = dp.do_tipo(projeto, dp.CADASTRO)
    atual = dict(doc.conteudo) if doc else {}
    nova = {**(atual.get("configuracao_memorial") or {}), **configuracao}
    if nova == atual.get("configuracao_memorial"):
        return
    dp.salvar(banco, projeto, dp.CADASTRO, doc, doc.versao if doc else 0, {**atual, "configuracao_memorial": nova})
    banco.commit()
