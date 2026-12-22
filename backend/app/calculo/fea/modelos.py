"""Modelos de escopo: o escopo, os critérios e os limites de uma peça, para aplicar a estudos novos.

O programa traz o da chave de contra-aperto (Rev. C); o engenheiro grava os seus no projeto. O estudo guarda o modelo como
estava ao ser aplicado, e o memorial mostra o que mudou depois.
"""

from __future__ import annotations

from typing import Any

from app.calculo.fea.verificacoes import num
from app.schemas import resultados_fea as s

CHAVE_REV_C = "programa:chave-de-contra-aperto-rev-c"

#: Os modelos que vêm com o programa. Os limites são os propostos no memorial da ferramenta e precisam da aprovação do responsável.
DO_PROGRAMA: dict[str, s.ModeloDeEscopo] = {
    CHAVE_REV_C: s.ModeloDeEscopo(
        nome="Chave de contra-aperto", revisao="Rev. C",
        descricao="Critérios C1 a C7 do memorial da ferramenta, limite plástico de 5 % e verificação na carga de verificação. "
                  "A justificativa do limite plástico fica para o responsável preencher.",
        escopo=s.EscopoDoEstudo(peca="Chave de contra-aperto",
                                uso="Contra-aperto de porca, com a carga nominal repetida em operação e a carga de verificação do memorial.",
                                combinacoes="Torque nominal em ciclos de carga e alívio; torque de verificação em rampa.",
                                modos=["plastico", "local"]),
        criterios=s.Criterios(),
        projeto=s.CriteriosDoProjeto(usar=True),
    ),
}

_ROTULOS: dict[str, str] = {
    "escopo.peca": "Peça", "escopo.uso": "Uso previsto", "escopo.combinacoes": "Combinações de carga", "escopo.modos": "Modos de falha",
    "escopo.responsavel": "Responsável", "escopo.justificativa_plastica": "Justificativa do limite plástico",
    "escopo.fadiga": "Resultado da fadiga", "escopo.evidencia_da_fadiga": "Evidência da fadiga", "escopo.convergencia": "Convergência exigida",
    "escopo.justificativa_da_fadiga": "Justificativa da vida à fadiga",
    "criterios.fs_requerido": "FS requerido", "criterios.limite_plastico_pct": "Limite plástico [%]",
    "criterios.limite_deslocamento_mm": "Limite de deslocamento [mm]", "criterios.tolerancia_material_pct": "Tolerância do material [%]",
    "criterios.tolerancia_equilibrio_pct": "Tolerância do equilíbrio [%]", "criterios.tolerancia_entre_malhas_pct": "Tolerância entre malhas [%]",
    "criterios.raio_do_pico_mm": "Raio do pico [mm]", "criterios.ciclos_exigidos": "Ciclos exigidos",
    "criterios.limite_de_dano_pct": "Limite de dano à fadiga [%]", "criterios.fator_de_fadiga_requerido": "Fator de carga à fadiga exigido",
    "projeto.usar": "Critérios C1 a C7 ligados", "projeto.peca": "Peça dos critérios C1 a C7", "projeto.revisao": "Revisão dos critérios",
    "projeto.acomodacao_mm": "C1 acomodação [mm]", "projeto.abertura_residual_mm": "C2 abertura residual [mm]",
    "projeto.sobrecarga": "C3 sobrecarga", "projeto.pino_diametro_mm": "C4 diâmetro do pino [mm]", "projeto.pino_fy_MPa": "C4 fy do pino [MPa]",
    "projeto.gama_q": "C4 γQ", "projeto.gama_a1": "C4 γa1", "projeto.entre_cantos_mm": "C5 entre cantos [mm]",
    "projeto.boca_inicial_mm": "C5 boca inicial [mm]", "projeto.engajamento_minimo": "C5 engajamento mínimo",
    "projeto.prototipo": "C6 protótipo", "projeto.evidencia_do_prototipo": "C6 evidência", "projeto.equilibrio_pct": "C7 equilíbrio [%]",
}

_MODOS = {"elastico": "resposta elástica", "plastico": "deformação plástica", "local": "falha local", "fadiga": "fadiga",
          "deslocamento": "deslocamento"}

#: O que é do estudo, e não da peça: não conta como mudança em relação ao modelo.
_DO_ESTUDO = {"projeto.pares"}


def _texto(valor: Any) -> str:
    if valor is None or valor == "":
        return "—"
    if isinstance(valor, bool):
        return "sim" if valor else "não"
    if isinstance(valor, int | float):
        texto = num(float(valor), 3)
        return texto.rstrip("0").rstrip(",") if "," in texto else texto
    if isinstance(valor, list):
        return ", ".join(_MODOS.get(str(x), str(x)) for x in valor) or "—"
    return str(valor)


def diferencas(estudo: s.EstudoFea) -> list[tuple[str, str, str]]:
    """O que o estudo mudou em relação ao modelo aplicado: (item, no modelo, no estudo)."""
    m = estudo.modelo
    if m is None:
        return []
    saida = []
    for parte in ("escopo", "criterios", "projeto"):
        antes, agora = getattr(m, parte).model_dump(), getattr(estudo, parte).model_dump()
        for campo, valor in antes.items():
            chave = f"{parte}.{campo}"
            if chave in _DO_ESTUDO:
                continue
            novo = agora.get(campo)
            if isinstance(valor, list) and isinstance(novo, list) and sorted(map(str, valor)) == sorted(map(str, novo)):
                continue
            if novo != valor:
                saida.append((_ROTULOS.get(chave, chave), _texto(valor), _texto(novo)))
    return saida


def do_estudo(estudo: s.EstudoFea, nome: str, revisao: str = "", descricao: str = "") -> s.ModeloDeEscopo:
    """O modelo que um estudo vira ao ser gravado como modelo: sem os pares de nós, que são da malha."""
    return s.ModeloDeEscopo(nome=nome, revisao=revisao, descricao=descricao, escopo=estudo.escopo, criterios=estudo.criterios,
                            projeto=estudo.projeto.model_copy(update={"pares": []}))


def aplicar(estudo: s.EstudoFea, modelo: s.ModeloDeEscopo, id_: str) -> s.EstudoFea:
    """Troca escopo, critérios e limites pelos do modelo. Os pares de nós do estudo ficam."""
    projeto = modelo.projeto.model_copy(update={"pares": list(estudo.projeto.pares)}, deep=True)
    return estudo.model_copy(update={
        "escopo": modelo.escopo.model_copy(deep=True), "criterios": modelo.criterios.model_copy(deep=True), "projeto": projeto,
        "modelo": s.ModeloAplicado(id=id_, **modelo.model_dump()),
    })
