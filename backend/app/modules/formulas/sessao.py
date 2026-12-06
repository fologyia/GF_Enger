"""O pipeline da tela do Montador, extraído de ``components/montador_ui.py``.

Origem: ``fologyia/engenering@7d2e5b2``, ``components/montador_ui.py``. No programa original
estas funções moram na tela Streamlit e leem e gravam ``st.session_state`` com as chaves
``mf_<nome>``. Aqui cada uma recebe o mesmo estado como um dicionário ``estado`` com as chaves
sem o prefixo (``estado["valores"]`` no lugar de ``st.session_state["mf_valores"]``).

**Regra desta extração:** o corpo de cada função é o do original. Só mudou a forma de chegar ao
estado e, nas que desenhavam na tela (``st.success``, ``st.dataframe``...), o desenho virou um
dicionário com o mesmo conteúdo. Cada função leva no docstring a função de origem e a linha.
A equivalência é conferida por ``tests/regressao`` contra referências geradas pela página
original (``migration/gerar_referencias.py``).

A tela recalculava tudo a cada mudança; aqui ``avaliar`` faz a mesma sequência de
``tela_do_montador`` (linhas 4086-4188 e 4230-4307), sem desenhar nada.
"""

from __future__ import annotations

import json
import logging
import math
from collections.abc import Iterator, Mapping, Sequence
from typing import TYPE_CHECKING, Any, cast

import sympy as sp

from app.modules.formulas import eixo
from core import diagnostico as dg
from core import montador as mt
from core import montador_blocos as mb
from core import montador_casos as mcs
from core import montador_grandezas as g
from core import montador_historico as mh
from core import montador_registro as rg
from core.montador_grandezas import Grandeza, Unidades
from core.montador_modelos import Modelo, Parte

if TYPE_CHECKING:
    from app.schemas.montador import RestauracaoDoHistorico

log = logging.getLogger(__name__)

# Constantes copiadas de components/montador_ui.py (linhas 71-141 e 3898).
PADRAO_DO_PROGRAMA = "Padrão do programa"
DIGITADO = "Digitado"
DO_MODELO = "Exemplo do modelo"
_RUIM_NA_SITUACAO = (rg.AUSENTE, rg.INCOMPATIVEL, rg.DESATUALIZADA)
_PIOR_PRIMEIRO = ("erro", "alerta", "falta", "ok")
#: O que o cartão mostra em destaque nos blocos que só entregam um número para o próximo.
_SAIDA_NO_CARTAO = {
    "limite_fadiga": ("se", "S_e", g.TENSAO),
    "entalhe": ("kf", "K_f", g.PURO),
    "engrenagem": ("F_t", "F_t", g.FORCA),
    "polia": ("F", "F", g.FORCA),
    "par_engrenagens": ("F_t", "F_t", g.FORCA),
    "engrenagem_conica": ("F_t", "F_t", g.FORCA),
    "bomba_termica": ("potencia", "Ẇ", g.POTENCIA),
    "compressor": ("potencia", "Ẇ", g.POTENCIA),
    "turbina": ("potencia", "Ẇ", g.POTENCIA),
    "troca_de_calor": ("calor", "Q̇", g.POTENCIA),
}
HIPOTESE_DA_PARTE = {
    mb.SOLIDOS: (
        "O critério roda em cada ponto da seção, com os esforços que existem ali: fibra, linha "
        "neutra e junção. Material elástico e linear, sem plasticidade nem tensão residual."
    ),
    mb.FLUIDOS: (
        "Escoamento permanente e incompressível, com a linha em série e a mesma vazão em todos "
        "os trechos. Propriedades dos fluidos de tabela ou da CoolProp, e rugosidades típicas de "
        "tubo novo."
    ),
    mb.TERMICO: (
        "Regime permanente, sem variação de energia cinética e potencial, e equipamentos "
        "adiabáticos, menos a troca de calor. Propriedades pela CoolProp, pela pressão e pela "
        "entalpia de cada ponto."
    ),
    mb.PROCESSOS: (
        "Regime permanente. Na parte térmica, equipamentos adiabáticos, menos a troca de calor; na "
        "tubulação, escoamento incompressível, com a linha em série e a mesma vazão em todos os "
        "trechos. Propriedades pela CoolProp no estado onde a linha começa."
    ),
}
PRE_DIMENSIONAMENTO = "Pré-dimensionamento: não substitui a verificação por norma."
DIMENSOES_DE_CARGA = (g.FORCA, g.MOMENTO, g.PRESSAO, g.POTENCIA)

#: As chaves do estado de uma montagem (``_DA_MONTAGEM``, linha 275, mais as de controle).
CHAVES_DA_MONTAGEM = (
    "grafo",
    "valores",
    "origens",
    "padroes",
    "alvo",
    "adotado",
    "modelo_atual",
    "casos",
)


# ---------------------------------------------------------------------------
# Números (linhas 242-267)
# ---------------------------------------------------------------------------


def numero(valor: float) -> str:
    """``_numero`` (linha 242)."""
    if valor == 0.0 or not math.isfinite(valor):
        return "0"
    if 1e4 <= abs(valor) < 1e12:  # 200.000, e não 2e+05
        return f"{valor:,.0f}".replace(",", ".")
    return f"{valor:.4g}".replace(".", ",")


def com_unidade(valor: float, grandeza: Grandeza, u: Unidades) -> str:
    """``_com_unidade`` (linha 250)."""
    rotulo = u.rotulo(grandeza.dimensao)
    texto = numero(u.da_base(grandeza.dimensao, valor))
    return f"{texto} {rotulo}".strip()


def letra(grandeza: Grandeza) -> str:
    """``_letra`` (linha 256)."""
    return str(sp.latex(grandeza.simbolo))


def para_o_campo(valor: float | None, fator: float, deslocamento: float = 0.0) -> float | None:
    """``_para_o_campo`` (linha 260): sem o ruído da conversão."""
    return None if valor is None else float(f"{(valor - deslocamento) / fator:.12g}")


def campos_da_montagem(estado: dict[str, Any]) -> None:
    """As letras da montagem com a dimensão de cada uma (``mf_campos``, linha 4108)."""
    base = mt.montar(mt.grafo_de_dados(estado["grafo"]))
    estado["campos"] = {item.chave: item.dimensao for item in base.grandezas}


def _letras_dos_casos(base: mt.Montagem, pedida: str | None) -> dict[str, Grandeza]:
    return {i.chave: i for i in base.grandezas if i.chave != pedida}


def editar_casos(p: Parte, estado: dict[str, Any], mudancas: Mapping[str, Any]) -> None:
    """Aplica os callbacks de _casos_de_carga, com valores de tabela na unidade da tela."""
    for chave in ("valores", "origens", "padroes"):
        estado.setdefault(chave, {})
    base = mt.montar(mt.grafo_de_dados(estado["grafo"]))
    acompanhar_os_blocos(estado, base)
    sincronizar_valores(estado, base)
    opcoes = _letras_dos_casos(base, alvo(estado, base))
    casos = mcs.normalizar(estado.get("casos")) or mcs.vazio()
    casos.update({k: mudancas[k] for k in ("ligado", "base", "letras") if k in mudancas})
    if "letras" in mudancas and not set(mudancas["letras"]) <= opcoes.keys():
        raise ValueError("Escolha letras da montagem, sem incluir a letra pedida.")
    if "lista" in mudancas:
        u = unidades_do_estado(p, estado)
        fatores = {k: u.fator(opcoes[k].dimensao) for k in casos["letras"] if k in opcoes}
        lista = []
        for i, item in enumerate(mudancas["lista"], 2):
            valores = {k: v * fatores[k] for k, v in item["valores"].items() if k in fatores}
            if any(not math.isfinite(v) for v in valores.values()):
                raise ValueError("Um valor da tabela está fora da faixa que pode ser guardada.")
            lista.append({"nome": item["nome"].strip() or f"Caso {i}", "valores": valores})
        casos["lista"] = lista
    elif mudancas.get("ligado") and not casos["lista"]:
        casos["letras"] = casos["letras"] or [
            k for k, item in opcoes.items() if item.dimensao in DIMENSOES_DE_CARGA
        ]
        casos["lista"] = [
            {
                "nome": "Caso 2",
                "valores": {
                    k: v
                    for k, v in estado["valores"].items()
                    if k in casos["letras"] and k in opcoes and v is not None
                },
            }
        ]
    estado["casos"] = mcs.normalizar(casos)


def unidades_do_estado(p: Parte, estado: Mapping[str, Any]) -> Unidades:
    """Como ``tela_do_montador`` (linha 4096) monta as unidades da tela."""
    return Unidades(p.sistema, tuple(estado["unidades"]))


def _editor_de_casos(
    estado: Mapping[str, Any],
    base: mt.Montagem,
    pedida: str | None,
    resposta: mt.Resposta | None,
    u: Unidades,
) -> dict[str, Any]:
    casos = mcs.normalizar(estado.get("casos")) or mcs.vazio()
    opcoes = _letras_dos_casos(base, pedida)
    fatores = {k: u.fator(i.dimensao) for k, i in opcoes.items()}
    valores = estado["valores"]
    resumo = []
    if resposta is not None and resposta.valor is not None:
        quem = resposta.manda.condicao.caso if resposta.manda else ""
        for nome, item in mcs.resposta_de_cada_caso(resposta):
            resumo.append(
                {
                    "Caso": nome,
                    "Pede": (
                        f"{resposta.alvo.texto} {sinal(item.lado)} "
                        f"{com_unidade(item.valor, resposta.alvo, u)}"
                        if item is not None and item.valor is not None
                        else "—"
                    ),
                    "Quem manda no caso": (
                        item.condicao.nome.removeprefix(f"{nome}: ") if item is not None else "—"
                    ),
                    "Manda": "●" if nome == quem else "",
                }
            )
    return {
        "ligado": casos["ligado"],
        "base": casos["base"],
        "letras": [k for k in casos["letras"] if k in opcoes],
        "lista": [
            {
                "nome": item["nome"],
                "valores": {k: v / fatores[k] for k, v in item["valores"].items() if k in fatores},
            }
            for item in casos["lista"]
        ],
        "opcoes": [
            {
                "chave": k,
                "texto": i.texto,
                "nome": i.nome,
                "unidade": u.rotulo(i.dimensao),
                "valor_base": valores[k] / fatores[k] if valores.get(k) is not None else None,
            }
            for k, i in opcoes.items()
        ],
        "resumo": resumo,
        "limite": mcs.MAXIMO_DE_CASOS,
        "tamanho_do_nome": mcs.TAMANHO_DO_NOME,
    }


# ---------------------------------------------------------------------------
# Estado (linhas 287-368)
# ---------------------------------------------------------------------------


def instantaneo(estado: Mapping[str, Any]) -> dict[str, Any]:
    """``_instantaneo`` (linha 287)."""
    return {nome: json.loads(json.dumps(estado.get(nome))) for nome in CHAVES_DA_MONTAGEM}


def _outra_montagem(estado: dict[str, Any]) -> None:
    """``_outra_montagem`` (linha 350)."""
    estado["letras_por_no"] = None
    estado["colar"] = {}


def aplicar(estado: dict[str, Any], modelo: Modelo) -> None:
    """``_aplicar`` (linha 311): abre um modelo pronto.

    As chaves só de tela do original (``versao``, ``ajuste``, ``selecao``, ``mudanca``,
    ``ultima``) não existem aqui: a versão do desenho e a seleção são do editor no navegador.
    """
    estado["grafo"] = dict(modelo.grafo())
    estado["valores"] = dict(modelo.valores)
    estado["origens"] = dict.fromkeys(modelo.valores, DO_MODELO)
    estado["padroes"] = {}
    estado["alvo"] = modelo.alvo
    estado["adotado"] = None
    estado["revisao"] = estado.get("revisao", 0) + 1
    estado["modelo_atual"] = modelo.nome
    estado["casos"] = None
    estado["titulo"] = modelo.nome
    _outra_montagem(estado)


def iniciar(p: Parte, estado: dict[str, Any] | None = None) -> dict[str, Any]:
    """``_iniciar`` (linha 357): estado novo abre no primeiro modelo da parte."""
    estado = {} if estado is None else estado
    if "grafo" in estado:
        unidades = tuple(g.unidades_lidas(p.sistema, estado.get("unidades")))
        if unidades != tuple(estado.get("unidades") or ()):
            estado["unidades"] = unidades
        return estado
    estado["unidades"] = tuple(s.padrao for s in p.sistema.seletores)
    aplicar(estado, p.modelos[0])
    return estado


def abrir_com_valores(
    p: Parte,
    estado: dict[str, Any],
    nome_do_modelo: str,
    valores: Mapping[str, float],
    alvo: str,
    adotado: float | None = None,
) -> None:
    """``abrir_com_valores`` (linha 330): o caminho da Análise sobre o desenho."""
    aplicar(estado, p.por_nome[nome_do_modelo])
    estado["valores"] = dict(valores)
    estado["origens"] = dict.fromkeys(valores, DO_MODELO)
    estado["alvo"] = alvo
    estado["adotado"] = adotado


def limpar(p: Parte, estado: dict[str, Any]) -> None:
    """``_limpar`` (linha 562): prancheta vazia."""
    estado["grafo"] = {"nos": [], "fios": []}
    estado["modelo_atual"] = None
    estado["casos"] = None
    estado["titulo"] = p.titulo
    estado["valores"] = {}
    estado["origens"] = {}
    estado["padroes"] = {}
    estado["alvo"] = None
    estado["adotado"] = None
    estado["revisao"] = estado.get("revisao", 0) + 1
    _outra_montagem(estado)


def abrir_documento(estado: dict[str, Any], doc: Mapping[str, Any]) -> str:
    """``_abrir_documento`` (linha 597): abre um arquivo lido por ``rg.ler_documento``.

    Devolve a assinatura do documento aberto (no original, guardada em ``mf_salvo``).
    """
    estado["grafo"] = dict(doc["grafo"])
    estado["valores"] = dict(doc["valores"])
    estado["origens"] = dict(doc["origens"])
    estado["padroes"] = dict(mt.montar(mt.grafo_de_dados(doc["grafo"])).padroes)
    estado["alvo"] = doc["alvo"]
    estado["adotado"] = doc["adotado"]
    estado["casos"] = doc.get("casos")
    estado["unidades"] = tuple(doc["unidades"])
    estado["revisao"] = estado.get("revisao", 0) + 1
    estado["modelo_atual"] = None
    _outra_montagem(estado)
    return str(rg.assinatura(doc))


def trocar_unidades(p: Parte, estado: dict[str, Any], escolhas: Mapping[str, str]) -> None:
    """``_ao_trocar_unidade`` (linha 616): uma escolha por seletor, pela dimensão dele.

    Trocar a unidade não muda a conta: os valores ficam guardados na base.
    """
    atuais = dict(zip((s.dimensao for s in p.sistema.seletores), estado["unidades"], strict=True))
    for seletor in p.sistema.seletores:
        escolha = escolhas.get(seletor.dimensao)
        if escolha is not None and escolha in seletor.opcoes:
            atuais[seletor.dimensao] = escolha
    estado["unidades"] = tuple(atuais[s.dimensao] for s in p.sistema.seletores)
    estado["revisao"] = estado.get("revisao", 0) + 1


def valor_do_cartao(p: Parte, estado: dict[str, Any], item: Mapping[str, Any]) -> bool:
    """``_valor_do_cartao`` (linha 513): o número digitado no cartão, na unidade da tela.

    Devolve se o estado mudou (o original só incrementava ``revisao``).
    """
    chave = str(item.get("chave") or "")
    dimensao = (estado.get("campos") or {}).get(chave)
    if dimensao is None or chave == estado.get("alvo"):
        return False
    u = unidades_do_estado(p, estado)
    if item.get("unidade") != u.rotulo(dimensao):
        return False
    origens = estado["origens"]
    if item.get("conferir"):
        if mh.copiada(origens.get(chave)):
            origens[chave] = DIGITADO
            return True
        return False
    valor = item.get("valor")
    if valor is not None and (
        isinstance(valor, bool) or not isinstance(valor, (int, float)) or not math.isfinite(valor)
    ):
        return False
    estado["valores"][chave] = None if valor is None else u.para_base(dimensao, float(valor))
    origens[chave] = DIGITADO
    estado["revisao"] = estado.get("revisao", 0) + 1
    return True


def trocar_alvo(estado: dict[str, Any], chave: str) -> None:
    """``_ao_escolher_alvo`` (linha 250): a letra pedida muda e o adotado volta a vazio."""
    estado["alvo"] = chave
    estado["adotado"] = None
    estado["revisao"] = estado.get("revisao", 0) + 1


def definir_adotado(
    estado: dict[str, Any], valor_na_tela: float | None, fator: float, deslocamento: float = 0.0
) -> None:
    """``_ao_digitar_adotado`` (linha 2259)."""
    estado["adotado"] = (
        None if valor_na_tela is None else float(valor_na_tela) * fator + deslocamento
    )


# ---------------------------------------------------------------------------
# Sequência da montagem (linhas 702-806)
# ---------------------------------------------------------------------------


def sincronizar_valores(estado: dict[str, Any], montagem: mt.Montagem) -> None:
    """``_sincronizar_valores`` (linha 702): letra nova chega com o padrão dela."""
    valores, conhecidos, origens = (
        estado["valores"],
        estado["padroes"],
        estado["origens"],
    )
    mudou = False
    for grandeza in montagem.grandezas:
        if grandeza.chave not in valores and grandeza.padrao is not None:
            if grandeza.chave not in dict(montagem.padroes):
                valores[grandeza.chave] = grandeza.padrao
                origens[grandeza.chave] = PADRAO_DO_PROGRAMA
                mudou = True
    fontes = dict(montagem.origens)
    for chave, padrao in montagem.padroes:
        if conhecidos.get(chave) != padrao or chave not in valores:
            conhecidos[chave] = padrao
            valores[chave] = padrao
            origens[chave] = fontes.get(chave, PADRAO_DO_PROGRAMA)
            mudou = True
    if mudou:
        estado["revisao"] = estado.get("revisao", 0) + 1


def opcoes_de_alvo(montagem: mt.Montagem) -> list[Grandeza]:
    """``_opcoes_de_alvo`` (linha 731)."""
    return [
        item
        for item in montagem.grandezas
        if item.chave in montagem.essenciais and item.chave not in montagem.cortes
    ]


def alvo(estado: dict[str, Any], montagem: mt.Montagem) -> str | None:
    """``_alvo`` (linha 740): sem escolha, a primeira medida sem valor."""
    opcoes = opcoes_de_alvo(montagem)
    if not opcoes:
        return None
    if estado.get("alvo") in {item.chave for item in opcoes}:
        return str(estado["alvo"])
    valores = estado["valores"]
    sem_valor = [item for item in opcoes if valores.get(item.chave) is None]
    medidas = [item for item in sem_valor if item.dimensao in (g.MEDIDA, g.DIAMETRO)]
    escolhida = (medidas or sem_valor or opcoes)[0]
    estado["alvo"] = escolhida.chave
    return str(escolhida.chave)


def acompanhar_os_blocos(estado: dict[str, Any], base: mt.Montagem) -> None:
    """``_acompanhar_os_blocos`` (linha 756): o número segue o bloco."""
    depois = mh.letras_por_no(base)
    antes = estado.get("letras_por_no")
    estado["letras_por_no"] = depois
    trocas = mh.renomes(antes, depois) if antes else {}
    if not trocas:
        return
    em_uso = {chave for _, _, letras in depois.values() for chave in letras}
    alvo_atual = estado.get("alvo")
    mh.aplicar_renomes(trocas, depois, estado["valores"], estado["origens"], estado["padroes"])
    if alvo_atual in trocas and alvo_atual not in em_uso:
        estado["alvo"] = trocas[alvo_atual]
    estado["revisao"] = estado.get("revisao", 0) + 1


def preencher_copias(estado: dict[str, Any], base: mt.Montagem) -> None:
    """``_preencher_copias`` (linha 775): a cópia nasce com os números do original."""
    pendentes = estado.get("colar") or {}
    if not pendentes:
        return
    colados = {novo: original for pares in pendentes.values() for novo, original in pares.items()}
    padroes_do_bloco = dict(base.padroes)

    def padrao(chave: str) -> float | None:
        if chave in padroes_do_bloco:
            return cast(float | None, padroes_do_bloco[chave])
        grandeza = base.grandeza(chave)
        return grandeza.padrao if grandeza is not None else None

    def texto(chave: str) -> str:
        grandeza = base.grandeza(chave)
        return grandeza.texto if grandeza is not None else chave

    mh.copiar_valores(
        mh.letras_da_copia(base, colados),
        estado["valores"],
        estado["origens"],
        estado["padroes"],
        padroes_do_bloco,
        padrao,
        texto,
    )
    estado["colagens"] = [*(estado.get("colagens") or ()), *pendentes][-50:]
    estado["colar"] = {}
    estado["revisao"] = estado.get("revisao", 0) + 1


# ---------------------------------------------------------------------------
# O que vai para os cartões (linhas 893-1122)
# ---------------------------------------------------------------------------


def sinal(sentido: str | None) -> str:
    """``_sinal`` (linha 893)."""
    return {mt.MINIMO: "≥", mt.MAXIMO: "≤"}.get(sentido or "", "=")


def pedacos_no_cartao(
    chaves: Sequence[str],
    base: mt.Montagem,
    valores: Mapping[str, float | None],
    alvo_: str | None,
    u: Unidades,
) -> list[list[str]]:
    """``_pedacos_no_cartao`` (linha 897)."""
    pedacos = []
    for chave in chaves:
        grandeza = base.grandeza(chave)
        if grandeza is None:
            continue
        valor = valores.get(chave)
        if valor is None or chave == alvo_:
            pedacos.append([f"{grandeza.texto} = ?", chave])
        else:
            pedacos.append([f"{grandeza.texto} = {com_unidade(valor, grandeza, u)}", chave])
    return pedacos


def campos_do_cartao(
    base: mt.Montagem,
    valores: Mapping[str, float | None],
    origens: Mapping[str, str],
    alvo_: str | None,
    u: Unidades,
) -> dict[str, dict[str, Any]]:
    """``_campos_do_cartao`` (linha 928): o número já na unidade da tela."""
    campos = {}
    for item in base.grandezas:
        valor = valores.get(item.chave)
        campos[item.chave] = {
            "t": item.texto,
            "n": item.nome,
            "v": para_o_campo(valor, u.fator(item.dimensao), u.deslocamento(item.dimensao)),
            "u": u.rotulo(item.dimensao),
            "alvo": item.chave == alvo_,
            "copia": mh.copiada(origens.get(item.chave)) if valor is not None else "",
        }
    return campos


def conjuntos_de(nos: Sequence[Mapping[str, Any]], prefixo: str = "") -> Iterator[str]:
    """``_conjuntos_de`` (linha 950)."""
    for no in nos:
        if no.get("tipo") == mt.CONJUNTO:
            id_ = f"{prefixo}{no['id']}"
            yield id_
            yield from conjuntos_de(no["grafo"]["nos"], f"{id_}/")


def _marcar_criterios(
    faces: dict[str, dict[str, Any]],
    luzes: dict[str, str],
    resposta: mt.Resposta,
    u: Unidades,
) -> None:
    """``_marcar_criterios`` (linha 958)."""
    por_bloco: dict[str, list[mt.LinhaConferida]] = {}
    for linha in resposta.conferencia_adotada or resposta.conferencia:
        if not linha.igualdade:
            por_bloco.setdefault(linha.no, []).append(linha)
    for id_, lista in por_bloco.items():
        maior = max(linha.uso for linha in lista)
        face = faces.setdefault(id_, {})
        uso = f"Utilização = {numero(maior * 100.0)} %"
        face["p"] = [[uso, ""], *(x for x in face.get("p", ()) if x[1])]
        face["a"] = uso
        luzes[id_] = "erro" if maior > 1.0 + 1e-9 else "ok"
    pedidos: dict[str, list[mt.Isolada]] = {}
    for item in resposta.isoladas:
        if item.valor is not None:
            pedidos.setdefault(item.condicao.no, []).append(item)
    for id_, itens in pedidos.items():
        lado = itens[0].lado
        numeros = [i.valor or 0.0 for i in itens if i.lado == lado]
        valor = max(numeros) if lado == mt.MINIMO else min(numeros)
        texto = com_unidade(valor, resposta.alvo, u)
        faces.setdefault(id_, {})["b"] = f"{resposta.alvo.texto} {sinal(lado)} {texto}"


def _marcar_resultado(
    id_: str,
    faces: dict[str, dict[str, Any]],
    luzes: dict[str, str],
    resposta: mt.Resposta,
    u: Unidades,
) -> None:
    """``_marcar_resultado`` (linha 988)."""
    partes = []
    if resposta.manda is not None:
        partes.append(f"{resposta.manda.condicao.nome} manda")
    if resposta.adotado is not None:
        partes.append(f"adotado {com_unidade(resposta.adotado, resposta.alvo, u)}")
    tem_numero = resposta.valor is not None
    faces[id_] = {
        "a": " · ".join(partes) or f"Em função de {resposta.alvo.texto}",
        "b": rg.texto_da_resposta(resposta, u) if tem_numero else "",
    }
    pior = max((linha.uso for linha in resposta.conferencia_adotada), default=0.0)
    luzes[id_] = "erro" if pior > 1.0 + 1e-9 else "ok" if tem_numero else "falta"


def saida_em_numero(
    base: mt.Montagem,
    id_: str,
    porta: str,
    dimensao: str,
    numeros: Mapping[sp.Symbol, sp.Float],
    u: Unidades,
) -> str:
    """``_saida_em_numero`` (linha 1150)."""
    valor = base.saidas.get(id_, {}).get(porta)
    if valor is None:
        return ""
    resultado = mt.numero_de(valor, numeros)
    if resultado is None:
        return ""
    return f"{numero(u.da_base(dimensao, resultado))} {u.rotulo(dimensao)}".strip()


def faces(
    grafo: mt.Grafo,
    dados: Mapping[str, Any],
    base: mt.Montagem,
    resposta: mt.Resposta | None,
    valores: Mapping[str, float | None],
    alvo_: str | None,
    u: Unidades,
    numeros: Mapping[sp.Symbol, sp.Float] | None = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    """``_faces`` (linha 1009): o miolo de cada cartão."""
    resultado: dict[str, dict[str, Any]] = {}
    luzes: dict[str, str] = {}
    proprias = dict(base.letras_do_bloco)
    for no in grafo.nos:
        bloco = mb.POR_CHAVE[no.tipo]
        letras = proprias.get(no.id, ())
        pedacos = pedacos_no_cartao(letras, base, valores, alvo_, u)
        if not pedacos and bloco.face is not None:
            pedacos = [[bloco.face(dict(no.opcoes)), ""]]
        if bloco.grupo in (mb.GRUPO_MATERIAL, mb.GRUPO_FLUIDO) and bloco.opcoes:
            escolha = dict(no.opcoes).get(bloco.opcoes[0].chave, bloco.opcoes[0].padrao)
            pedacos = [[str(escolha), ""], *pedacos]
        if no.tipo == mb.FORMULA and dict(no.opcoes).get("texto"):
            pedacos = [[dict(no.opcoes)["texto"], ""]]
        pedacos = [x for x in pedacos if x[0]]
        texto = " · ".join(x[0] for x in pedacos)
        if texto:
            resultado[no.id] = {"a": texto, "p": pedacos}
        achadas = dict(resposta.do_meio) if resposta is not None else {}
        faltam = any(valores.get(c) is None and c != alvo_ and c not in achadas for c in letras)
        luzes[no.id] = "falta" if faltam else "ok"
        destaque = _SAIDA_NO_CARTAO.get(no.tipo)
        if destaque is not None and numeros is not None:
            porta, nome, dimensao = destaque
            numero_ = saida_em_numero(base, no.id, porta, dimensao, numeros, u)
            if numero_:
                resultado.setdefault(no.id, {})["b"] = f"{nome} = {numero_}"
    if resposta is not None:
        _marcar_criterios(resultado, luzes, resposta, u)
        for no in grafo.nos:
            if no.tipo == mb.RESULTADO:
                _marcar_resultado(no.id, resultado, luzes, resposta, u)
    for id_ in conjuntos_de(dados["nos"]):
        dentro = [no.id for no in grafo.nos if no.id.startswith(f"{id_}/")]
        letras = tuple(dict.fromkeys(c for i in dentro for c in proprias.get(i, ())))
        forte = next((resultado[i]["b"] for i in dentro if resultado.get(i, {}).get("b")), "")
        pedacos = pedacos_no_cartao(letras, base, valores, alvo_, u)
        resultado[id_] = {"a": " · ".join(x[0] for x in pedacos), "b": forte, "p": pedacos}
        achadas_ = {luzes.get(i) for i in dentro}
        luzes[id_] = next((luz for luz in _PIOR_PRIMEIRO if luz in achadas_), "ok")
    return resultado, luzes


def situacao(
    grafo: mt.Grafo,
    montagem: mt.Montagem,
    resposta: mt.Resposta | None,
    falha: str,
    diagnosticos: Sequence[rg.Diagnostico],
    padroes_em_uso: Sequence[str],
    salvo: bool,
    copiados: Sequence[str] = (),
) -> dict[str, str]:
    """``_situacao`` (linha 1063): completo não quer dizer aprovado."""
    if not grafo.nos:
        return {
            "nivel": "falta",
            "titulo": "Prancheta vazia",
            "detalhe": "Comece por uma seção ou por um fluido, e vá clicando na biblioteca.",
        }
    if montagem.erros:
        return {
            "nivel": "falta",
            "titulo": "Modelo incompleto",
            "detalhe": montagem.erros[0][1],
        }
    if not montagem.tem_resultado or not montagem.condicoes:
        return {
            "nivel": "falta",
            "titulo": "Modelo incompleto",
            "detalhe": "Ponha um critério e o bloco Em função de.",
        }
    if falha:
        return {"nivel": "erro", "titulo": "Sem resposta", "detalhe": falha}
    if resposta is None:
        return {"nivel": "falta", "titulo": "Modelo incompleto", "detalhe": ""}
    if resposta.invalidos:
        return {"nivel": "erro", "titulo": "Valor inválido", "detalhe": resposta.invalidos[0]}
    if resposta.faltam:
        nomes = ", ".join(item.texto for item in resposta.faltam)
        return {
            "nivel": "falta",
            "titulo": "Faltam valores",
            "detalhe": f"A fórmula está pronta. Para sair o número, preencha {nomes}.",
        }
    ruins = [d for d in diagnosticos if d.situacao in _RUIM_NA_SITUACAO]
    if ruins:
        return {"nivel": "alerta", "titulo": "Referência a conferir", "detalhe": ruins[0].mensagem}
    quantas = len(montagem.condicoes)
    partes = [f"{quantas} {'condição' if quantas == 1 else 'condições'}"]
    if copiados:
        partes.append(f"número copiado em {', '.join(copiados)}")
    if padroes_em_uso:
        partes.append(f"valor padrão em {', '.join(padroes_em_uso)}")
    partes.append("alterações não salvas" if not salvo else "salvo")
    partes.append("pré-dimensionamento")
    return {"nivel": "ok", "titulo": "Modelo completo", "detalhe": " · ".join(partes)}


def rastro(grafo: mt.Grafo, resposta: mt.Resposta | None) -> list[str]:
    """``_rastro`` (linha 1119): o caminho de quem decide."""
    if resposta is None or resposta.manda is None:
        return []
    return sorted(mt.ids_ate_o_inicio(grafo, [resposta.manda.condicao.no]))


def numeros_de(
    valores: Mapping[str, float | None], resposta: mt.Resposta | None
) -> dict[sp.Symbol, sp.Float]:
    """``_numeros_de`` (linha 1326): os valores, as letras do meio e a resposta."""
    usados = {k: v for k, v in valores.items() if v is not None}
    if resposta is not None:
        usados = {**usados, **dict(resposta.do_meio), **mt.valores_do_caso(resposta)}
        valor = resposta.adotado or resposta.valor
        if valor is not None:
            usados[resposta.alvo.chave] = valor
    return {g.simbolo_de(k): sp.Float(v) for k, v in usados.items()}


# ---------------------------------------------------------------------------
# A resposta, o quadro e o passo a passo (o que a tela desenhava)
# ---------------------------------------------------------------------------


def quem_manda(resposta: mt.Resposta) -> str:
    """``_quem_manda`` (linha 1812): quem decide, e por quanto."""
    manda = resposta.manda
    if manda is None:
        return ""
    nome = manda.condicao.nome
    texto = f"{nome} é quem decide: nessa medida ela chega ao limite."
    # Defeito 4 corrigido: a mesma condição é o mesmo bloco e o mesmo nome, não só o nome.
    outras = sorted(
        (
            x
            for x in resposta.conferencia
            if (x.no, x.nome) != (manda.condicao.no, nome) and not x.igualdade
        ),
        key=lambda x: x.uso,
        reverse=True,
    )
    if outras:
        texto += (
            f" A seguinte é {outras[0].nome}, com {numero(outras[0].uso * 100.0)} % do limite. "
            f"Para mudar a resposta, é em {nome} que se mexe."
        )
    return texto


def resposta_no_inspetor(
    resposta: mt.Resposta | None, falha: str, montagem: mt.Montagem, u: Unidades
) -> dict[str, str] | None:
    """``_resposta_no_inspetor`` (linha 1383): o quadro da resposta ao lado da prancheta."""
    if falha:
        classe, valor, sub = "erro", "Sem resposta", falha
    elif resposta is None:
        if not montagem.condicoes:
            return None
        classe, valor, sub = (
            "falta",
            "Sem resposta",
            "Escolha a letra pedida no bloco Em função de.",
        )
    elif resposta.valor is not None and resposta.manda is not None:
        classe, valor = "", rg.texto_da_resposta(resposta, u)
        sub = f"Quem manda: {resposta.manda.condicao.nome}."
        if resposta.conferencia_adotada:
            pior = max(resposta.conferencia_adotada, key=lambda linha: linha.uso)
            adotado = com_unidade(resposta.adotado or 0.0, resposta.alvo, u)
            situacao_ = "não passa" if pior.uso > 1.0 + 1e-9 else "passa"
            sub += (
                f" Com {resposta.alvo.texto} = {adotado}: {situacao_}, uso de "
                f"{numero(pior.uso * 100.0)} %."
            )
            if situacao_ == "não passa":
                classe = "erro"
    else:
        nomes = ", ".join(item.texto for item in resposta.faltam)
        classe, valor = "falta", f"{resposta.alvo.texto} em letras"
        sub = f"Para sair o número, preencha {nomes}." if nomes else "A fórmula está mais abaixo."
    return {"classe": classe, "valor": valor, "sub": sub}


def numeros_do_caso_na_formula(resposta: mt.Resposta, u: Unidades) -> str:
    """``_numeros_do_caso_na_formula`` (linha 2316): a legenda da fórmula de um caso a mais."""
    conta = resposta.montagem
    if conta is None or resposta.manda is None or not conta.casos:
        return ""
    caso = resposta.manda.condicao.caso
    proprios = dict(conta.casos).get(caso)
    if not proprios:
        return ""
    textos = [
        f"{grandeza.texto} = {com_unidade(valor, grandeza, u)}"
        for chave, valor in proprios
        if (grandeza := conta.grandeza(chave)) is not None
    ]
    return f"Na fórmula já entraram os números de {caso}: {', '.join(textos)}."


def letras_do_meio(resposta: mt.Resposta, u: Unidades) -> str:
    """``_letras_do_meio`` (linha 2333): as letras que as igualdades fecharam."""
    conta = resposta.montagem
    if not resposta.do_meio or conta is None:
        return ""
    partes = []
    for chave, valor in resposta.do_meio:
        grandeza = conta.grandeza(chave)
        if grandeza is not None:
            partes.append(f"{grandeza.texto} = {com_unidade(valor, grandeza, u)}")
    if partes:
        return (
            "Achadas pelas igualdades da montagem, sem ninguém digitar: " + "; ".join(partes) + "."
        )
    return ""


def resposta_principal(p: Parte, resposta: mt.Resposta, u: Unidades) -> dict[str, Any]:
    """``_resposta`` (linha 2566): o que a tela mostrava sob o título "Resposta".

    Os itens de ``blocos`` estão na ordem em que a tela os desenhava; ``tipo`` diz como:
    ``sucesso``, ``latex``, ``legenda``, ``info`` ou ``titulo``.
    """
    letra_ = letra(resposta.alvo)
    blocos: list[dict[str, str]] = []
    if resposta.valor is not None and resposta.manda is not None:
        blocos.append(
            {
                "tipo": "sucesso",
                "texto": (
                    f"**{rg.texto_da_resposta(resposta, u)}**. "
                    f"Quem manda: {resposta.manda.condicao.nome}."
                ),
            }
        )
        item = resposta.manda
        if item.formula is not None:
            blocos.append({"tipo": "latex", "texto": f"{letra_} = {item.formula.latex}"})
            legenda = numeros_do_caso_na_formula(resposta, u)
            if legenda:
                blocos.append({"tipo": "legenda", "texto": legenda})
        else:
            blocos.append(
                {
                    "tipo": "legenda",
                    "texto": (
                        "Esta equação não tem forma fechada simples: o número veio da conta "
                        "numérica."
                    ),
                }
            )
            blocos.append({"tipo": "latex", "texto": item.equacao})
        meio = letras_do_meio(resposta, u)
        if meio:
            blocos.append({"tipo": "legenda", "texto": meio})
        return {"com_numero": True, "blocos": blocos}
    nomes = ", ".join(item.texto for item in resposta.faltam)
    if nomes:
        blocos.append(
            {"tipo": "info", "texto": f"Fórmula em letras. Para sair o número, preencha {nomes}."}
        )
    for item in resposta.isoladas:
        if item.independente:
            continue
        blocos.append({"tipo": "titulo", "texto": item.condicao.nome})
        if item.formula is not None:
            blocos.append({"tipo": "latex", "texto": f"{letra_} = {item.formula.latex}"})
            if item.com_numeros:
                blocos.append({"tipo": "latex", "texto": f"{letra_} = {item.com_numeros}"})
        else:
            blocos.append(
                {
                    "tipo": "legenda",
                    "texto": "Sem forma fechada simples. Preencha os valores para achar o número.",
                }
            )
            blocos.append({"tipo": "latex", "texto": item.equacao})
    if resposta.faltam and any(i.com_numeros for i in resposta.isoladas):
        blocos.append({"tipo": "legenda", "texto": p.sistema.aviso_da_base})
    return {"com_numero": False, "blocos": blocos}


def quadro(resposta: mt.Resposta, u: Unidades) -> dict[str, Any]:
    """``_quadro`` (linha 2645): a tabela de condições, com a legenda e o aviso do adotado."""
    linhas = []
    # Defeito 4 corrigido: chave (bloco, nome), para nomes repetidos em blocos diferentes.
    conferidas = {(linha.no, linha.nome): linha for linha in resposta.conferencia}
    adotadas = {(linha.no, linha.nome): linha for linha in resposta.conferencia_adotada}
    for item in resposta.isoladas:
        nome = item.condicao.nome
        chave = (item.condicao.no, nome)
        conferida = conferidas.get(chave)
        pede = "não depende" if item.independente else "—"
        if item.valor is not None:
            texto = com_unidade(item.valor, resposta.alvo, u)
            pede = f"{resposta.alvo.texto} {sinal(item.lado)} {texto}"
        linha: dict[str, Any] = {
            "Condição": nome,
            "Pede": pede,
            "Atua": numero(conferida.esquerda) if conferida else "—",
            "Limite": numero(conferida.direita) if conferida else "—",
            "Uso (%)": round(conferida.uso * 100.0, 1) if conferida else None,
        }
        if adotadas:
            adotada = adotadas.get(chave)
            linha["Uso no adotado (%)"] = round(adotada.uso * 100.0, 1) if adotada else None
        linha["Manda"] = "●" if resposta.manda is not None and item is resposta.manda else ""
        # Fora da tabela original: a ligação com o bloco, para o rastreio na prancheta nova.
        linha["_no"] = item.condicao.no
        linhas.append(linha)
    legenda = (
        "Atua e Limite são os dois lados de cada condição, com a resposta no lugar da letra "
        f"pedida. {u.sistema.aviso_da_base}"
    )
    adotado: dict[str, str] | None = None
    if adotadas:
        pior = max(resposta.conferencia_adotada, key=lambda linha: linha.uso)
        texto = com_unidade(resposta.adotado or 0.0, resposta.alvo, u)
        if pior.uso > 1.0 + 1e-9:
            adotado = {
                "tipo": "erro",
                "texto": (
                    f"Com {resposta.alvo.texto} = {texto}, {pior.nome} não passa: uso de "
                    f"{numero(pior.uso * 100.0)} %."
                ),
            }
        else:
            adotado = {
                "tipo": "legenda",
                "texto": (
                    f"Com {resposta.alvo.texto} = {texto}, o maior uso é "
                    f"{numero(pior.uso * 100.0)} %, em {pior.nome}."
                ),
            }
    return {"linhas": linhas, "legenda": legenda, "adotado": adotado}


def passo_a_passo(resposta: mt.Resposta) -> list[dict[str, Any]]:
    """``_passo_a_passo`` (linha 3661): cada condição com as fórmulas que a conta usou."""
    letra_ = letra(resposta.alvo)
    etapas = []
    for item in resposta.isoladas:
        c = item.condicao
        linhas = [
            f"{rotulo} = {sp.latex(mt.limpar(tensao, c.positiva))}"
            for rotulo, tensao in c.tensoes
            if tensao != 0
        ]
        sinal_ = "=" if c.igualdade else "\\le"
        linhas.append(f"{c.letra} = {item.tensao} {sinal_} {sp.latex(c.direita)}")
        etapa: dict[str, Any] = {"condicao": c.nome, "no": c.no, "latex": linhas}
        if item.independente:
            etapa["legenda"] = f"Essa condição não tem {resposta.alvo.texto}."
        elif item.formula is not None:
            etapa["formula"] = f"{letra_} = {item.formula.latex}"
            etapa["formula_texto"] = str(item.formula.expressao)
        else:
            etapa["legenda"] = "Sem forma fechada simples: a raiz vem da conta numérica."
        etapas.append(etapa)
    return etapas


def de_onde_veio(estado: Mapping[str, Any], base: mt.Montagem, u: Unidades) -> list[dict[str, str]]:
    """``_de_onde_veio`` (linha 3681): cada valor, a procedência e quem usa."""
    origens = estado["origens"]
    valores = estado["valores"]
    usos: dict[str, list[str]] = {}
    tipos = {no.id: mb.POR_CHAVE[no.tipo].nome for no in base.grafo.nos}
    for id_, letras in base.letras_do_bloco:
        for letra_ in letras:
            usos.setdefault(letra_, []).append(tipos.get(id_, id_))
    linhas = []
    for item in base.grandezas:
        valor = valores.get(item.chave)
        linhas.append(
            {
                "Letra": item.texto,
                "Grandeza": item.nome,
                "Valor": "—" if valor is None else com_unidade(valor, item, u),
                "De onde veio": origens.get(item.chave, "—") if valor is not None else "—",
                "Blocos que usam": ", ".join(dict.fromkeys(usos.get(item.chave, []))),
            }
        )
    return linhas


def _adotado_na_tela(
    adotado: float | None, alvo_: str | None, base: mt.Montagem, u: Unidades
) -> float | None:
    grandeza = base.grandeza(alvo_) if alvo_ else None
    if adotado is None or grandeza is None:
        return None
    return para_o_campo(adotado, u.fator(grandeza.dimensao), u.deslocamento(grandeza.dimensao))


def hipoteses(p: Parte, base: mt.Montagem) -> list[str]:
    """As hipóteses da conta, como ``tela_do_montador`` as monta (linha 4260)."""
    lista = [PRE_DIMENSIONAMENTO, *base.hipoteses]
    if p.dominio in HIPOTESE_DA_PARTE:
        lista.insert(1, HIPOTESE_DA_PARTE[p.dominio])
    return lista


# ---------------------------------------------------------------------------
# A sequência da tela (tela_do_montador, linhas 4086-4307)
# ---------------------------------------------------------------------------


def preparar_conta(
    p: Parte, estado: dict[str, Any]
) -> tuple[mt.Grafo, mt.Montagem, mt.Montagem, str | None, tuple[str, ...]]:
    """Prepara a mesma montagem para resolver e para explorar a resposta."""
    iniciar(p, estado)
    estado.setdefault("origens", {})
    estado.setdefault("padroes", {})
    estado.setdefault("valores", {})
    grafo = mt.grafo_de_dados(estado["grafo"])
    base = mt.montar(grafo)
    acompanhar_os_blocos(estado, base)
    preencher_copias(estado, base)
    sincronizar_valores(estado, base)
    alvo_ = alvo(estado, base)
    estado["campos"] = {item.chave: item.dimensao for item in base.grandezas}
    if alvo_ is not None and base.condicoes and p.dominio == mb.SOLIDOS:
        caso_base, casos = mcs.para_a_conta(estado.get("casos"))
        if casos:
            conta, avisos = mt.com_casos(base, estado["valores"], alvo_, caso_base, casos)
            return grafo, base, conta, alvo_, avisos
    return grafo, base, base, alvo_, ()


def resolver(
    p: Parte,
    estado: Mapping[str, Any],
    base: mt.Montagem,
    conta: mt.Montagem,
    alvo_: str | None,
) -> tuple[mt.Resposta | None, str]:
    if alvo_ is None or not base.condicoes:
        return None, ""
    try:
        return mt.isolar(conta, alvo_, estado["valores"], estado.get("adotado")), ""
    except ValueError as erro:
        return None, str(erro)
    except (ArithmeticError, RecursionError, TypeError, LookupError, AttributeError) as erro:
        if dg.levantar_erros():
            raise
        log.exception("%s › Resposta", p.titulo)
        return None, (
            "O programa não conseguiu fechar esta conta com os valores e as ligações de agora. "
            "Confira os números (zero, negativo ou muito fora de escala) e a letra pedida "
            f"(ref. {dg.referencia_da_falha(erro)})."
        )


def _o_que_mudou(
    de: Mapping[str, Any], para: Mapping[str, Any], base: mt.Montagem, u: Unidades
) -> str:
    """Descrição da restauração, na ordem de relevância da tela original."""
    m = mh.mudanca(de, para)
    blocos_de = mh.blocos(de.get("grafo") or {})
    blocos_para = mh.blocos(para.get("grafo") or {})

    def nome(no: Mapping[str, Any]) -> str:
        if no.get("tipo") == mt.CONJUNTO:
            return str(no.get("nome") or "Conjunto")
        bloco = mb.POR_CHAVE.get(str(no.get("tipo")))
        return str(bloco.nome) if bloco else "Bloco"

    if m.tipos or len(m.entraram) + len(m.sairam) > 2 or (m.entraram and m.sairam):
        return "a montagem voltou como estava"
    if m.entraram or m.sairam:
        return " e ".join(
            [
                *(f"o bloco {nome(blocos_para[i])} voltou" for i in m.entraram),
                *(f"o bloco {nome(blocos_de[i])} saiu" for i in m.sairam),
            ]
        )
    partes = []
    valores = para.get("valores") or {}
    mudaram = [(c, g_) for c in m.valores if (g_ := base.grandeza(c)) is not None]
    if 0 < len(mudaram) <= 2:
        for chave, grandeza in mudaram:
            valor = valores.get(chave)
            if valor is None:
                partes.append(f"{grandeza.texto} ficou como letra")
            else:
                partes.append(f"{grandeza.texto} voltou a {com_unidade(valor, grandeza, u)}")
    elif mudaram:
        partes.append(f"{len(mudaram)} valores voltaram como eram")
    elif m.origens:
        origens = para.get("origens") or {}
        textos = ", ".join(
            g_.texto if (g_ := base.grandeza(c)) is not None else c for c in m.origens
        )
        varios = len(m.origens) > 1
        if any(mh.copiada(origens.get(c)) for c in m.origens):
            marcado = "voltaram a ficar marcados" if varios else "voltou a ficar marcado"
            partes.append(f"{textos} {marcado} como cópia")
        else:
            partes.append(f"{textos} {'ficaram conferidos' if varios else 'ficou conferido'}")
    if m.alvo:
        alvo_ = base.grandeza(str(para.get("alvo") or ""))
        partes.append(
            f"a letra pedida voltou a {alvo_.texto}" if alvo_ else "a letra pedida voltou"
        )
    elif m.adotado:
        partes.append("o valor adotado voltou")
    if m.opcoes:
        partes.append(f"a escolha do bloco {nome(blocos_para[m.opcoes[0]])} voltou")
    elif m.fios:
        partes.append("a ligação voltou como era")
    if not partes and m.lugares:
        partes.append("os blocos voltaram ao lugar")
    return " e ".join(partes[:2])


def avaliar(
    p: Parte,
    estado: dict[str, Any],
    *,
    projeto: Mapping[str, Any] | None = None,
    assinatura_salva: str | None = None,
    incluir_editores: bool = False,
    restauracao: RestauracaoDoHistorico | None = None,
) -> dict[str, Any]:
    """Faz a conta da montagem como a tela fazia a cada rodada e devolve tudo o que ela mostrava.

    ``estado`` é alterado no lugar, como o ``st.session_state`` era: letras novas ganham o padrão,
    os números seguem os blocos, a cópia recebe os números do original e a letra pedida é
    escolhida quando falta. As etapas de histórico (``_registrar_historia``,
    ``_contar_o_que_andou``) não estão aqui: desfazer e refazer são do editor no navegador.
    """
    grafo, base, conta, alvo_, avisos_dos_casos = preparar_conta(p, estado)
    u = unidades_do_estado(p, estado)
    dados = estado["grafo"]
    resposta, falha = resolver(p, estado, base, conta, alvo_)
    diagnosticos = rg.conferir_referencias(grafo, projeto, p.dominio, u)
    doc = rg.documento(
        p.dominio,
        dados,
        estado["valores"],
        estado["origens"],
        alvo_,
        estado.get("adotado"),
        estado["unidades"],
        estado.get("casos"),
    )
    assinatura = rg.assinatura(doc)
    salvo = assinatura_salva == assinatura
    padroes_em_uso = [
        item.texto
        for item in base.grandezas
        if estado["origens"].get(item.chave) == PADRAO_DO_PROGRAMA
        and estado["valores"].get(item.chave) is not None
        and item.chave != alvo_
    ]
    copiados = [
        item.texto
        for item in base.grandezas
        if mh.copiada(estado["origens"].get(item.chave))
        and estado["valores"].get(item.chave) is not None
        and item.chave != alvo_
    ]
    erros = dict(base.erros)
    for diagnostico in diagnosticos:
        if diagnostico.situacao != rg.EM_DIA:
            erros[diagnostico.no] = diagnostico.mensagem
    faces_, luzes = faces(
        grafo,
        dados,
        base,
        resposta,
        estado["valores"],
        alvo_,
        u,
        numeros_de(estado["valores"], resposta),
    )
    marcas = {
        "erros": erros,
        "faces": faces_,
        "luzes": luzes,
        "situacao": situacao(
            grafo, base, resposta, falha, diagnosticos, padroes_em_uso, salvo, copiados
        ),
        "rastro": rastro(grafo, resposta),
        "campos": campos_do_cartao(base, estado["valores"], estado["origens"], alvo_, u),
    }
    avisos = [{"tipo": "alerta", "texto": a} for a in base.alertas]
    if falha:
        avisos.append({"tipo": "erro", "texto": falha})
    if not base.condicoes or alvo_ is None:
        for _, erro_do_bloco in base.erros:
            avisos.append({"tipo": "alerta", "texto": erro_do_bloco})
    resultado: dict[str, Any] = {
        "assinatura": assinatura,
        "documento": doc,
        "marcas": marcas,
        "resposta_no_inspetor": resposta_no_inspetor(resposta, falha, base, u),
        "alvo": alvo_,
        "opcoes_de_alvo": [
            {"chave": i.chave, "texto": i.texto, "nome": i.nome, "dimensao": i.dimensao}
            for i in opcoes_de_alvo(base)
        ],
        "avisos": avisos,
        "avisos_dos_casos": list(avisos_dos_casos),
        "hipoteses": hipoteses(p, base),
        "de_onde_veio": de_onde_veio(estado, base, u),
        "condicoes": len(base.condicoes),
        "resposta": None,
        # Fora da tela original (lá o campo convertia sozinho): o adotado na unidade da tela.
        "adotado_na_tela": _adotado_na_tela(estado.get("adotado"), alvo_, base, u),
    }
    if incluir_editores:
        resultado["editores_de_eixo"] = eixo.editores(grafo, base, resposta, u, estado["valores"])
        if p.dominio == mb.SOLIDOS:
            resultado["editor_de_casos"] = _editor_de_casos(estado, base, alvo_, resposta, u)
    if restauracao:
        descricao = _o_que_mudou(restauracao.estado_anterior, estado, base, u)
        feito = "Desfeito" if restauracao.operacao == "desfazer" else "Refeito"
        resultado["mensagem_do_historico"] = f"{feito}: {descricao}." if descricao else f"{feito}."
    if resposta is not None:
        resultado["resposta"] = {
            "texto": rg.texto_da_resposta(resposta, u) if resposta.valor is not None else "",
            "valor": resposta.valor,
            "valor_na_tela": (
                None
                if resposta.valor is None
                else u.da_base(resposta.alvo.dimensao, resposta.valor)
            ),
            "unidade": u.rotulo(resposta.alvo.dimensao),
            "sentido": resposta.sentido,
            "alvo": {
                "chave": resposta.alvo.chave,
                "texto": resposta.alvo.texto,
                "nome": resposta.alvo.nome,
                "dimensao": resposta.alvo.dimensao,
            },
            "adotado": resposta.adotado,
            "manda": (
                None
                if resposta.manda is None
                else {"nome": resposta.manda.condicao.nome, "no": resposta.manda.condicao.no}
            ),
            "quem_manda": quem_manda(resposta),
            "invalidos": list(resposta.invalidos),
            "alertas": list(resposta.alertas),
            "materiais": list(resposta.materiais),
            "faltam": [i.texto for i in resposta.faltam],
            "principal": resposta_principal(p, resposta, u),
            "quadro": quadro(resposta, u),
            "passo_a_passo": passo_a_passo(resposta),
            "conferencia": [
                {
                    "nome": x.nome,
                    "esquerda": x.esquerda,
                    "direita": x.direita,
                    "uso": x.uso,
                    "no": x.no,
                    "igualdade": x.igualdade,
                }
                for x in resposta.conferencia
            ],
        }
    return resultado
