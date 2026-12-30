"""O parecer do estudo calculado aqui: as contas são as da Análise de peças; muda o que se diz da origem dos números.

Três travas ficam sempre separadas: rodou (sem isso não há resultado), fechou (a resposta refeita bate com a carga) e malha
conferida. Nenhuma delas quer dizer que a peça é segura.
"""

from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.calculo.fea import analise, parecer
from app.calculo.fea.verificacoes import num, pct
from app.calculo.gbcad import conferencia
from app.schemas import gbcad as g
from app.schemas import resultados_fea as s

#: Conferem arquivo importado: unidade do cabeçalho, faces que faltaram na exportação e o FOS de outro programa.
_SO_DE_ARQUIVO = frozenset({"fos", "material", "lei", "cobertura", "unidades"})
_CASOS = Path(__file__).with_name("casos_do_motor.json")

HIPOTESES = [
    "Estática linear: material elástico, isotrópico e homogêneo, deslocamentos pequenos e um corpo só. O escoamento é verificado, mas não "
    "redistribui a tensão.",
    "O desenho, a malha e as cargas são do GB CAD. A solução é do CalculiX e foi refeita pelo programa a partir dos deslocamentos.",
    "A tensão em cada nó é a média dos elementos que chegam nele. Máximos e verificações usam esse valor; a interpolação serve só para "
    "colorir o 3D.",
    "Engaste e canto vivo reentrante concentram tensão sem limite: o pico cresce quanto mais fina a malha.",
]
REFERENCIAS = [
    "Dhondt, G. CalculiX CrunchiX User's Manual, versão 2.24: elemento C3D10",
    "Schöberl, J. NETGEN: an advancing front 2D/3D-mesh generator based on abstract rules. Comput. Vis. Sci., 1997",
    "Roache, P. J. Verification and Validation in Computational Science and Engineering. Hermosa, 1998: GCI",
]


def _refeita(r: g.ResumoDaSimulacao) -> s.VerificacaoFea:
    return s.VerificacaoFea(
        codigo="refeita", titulo="Resposta refeita pelo programa", status="PASS", obrigatoria=False, natureza="controle", regra="GBCAD-01", revisao="1",
        equacao="K · u = F, com K refeita a partir da malha", utilizacao=max(
            r.energia_pct / conferencia.ENERGIA_PCT, r.forcas_pct / conferencia.FORCAS_PCT, r.tensoes_pct / conferencia.TENSOES_PCT),
        substituicao=f"energia: {pct(r.energia_pct, 4)} (até {pct(conferencia.ENERGIA_PCT, 1)}); forças nos nós: {pct(r.forcas_pct, 4)} (até "
                     f"{pct(conferencia.FORCAS_PCT, 1)}); tensões: {pct(r.tensoes_pct, 3)} (até {pct(conferencia.TENSOES_PCT, 1)})",
        texto="As forças internas e as tensões foram refeitas a partir dos deslocamentos do CalculiX, por código independente, e fecham com a "
              "carga. A resposta que não fecha é recusada antes de virar resultado.")


def analisar(estudo: s.EstudoFea, resumo: g.ResumoDaSimulacao, carregar: analise.Carregar) -> s.ResultadoFea:
    resultado = analise.analisar(estudo, carregar)
    for r in resultado.rodadas:
        r.verificacoes = [v for v in r.verificacoes if v.codigo not in _SO_DE_ARQUIVO]
        for v in r.verificacoes:
            if v.codigo == "qualidade":
                v.referencia = "razão de aspecto: maior aresta sobre a menor altura do elemento, com 1 no tetraedro regular"
            if v.codigo == "convergencia" and v.status == "NOT_EVALUATED":
                v.texto = ("Só há uma malha. O pico ainda pode subir com uma malha mais fina: sem comparar três tamanhos, o valor não está "
                           "conferido.")
                v.proxima_acao = "Calcule com tamanhos menores e compare o pico."
            if v.codigo == "deslocamento" and v.status == "NOT_EVALUATED":
                v.proxima_acao = "Informe o limite de deslocamento."
        r.verificacoes.append(_refeita(resumo))
        # O inventário e as pendências pedem exportações do SolidWorks: aqui o arquivo é um só, e sempre completo.
        r.inventario, r.cobertura, r.pendencias = [], None, []
        r.roteiro = parecer.roteiro(r)
        for p in r.roteiro:
            p.onde = "GB CAD › Simulação"
    resultado.hipoteses = [*HIPOTESES, *(h for h in resultado.hipoteses if h.startswith(("Análise linear", "Origem dos dados")))]
    resultado.referencias = REFERENCIAS
    resultado.motor = {"metodo": "Elementos finitos no GB CAD", "versao": resultado.motor["versao"]}
    return resultado


@lru_cache(maxsize=1)
def casos_do_motor() -> dict[str, Any]:
    """As peças com conta fechada, calculadas pela cadeia inteira. O teste automático refaz e compara com este registro."""
    lido: dict[str, Any] = json.loads(_CASOS.read_text(encoding="utf-8"))
    return lido


def _quatro(valor: float, unidade: str) -> str:
    """Quatro algarismos significativos: o deslocamento pequeno também aparece."""
    return f"{num(valor, max(0, 3 - math.floor(math.log10(abs(valor)))))} {unidade}"


def linhas_dos_casos() -> list[list[str]]:
    return [[c["caso"], i["o_que"], _quatro(i["conta"], i["unidade"]), _quatro(i["programa"], i["unidade"]),
             pct(100 * (i["programa"] / i["conta"] - 1), 2)] for c in casos_do_motor()["casos"] for i in c["itens"]]
