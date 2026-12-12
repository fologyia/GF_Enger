""""O que é isto?": as peças da Análise sobre desenho, cada uma com as formas de trabalhar.

Uma marca no desenho escolhe primeiro a família (pino, barra, eixo...) e depois a variante, que diz
como a peça trabalha: o pino com uma ou duas seções de corte, a barra só puxada ou com momento, a
coluna com as pontas presas de um jeito ou de outro. Cada variante aponta para um modelo do Montador
de fórmulas (com, às vezes, uns números já ajustados, como o K da coluna): a conta é sempre a do
Montador, e "Abrir no Montador" leva a mesma montagem.

A figura de cada variante fica no frontend (``figuras.tsx``), com a mesma chave ``id``.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Alvo:
    """Uma letra que a marca pode achar: "a força máxima", "o diâmetro mínimo"."""

    chave: str
    texto: str


@dataclass(frozen=True)
class Variante:
    id: str
    nome: str
    descricao: str
    modelo: str
    alvos: tuple[Alvo, ...]
    #: Números que a variante já ajusta no modelo (na base: N, mm, MPa), como o K da coluna.
    valores: dict[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class Familia:
    id: str
    nome: str
    descricao: str
    variantes: tuple[Variante, ...]


def _a(*pares: tuple[str, str]) -> tuple[Alvo, ...]:
    return tuple(Alvo(c, t) for c, t in pares)


_PINO = _a(("F_lig", "a força máxima"), ("d_p", "o diâmetro mínimo"))
_PARAFUSO = _a(("F_lig", "a força máxima"), ("d_b", "o diâmetro mínimo"))
_SOLDA = _a(("h_s", "a perna mínima do filete"), ("L_s", "o comprimento mínimo"),
            ("F_lig", "a força máxima"))
_COLUNA = _a(("d", "o diâmetro mínimo"), ("N", "a força máxima"), ("L", "o comprimento máximo"))

FAMILIAS: tuple[Familia, ...] = (
    Familia(
        "pino", "Pino", "Pino de articulação entre chapas, olhais e garfos.",
        (
            Variante(
                "pino-simples", "Corte simples",
                "Uma seção de corte: o pino passa por duas chapas, uma de cada lado.",
                "Pino em corte simples", _PINO,
            ),
            Variante(
                "pino-duplo", "Corte duplo",
                "Duas seções de corte: a chapa do meio entre as duas do garfo.",
                "Pino: força máxima", _PINO,
            ),
        ),
    ),
    Familia(
        "parafuso", "Parafuso", "Parafusos de ligação, ao corte ou puxados pelo eixo.",
        (
            Variante(
                "parafuso-simples", "Ao corte, simples",
                "Duas chapas sobrepostas: cada parafuso tem uma seção de corte.",
                "Parafuso ao corte", _PARAFUSO,
            ),
            Variante(
                "parafuso-duplo", "Ao corte, duplo",
                "A chapa do meio entre duas: cada parafuso tem duas seções de corte.",
                "Parafuso em corte duplo", _PARAFUSO,
            ),
            Variante(
                "parafuso-tracao", "Tracionado",
                "A força puxa o parafuso pelo eixo, como numa tampa ou num suporte pendurado.",
                "Parafuso tracionado", _PARAFUSO,
            ),
            Variante(
                "parafuso-excentrico", "Grupo, força fora do centro",
                "Parafusos numa linha com a força a um braço dela, como na chapa de uma mão "
                "francesa: o da ponta soma a parte da força e a do giro.",
                "Grupo de parafusos com força excêntrica",
                (*_PARAFUSO, Alvo("e_b", "o braço máximo")),
            ),
        ),
    ),
    Familia(
        "chapa", "Chapa", "Chapas furadas e olhais.",
        (
            Variante(
                "chapa-furo", "Tracionada com furo",
                "A chapa puxada, com um ou mais furos na mesma seção.",
                "Chapa com furo: espessura mínima",
                _a(("t_c", "a espessura mínima"), ("F_lig", "a força máxima")),
            ),
            Variante(
                "chapa-olhal", "Olhal com pino",
                "A ponta da chapa com o furo do pino: esmagamento, rasgamento até a borda e seção "
                "líquida (a conta do pino, que confere a chapa junto).",
                "Pino em corte simples",
                _a(("F_lig", "a força máxima"), ("d_p", "o diâmetro mínimo do pino")),
            ),
        ),
    ),
    Familia(
        "barra", "Barra ou viga", "Barra de seção retangular: o que ela sofre naquele ponto.",
        (
            Variante(
                "barra-tracao", "Só tração",
                "Força normal pura: a barra é puxada (ou comprimida, se for curta), sem momento.",
                "Barra em tração", _a(("h", "a altura mínima"), ("N", "a força máxima")),
            ),
            Variante(
                "barra-flexao", "Flexão, sem cortante",
                "Só momento: o trecho entre duas cargas iguais, ou a ponta de um momento aplicado.",
                "Barra: flexão pura", _a(("h", "a altura mínima"), ("M_x", "o momento máximo")),
            ),
            Variante(
                "barra-flexao-cortante", "Flexão com cortante",
                "Momento e cortante juntos, como na maioria das vigas.",
                "Base conhecida: achar a altura",
                _a(("h", "a altura mínima"), ("M_x", "o momento máximo")),
            ),
            Variante(
                "barra-cortante", "Só cortante",
                "Cortante sem momento, como numa chapa curta entre apoios muito próximos.",
                "Barra: só cortante", _a(("h", "a altura mínima"), ("V_y", "a cortante máxima")),
            ),
            Variante(
                "barra-tracao-flexao", "Tração com flexão",
                "Força normal e momento juntos: a fibra mais puxada soma os dois.",
                "Barra: tração com flexão",
                _a(("h", "a altura mínima"), ("M_x", "o momento máximo"), ("N", "a força máxima")),
            ),
            Variante(
                "barra-balanco", "Força num braço",
                "Barra em balanço com a força na ponta: momento F·d e cortante F no engaste.",
                "Força máxima num braço",
                _a(("F_xx", "a força máxima"), ("d_xx", "o braço máximo"), ("h", "a altura mínima")),
            ),
            Variante(
                "barra-biapoiada", "Viga biapoiada",
                "Dois apoios e a carga no meio do vão: tensão e flecha.",
                "Viga: resistência e flecha",
                _a(("h", "a altura mínima"), ("F", "a força máxima"), ("L", "o vão máximo")),
            ),
            Variante(
                "barra-distribuida", "Biapoiada, carga distribuída",
                "Dois apoios e a carga espalhada no vão todo, como um piso ou o peso próprio: "
                "tensão e flecha.",
                "Viga: distribuída, resistência e flecha",
                _a(("h", "a altura mínima"), ("q", "a carga máxima"), ("L", "o vão máximo")),
            ),
            Variante(
                "barra-balanco-distribuida", "Balanço, carga distribuída",
                "Presa numa ponta, com a carga espalhada: o momento maior fica no engaste e a "
                "flecha maior na ponta.",
                "Viga em balanço: distribuída",
                _a(("h", "a altura mínima"), ("q", "a carga máxima"), ("L", "o balanço máximo")),
            ),
            Variante(
                "barra-dois-planos", "Flexão nos dois planos",
                "Momento em XX e em YY ao mesmo tempo, como numa terça inclinada: o canto da "
                "seção soma os dois.",
                "Barra: flexão nos dois planos",
                _a(("h", "a altura mínima"), ("M_x", "o momento máximo em XX"),
                   ("M_y", "o momento máximo em YY")),
            ),
            Variante(
                "barra-cortante-torcao", "Cortante com torção",
                "A força passa fora do eixo da barra e torce a seção: cortante e torção somam na "
                "linha neutra.",
                "Cortante e torção",
                _a(("h", "a altura mínima"), ("V_y", "a cortante máxima"), ("T", "o torque máximo")),
            ),
        ),
    ),
    Familia(
        "coluna", "Coluna", "Barra redonda ou tubo comprimido, que pode flambar.",
        (
            Variante(
                "coluna-articulada", "Duas pontas articuladas",
                "Pinos nas duas pontas: K = 1.", "Coluna em compressão", _COLUNA, {"K": 1.0},
            ),
            Variante(
                "coluna-balanco", "Engastada e livre",
                "Presa embaixo e solta em cima, como um poste: K = 2.",
                "Coluna em compressão", _COLUNA, {"K": 2.0},
            ),
            Variante(
                "coluna-engastada-articulada", "Engastada e articulada",
                "Presa embaixo e com pino em cima: K = 0,7.",
                "Coluna em compressão", _COLUNA, {"K": 0.7},
            ),
            Variante(
                "coluna-biengastada", "Duas pontas engastadas",
                "Presa nas duas pontas: K = 0,5.", "Coluna em compressão", _COLUNA, {"K": 0.5},
            ),
            Variante(
                "coluna-tubo", "Tubo comprimido",
                "Coluna de tubo redondo: flambagem com o K das pontas (1 com pinos, 2 em balanço, "
                "0,7 ou 0,5 engastada) e o escoamento da parede.",
                "Coluna tubular em compressão",
                _a(("d", "o diâmetro externo mínimo"), ("N", "a força máxima"),
                   ("L", "o comprimento máximo")),
            ),
        ),
    ),
    Familia(
        "eixo", "Eixo", "Eixo redondo que gira ou transmite torque.",
        (
            Variante(
                "eixo-flexao-torcao", "Flexão e torção",
                "Momento e torque na mesma seção, sem fadiga.",
                "Eixo com flexão e torção",
                _a(("d", "o diâmetro mínimo"), ("M_x", "o momento máximo"), ("T", "o torque máximo")),
            ),
            Variante(
                "eixo-potencia", "Pela potência",
                "Só torção: o torque vem da potência e da rotação, com o giro do trecho.",
                "Eixo pela potência", _a(("d", "o diâmetro mínimo"), ("P", "a potência máxima")),
            ),
            Variante(
                "eixo-fadiga", "Girando, em fadiga",
                "Momento alternado e torque constante: DE-Goodman.",
                "Eixo em fadiga", _a(("d", "o diâmetro mínimo"),),
            ),
            Variante(
                "eixo-engrenagem", "Com engrenagem",
                "Engrenagem entre dois mancais: as forças dela fletem o eixo nos dois planos.",
                "Eixo com engrenagem", _a(("d", "o diâmetro mínimo"),),
            ),
            Variante(
                "eixo-polia", "Polia em balanço",
                "A polia fora dos mancais: o momento maior fica no mancal.",
                "Polia em balanço", _a(("d", "o diâmetro mínimo"),),
            ),
            Variante(
                "eixo-ressalto", "Girando, com ressalto",
                "Fadiga no degrau do eixo: o raio de concordância e o diâmetro maior dão o K_f, e "
                "o S_e sai dos fatores de Marin.",
                "Eixo em fadiga, com Marin e entalhe",
                _a(("d", "o diâmetro mínimo"), ("M_x", "o momento máximo"), ("T", "o torque máximo")),
            ),
            Variante(
                "eixo-dois-planos", "Momentos nos dois planos",
                "Cargas em planos diferentes, como engrenagem e polia no mesmo eixo: os momentos "
                "se compõem, √(M_x² + M_y²), com o torque.",
                "Eixo com momento em XX e YY",
                _a(("d", "o diâmetro mínimo"), ("M_x", "o momento máximo em XX"),
                   ("M_y", "o momento máximo em YY"), ("T", "o torque máximo")),
            ),
            Variante(
                "eixo-rigidez", "Rigidez e rotação crítica",
                "A inclinação no mancal com as forças da engrenagem e a rotação crítica com a "
                "massa da peça: o eixo precisa ser firme, não só resistente.",
                "Rigidez do eixo", _a(("d", "o diâmetro mínimo"),),
            ),
        ),
    ),
    Familia(
        "solda", "Solda", "Cordões de filete e solda de topo.",
        (
            Variante(
                "solda-direta", "Força direta",
                "A força corre ao longo dos cordões, sem girar a peça.",
                "Solda de filete: força direta", _SOLDA,
            ),
            Variante(
                "solda-braco", "Força com braço",
                "Chapa em balanço soldada em cima e embaixo, com a força longe da solda.",
                "Solda de filete: força com braço", _SOLDA,
            ),
            Variante(
                "solda-circular", "Em volta de um tubo",
                "Tubo ou eixo soldado em volta numa chapa, com torque, momento e cortante: os "
                "esforços puxam de Estruturas.",
                "Solda de filete em volta de um tubo",
                _a(("h_s", "a perna mínima do filete"), ("T", "o torque máximo"),
                   ("M_x", "o momento máximo")),
            ),
            Variante(
                "solda-topo", "De topo",
                "Penetração total, as chapas de ponta a ponta: o cordão resiste como a chapa.",
                "Solda de topo",
                _a(("F_lig", "a força máxima"), ("t_c", "a espessura mínima"),
                   ("L_s", "o comprimento mínimo")),
            ),
        ),
    ),
    Familia(
        "mola", "Mola", "Mola helicoidal de compressão, de arame redondo.",
        (
            Variante(
                "mola-compressao", "Helicoidal de compressão",
                "A torção no arame e a flecha, que precisa caber no curso disponível.",
                "Mola helicoidal de compressão",
                _a(("d_w", "o arame mínimo"), ("F_m", "a força máxima"),
                   ("N_a", "as espiras máximas")),
            ),
        ),
    ),
    Familia(
        "transmissao", "Transmissão", "Chaveta, engrenagens, rolamento, fuso e cubo.",
        (
            Variante(
                "chaveta", "Chaveta", "O torque passa do eixo ao cubo pela chaveta.",
                "Chaveta: comprimento mínimo", _a(("L_ch", "o comprimento mínimo"),),
            ),
            Variante(
                "engrenagens", "Par de engrenagens", "Dente à flexão (Lewis) e contato no flanco.",
                "Par de engrenagens: módulo do dente", _a(("m_n", "o módulo mínimo"),),
            ),
            Variante(
                "rolamento", "Rolamento", "A reação do mancal e a vida em horas.",
                "Rolamento: capacidade C", _a(("C_din", "a capacidade C mínima"),),
            ),
            Variante(
                "fuso", "Fuso", "Parafuso de potência levantando uma carga.",
                "Fuso: diâmetro mínimo", _a(("d_fu", "o diâmetro mínimo"),),
            ),
            Variante(
                "cubo", "Cubo prensado", "O cubo apertado no eixo segura o torque sem chaveta.",
                "Cubo prensado: comprimento do ajuste", _a(("L_aj", "o comprimento mínimo"),),
            ),
        ),
    ),
    Familia(
        "vaso", "Tubo ou vaso", "Parede fina com pressão por dentro.",
        (
            Variante(
                "tubo-pressao", "Pressão interna", "Tubo ou vaso de parede fina.",
                "Tubo sob pressão", _a(("p", "a pressão máxima"), ("t", "a parede mínima")),
            ),
        ),
    ),
)

POR_ID: dict[str, Variante] = {v.id: v for f in FAMILIAS for v in f.variantes}
FAMILIA_DA_VARIANTE: dict[str, Familia] = {v.id: f for f in FAMILIAS for v in f.variantes}
