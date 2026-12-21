"""Gera os casos de referência dos Resultados do SolidWorks, com a resposta exata de cada um.

Os arquivos saem nos formatos que o Simulation e a macro gravam, e o resultado esperado sai de fórmula fechada, não do
programa. Da pasta ``backend``:  ``.venv/Scripts/python.exe -m tests_studio.gerar_casos_fea``

Quando houver os mesmos casos rodados no SolidWorks, os arquivos reais substituem estes, com ``"origem": "solidworks"`` no
``caso.json`` e as tolerâncias da malha real.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

from tests_studio import dados_fea as d

PASTA = Path(__file__).resolve().parents[1] / "app" / "calculo" / "fea" / "casos_de_referencia"
E, NU, FY, FU, ET = d.E_MPA, d.NU, d.FY, 450.0, d.ET
MATERIAL = {"nome": "Aço de referência", "E_MPa": E, "nu": NU, "fy_MPa": FY, "fu_MPa": FU, "Et_MPa": ET}


def _gravar(nome: str, arquivos: dict[str, bytes], caso: dict[str, object]) -> None:
    pasta = PASTA / nome
    pasta.mkdir(parents=True, exist_ok=True)
    for velho in pasta.iterdir():
        velho.unlink()
    for arquivo, dados in arquivos.items():
        (pasta / arquivo).write_bytes(dados)
    (pasta / "caso.json").write_text(json.dumps(caso, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def placa_com_furo() -> None:
    """Kirsch em três malhas, com erro de discretização de 2ª ordem: Richardson tem de voltar a 3σ."""
    sigma, raio, c = 100.0, 10.0, 0.01
    arquivos, tamanhos = {}, {}
    for i, (n_r, n_t) in enumerate(((12, 32), (18, 48), (27, 72)), 1):
        r = np.geomspace(raio, 6 * raio, n_r)
        t = np.linspace(0, 2 * np.pi, n_t, endpoint=False)
        rr, tt = (a.ravel() for a in np.meshgrid(r, t))
        k = (raio / rr) ** 2
        srr = sigma / 2 * (1 - k) + sigma / 2 * (1 - 4 * k + 3 * k**2) * np.cos(2 * tt)
        stt = sigma / 2 * (1 + k) - sigma / 2 * (1 + 3 * k**2) * np.cos(2 * tt)
        srt = -sigma / 2 * (1 + 2 * k - 3 * k**2) * np.sin(2 * tt)
        h = 2 * np.pi * raio / n_t
        vm = np.sqrt(srr**2 - srr * stt + stt**2 + 3 * srt**2) * (1 - c * h**2)
        xyz = np.column_stack([rr * np.cos(tt), rr * np.sin(tt), np.full(len(rr), 5.0)])
        arquivos[f"placa-malha-{i}.csv"] = d.csv(np.arange(len(xyz)) + 1, xyz, vm * 1e6, unidade="N/m^2", virgula=True, etapa=None,
                                                 plotagem="Estático tensão nodal Tensão1", modelo="placa-com-furo", estudo=f"Malha {i}",
                                                 componente="Placa-1")
        tamanhos[f"Malha {i}"] = round(h, 6)
    h1 = min(tamanhos.values())
    _gravar("placa-com-furo", arquivos, {
        "nome": "Placa com furo tracionada (Kirsch), três malhas",
        "origem": "sintetico",
        "descricao": "Placa larga com furo de 10 mm de raio, tração de 100 MPa em X. CSV manual com ponto e vírgula, vírgula decimal e "
                     "tensão em N/m². As três malhas têm erro de 2ª ordem: σ(h) = σ_exato · (1 − 0,01·h²).",
        "referencia": "Kirsch (1898): no bordo do furo, a 90° da carga, σθ = 3σ e σr = 0, logo σvM = 3σ (Kt = 3).",
        "estudo": {"material": MATERIAL, "escopo": {"peca": "Placa com furo", "uso": "Caso de referência", "modos": ["elastico"]},
                   "criterios": {"fs_requerido": 1.5}},
        "rodadas": {"tamanho_do_elemento_mm": tamanhos, "principal": "Malha 3"},
        "esperado": [
            {"o_que": "Pico extrapolado (h → 0)", "medir": "extrapolado", "valor": 3 * sigma, "unidade": "MPa", "tolerancia_pct": 0.1,
             "conta": "3σ = 3 × 100"},
            {"o_que": "Ordem aparente da convergência", "medir": "ordem_p", "valor": 2.0, "tolerancia_pct": 0.5,
             "conta": "erro de 2ª ordem da malha"},
            {"o_que": "Pico na malha mais fina (rodada principal)", "medir": "tensao_maxima", "valor": round(3 * sigma * (1 - c * h1**2), 6), "unidade": "MPa",
             "tolerancia_pct": 0.05, "conta": f"3σ · (1 − 0,01 · {h1:.4f}²)"},
            {"o_que": "Raio do ponto de pico", "medir": "raio_do_pico", "valor": raio, "unidade": "mm", "tolerancia_abs": 0.01,
             "conta": "bordo do furo"},
            {"o_que": "Unidade lida e convertida", "medir": "unidade_da_tensao", "texto": "N/m^2 → MPa (× 1e-06)"},
            {"o_que": "Convergência de malha", "medir": "comportamento", "texto": "monotona"},
            {"o_que": "Escoamento (3σ contra fy/FS = 350/1,5)", "medir": "status:escoamento", "texto": "FAIL"},
        ],
    })


def viga_em_balanco() -> None:
    """Viga engastada com força na ponta: flexão e cisalhamento da teoria de vigas, deslocamento da linha elástica."""
    p, comp, b, alt = 200.0, 200.0, 20.0, 10.0
    inercia, c = b * alt**3 / 12, alt / 2
    x, y, z = np.meshgrid(np.linspace(0, comp, 41), np.linspace(-c, c, 5), np.linspace(0, b, 5), indexing="ij")
    x, y, z = x.ravel(), y.ravel(), z.ravel()
    sx = p * (comp - x) * y / inercia  # momento negativo: tração em cima
    tau = 1.5 * p / (b * alt) * (1 - (y / c) ** 2)
    vm = np.sqrt(sx**2 + 3 * tau**2)
    v = -p * x**2 * (3 * comp - x) / (6 * E * inercia)
    giro = -p * x * (2 * comp - x) / (2 * E * inercia)
    u = -y * giro
    ures = np.hypot(u, v)
    xyz = np.column_stack([x, y, z])
    ids = np.arange(len(xyz)) + 1
    opcoes: dict[str, object] = {"etapa": None, "modelo": "viga", "estudo": "Estático 1", "componente": "Viga-1"}
    arquivos = {"viga-tensao.csv": d.csv(ids, xyz, vm, plotagem="Estático tensão nodal Tensão1", **opcoes),  # type: ignore[arg-type]
                "viga-deslocamento.csv": d.csv(ids, xyz, ures, resultado="URES: Deslocamento resultante", unidade="mm",  # type: ignore[arg-type]
                                               plotagem="Estático deslocamento Deslocamento1", **opcoes)}
    delta = p * comp**3 / (3 * E * inercia)
    giro_ponta = p * comp**2 / (2 * E * inercia)
    _gravar("viga-em-balanco", arquivos, {
        "nome": "Viga em balanço com força na ponta",
        "origem": "sintetico",
        "descricao": "Viga de 200 mm, seção 20 × 10 mm, engastada em X = 0, com 200 N para baixo na ponta. CSV com vírgula, ponto "
                     "decimal, tensão em MPa e deslocamento em mm, um arquivo por grandeza.",
        "referencia": "Teoria de vigas (Euler-Bernoulli): σ = M·c/I no engaste; δ = P·L³/(3·E·I) na ponta.",
        "estudo": {"material": MATERIAL, "escopo": {"peca": "Viga em balanço", "uso": "Caso de referência", "modos": ["elastico", "deslocamento"]},
                   "criterios": {"fs_requerido": 1.5, "limite_deslocamento_mm": comp / 100}},
        "rodadas": {},
        "esperado": [
            {"o_que": "Tensão máxima no engaste", "medir": "tensao_maxima", "valor": p * comp * c / inercia, "unidade": "MPa",
             "tolerancia_pct": 0.05, "conta": "P·L·c/I = 200 × 200 × 5 / 1666,7"},
            {"o_que": "Posição X do pico", "medir": "x_do_pico", "valor": 0.0, "unidade": "mm", "tolerancia_abs": 0.01, "conta": "engaste"},
            {"o_que": "Deslocamento máximo, na ponta", "medir": "deslocamento_maximo", "valor": round(math.hypot(delta, c * giro_ponta), 9),
             "unidade": "mm", "tolerancia_pct": 0.05, "conta": "√(δ² + (c·θ)²), δ = P·L³/(3EI), θ = P·L²/(2EI)"},
            {"o_que": "Escoamento (120 contra 350/1,5)", "medir": "status:escoamento", "texto": "PASS"},
            {"o_que": "Deslocamento contra L/100", "medir": "status:deslocamento", "texto": "PASS"},
        ],
    })


def barra_em_ciclos() -> None:
    """Barra elastoplástica (bilinear, encruamento isotrópico) tracionada em 0-1-0-1-0: escoa no 1º pico e se acomoda."""
    area, sigma, comp = 200.0, 360.0, 100.0
    forca = sigma * area
    eps_p = (sigma - FY) * (1 / ET - 1 / E)

    def n(v: float) -> str:
        return f"{v:.9E}".replace(".", ",")

    xs, ys, zs = np.linspace(0, comp, 11), np.linspace(0, 20, 5), np.linspace(0, 10, 3)
    xyz = np.stack(np.meshgrid(xs, ys, zs, indexing="ij"), axis=-1).reshape(-1, 3)
    fora = [i for i, (x, y, z) in enumerate(xyz) if x in (0, comp) or y in (0, 20) or z in (0, 10)]
    cab = ["Nome do modelo: barra", "Nome do estudo: NL 1(-Default-)", "Tipo de plotagem: Nao linear - macro exportar_resultados_fea v2"]
    colunas = ("No;VON (N/m^2);P1 (N/m^2);P2 (N/m^2);P3 (N/m^2);SX (N/m^2);SY (N/m^2);SZ (N/m^2);TXY (N/m^2);TXZ (N/m^2);TYZ (N/m^2);"
               "UX (mm);UY (mm);UZ (mm);URES (mm);X (mm);Y (mm);Z (mm);Componente")
    dos_elementos = "Elemento;ESTRN;EPSX;EPSY;EPSZ;GMXY;GMXZ;GMYZ;X (mm);Y (mm);Z (mm);Componente"
    mpa = [n(v * 1e6) for v in (E, FY, FU, ET)]
    dados = ["Dados do estudo do SolidWorks Simulation", *cab, "", f"malha;{len(xyz)};{len(xyz)};10;0", "qualidade;100;0;2;1;0;0;0;1",
             "opcao;0;0;0;4;5", f"material;Aço de referência;{mpa[0]};0,29;{mpa[1]};{mpa[2]};{mpa[3]}",
             f"peca;Barra-1;Aço de referência;4;{mpa[0]};0,29;{mpa[1]};{mpa[2]};{mpa[3]};{len(xyz)}",
             f"carga;Força-1;forca;{n(forca)};1;0;0;{n(comp)};10;5;Barra-1;0:0 1:1 2:0 3:1 4:0",
             "vinculo;Rolete-1;3;0;;;Barra-1;0:0 1:1"]
    arquivos = {}
    plastica = 0.0
    for etapa, tempo in enumerate((0.5, 1.0, 2.0, 3.0, 4.0), 1):
        k = 1 - abs((tempo % 2) - 1) if tempo % 2 else 0.0
        s = sigma * k
        plastica = max(plastica, (s - FY) * (1 / ET - 1 / E) if s > FY else 0.0)
        ee = s / E
        ex, ey = ee + plastica, -NU * ee - plastica / 2
        estrn = 2 / 3 * (ex - ey)
        topo = ["Data: 21/12/2026 10:00", *cab, f"Etapa da plotagem: {etapa}   tempo : {n(tempo)}", "Tipo de resultado: varios", ""]
        nos, elementos = [*topo, colunas], [*topo, dos_elementos]
        for j in fora:
            x, y, z = xyz[j]
            u = (ex * x, ey * y, ey * z)
            nos.append(";".join([str(j + 1), *(n(v * 1e6) for v in (s, s, 0, 0, s, 0, 0, 0, 0, 0)),
                                 *(n(v) for v in (*u, math.sqrt(sum(c * c for c in u)), x, y, z)), "Barra-1"]))
            elementos.append(";".join([str(j + 1), *(n(v) for v in (estrn, ex, ey, ey, 0, 0, 0, x, y, z)), "Barra-1"]))
        arquivos[f"barra-NL 1-etapa-{etapa}.csv"] = ("\r\n".join(nos) + "\r\n").encode("cp1252")
        arquivos[f"barra-NL 1-etapa-{etapa}-elementos.csv"] = ("\r\n".join(elementos) + "\r\n").encode("cp1252")
        f = forca * k
        dados.append(f"reacao;{etapa};{n(tempo)};{n(-f)};0;0;{n(f)};0;0;0;0")
    arquivos["barra-NL 1-dados.csv"] = ("\r\n".join(dados) + "\r\n").encode("cp1252")
    fator = math.sqrt(comp**2 + (20 / 2) ** 2 + (10 / 2) ** 2)
    _gravar("barra-em-ciclos", arquivos, {
        "nome": "Barra elastoplástica em dois ciclos iguais",
        "origem": "sintetico",
        "descricao": "Barra de 100 × 20 × 10 mm com 72 kN em X na curva 0-1-0-1-0 (360 MPa no pico). Aço bilinear com fy = 350 MPa e "
                     "Et = 800 MPa, encruamento isotrópico. Pacote da macro v2, com a deformação por elemento.",
        "referencia": "Lei bilinear: εp = (σ − fy)·(1/Et − 1/E). Com encruamento isotrópico o novo fy é 360 MPa: a segunda subida é "
                      "elástica e a deformação que sobra não cresce.",
        "estudo": {"escopo": {"peca": "Barra de referência", "uso": "Caso de referência", "modos": ["plastico"],
                              "justificativa_plastica": "Limite de 5 % adotado no caso de referência"}},
        "rodadas": {},
        "esperado": [
            {"o_que": "Carga de início do escoamento", "medir": "carga_do_escoamento", "valor": FY * area / 1000, "unidade": "kN",
             "tolerancia_pct": 0.05, "conta": "fy·A = 350 × 200"},
            {"o_que": "Deformação plástica no pico", "medir": "plastica", "valor": 100 * eps_p, "unidade": "%", "tolerancia_pct": 0.5,
             "conta": "(360 − 350)·(1/800 − 1/205000)", "intervalo": True},
            {"o_que": "Deformação que sobra no 1º alívio", "medir": "residual:1", "valor": 100 * eps_p, "unidade": "%",
             "tolerancia_pct": 0.05, "conta": "ESTRN no alívio = εp"},
            {"o_que": "Deformação que sobra no 2º alívio", "medir": "residual:2", "valor": 100 * eps_p, "unidade": "%",
             "tolerancia_pct": 0.05, "conta": "a 2ª subida é elástica"},
            {"o_que": "Deslocamento que sobra no 1º alívio", "medir": "deslocamento_residual:1", "valor": eps_p * fator, "unidade": "mm",
             "tolerancia_pct": 0.05, "conta": "εp·√(100² + 10² + 5²), canto oposto ao apoio"},
            {"o_que": "Elementos que se acomodam", "medir": "acomodou_pct", "valor": 100.0, "unidade": "%", "tolerancia_abs": 0.01,
             "conta": "toda a barra escoa no 1º pico e não escoa no 2º"},
            {"o_que": "Equilíbrio entre carga e reação", "medir": "status:equilibrio", "texto": "PASS"},
        ],
    })


def barra_em_fadiga() -> None:
    """Barra com tensão linear em X e evento de zero ao máximo: Goodman, Kf, reta em log-log e regra de Miner à mão."""
    sigma, exigidos, kf = 300.0, 50_000.0, 0.8
    sa = sm = sigma / 2
    eq = sa / (1 - sm / FU) / kf
    vida = 10 ** (3 + 3 * math.log(600 / eq) / math.log(3))
    _gravar("barra-em-fadiga", d.pacote_de_fadiga(ciclos=exigidos, kf=kf, maximo=sigma, modelo="barra-em-fadiga"), {
        "nome": "Barra com evento de fadiga de zero ao máximo",
        "origem": "sintetico",
        "descricao": "Barra com σvM de 100 a 300 MPa ao longo de X e um estudo de fadiga ligado a ela: um evento R = 0 com 50.000 ciclos, "
                     "Goodman e Kf = 0,8. Curva S-N em reta log-log de 600 MPa em mil ciclos a 200 MPa em um milhão. Pacote da macro v3.",
        "referencia": "Goodman: σeq = σa / (1 − σm/fu) / Kf. Curva: N = 10^(3 + 3·ln(600/σeq)/ln 3). Miner: D = n/N.",
        "estudo": {"escopo": {"peca": "Barra de referência", "uso": "Caso de referência", "modos": ["elastico", "fadiga"]},
                   "criterios": {"fs_requerido": 1.1, "ciclos_exigidos": exigidos}},
        "rodadas": {},
        "esperado": [
            {"o_que": "Vida mínima lida", "medir": "vida", "valor": round(vida, 3), "unidade": "ciclos", "tolerancia_pct": 0.01,
             "conta": "10^(3 + 3·ln(600/281,25)/ln 3)"},
            {"o_que": "Parte da vida que os ciclos exigidos consomem", "medir": "dano_exigido", "valor": round(100 * exigidos / vida, 6), "unidade": "%",
             "tolerancia_pct": 0.01, "conta": "50.000 / N"},
            {"o_que": "Tensão que entra na curva S-N", "medir": "tensao_na_curva", "valor": round(eq, 6), "unidade": "MPa", "tolerancia_pct": 0.01,
             "conta": "150 / (1 − 150/450) / 0,8"},
            {"o_que": "Vida refeita pela tensão do estudo", "medir": "vida_pela_curva", "valor": round(vida, 3), "unidade": "ciclos", "tolerancia_pct": 1,
             "conta": "mesma curva, da tensão lida no estático"},
            {"o_que": "Unidade do dano descoberta pela vida", "medir": "unidade_do_dano", "texto": "vida"},
            {"o_que": "Fadiga contra os ciclos exigidos", "medir": "status:fadiga", "texto": "PASS"},
        ],
    })


if __name__ == "__main__":
    placa_com_furo()
    viga_em_balanco()
    barra_em_ciclos()
    barra_em_fadiga()
    print("Casos gravados em", PASTA)
