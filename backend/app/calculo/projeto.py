"""Adaptadores dos motores de projeto do original, sem estado de tela ou armazenamento."""

from base64 import b64encode
from collections.abc import Mapping
from dataclasses import asdict, replace
from datetime import UTC, datetime
from math import isfinite
from typing import Any, cast

from app.calculo import cenas
from app.calculo.registros import criar_registro_tecnico
from app.schemas.cenas import PedidoDeFigura3D
from core import base_tecnica as bt
from core import (
    calculo_externo,
    casos_de_aceite,
    cena_3d_png,
    checklist_templates,
    integridade_tecnica,
    notificacoes,
    planejamento,
    roteiro,
    verificacoes_do_projeto,
)
from core import cena_3d as c3
from core import criterio_anglo as ca
from core import vento_nbr6123 as vb
from core.project_checklist import ESTADOS_CHECKLIST, interpretar_prazo, resumo_checklist
from core.project_criteria import criterios_padrao, normalizar_criterios_projeto
from core.project_diff import comparar_documentos, resumir_diferencas
from core.project_portfolio import proximos_passos, resumir_projeto
from core.project_validation import chave_estavel_achado, validar_projeto
from core.project_workflow import avaliar_todas_transicoes, avaliar_transicao, situacao_atual


def cadastro(campos: dict[str, Any]) -> dict[str, Any]:
    return {**campos, "criterios_projeto": normalizar_criterios_projeto(campos["criterios_projeto"])}


def validar_base(dados: dict[str, Any]) -> dict[str, Any]:
    dados = dict(dados)
    vento = bt.VentoDoLocal(**dados.pop("vento"))
    base = bt.BaseTecnica(**dados, vento=vento)
    erros = bt.validar(base)
    if erros:
        raise ValueError(" ".join(erros))
    return asdict(replace(base, atualizado_em=datetime.now(UTC).isoformat(timespec="seconds")))


def vibracao(ne_hz: float, nm_hz: float, rotacao_rpm: float | None) -> dict[str, Any]:
    dados = asdict(ca.avaliar_frequencia(ne_hz, nm_hz, rotacao_rpm))
    if not isfinite(dados["coeficiente_dinamico"]):
        dados["coeficiente_dinamico"] = None
    return dados


def _deslocamento(base: bt.BaseTecnica, altura_m: float, pisos: int) -> dict[str, Any]:
    limite = bt.limite_do_topo(base, pisos)
    deslocamento_mm = altura_m * 1000 / limite.divisor
    if limite.maximo_mm:
        deslocamento_mm = min(deslocamento_mm, limite.maximo_mm)
    return {**asdict(limite), "deslocamento_mm": deslocamento_mm}


def _cena_de_deslocamento(resumo: Mapping[str, Any], altura: float = 6.) -> c3.Cena:
    # Esquema do pórtico da figura original. Deslocamento ampliado para leitura.
    bases = ((0., 0., 0.), (4., 0., 0.))
    topos = ((0., 0., altura), (4., 0., altura))
    deslocados = ((0.8, 0., altura), (4.8, 0., altura))
    barras: list[c3.BarraCena] = []
    for texto, nos, cor in (
        ("Original", topos, "#4878af"), ("Deslocado (ampliado)", deslocados, "#b04b42"),
    ):
        barras.extend(c3.BarraCena(f"{texto} / P{i}", a, b, cor=cor, grupo=texto)
                      for i, (a, b) in enumerate(zip(bases, nos, strict=True), 1))
        barras.append(c3.BarraCena(f"{texto} / Viga", *nos, cor=cor, grupo=texto))
    return c3.Cena(
        barras=tuple(barras),
        apoios=tuple(c3.ApoioCena(ponto, c3.APOIO_ARTICULADO) for ponto in bases),
        setas=(c3.SetaCena((-1.2, 0., altura), (0.8, 0., 0.), "Vento"),),
        textos=(c3.TextoCena((4.8, 0., altura * 1.05), f"δ ≤ {resumo['deslocamento_mm']:.1f} mm"),),
        titulo="Limite do deslocamento horizontal", subtitulo=f"H = {altura:g} m; deslocamento ilustrativo ampliado",
        legenda=(("#4878af", "Original"), ("#b04b42", "Deslocado (ampliado)")),
    )


def visao_base(dados: dict[str, Any] | None) -> dict[str, Any]:
    base = bt.de_dicionario(dados)
    resposta: dict[str, Any] = {
        "base": asdict(base) if base else None,
        "padroes": {cliente: asdict(bt.base_do_cliente(cliente)) for cliente in bt.CLIENTES},
        "opcoes": {
            "terreno": list(vb.CATEGORIAS_RUGOSIDADE), "grupos": list(bt.OPCOES_S3),
            "estruturas": list(bt.TIPOS_DE_ESTRUTURA), "agressividade": list(bt.CLASSES_DE_AGRESSIVIDADE),
            "sobrecargas": [bt.SOBRECARGA_INFORMADA, *(s.local for s in ca.SOBRECARGAS)],
        },
        "anglo": {
            "referencia": ca.REFERENCIA, "sobrecargas": [asdict(s) for s in ca.SOBRECARGAS],
            "deslocamentos": [
                {"tabela": d.tabela, "elemento": d.descricao, "limite": d.texto}
                for d in (*ca.DESLOCAMENTOS_VERTICAIS, *ca.DESLOCAMENTOS_HORIZONTAIS)
            ],
            "espessuras_minimas_mm": ca.ESPESSURAS_MINIMAS_MM, "diametros_minimos": ca.DIAMETROS_MINIMOS,
            "chumbadores": ca.CHUMBADORES, "combinacoes": ca.COMBINACOES_MINIMAS, "impactos": ca.IMPACTOS,
            "ligacoes": {
                "parafuso_principal": ca.PARAFUSO_PRINCIPAL, "parafuso_secundario": ca.PARAFUSO_SECUNDARIO,
                "parafusos_minimos": ca.PARAFUSOS_MINIMOS_POR_LIGACAO,
            },
            "escadas": {
                "largura_geral_mm": ca.LARGURA_ESCADA_GERAL_MM,
                "largura_permanencia_mm": ca.LARGURA_ESCADA_PERMANENCIA_MM,
                "guarda_corpo_altura_mm": ca.GUARDA_CORPO_ALTURA_MIN_MM,
                "guarda_corpo_espacamento_mm": ca.GUARDA_CORPO_ESPACAMENTO_MAX_MM,
            },
            "materiais": ca.MATERIAIS, "conflitos": ca.CONFLITOS,
        },
    }
    if base:
        curvas = [
            {"classe": classe, "valores_kN_m2": [
                vb.calcular_vento_no_local(
                    base.vento.v0_m_s, s1=base.vento.s1, categoria=base.vento.categoria, classe=classe,
                    altura_m=float(z), s3=base.vento.s3,
                ).q_N_m2 / 1000 for z in range(41)
            ]}
            for classe in ("A", "B", "C")
        ]
        resumo = {
            **_deslocamento(base, 6, 1), "q_kN_m2": curvas[0]["valores_kN_m2"][10],
            "vento": bt.texto_do_vento(base), "avisos": bt.avisos(base),
        }
        resposta.update(resumo=resumo, curvas=curvas, cena=cenas.preparar(_cena_de_deslocamento(resumo)))
    return resposta


def word_da_base(dados: dict[str, Any] | None) -> bytes:
    base = bt.de_dicionario(dados)
    if base is None:
        raise ValueError("Grave a base técnica antes de emitir o memorial.")
    cena = _cena_de_deslocamento(_deslocamento(base, 6., 1))
    return cenas.word(PedidoDeFigura3D(cena=cenas.preparar(cena).cena))


def visao_carteira(projetos: list[dict[str, Any]], responsavel: str = "") -> dict[str, Any]:
    linhas = planejamento.ordenar_por_prioridade_e_prazo(
        planejamento.linha_da_carteira(p, resumir_projeto(p), integridade={
            **integridade_tecnica.integridade_do_projeto(p)["contagem"],
            integridade_tecnica.DESATUALIZADO: len(p.get("vinculos_pendentes", {})),
        }) for p in projetos
    )
    tarefas = planejamento.tarefas_da_carteira(projetos)
    return {
        "projetos": linhas, "indicadores": planejamento.indicadores_da_carteira(linhas),
        "agenda": planejamento.agenda(tarefas, responsavel=responsavel), "equipe": planejamento.distribuicao_da_equipe(tarefas),
        "notificacoes": notificacoes.notificacoes_da_carteira(linhas),
    }


def aceite() -> dict[str, Any]:
    resultados = casos_de_aceite.rodar()
    return {"total": len(resultados), "aprovados": sum(r.passou for r in resultados),
            "casos": casos_de_aceite.linhas(resultados)}


def validar(projeto: dict[str, Any]) -> dict[str, Any]:
    validacao = cast(dict[str, Any], validar_projeto(projeto))
    for id_, titulo in projeto.get("vinculos_pendentes", {}).items():
        validacao["achados"].insert(0, {
            "id": f"vinculo-{id_}", "severidade": "Bloqueio", "categoria": "Vínculos entre documentos",
            "titulo": titulo, "detalhe": "O documento tem fontes alteradas ou ausentes.",
            "recomendacao": "Confira os vínculos e execute o documento.", "modulo": "Projeto",
            "evidencia": id_, "origem": "app_pages/painel_industrial.py",
        })
        validacao["contagens"]["Bloqueio"] += 1
        validacao["total_achados"] += 1
        validacao["prontidao"] = "Não pronto para emissão"
    validacao["achados"] = [
        {**item, "chave": chave_estavel_achado(item)} for item in validacao["achados"]
    ]
    return validacao


def painel(projeto: dict[str, Any]) -> dict[str, Any]:
    validacao = validar(projeto)
    sugestoes = verificacoes_do_projeto.sugestoes(projeto)
    passos = roteiro.situacoes(projeto)
    resumo = resumir_projeto(projeto)
    return {
        "planejamento": planejamento.planejamento_do_projeto(projeto),
        "tarefas": planejamento.tarefas_do_projeto(projeto),
        "checklist": projeto.get("checklist", []),
        "resumo_checklist": resumo_checklist(projeto.get("checklist", [])),
        "modelos_checklist": [asdict(modelo) for modelo in checklist_templates.listar_modelos()],
        "papeis": {campo: str(projeto.get(campo, "")) for campo in ("responsavel", "verificador", "aprovador")},
        "situacao": situacao_atual(projeto),
        "transicoes": avaliar_todas_transicoes(projeto, validacao=validacao),
        "carteira": resumo,
        "validacao": validacao,
        "integridade": integridade_tecnica.integridade_do_projeto(projeto),
        "roteiro": {
            "proximo": roteiro.proximo_passo(passos),
            "passos": [
                {**asdict(passo), **asdict(estado)}
                for passo, estado in zip(roteiro.PASSOS, passos, strict=True)
            ],
            "verificacoes": [{**asdict(s.verificacao), "motivo": s.motivo, "situacao": s.situacao} for s in sugestoes],
        },
        "proximos_passos": proximos_passos(projeto, resumo=resumo, validacao=validacao),
    }


def estado_original(operacao: str, projeto: dict[str, Any], dados: dict[str, Any]) -> dict[str, Any]:
    """Executa alterações que passam pelas regras do projeto original."""
    match operacao:
        case "planejamento":
            return cast(dict[str, Any], planejamento.aplicar_planejamento(projeto, dados))
        case "nova_tarefa":
            return cast(dict[str, Any], planejamento.adicionar_tarefa(projeto, planejamento.nova_tarefa(**dados)))
        case "editar_tarefa":
            return cast(dict[str, Any], planejamento.atualizar_tarefa(projeto, dados.pop("id"), dados))
        case "apagar_tarefa":
            return cast(dict[str, Any], planejamento.remover_tarefa(projeto, dados["id"]))
        case "modelo_checklist":
            modelo = checklist_templates.obter_modelo(dados["modelo"])
            if modelo is None:
                raise ValueError("Modelo de checklist não encontrado.")
            novo, _, _ = checklist_templates.aplicar_modelo(projeto, modelo)
            return cast(dict[str, Any], novo)
        case "transicao":
            return cast(dict[str, Any], avaliar_transicao(projeto, dados["destino"], validacao=validar(projeto)))
        case _:
            raise ValueError("Operação de projeto desconhecida.")


def item_de_achado(projeto: dict[str, Any], chave: str) -> dict[str, Any]:
    achado = next((a for a in validar(projeto)["achados"] if a["chave"] == chave), None)
    if achado is None:
        raise ValueError("Achado da validação não encontrado.")
    return {
        "item": achado["titulo"], "categoria": achado["categoria"], "status": "Aberto",
        "responsavel": str(projeto.get("responsavel", "")), "prazo": "",
        "observacao": f"{achado['detalhe']} {achado['recomendacao']}".strip(), "origem_validacao": chave,
    }


def conferir_checklist(item: dict[str, Any]) -> None:
    if item["status"] not in ESTADOS_CHECKLIST:
        raise ValueError("Situação de checklist desconhecida.")
    if item["prazo"] and interpretar_prazo(item["prazo"]) is None:
        raise ValueError("Prazo de checklist inválido.")
    if not item["item"].strip():
        raise ValueError("Informe o título do item de checklist.")


def comparar(antes: dict[str, Any], depois: dict[str, Any]) -> dict[str, Any]:
    diferencas = comparar_documentos(antes, depois)
    return {"diferencas": diferencas, "resumo": resumir_diferencas(diferencas)}


def modelos_externos() -> dict[str, Any]:
    return {
        modelo: {campo: calculo_externo.linhas_do_modelo(modelo, campo) for campo in ("entradas", "resultados")}
        for modelo in calculo_externo.MODELOS
    }


def preparar_externo(campos: dict[str, Any], *, duplicar: bool = False) -> dict[str, Any]:
    projeto, _ = calculo_externo.salvar_capitulo({}, campos=campos, duplicar=duplicar)
    return cast(dict[str, Any], projeto["registros_tecnicos"][0])


def registro_externo(registro: dict[str, Any]) -> dict[str, Any]:
    criado = criar_registro_tecnico(
        "plataforma.calculo_externo", modulo="plataforma", id_tecnico="calculo_externo",
        titulo_do_modulo=registro["modulo"], titulo=registro["titulo"], status=registro["status"],
        resumo=registro["resumo"], entradas=registro["entradas"], resultados=registro["resultados"],
        referencias=registro["referencias"], premissas=registro["premissas"], equacoes=registro["equacoes"],
        conclusao=registro["conclusao"], responsavel=registro["responsavel"],
    )
    return {
        **registro, "id": criado["id"], "capacidade_id": criado["capacidade_id"],
        "metodo_versao": criado["metodo_versao"],
    }


def executar_deslocamento(entradas: dict[str, Any]) -> dict[str, Any]:
    base = bt.de_dicionario(entradas["base"])
    if base is None:
        raise ValueError("Grave a base técnica antes de executar a verificação.")
    altura = entradas["altura_m"]
    pisos = entradas["pisos"]
    if not (0 < altura <= 10000 and 1 <= pisos <= 1000 and int(pisos) == pisos):
        raise ValueError("Informe uma altura positiva e um número inteiro de pisos.")
    return _deslocamento(base, altura, int(pisos))


def registro_deslocamento(
    *, nome: str, entradas: dict[str, Any], resultados: dict[str, Any],
) -> dict[str, Any]:
    registro = criar_registro_tecnico(
        "plataforma.deslocamento_topo", modulo="plataforma", titulo_do_modulo="Base técnica",
        titulo=nome, status="Calculado", resumo="Limite do deslocamento horizontal do topo sob vento.",
        entradas={"altura_m": entradas["altura_m"], "pisos": entradas["pisos"], "base": entradas["base"]},
        resultados=resultados, referencias=(resultados["referencia"],),
    )
    cena = _cena_de_deslocamento(resultados, entradas["altura_m"])
    registro["figura_studio"] = b64encode(cena_3d_png.png_da_cena(c3.projetar(cena))).decode("ascii")
    return registro


def criterios_iniciais() -> dict[str, Any]:
    return cast(dict[str, Any], criterios_padrao())
