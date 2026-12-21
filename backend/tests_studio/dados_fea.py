"""Exportações do SolidWorks Simulation fabricadas a partir de soluções conhecidas.

Os arquivos reais de projeto não entram no repositório: aqui o campo sai de fórmula, então cada
número lido, medido ou verificado tem resposta exata para comparar.
"""

from __future__ import annotations

import struct

import numpy as np

E_MPA, NU, FY, ET = 205000.0, 0.29, 350.0, 800.0
RAZAO = 3 * E_MPA / (2 * (1 + NU))


def csv(
    ids: np.ndarray, xyz: np.ndarray, valores: np.ndarray, *, resultado: str = "von Mises", unidade: str = "N/mm^2 (MPa)",
    plotagem: str = "Não linear tensão nodal Tensão1", etapa: int | None = 13, tempo: float = 1, modelo: str = "peca",
    estudo: str = "Não linear 1", elemento: bool = False, virgula: bool = False, componente: str = "Corpo-1",
    cabecalhos: tuple[str, ...] = (),
) -> bytes:
    """Um CSV como o do Simulation: separador, decimal e unidade dos dois formatos que aparecem na prática."""
    sep = " ;" if virgula else " ,"

    def n(v: float, formato: str = "{:.6g}") -> str:
        texto = formato.format(v)
        return texto.replace(".", ",") if virgula else texto

    linhas = ["Data:  09:37; quinta-feira; dezembro 17; 2026", f"Nome do modelo: {modelo}",
              f"Nome do estudo: {estudo}(-Valor predeterminado-)", f"Tipo de plotagem: {plotagem}"]
    if etapa is not None:
        linhas.append(f"Etapa da plotagem: {etapa}   tempo : {n(tempo)} Segundos")
    linhas += [*cabecalhos, f"Tipo de resultado: {resultado}", "", ""]
    valor = f"Valor ({unidade})" if unidade else "Valor"
    linhas.append(sep.join([f"{'Elemento' if elemento else 'Nó'} ", f"{valor} ", "X (mm) ", "Y (mm) ", "Z (mm) ", "Componentes"]))
    linhas += [sep.join([f"{i} ", n(v, "{:.6e}") + "  ", *(n(c, "{:.8f}") + " " for c in p), componente])
               for i, v, p in zip(ids, valores, xyz, strict=True)]
    return ("\r\n".join(linhas) + "\r\n").encode("cp1252")


def placa_com_furo(sigma: float = 100.0, raio: float = 10.0, lado: float = 60.0, z: float = 5.0) -> tuple[np.ndarray, np.ndarray]:
    """Kirsch: placa larga tracionada em X com furo. von Mises no bordo, a 90° da carga, vale 3σ."""
    r = np.geomspace(raio, lado, 24)
    t = np.linspace(0, 2 * np.pi, 72, endpoint=False)
    rr, tt = (a.ravel() for a in np.meshgrid(r, t))
    k = (raio / rr) ** 2
    srr = sigma / 2 * (1 - k) + sigma / 2 * (1 - 4 * k + 3 * k**2) * np.cos(2 * tt)
    stt = sigma / 2 * (1 + k) - sigma / 2 * (1 + 3 * k**2) * np.cos(2 * tt)
    srt = -sigma / 2 * (1 + 2 * k - 3 * k**2) * np.sin(2 * tt)
    vm = np.sqrt(srr**2 - srr * stt + stt**2 + 3 * srt**2)
    return np.column_stack([rr * np.cos(tt), rr * np.sin(tt), np.full(len(rr), z)]), vm


def grade(nx: int, ny: int, dx: float = 2.0, z: float = 0.0) -> np.ndarray:
    x, y = np.meshgrid(np.arange(nx) * dx, np.arange(ny) * dx)
    return np.column_stack([x.ravel(), y.ravel(), np.full(nx * ny, z)])


def bilinear(tensao_elastica: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Tensão e ESTRN da lei bilinear para uma deformação imposta de ``tensao_elastica``/(3G)."""
    e = tensao_elastica / RAZAO
    ey = FY / RAZAO
    return np.where(e <= ey, e * RAZAO, FY + ET * (e - ey)), e


def stl(triangulos: np.ndarray) -> bytes:
    corpo = b"".join(struct.pack("<12fH", 0, 0, 0, *np.asarray(t, dtype=float).ravel(), 0) for t in triangulos)
    return b"teste".ljust(80, b"\0") + struct.pack("<I", len(triangulos)) + corpo


def caixa(a: tuple[float, float, float], b: tuple[float, float, float]) -> np.ndarray:
    """Os 12 triângulos de um bloco."""
    v = np.array([[x, y, z] for x in (a[0], b[0]) for y in (a[1], b[1]) for z in (a[2], b[2])], dtype=float)
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return np.array([v[[f[0], f[i], f[i + 1]]] for f in faces for i in (1, 2)])


def cilindro(raio: float, altura: float, lados: int = 48) -> np.ndarray:
    t = np.linspace(0, 2 * np.pi, lados, endpoint=False)
    c = np.column_stack([raio * np.cos(t), raio * np.sin(t)])
    saida = []
    for i in range(lados):
        a, b = c[i], c[(i + 1) % lados]
        a0, b0, a1, b1 = [*a, 0.0], [*b, 0.0], [*a, altura], [*b, altura]
        saida += [[a0, b0, b1], [a0, b1, a1], [[0, 0, altura], a1, b1], [[0, 0, 0], b0, a0]]
    return np.array(saida, dtype=float)


#: Etapas da barra do pacote da macro: tensão em MPa e se é alívio. A última deixa 0,01 mm de residual.
BARRA = (100.0, 200.0, 0.0)
RESIDUAL_MM = 0.01


def pacote_da_macro(modelo: str = "barra", fator: float = 1.0) -> dict[str, bytes]:
    """Barra de 100 × 20 × 10 mm tracionada em X, como a macro exporta: STL da malha, um CSV por etapa e os dados do estudo."""
    nx, ny, nz = 21, 5, 3
    eixos = np.linspace(0, 100, nx), np.linspace(0, 20, ny), np.linspace(0, 10, nz)
    indice = np.arange(nx * ny * nz).reshape(nx, ny, nz)
    xyz = np.stack(np.meshgrid(*eixos, indexing="ij"), axis=-1).reshape(-1, 3)
    quadros = []
    for face, virar in ((indice[0], True), (indice[-1], False), (indice[:, 0], False), (indice[:, -1], True),
                        (indice[:, :, 0], True), (indice[:, :, -1], False)):
        a, b, c, e = (face[:-1, :-1].ravel(), face[1:, :-1].ravel(), face[1:, 1:].ravel(), face[:-1, 1:].ravel())
        quadros.append(np.r_[np.c_[a, c, b], np.c_[a, e, c]] if virar else np.r_[np.c_[a, b, c], np.c_[a, c, e]])
    triangulos = np.concatenate(quadros)
    fora = np.unique(triangulos)

    def n(v: float) -> str:
        return f"{v:.6E}".replace(".", ",")

    cab = ["Nome do modelo: " + modelo, "Nome do estudo: NL 1(-Default-)", "Tipo de plotagem: Nao linear - macro exportar_resultados_fea v1"]
    colunas = ("No;VON (N/m^2);P1 (N/m^2);P2 (N/m^2);P3 (N/m^2);SX (N/m^2);SY (N/m^2);SZ (N/m^2);TXY (N/m^2);TYZ (N/m^2);TXZ (N/m^2);"
               "ESTRN;UX (mm);UY (mm);UZ (mm);URES (mm);X (mm);Y (mm);Z (mm)")
    saida = {f"{modelo}.stl": stl(xyz[triangulos])}
    dados = ["Dados do estudo do SolidWorks Simulation", *cab, "", "malha;315;160;5;0",
             f"material;Aço de teste;{n(E_MPA * 1e6)};0,29;{n(FY * 1e6)};{n(450e6)};"]
    for etapa, base in enumerate(BARRA, 1):
        sigma = base * fator
        linhas = ["Data: 19/12/2026 10:00", *cab, f"Etapa da plotagem: {etapa}   tempo : {etapa}", "Tipo de resultado: varios", "", colunas]
        for i in fora:
            x, y, z = xyz[i]
            u = (sigma / E_MPA * x + (RESIDUAL_MM * x / 100 if not sigma else 0), -NU * sigma / E_MPA * y, -NU * sigma / E_MPA * z)
            linhas.append(";".join([str(i + 1), *(n(v * 1e6) for v in (sigma, sigma, 0, 0, sigma, 0, 0, 0, 0, 0)), n(sigma / RAZAO),
                                    *(n(v) for v in (*u, float(np.linalg.norm(u)))), *(n(v) for v in (x, y, z))]))
        saida[f"{modelo}-NL 1-etapa-{etapa}.csv"] = ("\r\n".join(linhas) + "\r\n").encode("cp1252")
        forca = sigma * 200  # A = 200 mm²
        if sigma:
            dados.append(f"reacao;{etapa};{etapa};{n(-forca)};0;0;{n(forca)};0;0;0;0")
            # Dois apoios na face X = 0: 3/4 da força embaixo, 1/4 em cima.
            dados += [f"no;{etapa};{int(i) + 1};0;{n(y)};{n(xyz[i][2])};{n(-forca * parte / nz)};0;0"
                      for j, y, parte in ((0, 0, 0.75), (ny - 1, 20, 0.25)) for i in indice[0, j]]
            dados += [f"conector;{etapa};Pino-1;{n(forca / 2)};0;{n(forca / 1000)};0", f"conector;{etapa};Pino-2;{n(forca / 4)};{n(10)};0;0",
                      f"contato;{etapa};Face 1;0;0;{n(forca * 0.6)};{n(forca * 0.6)};{n(forca * 0.06)}",
                      f"contato;{etapa};Face 2;0;0;{n(forca * 0.4)};{n(forca * 0.4)};"]
    saida[f"{modelo}-NL 1-dados.csv"] = ("\r\n".join(dados) + "\r\n").encode("cp1252")
    return saida


#: Etapas do pacote de ciclos: tempo, multiplicador da carga (curva 0-1-0-1-0), tensão em MPa e deformação em X da Chave.
CICLOS = ((0.5, 0.5, 300.0, 300 / E_MPA), (1.0, 1.0, 352.0, 0.010), (2.0, 0.0, 120.0, 0.0085), (3.0, 1.0, 352.0, 0.0102), (4.0, 0.0, 120.0, 0.0086))


def pacote_de_ciclos(*, residual: float = 0.0086, imposto_mm: float = 0.0, porca_sem_carga: float = 100.0) -> dict[str, bytes]:
    """Pacote da macro v2: duas peças encostadas, torque de 1 kN·m em dois ciclos, com deformação por elemento.

    A Chave é elastoplástica; a Porca, elástica linear, passa do fy sem escoar. Como no SolidWorks, TYZ vem igual a TXZ.
    """
    def n(v: float) -> str:
        return f"{v:.6E}".replace(".", ",")

    pecas = []
    for nome, a, b in (("Chave-1", (0, 0, 0), (100, 20, 10)), ("Porca-1", (100, 0, 0), (120, 20, 10))):
        x, y, z = (np.linspace(p, q, k) for p, q, k in zip(a, b, (11 if nome == "Chave-1" else 3, 5, 3), strict=True))
        xyz = np.stack(np.meshgrid(x, y, z, indexing="ij"), axis=-1)
        i = np.arange(xyz[..., 0].size).reshape(xyz.shape[:3])
        quadros = []
        for face, virar in ((i[0], True), (i[-1], False), (i[:, 0], False), (i[:, -1], True), (i[:, :, 0], True), (i[:, :, -1], False)):
            p, q, r, s = face[:-1, :-1].ravel(), face[1:, :-1].ravel(), face[1:, 1:].ravel(), face[:-1, 1:].ravel()
            quadros.append(np.r_[np.c_[p, r, q], np.c_[p, s, r]] if virar else np.r_[np.c_[p, q, r], np.c_[p, r, s]])
        triangulos = np.concatenate(quadros)
        pecas.append((nome, xyz.reshape(-1, 3), triangulos, np.unique(triangulos)))

    cab = ["Nome do modelo: montagem", "Nome do estudo: NL 1(-Default-)", "Tipo de plotagem: Nao linear - macro exportar_resultados_fea v2"]
    colunas = ("No;VON (N/m^2);P1 (N/m^2);P2 (N/m^2);P3 (N/m^2);SX (N/m^2);SY (N/m^2);SZ (N/m^2);TXY (N/m^2);TXZ (N/m^2);TYZ (N/m^2);"
               "UX (mm);UY (mm);UZ (mm);URES (mm);X (mm);Y (mm);Z (mm);Componente")
    dos_elementos = "Elemento;ESTRN;EPSX;EPSY;EPSZ;GMXY;GMXZ;GMYZ;X (mm);Y (mm);Z (mm);Componente"
    saida = {"montagem.stl": stl(np.concatenate([xyz[tri] for _, xyz, tri, _ in pecas]))}
    dados = ["Dados do estudo do SolidWorks Simulation", *cab, "", "malha;500;300;5;0", "qualidade;97,5;0,4;12,5;7;50;10;5;3,2",
             "opcao;1;0;0;4;5", f"material;Aço A;{n(E_MPA * 1e6)};0,29;{n(FY * 1e6)};{n(450e6)};{n(ET * 1e6)}", f"material;Aço B;{n(E_MPA * 1e6)};0,32;{n(710e6)};{n(1110e6)};",
             f"peca;Chave-1;Aço A;4;{n(E_MPA * 1e6)};0,29;{n(FY * 1e6)};{n(450e6)};{n(ET * 1e6)};400",
             f"peca;Porca-1;Aço B;0;{n(E_MPA * 1e6)};0,32;{n(710e6)};{n(1110e6)};;100",
             "carga;Torque-1;torque;1000;0;0;-1;50;10;0;Porca-1;0:0 1:1 2:0 3:1 4:0",
             "vinculo;Fixo-1;0;;;;Chave-1;0:0 1:1", f"vinculo;Face cilíndrica-1;7;{n(imposto_mm)};;0;Porca-1;0:0 1:1",
             "interacao;Interação global;1;1;", "interacao;Contato-1;0;0;0,2"]
    for etapa, (tempo, k, sigma, e) in enumerate(CICLOS, 1):
        e = residual if etapa == len(CICLOS) else e
        topo = ["Data: 20/12/2026 10:00", *cab, f"Etapa da plotagem: {etapa}   tempo : {n(tempo)}", "Tipo de resultado: varios", ""]
        nos, elementos, primeiro = [*topo, colunas], [*topo, dos_elementos], 1
        for nome, xyz, _, fora in pecas:
            valor = sigma if nome == "Chave-1" else (900.0 * k or porca_sem_carga)
            # Tração em X com os três cisalhamentos: o tensor tem de voltar inteiro das principais.
            t = np.array([[valor, 30.0, -20.0], [30.0, 0, 10.0], [-20.0, 10.0, 0]]) if k else np.diag([valor, 0, 0])
            p3, p2, p1 = np.linalg.eigvalsh(t)
            vm = float(np.sqrt(((p1 - p2) ** 2 + (p2 - p3) ** 2 + (p3 - p1) ** 2) / 2))
            ex = e if nome == "Chave-1" else valor / E_MPA
            for j in fora:
                x, y, z = xyz[j]
                u = ex * x
                nos.append(";".join([str(primeiro + int(j)), *(n(v * 1e6) for v in (vm, p1, p2, p3, t[0, 0], 0, 0, t[0, 1], t[0, 2], t[0, 2])),
                                     *(n(v) for v in (u, 0, 0, abs(u), x, y, z)), nome]))
                elementos.append(";".join([str(primeiro + int(j)), *(n(v) for v in (ex, ex, -ex / 2, -ex / 2, 0, 0, 0, x, y, z)), nome]))
            primeiro += len(xyz)
        saida[f"montagem-NL 1-etapa-{etapa}.csv"] = ("\r\n".join(nos) + "\r\n").encode("cp1252")
        saida[f"montagem-NL 1-etapa-{etapa}-elementos.csv"] = ("\r\n".join(elementos) + "\r\n").encode("cp1252")
        f = 1000 * k / 0.02  # binário de 20 mm de braço que segura 1 kN·m
        dados += [f"reacao;{etapa};{n(tempo)};0;0;0;0;0;0;0;0", f"no;{etapa};1;0;0;0;{n(-f)};0;0;Chave-1", f"no;{etapa};5;0;20;0;{n(f)};0;0;Chave-1",
                  f"no;{etapa};900;110;10;5;{n(5000)};{n(5000)};0;Porca-1"]
    saida["montagem-NL 1-dados.csv"] = ("\r\n".join(dados) + "\r\n").encode("cp1252")
    return saida


#: Curva S-N do pacote de fadiga: reta em log-log de 600 MPa em mil ciclos a 200 MPa em um milhão.
CURVA_SN = ((1e3, 600.0), (1e4, 600.0 / 3 ** (1 / 3)), (1e5, 600.0 / 3 ** (2 / 3)), (1e6, 200.0))
FU = 450.0


def vida_na_curva(tensao: np.ndarray | float) -> np.ndarray:
    """Vida pela reta em log-log, presa nas pontas como o Simulation faz."""
    n = 10 ** (3 + 3 * np.log(600 / np.maximum(np.asarray(tensao, dtype=float), 1e-9)) / np.log(3))
    return np.clip(n, 1e3, 1e6)


def pacote_de_fadiga(*, ciclos: float = 50_000, tipo: int = 1, media: int = 1, kf: float = 0.8, escala: float = 1.0, fonte: int = 0,
                     dano_em_pct: bool = True, estatico: bool = True, modelo: str = "barra", estudo: str = "Linear 1", maximo: float = 300.0,
                     unidade_da_curva: float = 1e6) -> dict[str, bytes]:
    """Barra em que σvM cresce de 100 MPa em X = 0 até ``maximo`` em X = 100, e o estudo de fadiga dela como a macro v3 exporta.

    Um evento de amplitude constante (0 alternado, 1 repetido), correção de Goodman e Kf: a vida de cada nó sai da reta da curva S-N.
    """
    def n(v: float) -> str:
        return f"{v:.6E}".replace(".", ",")

    x, y = (a.ravel() for a in np.meshgrid(np.linspace(0, 100, 21), np.linspace(0, 20, 5), indexing="ij"))
    sigma = 100 + (maximo - 100) * x / 100
    cab = [f"Nome do modelo: {modelo}"]
    saida: dict[str, bytes] = {}
    if estatico:
        linhas = ["Data: 21/12/2026 10:00", *cab, f"Nome do estudo: {estudo}(-Default-)", "Tipo de plotagem: Estatico - macro exportar_resultados_fea v3",
                  "Tipo de resultado: varios", "", "No;VON (N/m^2);P1 (N/m^2);P2 (N/m^2);P3 (N/m^2);X (mm);Y (mm);Z (mm);Componente"]
        linhas += [";".join([str(i + 1), *(n(v * 1e6) for v in (s_, s_, 0, 0)), n(a), n(b), n(0), "Barra-1"]) for i, (s_, a, b) in enumerate(zip(sigma, x, y, strict=True))]
        saida[f"{modelo}-{estudo}-etapa-1.csv"] = ("\r\n".join(linhas) + "\r\n").encode("cp1252")
        dados = ["Dados do estudo do SolidWorks Simulation", *cab, f"Nome do estudo: {estudo}(-Default-)",
                 "Tipo de plotagem: Estatico - macro exportar_resultados_fea v3", "", "malha;105;40;5;0",
                 f"material;Aço de teste;{n(E_MPA * 1e6)};0,29;{n(FY * 1e6)};{n(FU * 1e6)};"]
        saida[f"{modelo}-{estudo}-dados.csv"] = ("\r\n".join(dados) + "\r\n").encode("cp1252")
    s_max = sigma * escala
    sa, sm = (s_max, 0 * s_max) if tipo == 0 else (s_max / 2, s_max / 2)
    eq = (sa / (1 - sm / FU) if media == 1 else sa) / kf
    vida = vida_na_curva(eq)
    dano = ciclos / vida
    fator = 220.0 / eq
    topo = [*cab, "Nome do estudo: Fadiga 1(-Default-)", "Tipo de plotagem: Fadiga - macro exportar_resultados_fea v3", f"Estudos associados: {estudo}"]
    linhas = ["Data: 21/12/2026 10:05", *topo, "Tipo de resultado: varios", "",
              "No;Vida (ciclos);Dano;Fator de carga;Biaxialidade;X (mm);Y (mm);Z (mm);Componente"]
    linhas += [";".join([str(i + 1), n(v), n(d * (100 if dano_em_pct else 1)), n(f), n(0), n(a), n(b), n(0), "Barra-1"])
               for i, (v, d, f, a, b) in enumerate(zip(vida, dano, fator, x, y, strict=True))]
    saida[f"{modelo}-Fadiga 1-fadiga.csv"] = ("\r\n".join(linhas) + "\r\n").encode("cp1252")
    i, j = int(np.argmin(vida)) + 1, int(np.argmax(vida)) + 1
    dados = ["Dados do estudo do SolidWorks Simulation", *topo, "", f"fadiga;1;{media};{str(kf).replace('.', ',')};0;",
             f"evento;Evento-1;{tipo};;{n(ciclos)};", f"evento_estudo;Evento-1;{estudo};{str(escala).replace('.', ',')};",
             f"curva_sn;Aço de teste;{fonte};-1;" + (" ".join(f"{n(a)}:{n(b * unidade_da_curva)}" for a, b in CURVA_SN) if fonte == 0 else ""),
             f"fadiga_extremo;vida;{i};{n(vida.min())};{j};{n(vida.max())}",
             f"fadiga_extremo;dano;{j};{n(dano.min() * (100 if dano_em_pct else 1))};{i};{n(dano.max() * (100 if dano_em_pct else 1))}"]
    saida[f"{modelo}-Fadiga 1-dados.csv"] = ("\r\n".join(dados) + "\r\n").encode("cp1252")
    return saida
