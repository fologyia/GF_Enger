"""Blocos e modelos do Montador que nasceram no Studio: parafusos, soldas, mola, barras, colunas e pinos.

O núcleo copiado (``backend/core``) não se edita. O que falta nele entra aqui, pelo mesmo caminho que
as partes do Montador usam para acrescentar blocos (``montador_blocos.registrar``), e os modelos
entram no dicionário de modelos por nome (``montador_modelos.POR_NOME``) quando o motor é preparado
(``nucleo.preparar``). A conta continua a do motor: montar o grafo e isolar a letra pedida.

As contas seguem o mesmo jeito do bloco de pino do núcleo: estática, com o coeficiente ``n`` sobre o
escoamento e o corte a 0,577·S_y (von Mises).
"""

from __future__ import annotations

from typing import Any

import sympy as sp

from core import montador_blocos as mb
from core import montador_grandezas as g
from core import montador_modelos as mm
from core.montador_blocos import (
    CONDICAO,
    GRUPO_LIGACOES,
    GRUPO_OUTROS,
    MATERIAL,
    VALOR,
    Bloco,
    Condicao,
    Contexto,
    Opcao,
    Porta,
)
from core.montador_grandezas import FORCA, MEDIDA, MOMENTO, PURO, TENSAO, Grandeza
from core.montador_ligacoes import BORDA, F_LIGACAO, N_PINOS, SY_CHAPA, T_CHAPA
from core.montador_secoes import Validade

_FATOR_CORTE = sp.Rational(577, 1000)  # 1/√3, como no bloco de pino do núcleo
_GARGANTA = sp.Rational(707, 1000)  # garganta do filete a 45°: 0,707 da perna

D_PARAFUSO = Grandeza(
    "d_b", "d_b", "Diâmetro do parafuso", MEDIDA, "O diâmetro nominal: M12 tem d_b = 12 mm."
)
PASSO = Grandeza(
    "p_r",
    "p_r",
    "Passo da rosca",
    MEDIDA,
    "Rosca métrica grossa: M8 1,25 · M10 1,5 · M12 1,75 · M16 2 · M20 2,5 · M24 3 mm.",
)
T_MINIMA = Grandeza(
    "t_m",
    "t_m",
    "Espessura que segura o parafuso",
    MEDIDA,
    "A menor espessura que recebe a força inteira do parafuso: em corte simples, a chapa mais "
    "fina; em corte duplo, a do meio ou as duas de fora somadas, a que for menor.",
)
SY_PARAFUSO = Grandeza(
    "S_y_b",
    "S_y,b",
    "Escoamento do parafuso",
    TENSAO,
    "Classe 4.6: 240 MPa · 5.8: 400 MPa · 8.8: 640 MPa · 10.9: 900 MPa · 12.9: 1080 MPa.",
)
PERNA = Grandeza(
    "h_s", "h_s", "Perna do filete", MEDIDA, "O lado do triângulo da solda; a garganta é 0,707·h_s."
)
L_CORDAO = Grandeza(
    "L_s", "L_s", "Comprimento de cada cordão", MEDIDA, "O comprimento útil de um cordão de solda."
)
N_CORDOES = Grandeza(
    "n_s", "n_s", "Número de cordões", PURO, "Quantos cordões iguais dividem a força.", 2.0,
    minimo=1.0,
)
D_CORDOES = Grandeza(
    "d_s",
    "d_s",
    "Distância entre os cordões",
    MEDIDA,
    "De um cordão ao outro, medida na direção da flexão (a altura da peça soldada).",
)
BRACO_SOLDA = Grandeza(
    "e_s", "e_s", "Braço da força", MEDIDA, "Da linha da solda até a linha da força."
)
SY_SOLDA = Grandeza(
    "S_y_s",
    "S_y,s",
    "Escoamento da solda",
    TENSAO,
    "O menor entre o eletrodo e a peça. Eletrodo E60: 345 MPa · E70: 393 MPa · E80: 462 MPa.",
)

N_LINHA = Grandeza(
    "n_b", "n_b", "Parafusos na linha", PURO,
    "Quantos parafusos iguais, numa linha só, dividem a força e o giro dela.", 3.0, minimo=2.0,
)
PASSO_DA_LINHA = Grandeza(
    "s_b", "s_b", "Distância entre parafusos", MEDIDA, "De um parafuso ao vizinho, ao longo da linha."
)
BRACO_DO_GRUPO = Grandeza(
    "e_b", "e_b", "Braço da força", MEDIDA,
    "Da linha dos parafusos até a linha da força, medido de través.",
)
D_CORDAO = Grandeza(
    "D_s", "D_s", "Diâmetro do cordão", MEDIDA,
    "O diâmetro do tubo ou do eixo em volta do qual o cordão dá a volta inteira.",
)
F_MOLA = Grandeza("F_m", "F_m", "Força na mola", FORCA, "A maior força que a mola recebe em uso.")
D_MEDIO = Grandeza(
    "D_m", "D_m", "Diâmetro médio da mola", MEDIDA,
    "Do centro do arame de um lado ao centro do arame do outro: o externo menos um arame.",
)
D_ARAME = Grandeza("d_w", "d_w", "Diâmetro do arame", MEDIDA, "O arame redondo da mola.")
ESPIRAS = Grandeza(
    "N_a", "N_a", "Espiras ativas", PURO,
    "As espiras que trabalham. Pontas assentadas e esmerilhadas não contam: ativas = total − 2.",
    8.0, minimo=1.0,
)
CURSO = Grandeza(
    "y_m", "y_m", "Curso disponível", MEDIDA,
    "Quanto a mola pode encolher com a força máxima, até a folga que o projeto deixa.",
)
FRACAO_TORCAO = Grandeza(
    "f_sy", "f_sy", "Fração de S_ut no cisalhamento", PURO,
    "O cisalhamento que o arame aguenta, em fração de S_ut (Shigley, tab. 10-6, sem "
    "pré-assentamento): corda de piano e trefilado 0,45 · temperado em óleo e liga 0,50 · inox 0,35.",
    0.45, maximo=1.0,
)

_ENTRA_FORCA = Porta("F_lig", "F", VALOR, g.FORCA)
_MATERIAL = Porta("material", "Material", MATERIAL)
_SAI_CONDICAO = Porta("condicao", "Condição", CONDICAO)

ROSCA_FORA = "Rosca fora do plano de corte"
ROSCA_DENTRO = "Rosca no plano de corte"
_OPCAO_PLANOS = Opcao(
    "planos",
    "Planos de corte",
    "Corte simples é 1 plano (duas chapas); corte duplo, 2 (a chapa do meio entre duas).",
    ("1", "2"),
    "1",
)
_OPCAO_ROSCA = Opcao(
    "rosca",
    "Onde passa o corte",
    "No corpo liso vale a área do diâmetro nominal; na rosca, a área do núcleo, que é menor.",
    (ROSCA_FORA, ROSCA_DENTRO),
    ROSCA_DENTRO,
)
SOLDA_DIRETA = "Força direta, ao longo dos cordões"
SOLDA_COM_BRACO = "Força com braço, cordões em cima e embaixo"
_OPCAO_SOLDA = Opcao(
    "carga",
    "Como a força chega",
    "Direta: a força passa pela garganta sem girar a peça. Com braço: dois cordões iguais, um em "
    "cima e outro embaixo da peça em balanço, levam a cortante e o momento F·e.",
    (SOLDA_DIRETA, SOLDA_COM_BRACO),
    SOLDA_DIRETA,
)


def _escoamento(c: Contexto, grandeza: Grandeza) -> sp.Expr:
    material = c.material()
    return material.sy if material else c.letra(grandeza, fixa=True)


def _parafuso_corte(c: Contexto) -> dict[str, Any]:
    planos = int(c.opcoes.get("planos", "1"))
    rosca = c.opcoes.get("rosca", ROSCA_DENTRO) == ROSCA_DENTRO
    forca = c.letra(F_LIGACAO, "F_lig")
    parafusos = c.letra(N_PINOS, fixa=True)
    d = c.letra(D_PARAFUSO)
    t = c.letra(T_MINIMA)
    e = c.letra(BORDA)
    sy = _escoamento(c, SY_PARAFUSO)
    sy_chapa = c.letra(SY_CHAPA, fixa=True)
    n = c.letra(g.FS, fixa=True)
    area = _area_ao_corte(c, d, rosca)
    por_parafuso = forca / parafusos
    v = por_parafuso / planos
    feitas = (
        Validade(e - d / 2, "O furo precisa ficar dentro da chapa: a distância à borda passa de d/2."),
    )
    c.hipoteses += [
        "A força se divide por igual entre os parafusos e, em cada um, entre os planos de corte.",
        "Ligação por contato (sem contar o atrito da pré-carga). Corte a 0,577·S_y. Carga estática.",
        "Na rosca vale a área do núcleo, d₃ = d − 1,2269·p (ISO 724)." if rosca else
        "O corte passa no corpo liso do parafuso: área do diâmetro nominal.",
    ]
    return {
        "condicao": [
            Condicao(
                "Cisalhamento no parafuso", "Parafuso", v / area, _FATOR_CORTE * sy / n,
                "\\tau_{b}", validade=feitas,
            ),
            Condicao(
                "Esmagamento na chapa", "Chapa", por_parafuso / (d * t), sy_chapa / n,
                "p_{c}", validade=feitas,
            ),
            Condicao(
                "Rasgamento até a borda", "Chapa", por_parafuso / (2 * t * (e - d / 2)),
                _FATOR_CORTE * sy_chapa / n, "\\tau_{r}", validade=feitas,
            ),
        ]
    }


def _parafuso_tracao(c: Contexto) -> dict[str, Any]:
    forca = c.letra(F_LIGACAO, "F_lig")
    parafusos = c.letra(N_PINOS, fixa=True)
    d = c.letra(D_PARAFUSO)
    passo = c.letra(PASSO)
    sy = _escoamento(c, SY_PARAFUSO)
    n = c.letra(g.FS, fixa=True)
    area = sp.pi * (d - sp.Rational(9382, 10000) * passo) ** 2 / 4  # área resistente A_t, ISO 898
    c.hipoteses += [
        "A força se divide por igual entre os parafusos, alinhada com o eixo deles.",
        "Área resistente da rosca A_t = π/4·(d − 0,9382·p)² (ISO 898-1). Carga estática, sem contar "
        "a pré-carga: para junta apertada e fadiga, use Juntas aparafusadas.",
    ]
    return {
        "condicao": [
            Condicao(
                "Tração na rosca", "Parafuso", forca / (parafusos * area), sy / n, "\\sigma_{t}",
            ),
        ]
    }


def _solda_filete(c: Contexto) -> dict[str, Any]:
    com_braco = c.opcoes.get("carga", SOLDA_DIRETA) == SOLDA_COM_BRACO
    forca = c.letra(F_LIGACAO, "F_lig")
    h = c.letra(PERNA)
    comprimento = c.letra(L_CORDAO)
    sy = _escoamento(c, SY_SOLDA)
    n = c.letra(g.FS, fixa=True)
    garganta = _GARGANTA * h
    limite = _FATOR_CORTE * sy / n
    c.hipoteses += [
        "Filete de pernas iguais a 45°: a tensão vale na garganta, 0,707·h_s.",
        "Tensão média na garganta e corte a 0,577·S_y, como na resistência dos materiais. Carga "
        "estática.",
    ]
    if not com_braco:
        cordoes = c.letra(N_CORDOES, fixa=True)
        return {
            "condicao": [
                Condicao(
                    "Cisalhamento na garganta", "Solda", forca / (garganta * cordoes * comprimento),
                    limite, "\\tau_{s}",
                ),
            ]
        }
    distancia = c.letra(D_CORDOES)
    braco = c.letra(BRACO_SOLDA)
    primario = forca / (2 * garganta * comprimento)
    # Dois cordões de comprimento b, afastados de d: I_u = b·d²/2 e τ'' = M·(d/2)/(0,707·h·I_u).
    secundario = forca * braco / (garganta * comprimento * distancia)
    c.hipoteses.append(
        "Dois cordões horizontais iguais, um em cima e outro embaixo: I_u = L_s·d_s²/2. A cortante "
        "se divide pelos dois, e o momento F·e_s soma em quadratura."
    )
    return {
        "condicao": [
            Condicao(
                "Cortante e momento na garganta", "Solda",
                sp.sqrt(primario**2 + secundario**2), limite, "\\tau_{s}",
            ),
        ]
    }


def _area_ao_corte(c: Contexto, d: sp.Expr, rosca: bool) -> sp.Expr:
    if rosca:
        passo = c.letra(PASSO)
        return sp.pi * (d - sp.Rational(122687, 100000) * passo) ** 2 / 4  # núcleo d₃, ISO 724
    return sp.pi * d**2 / 4


def _parafuso_excentrico(c: Contexto) -> dict[str, Any]:
    planos = int(c.opcoes.get("planos", "1"))
    rosca = c.opcoes.get("rosca", ROSCA_DENTRO) == ROSCA_DENTRO
    forca = c.letra(F_LIGACAO, "F_lig")
    quantos = c.letra(N_LINHA, fixa=True)
    passo = c.letra(PASSO_DA_LINHA)
    braco = c.letra(BRACO_DO_GRUPO)
    d = c.letra(D_PARAFUSO)
    t = c.letra(T_MINIMA)
    sy = _escoamento(c, SY_PARAFUSO)
    sy_chapa = c.letra(SY_CHAPA, fixa=True)
    n = c.letra(g.FS, fixa=True)
    area = _area_ao_corte(c, d, rosca)
    direta = forca / quantos
    # Método elástico: F'' = M·r/Σr². Na linha de n parafusos a s: r_máx = s·(n − 1)/2 e
    # Σr² = s²·n·(n² − 1)/12, então F'' = 6·F·e/(s·n·(n + 1)) no parafuso da ponta.
    giro = 6 * forca * braco / (passo * quantos * (quantos + 1))
    pior = sp.sqrt(direta**2 + giro**2)
    c.hipoteses += [
        "Método elástico: a chapa é rígida, a força se divide por igual (F/n) e o momento F·e "
        "vai a cada parafuso na proporção da distância ao centro do grupo.",
        "Os parafusos estão numa linha na direção da força: a parte do giro fica de través e as "
        "duas somam em quadratura no parafuso da ponta, o mais carregado.",
        "Ligação por contato, corte a 0,577·S_y, carga estática.",
        "Na rosca vale a área do núcleo, d₃ = d − 1,2269·p (ISO 724)." if rosca else
        "O corte passa no corpo liso do parafuso: área do diâmetro nominal.",
    ]
    return {
        "condicao": [
            Condicao(
                "Cisalhamento no parafuso mais carregado", "Parafuso", pior / (planos * area),
                _FATOR_CORTE * sy / n, "\\tau_{b}",
            ),
            Condicao(
                "Esmagamento na chapa", "Chapa", pior / (d * t), sy_chapa / n, "p_{c}",
            ),
        ]
    }


def _solda_circular(c: Contexto) -> dict[str, Any]:
    torque = c.letra(g.T, "T")
    momento = c.letra(g.M, "M_x")
    cortante = c.letra(g.V, "V_y")
    diametro = c.letra(D_CORDAO)
    h = c.letra(PERNA)
    sy = _escoamento(c, SY_SOLDA)
    n = c.letra(g.FS, fixa=True)
    r = diametro / 2
    garganta = _GARGANTA * h
    # O cordão como linha: J_u = 2·π·r³ e I_u = π·r³, vezes a garganta.
    torcao = torque / (garganta * 2 * sp.pi * r**2)
    flexao = momento / (garganta * sp.pi * r**2)
    direta = cortante / (garganta * 2 * sp.pi * r)
    c.hipoteses += [
        "Filete de pernas iguais a 45° em volta do tubo inteiro: a tensão vale na garganta, "
        "0,707·h_s, e o cordão conta como uma linha de raio D_s/2 (J_u = 2πr³, I_u = πr³).",
        "No ponto mais solicitado as três parcelas ficam em direções perpendiculares (torção na "
        "tangente, flexão para fora da chapa, cortante no plano) e somam em quadratura.",
        "Corte a 0,577·S_y, como na resistência dos materiais. Carga estática.",
    ]
    return {
        "condicao": [
            Condicao(
                "Torque, momento e cortante na garganta", "Solda",
                sp.sqrt(torcao**2 + flexao**2 + direta**2), _FATOR_CORTE * sy / n, "\\tau_{s}",
            ),
        ]
    }


TOPO_NORMAL = "Força normal, de través ao cordão"
TOPO_CORTANTE = "Cortante, ao longo do cordão"
_OPCAO_TOPO = Opcao(
    "carga",
    "Como a força chega",
    "Normal: a força puxa ou empurra as chapas de ponta, de través ao cordão. Cortante: a força "
    "corre ao longo do cordão, e o limite é o corte a 0,577·S_y.",
    (TOPO_NORMAL, TOPO_CORTANTE),
    TOPO_NORMAL,
)


def _solda_topo(c: Contexto) -> dict[str, Any]:
    cortante = c.opcoes.get("carga", TOPO_NORMAL) == TOPO_CORTANTE
    forca = c.letra(F_LIGACAO, "F_lig")
    t = c.letra(T_CHAPA)
    comprimento = c.letra(L_CORDAO)
    sy = _escoamento(c, SY_CHAPA)
    n = c.letra(g.FS, fixa=True)
    c.hipoteses += [
        "Solda de topo de penetração total, com eletrodo compatível: resiste como a chapa, e vale "
        "o escoamento da chapa mais fraca.",
        "A seção é a espessura da chapa mais fina vezes o comprimento do cordão, sem o reforço.",
        "Carga estática; para fadiga, a categoria do detalhe manda e a conta é outra.",
    ]
    tensao = forca / (t * comprimento)
    if cortante:
        return {"condicao": [Condicao("Corte no cordão", "Solda", tensao, _FATOR_CORTE * sy / n, "\\tau_{s}")]}
    return {"condicao": [Condicao("Tensão normal no cordão", "Solda", tensao, sy / n, "\\sigma_{s}")]}


def _mola_helicoidal(c: Contexto) -> dict[str, Any]:
    forca = c.letra(F_MOLA, "F_m")
    diametro = c.letra(D_MEDIO)
    arame = c.letra(D_ARAME)
    espiras = c.letra(ESPIRAS, fixa=True)
    curso = c.letra(CURSO)
    material = c.material()
    sut = material.sut if material else c.letra(g.SUT, fixa=True)
    modulo_g = material.g if material else c.letra(g.G, fixa=True)
    fracao = c.letra(FRACAO_TORCAO, fixa=True)
    n = c.letra(g.FS, fixa=True)
    indice = diametro / arame
    ks = 1 + sp.Rational(1, 2) / indice  # cortante direta, a curvatura alivia no estático
    tensao = ks * 8 * forca * diametro / (sp.pi * arame**3)
    flecha = 8 * forca * diametro**3 * espiras / (modulo_g * arame**4)
    faixa = (
        Validade(indice - 4, "C = D_m/d_w abaixo de 4: a mola fica difícil de enrolar.", restringe=False),
        Validade(12 - indice, "C = D_m/d_w acima de 12: a mola embaraça e flamba fácil.", restringe=False),
    )
    c.hipoteses += [
        "Mola helicoidal de compressão de arame redondo, espiras de passo pequeno e força no eixo.",
        "Carga estática: τ = K_s·8·F·D/(π·d³), com K_s = 1 + 0,5/C (Shigley 10-2). Para fadiga, "
        "use a mola de Elementos de máquinas, com Goodman e Zimmerli.",
        "A flecha é δ = 8·F·D³·N_a/(G·d⁴) e precisa caber no curso disponível.",
    ]
    return {
        "condicao": [
            Condicao(
                "Torção no arame", "Mola", tensao, fracao * sut / n, "\\tau_{m}", validade=faixa,
            ),
            Condicao("Flecha cabe no curso", "Mola", flecha, curso, "\\delta_{m}", validade=faixa),
        ]
    }


BLOCOS_DO_STUDIO: tuple[Bloco, ...] = (
    Bloco(
        "parafuso_corte",
        "Parafuso ao corte",
        GRUPO_LIGACOES,
        "Parafusos ao corte numa ligação por contato: corte no corpo ou na rosca, esmagamento e "
        "rasgamento da chapa.",
        "τ = F/(n·planos·A)",
        (_ENTRA_FORCA, _MATERIAL),
        (_SAI_CONDICAO,),
        _parafuso_corte,
        (_OPCAO_PLANOS, _OPCAO_ROSCA),
        numerar=True,
    ),
    Bloco(
        "parafuso_tracao",
        "Parafuso tracionado",
        GRUPO_LIGACOES,
        "Parafusos puxados pelo eixo: tração na área resistente da rosca.",
        "σ = F/(n·A_t)",
        (_ENTRA_FORCA, _MATERIAL),
        (_SAI_CONDICAO,),
        _parafuso_tracao,
        numerar=True,
    ),
    Bloco(
        "solda_filete",
        "Solda de filete",
        GRUPO_LIGACOES,
        "Cordões de filete: força direta na garganta, ou força com braço em dois cordões.",
        "τ = F/(0,707·h·L)",
        (_ENTRA_FORCA, _MATERIAL),
        (_SAI_CONDICAO,),
        _solda_filete,
        (_OPCAO_SOLDA,),
        numerar=True,
    ),
    Bloco(
        "parafuso_excentrico",
        "Grupo de parafusos excêntrico",
        GRUPO_LIGACOES,
        "Parafusos numa linha com a força a um braço dela: o mais carregado soma a parte da força e "
        "a do giro (método elástico).",
        "F = √((F/n)² + (6·F·e/(s·n·(n+1)))²)",
        (_ENTRA_FORCA, _MATERIAL),
        (_SAI_CONDICAO,),
        _parafuso_excentrico,
        (_OPCAO_PLANOS, _OPCAO_ROSCA),
        numerar=True,
    ),
    Bloco(
        "solda_circular",
        "Solda em volta de um tubo",
        GRUPO_LIGACOES,
        "Filete em volta de um tubo ou eixo soldado numa chapa: torque, momento e cortante na "
        "garganta.",
        "τ = √(τ_T² + τ_M² + τ_V²)",
        (
            Porta("T", "T", VALOR, MOMENTO),
            Porta("M_x", "M", VALOR, MOMENTO),
            Porta("V_y", "V", VALOR, FORCA),
            _MATERIAL,
        ),
        (_SAI_CONDICAO,),
        _solda_circular,
        numerar=True,
    ),
    Bloco(
        "solda_topo",
        "Solda de topo",
        GRUPO_LIGACOES,
        "Penetração total, com eletrodo compatível: o cordão resiste como a chapa.",
        "σ = F/(t·L)",
        (_ENTRA_FORCA, _MATERIAL),
        (_SAI_CONDICAO,),
        _solda_topo,
        (_OPCAO_TOPO,),
        numerar=True,
    ),
    # Não é peça do eixo: "Peças do eixo" é só do que se monta num eixo redondo (o núcleo esconde
    # esse grupo quando a seção da montagem não é redonda), e a mola tem o arame dela.
    Bloco(
        "mola_helicoidal",
        "Mola helicoidal de compressão",
        GRUPO_OUTROS,
        "Arame redondo enrolado: a torção no arame e a flecha, que precisa caber no curso.",
        "τ = K_s·8·F·D/(π·d³) · δ = 8·F·D³·N/(G·d⁴)",
        (Porta("F_m", "F", VALOR, FORCA), _MATERIAL),
        (_SAI_CONDICAO,),
        _mola_helicoidal,
        numerar=True,
    ),
)

_R = mb.RESULTADO
_PINO = {"n_pi": 1.0, "d_p": 20.0, "t_a": 10.0, "c_f": 1.0, "w_c": 60.0, "e_c": 40.0,
         "S_y": 350.0, "S_y_c": 250.0, "n": 2.0}
_PARAFUSO = {"n_pi": 2.0, "d_b": 12.0, "p_r": 1.75, "t_m": 8.0, "e_c": 25.0, "S_y_b": 640.0,
             "S_y_c": 250.0, "n": 2.0}

#: Os modelos que o Studio acrescenta ao Montador de fórmulas (e à Análise sobre desenho).
MODELOS_DO_STUDIO: tuple[mm.Modelo, ...] = (
    mm.Modelo(
        "Pino em corte simples",
        "Pino de 20 mm entre duas chapas de 10 mm: uma seção de corte. Corte, flexão do pino, "
        "esmagamento, rasgamento e seção líquida.",
        "F_lig",
        _PINO,
        ("pino", _R),
        opcoes={"n1": {"planos": "1"}},
    ),
    mm.Modelo(
        "Parafuso ao corte",
        "Dois M12 classe 8.8 em corte simples, com a rosca no plano de corte e chapa de 8 mm.",
        "F_lig",
        _PARAFUSO,
        ("parafuso_corte", _R),
        opcoes={"n1": {"planos": "1", "rosca": ROSCA_DENTRO}},
    ),
    mm.Modelo(
        "Parafuso em corte duplo",
        "Dois M12 classe 8.8 com a chapa do meio entre duas: dois planos de corte por parafuso.",
        "F_lig",
        {**_PARAFUSO, "t_m": 10.0},
        ("parafuso_corte", _R),
        opcoes={"n1": {"planos": "2", "rosca": ROSCA_DENTRO}},
    ),
    mm.Modelo(
        "Parafuso tracionado",
        "Quatro M12 classe 8.8 puxados pelo eixo: tração na área resistente da rosca.",
        "F_lig",
        {"n_pi": 4.0, "d_b": 12.0, "p_r": 1.75, "S_y_b": 640.0, "n": 2.0},
        ("parafuso_tracao", _R),
    ),
    mm.Modelo(
        "Solda de filete: força direta",
        "Dois cordões de 100 mm passando 50 kN: a menor perna do filete.",
        "h_s",
        {"F_lig": 50e3, "L_s": 100.0, "n_s": 2.0, "S_y_s": 393.0, "n": 2.0},
        ("solda_filete", _R),
        opcoes={"n1": {"carga": SOLDA_DIRETA}},
    ),
    mm.Modelo(
        "Solda de filete: força com braço",
        "Chapa em balanço soldada em cima e embaixo, com 10 kN a 200 mm: a menor perna do filete.",
        "h_s",
        {"F_lig": 10e3, "e_s": 200.0, "L_s": 80.0, "d_s": 100.0, "S_y_s": 393.0, "n": 2.0},
        ("solda_filete", _R),
        opcoes={"n1": {"carga": SOLDA_COM_BRACO}},
    ),
    mm.Modelo(
        "Barra em tração",
        "Barra retangular puxada (ou comprimida curta) pela força normal: σ = N/A.",
        "h",
        {"b": 20.0, "N": 50e3, "S_y": 250.0, "n": 1.5},
        ("retangular", "normal", "von_mises", _R),
    ),
    mm.Modelo(
        "Barra: flexão pura",
        "Barra retangular só com momento, sem cortante: σ = M/W.",
        "h",
        {"b": 30.0, "M_x": 1.5e6, "S_y": 250.0, "n": 1.5},
        ("retangular", "flexao", "von_mises", _R),
    ),
    mm.Modelo(
        "Barra: tração com flexão",
        "Força normal e momento juntos: σ = N/A + M/W na fibra mais puxada.",
        "h",
        {"b": 30.0, "N": 20e3, "M_x": 1e6, "S_y": 250.0, "n": 1.5},
        ("retangular", "normal", "flexao", "von_mises", _R),
    ),
    mm.Modelo(
        "Barra: só cortante",
        "Cortante sem momento, como numa chapa curta entre dois apoios próximos: τ = 1,5·V/A.",
        "h",
        {"b": 20.0, "V_y": 20e3, "S_y": 250.0, "n": 1.5},
        ("retangular", "cortante", "von_mises", _R),
    ),
    mm.Modelo(
        "Barra: flexão nos dois planos",
        "Momentos em XX e YY na seção retangular: o canto soma os dois. Isola a altura.",
        "h",
        {"b": 50.0, "M_x": 5e6, "M_y": 1e6, "S_y": 250.0, "n": 1.5},
        ("retangular", "flexao", "flexao_y", "von_mises", _R),
    ),
    mm.Modelo(
        "Viga: distribuída, resistência e flecha",
        "Biapoiada com carga distribuída no vão todo. Mostra se manda a tensão ou a flecha.",
        "h",
        {"b": 50.0, "q": 5.0, "L": 3000.0, "S_y": 250.0, "n": 1.5, "r_delta": 300.0},
        ("retangular", "flexao", "cortante", "von_mises", _R),
        (("n6", "biapoiada_distribuida"), ("n7", "flecha")),
        (
            ("n6", "M", "n2", "valor"),
            ("n6", "V", "n3", "valor"),
            ("n1", "saida", "n7", "entrada"),
            ("n6", "flecha", "n7", "flecha"),
            ("n7", "condicao", "n5", "condicoes"),
        ),
    ),
    mm.Modelo(
        "Viga em balanço: distribuída",
        "Engastada numa ponta com carga distribuída: o momento e a cortante maiores ficam no "
        "engaste, e a flecha na ponta.",
        "h",
        {"b": 50.0, "q": 2.0, "L": 1500.0, "S_y": 250.0, "n": 1.5, "r_delta": 250.0},
        ("retangular", "flexao", "cortante", "von_mises", _R),
        (("n6", "balanco_distribuida"), ("n7", "flecha")),
        (
            ("n6", "M", "n2", "valor"),
            ("n6", "V", "n3", "valor"),
            ("n1", "saida", "n7", "entrada"),
            ("n6", "flecha", "n7", "flecha"),
            ("n7", "condicao", "n5", "condicoes"),
        ),
    ),
    mm.Modelo(
        "Coluna tubular em compressão",
        "Tubo redondo comprimido: flambagem de Euler com o K das pontas e o escoamento da parede.",
        "d",
        {"t": 3.0, "N": 2e4, "L": 2000.0, "K": 1.0, "S_y": 250.0, "n": 2.0},
        ("tubo_parede", "normal", "von_mises", _R),
        (("f1", "flambagem"),),
        (("n1", "saida", "f1", "entrada"), ("f1", "condicao", "n4", "condicoes")),
    ),
    mm.Modelo(
        "Grupo de parafusos com força excêntrica",
        "Três M12 classe 8.8 numa linha, a 60 mm um do outro, com a força a 150 mm da linha: a "
        "força máxima pelo parafuso mais carregado.",
        "F_lig",
        {"n_b": 3.0, "s_b": 60.0, "e_b": 150.0, "d_b": 12.0, "p_r": 1.75, "t_m": 8.0,
         "S_y_b": 640.0, "S_y_c": 250.0, "n": 2.0},
        ("parafuso_excentrico", _R),
        opcoes={"n1": {"planos": "1", "rosca": ROSCA_DENTRO}},
    ),
    mm.Modelo(
        "Solda de filete em volta de um tubo",
        "Tubo de 60 mm soldado em volta numa chapa, com torque, momento e cortante: a menor perna "
        "do filete.",
        "h_s",
        {"D_s": 60.0, "T": 5e5, "M_x": 1e6, "V_y": 5e3, "S_y_s": 393.0, "n": 2.0},
        ("solda_circular", _R),
    ),
    mm.Modelo(
        "Solda de topo",
        "Chapa de 10 mm com solda de penetração total de 100 mm, tracionada: a força máxima.",
        "F_lig",
        {"t_c": 10.0, "L_s": 100.0, "S_y_c": 250.0, "n": 2.0},
        ("solda_topo", _R),
        opcoes={"n1": {"carga": TOPO_NORMAL}},
    ),
    mm.Modelo(
        "Mola helicoidal de compressão",
        "500 N numa mola de 30 mm de diâmetro médio e 8 espiras ativas, com 20 mm de curso: o menor "
        "arame.",
        "d_w",
        {"F_m": 500.0, "D_m": 30.0, "N_a": 8.0, "y_m": 20.0, "G": 79300.0, "S_ut": 1700.0,
         "f_sy": 0.45, "n": 1.2},
        ("mola_helicoidal", _R),
    ),
)

_registrado = False


def registrar() -> None:
    """Põe os blocos no catálogo do motor e os modelos no dicionário por nome. Uma vez só."""
    global _registrado
    if _registrado:
        return
    from core import analise_desenho as ad

    mb.registrar(BLOCOS_DO_STUDIO)
    for modelo in MODELOS_DO_STUDIO:
        mm.POR_NOME.setdefault(modelo.nome, modelo)
    # A Análise sobre desenho aceita só os nomes da lista dela (``marca_de_dicionario``): os do
    # Studio entram antes da nota, que fica por último.
    novos = tuple(m.nome for m in MODELOS_DO_STUDIO if m.nome not in ad.ANALISES)
    ad.ANALISES = (*(a for a in ad.ANALISES if a != ad.NOTA), *novos, ad.NOTA)
    _registrado = True


def modelos_do_montador(modelos: tuple[mm.Modelo, ...]) -> tuple[mm.Modelo, ...]:
    """Os modelos do núcleo com os do Studio antes da Fórmula própria, que fica por último."""
    proprios = tuple(m for m in modelos if m.nome == "Fórmula própria")
    outros = tuple(m for m in modelos if m.nome != "Fórmula própria")
    return (*outros, *MODELOS_DO_STUDIO, *proprios)
