"""Leitura dos arquivos exportados pelo SolidWorks Simulation (CSV da plotagem, STL e pacote da macro).

O CSV da plotagem traz um cabeçalho "chave: valor", uma linha de colunas e um valor por nó ou elemento,
com as coordenadas. O SolidWorks grava em Windows-1252 e muda separador, decimal e unidade conforme a
configuração da máquina; aqui tudo vira mm, MPa e deformação adimensional.
"""

from __future__ import annotations

import gzip
import hashlib
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field
from io import BytesIO
from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import NDArray
from pydantic import ValidationError

from app.schemas import resultados_fea as s

Vetor = NDArray[np.float64]
Inteiros = NDArray[np.int64]

LIMITE_DO_ENVIO = 20 * 1024 * 1024
LIMITE_ABERTO = 250 * 1024 * 1024
LIMITE_DE_ARQUIVOS = 400

ROTULOS: dict[str, str] = {
    "tensao_vm": "Tensão de von Mises", "tensao_p1": "Tensão principal P1", "tensao_p2": "Tensão principal P2",
    "tensao_p3": "Tensão principal P3", "tensao_int": "Intensidade de tensão P1 − P3",
    "tensao_tri": "Soma das principais P1 + P2 + P3",
    "tensao_sx": "Tensão normal SX", "tensao_sy": "Tensão normal SY", "tensao_sz": "Tensão normal SZ",
    "tensao_txy": "Tensão de cisalhamento TXY", "tensao_tyz": "Tensão de cisalhamento TYZ",
    "tensao_txz": "Tensão de cisalhamento TXZ",
    "pressao_contato": "Pressão de contato", "erro_energia": "Erro em norma de energia",
    "deformacao_total": "Deformação equivalente total", "deformacao_plastica": "Deformação plástica equivalente",
    "deformacao_elastica": "Deformação elástica equivalente",
    "deformacao_ex": "Deformação normal EPSX", "deformacao_ey": "Deformação normal EPSY", "deformacao_ez": "Deformação normal EPSZ",
    "deformacao_gxy": "Distorção GMXY", "deformacao_gxz": "Distorção GMXZ", "deformacao_gyz": "Distorção GMYZ", "fos": "Fator de segurança",
    "ux": "Deslocamento UX", "uy": "Deslocamento UY", "uz": "Deslocamento UZ",
    "ures": "Deslocamento resultante", "outra": "Resultado não identificado",
    "deformacao_volta": "Deformação que volta no alívio", "deformacao_somada": "Deformação somada ao repetir a carga",
    "regime": "Regime nos ciclos",
    "fadiga_vida": "Vida à fadiga", "fadiga_dano": "Dano de fadiga", "fadiga_fator": "Fator de carga à fadiga",
    "fadiga_biaxialidade": "Indicador de biaxialidade",
}
UNIDADES: dict[str, str] = {
    **{g: "MPa" for g in ROTULOS if g.startswith("tensao_")}, "pressao_contato": "MPa", "erro_energia": "%",
    **{g: "%" for g in ROTULOS if g.startswith("deformacao_")},
    "fos": "", "ux": "mm", "uy": "mm", "uz": "mm", "ures": "mm", "outra": "", "regime": "",
    "fadiga_vida": "ciclos", "fadiga_dano": "%", "fadiga_fator": "", "fadiga_biaxialidade": "",
}
#: Grandezas em que o menor valor é o pior.
MENOR_E_PIOR = frozenset({"fos", "fadiga_vida", "fadiga_fator"})
#: Componentes da deformação: entram nas contas dos ciclos e ficam fora da lista de campos da tela.
COMPONENTES_DA_DEFORMACAO = ("deformacao_ex", "deformacao_ey", "deformacao_ez", "deformacao_gxy", "deformacao_gxz", "deformacao_gyz")
#: Fator que leva o valor interno ao mostrado: a deformação é adimensional por dentro e % na tela.
ESCALA_DE_TELA = {g: 100.0 if g.startswith("deformacao_") or g == "fadiga_dano" else 1.0 for g in ROTULOS}

_TENSAO = {
    "n/m^2": 1e-6, "pa": 1e-6, "kpa": 1e-3, "mpa": 1.0, "gpa": 1e3, "n/mm^2": 1.0, "n/mm^2(mpa)": 1.0,
    "kgf/cm^2": 0.0980665, "kgf/mm^2": 9.80665, "psi": 0.006894757293, "ksi": 6.894757293, "bar": 0.1,
}
_COMPRIMENTO = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "in": 25.4, "pol": 25.4, "ft": 304.8, "um": 1e-3, "µm": 1e-3}


class ArquivoIlegivel(ValueError):
    """O arquivo não é uma exportação que o programa saiba ler; a mensagem diz o porquê."""


@dataclass(slots=True)
class Tabela:
    """Conteúdo numérico de um arquivo de campo: um valor por nó ou elemento em cada coluna."""

    ids: Inteiros
    xyz: Vetor
    colunas: dict[str, Vetor]
    componentes: list[str]
    componente: Inteiros
    local: str


@dataclass(slots=True)
class Lido:
    """Arquivo interpretado: os metadados da tela e o conteúdo numérico."""

    meta: s.ArquivoFea
    tabela: Tabela | None = None
    triangulos: Inteiros | None = None
    estudo: DadosDoEstudo | None = None


@dataclass(slots=True)
class DadosDoEstudo:
    """Arquivo de dados do estudo: material, malha, reações, conectores e contato (N, N·m, mm e MPa)."""

    materiais: list[s.Material] = field(default_factory=list)
    nos: int = 0
    elementos: int = 0
    tamanho_mm: float | None = None
    reacoes: list[s.ReacaoDoEstudo] = field(default_factory=list)
    conectores: list[s.ConectorDoEstudo] = field(default_factory=list)
    contatos: list[s.ContatoDoEstudo] = field(default_factory=list)
    pecas: list[s.PecaDaRodada] = field(default_factory=list)
    cargas: list[s.CargaDoEstudo] = field(default_factory=list)
    vinculos: list[s.VinculoDoEstudo] = field(default_factory=list)
    interacoes: list[s.InteracaoDoEstudo] = field(default_factory=list)
    qualidade: s.QualidadeDaMalha | None = None
    opcoes: s.OpcoesDoEstudoFea | None = None
    fadiga: DadosDaFadiga | None = None
    #: etapa → uma linha por nó: x, y, z, Fx, Fy, Fz.
    por_no: dict[int, Vetor] = field(default_factory=dict)
    #: etapa → a peça de cada linha de ``por_no``.
    pecas_dos_nos: dict[int, list[str]] = field(default_factory=dict)


@dataclass(slots=True)
class DadosDaFadiga:
    """O que o arquivo de dados diz do estudo de fadiga: eventos, método, curvas e os extremos do modelo inteiro."""

    opcoes: s.OpcoesDaFadiga | None = None
    eventos: list[s.EventoDeFadiga] = field(default_factory=list)
    curvas: list[s.CurvaSN] = field(default_factory=list)
    #: grandeza → (nó do menor, menor, nó do maior, maior), como a API devolveu.
    extremos: dict[str, tuple[int, float, int, float]] = field(default_factory=dict)

    def estudos(self) -> list[str]:
        return list(dict.fromkeys(e.estudo for ev in self.eventos for e in ev.estudos if e.estudo))


def simples(texto: str) -> str:
    """Minúsculas, sem acento e com um espaço só: a chave de comparação dos cabeçalhos."""
    sem = "".join(c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", sem).strip().lower()


def decodificar(dados: bytes) -> str:
    if dados[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return dados.decode("utf-16", errors="replace")
    try:
        return dados.decode("utf-8-sig")
    except UnicodeDecodeError:
        return dados.decode("cp1252", errors="replace")


def numero(texto: str) -> float:
    """Número com vírgula ou ponto decimal. Com os dois, o último é o decimal."""
    t = texto.strip().replace("\u00a0", "").replace(" ", "")
    if "," in t and "." in t:
        t = t.replace(".", "").replace(",", ".") if t.rfind(",") > t.rfind(".") else t.replace(",", "")
    return float(t.replace(",", "."))


# --------------------------------------------------------------------------- cabeçalho

_CHAVES = {
    "data": ("data", "date"),
    "modelo": ("nome do modelo", "model name"),
    "estudo": ("nome do estudo", "study name"),
    "plotagem": ("tipo de plotagem", "plot type"),
    "etapa": ("etapa da plotagem", "plot step", "passo da plotagem"),
    "resultado": ("tipo de resultado", "result type"),
    "criterio": ("criterio", "criterion"),
    "distribuicao": ("distribuicao do fator de seguranca", "factor of safety distribution"),
    "associados": ("estudos associados", "associated studies"),
}
_ETAPA = re.compile(r"(\d+)\D*?(?:tempo|time)\s*:?\s*([-+\d.,eE]+)", re.IGNORECASE)
_PRIMEIRA = {"no": "no", "node": "no", "elemento": "elemento", "element": "elemento"}


def _cabecalho(linhas: list[str]) -> dict[str, str]:
    achados: dict[str, str] = {}
    for linha in linhas:
        chave, separador, valor = linha.partition(":")
        if not separador:
            continue
        nome = simples(chave)
        for campo, opcoes in _CHAVES.items():
            if nome in opcoes:
                achados.setdefault(campo, valor.strip())
    return achados


def _linha_das_colunas(linhas: list[str]) -> tuple[int, str, list[str]] | None:
    for i, linha in enumerate(linhas[:200]):
        for separador in (";", "\t", ","):
            partes = [p.strip() for p in linha.split(separador)]
            if len(partes) >= 5 and simples(partes[0]) in _PRIMEIRA:
                return i, separador, partes
    return None


def _unidade(rotulo: str) -> str:
    achado = re.search(r"\((.*)\)\s*$", rotulo)
    return re.sub(r"\s+", "", achado.group(1)).lower() if achado else ""


def grandeza(resultado: str, plotagem: str = "") -> s.Grandeza:
    """Grandeza pelo "Tipo de resultado" e, na deformação, pelo tipo escolhido na plotagem."""
    r, p = simples(resultado), simples(plotagem)
    if (fadiga := _de_fadiga(r, p)) is not None:
        return fadiga
    if re.search(r"\bvon\b|\bvonmises\b", r):
        return "tensao_vm"
    if re.search(r"\bfos\b|fator de seguranca|factor of safety", r):
        return "fos"
    if re.search(r"\bestrn\b|deformacao equivalente|equivalent strain", r):
        tipo = re.match(r"(plastic|elastic|total)", p) or re.search(r"\b(plastic|elastic)", p)
        return {"plastic": "deformacao_plastica", "elastic": "deformacao_elastica"}.get(  # type: ignore[return-value]
            tipo.group(1) if tipo else "", "deformacao_total")
    if re.search(r"\b(peeq|deformacao plastica|plastic strain)\b", r):
        return "deformacao_plastica"
    if re.search(r"\bcp\b|pressao de contato|contact pressure", r):
        return "pressao_contato"
    for sigla, nome in (
        ("ures", "ures"), ("ux", "ux"), ("uy", "uy"), ("uz", "uz"),
        ("p1", "tensao_p1"), ("p2", "tensao_p2"), ("p3", "tensao_p3"), ("int", "tensao_int"), ("tri", "tensao_tri"),
        ("sx", "tensao_sx"), ("sy", "tensao_sy"), ("sz", "tensao_sz"),
        ("txy", "tensao_txy"), ("tyz", "tensao_tyz"), ("txz", "tensao_txz"), ("err", "erro_energia"),
        ("epsx", "deformacao_ex"), ("epsy", "deformacao_ey"), ("epsz", "deformacao_ez"),
        ("gmxy", "deformacao_gxy"), ("gmxz", "deformacao_gxz"), ("gmyz", "deformacao_gyz"),
    ):
        if re.search(rf"\b{sigla}\b", r):
            return nome  # type: ignore[return-value]
    return "outra"


def _de_fadiga(r: str, p: str) -> s.Grandeza | None:
    """Vida, dano, fator de carga e biaxialidade. O tipo pode vir só na plotagem: "Fadiga(Danos) Resultados1"."""
    do_estudo = bool(re.search(r"\bfadiga\b|\bfatigue\b", p))
    for texto in (r, p) if do_estudo else (r,):
        if re.search(r"\bdanos?\b|\bdamage\b", texto):
            return "fadiga_dano"
        if re.search(r"\bvida\b|\blife\b", texto):
            return "fadiga_vida"
        if re.search(r"biaxial", texto):
            return "fadiga_biaxialidade"
        if re.search(r"fator de carga|load factor", texto) or (do_estudo and re.search(r"fator de seguranca|factor of safety|\bfos\b", texto)):
            return "fadiga_fator"
    return None


def _fator(g: str, unidade: str, rotulo: str) -> float:
    if g.startswith("tensao_") or g == "pressao_contato":
        if unidade not in _TENSAO:
            raise ArquivoIlegivel(
                f"A coluna “{rotulo}” não traz uma unidade de tensão conhecida. Exporte em N/mm² (MPa) ou N/m²."
            )
        return _TENSAO[unidade]
    if g in {"ux", "uy", "uz", "ures"}:
        if unidade not in _COMPRIMENTO:
            raise ArquivoIlegivel(
                f"A coluna “{rotulo}” não traz uma unidade de comprimento conhecida. Exporte em mm."
            )
        return _COMPRIMENTO[unidade]
    # O dano sem unidade fica como veio: só com a vida ao lado se sabe se é fração ou porcentagem (fadiga.acertar_dano).
    return 0.01 if (g.startswith("deformacao_") or g == "fadiga_dano") and unidade == "%" else 1.0


def _analise(cab: dict[str, str], etapa: int | None) -> s.Analise:
    texto = simples(f"{cab.get('plotagem', '')} {cab.get('estudo', '')}")
    if "nao linear" in texto or "nonlinear" in texto or "non-linear" in texto:
        return "nao_linear"
    if re.search(r"\b(estatico|estatica|static|linear)\b", texto):
        return "linear"
    return "nao_linear" if etapa is not None else "linear"


_MESES = {m: i for i, par in enumerate((
    ("jan", "jan"), ("fev", "feb"), ("mar", "mar"), ("abr", "apr"), ("mai", "may"), ("jun", "jun"), ("jul", "jul"),
    ("ago", "aug"), ("set", "sep"), ("out", "oct"), ("nov", "nov"), ("dez", "dec")), 1) for m in par}


def _data(texto: str) -> str:
    """ "09:37; quinta-feira; dezembro 17; 2026" vira "17/12/2026 09:37"; formato desconhecido fica como veio."""
    claro = simples(texto)
    ano, hora = re.search(r"\b(20\d\d)\b", claro), re.search(r"\b(\d{1,2}:\d\d)\b", claro)
    dia = re.search(r"\b(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)[a-z]*\W+(\d{1,2})\b(?!:)", claro)
    if not ano or not dia:
        return texto
    return f"{int(dia.group(2)):02d}/{_MESES[dia.group(1)]:02d}/{ano.group(1)}" + (f" {hora.group(1)}" if hora else "")


def _ler_corpo(linhas: list[str], separador: str, colunas: int) -> pd.DataFrame:
    # O nome do componente pode trazer o separador: só as primeiras colunas são fixas.
    partes = [linha.split(separador, colunas - 1) for linha in linhas if linha.strip()]
    return pd.DataFrame([p for p in partes if len(p) >= min(colunas, 5)])


def _numerica(coluna: pd.Series[Any]) -> Vetor:
    """Texto → número, com vírgula ou ponto decimal; o que não é número vira NaN.

    Tudo em bloco, pelas funções de texto do numpy: pelos métodos ``.str`` do pandas, a leitura de um
    pacote da macro levava meio minuto.
    """
    bruto = coluna.to_numpy(dtype=object)
    texto = np.strings.strip(np.where(pd.isna(bruto), "", bruto).astype(np.str_))
    if np.strings.find(texto, ",").max(initial=-1) >= 0:
        if np.strings.find(texto, ".").max(initial=-1) >= 0 and re.search(r"\.\d{3},", "\n".join(texto.tolist())):
            texto = np.strings.replace(texto, ".", "")
        texto = np.strings.replace(texto, ",", ".")
    try:
        return np.where(texto == "", "nan", texto).astype(np.float64)
    except ValueError:  # algum texto que não é número: só ele vira NaN
        return np.asarray(pd.to_numeric(pd.Series(texto, dtype=object), errors="coerce"), dtype=np.float64)


def _ler_campo(nome: str, dados: bytes, texto: str) -> Lido:
    linhas = texto.splitlines()
    achado = _linha_das_colunas(linhas)
    if achado is None:
        raise ArquivoIlegivel(
            "Não encontrei a linha de colunas (Nó ou Elemento, Valor, X, Y, Z). "
            "Use Listar resultados ou Sonda › Salvar, na plotagem do Simulation."
        )
    indice, separador, colunas = achado
    cab = _cabecalho(linhas[:indice])
    quadro = _ler_corpo(linhas[indice + 1:], separador, len(colunas))
    if quadro.empty:
        raise ArquivoIlegivel("O arquivo tem o cabeçalho, mas nenhum valor.")

    nomes = [simples(c) for c in colunas]
    eixos = {e: next((i for i, n in enumerate(nomes) if re.match(rf"{e}\b", n)), None) for e in "xyz"}
    if any(i is None for i in eixos.values()):
        raise ArquivoIlegivel("Faltam as coordenadas X, Y e Z. Exporte com as coordenadas dos nós.")
    i_comp = next((i for i, n in enumerate(nomes) if n.startswith("component")), None)
    ids = _numerica(quadro[0])
    unidade_xyz = _unidade(colunas[eixos["x"]])  # type: ignore[index]
    if unidade_xyz and unidade_xyz not in _COMPRIMENTO:
        raise ArquivoIlegivel(f"As coordenadas vêm em “{unidade_xyz}”, unidade que não reconheço. Exporte em mm.")
    xyz = np.column_stack([
        _numerica(quadro[i]) * _COMPRIMENTO.get(_unidade(colunas[i]) or "mm", 1.0)
        for i in eixos.values() if i is not None
    ])

    resultado, plotagem = cab.get("resultado", ""), cab.get("plotagem", "")
    campos: dict[str, Vetor] = {}
    originais: dict[str, tuple[str, float]] = {}
    lidas: list[s.ColunaLida] = []
    avisos: list[str] = []
    for i, rotulo in enumerate(colunas):
        if i == 0 or i == i_comp or i in eixos.values() or i not in quadro:
            continue
        generica = nomes[i].startswith(("valor", "value"))
        g = grandeza(resultado if generica else re.sub(r"\(.*", "", rotulo), plotagem)
        if g in campos:
            continue
        bruta = re.search(r"\((.*)\)\s*$", rotulo)
        originais[g] = (bruta.group(1).strip() if bruta else "", _fator(g, _unidade(rotulo), rotulo))
        campos[g] = _numerica(quadro[i]) * originais[g][1]
        if g == "outra":
            avisos.append(f"Não reconheci o tipo de resultado “{resultado or rotulo}”. Escolha a grandeza na tabela de arquivos.")
    if not campos:
        raise ArquivoIlegivel("O arquivo não tem coluna de valor.")
    if not np.nan_to_num(campos.get("deformacao_total", np.ones(1))).any():
        # O Simulation devolve a deformação nodal zerada na não linear: isso é ausência de dado, não peça sem deformação.
        del campos["deformacao_total"]
        zerada = "A deformação total veio toda zerada do SolidWorks e foi deixada de fora. Baixe a macro nova e exporte de novo."
        if not campos:
            raise ArquivoIlegivel(zerada)
        avisos.append(zerada)

    validos = np.isfinite(ids) & np.isfinite(xyz).all(axis=1) & np.all([np.isfinite(v) for v in campos.values()], axis=0)
    if not validos.any():
        raise ArquivoIlegivel("Não consegui ler os números do arquivo. Confira o separador decimal da exportação.")
    if (fora := int((~validos).sum())):
        avisos.append(f"{fora} linha(s) sem número válido foram deixadas de fora.")
    comp = quadro[i_comp].fillna("").astype(str).str.strip() if i_comp is not None and i_comp in quadro else pd.Series([""] * len(quadro))
    codigos, unicos = pd.factorize(comp[validos])

    inteiros = ids[validos].astype(np.int64)
    posicoes = xyz[validos]
    valores = {g: v[validos] for g, v in campos.items()}
    recuperar_tyz(valores)
    # Nó partilhado por duas faces sai repetido, com o mesmo valor: conta uma vez.
    chave = np.column_stack([inteiros.astype(np.float64), posicoes, *valores.values()])
    _, primeiros = np.unique(chave, axis=0, return_index=True)
    ordem = np.sort(primeiros)
    if len(ordem) < len(inteiros):
        avisos.append(f"{len(inteiros) - len(ordem)} linha(s) repetidas (nós de mais de uma face) contadas uma vez só.")

    local = _PRIMEIRA[nomes[0]]
    tabela = Tabela(ids=inteiros[ordem], xyz=posicoes[ordem], colunas={g: v[ordem] for g, v in valores.items()},
                    componentes=[str(u) for u in unicos], componente=np.asarray(codigos, dtype=np.int64)[ordem], local=local)
    for chave_do_campo, v in tabela.colunas.items():
        lidas.append(s.ColunaLida(
            grandeza=chave_do_campo, rotulo=ROTULOS[chave_do_campo], unidade=UNIDADES[chave_do_campo],  # type: ignore[arg-type]
            minimo=float(v.min()), maximo=float(v.max()),
            unidade_original=originais.get(chave_do_campo, ("", 1.0))[0], fator=originais.get(chave_do_campo, ("", 1.0))[1]))

    etapa = tempo = None
    if (m := _ETAPA.search(cab.get("etapa", ""))):
        etapa, tempo = int(m.group(1)), numero(m.group(2))
    estudo, _, configuracao = cab.get("estudo", "").partition("(")
    fadiga = any(g.startswith("fadiga_") for g in tabela.colunas) or bool(re.search(r"\bfadiga\b|\bfatigue\b", simples(plotagem)))
    minimo = re.search(r"=\s*([\d.,]+)", cab.get("distribuicao", ""))
    meta = s.ArquivoFea(
        sha256=hashlib.sha256(dados).hexdigest(), nome=nome, tamanho=len(dados), tipo="campo",
        modelo=cab.get("modelo", ""), estudo=estudo.strip(), configuracao=configuracao.strip(" -)"),
        analise=None if fadiga else _analise(cab, etapa), plotagem=re.sub(r"\s+", " ", plotagem).strip(), data=_data(cab.get("data", "")),
        fadiga=fadiga, estudos_da_fadiga=[x.strip() for x in cab.get("associados", "").split("|") if x.strip()],
        etapa=etapa, tempo_s=tempo, local=local, colunas=lidas, n=len(tabela.ids),  # type: ignore[arg-type]
        componentes=tabela.componentes, criterio_fos=cab.get("criterio", ""),
        fos_minimo_informado=numero(minimo.group(1)) if minimo else None, avisos=avisos, unidade_das_coordenadas=unidade_xyz,
    )
    return Lido(meta=meta, tabela=tabela)


def recuperar_tyz(v: dict[str, Vetor]) -> None:
    """Refaz TYZ quando o arquivo repete TXZ no lugar dele.

    ``GetStress`` do SolidWorks 2026 devolve TXZ nas duas posições. As principais dizem o TYZ certo: o módulo
    pela soma dos quadrados e o sinal pelo determinante do tensor.
    """
    nomes = ["tensao_" + c for c in ("sx", "sy", "sz", "txy", "txz", "tyz", "p1", "p2", "p3")]
    if any(n not in v for n in nomes):
        return
    sx, sy, sz, xy, xz, yz, p1, p2, p3 = (v[n] for n in nomes)
    if not xz.any() or not np.allclose(xz, yz, rtol=1e-6, atol=1e-9):
        return
    quadrado = (p1**2 + p2**2 + p3**2 - sx**2 - sy**2 - sz**2 - 2 * xy**2) / 2 - xz**2
    modulo = np.sqrt(np.maximum(quadrado, 0))
    sobra = p1 * p2 * p3 - (sx * (sy * sz - modulo**2) - xy * xy * sz - xz * xz * sy)
    v["tensao_tyz"] = np.where(sobra * xy * xz < 0, -modulo, modulo)


# --------------------------------------------------------------------------- dados do estudo

PRIMEIRA_LINHA_DO_ESTUDO = "dados do estudo"
#: Código da unidade da malha no Simulation (swsLinearUnit_e).
_UNIDADE_DA_MALHA = {0: 1.0, 1: 10.0, 2: 1000.0, 3: 25.4, 4: 304.8}


_VINCULOS = ("geometria fixa", "imóvel, sem translação", "simetria", "rolete", "dobradiça fixa", "geometria de referência",
             "face plana", "face cilíndrica", "face esférica", "simetria cíclica")
_DIRECOES = {7: ("radial", "circunferencial", "axial"), 8: ("radial", "longitudinal", "latitudinal"),
             6: ("direção 1", "direção 2", "normal à face")}
_INTERACOES = ("contato sem penetração", "unida", "ajuste por contração", "livre", "parede virtual")
_LINHAS = {"material", "malha", "reacao", "no", "conector", "contato", "peca", "carga", "vinculo", "interacao", "qualidade", "opcao",
           "fadiga", "evento", "evento_estudo", "curva_sn", "fadiga_extremo"}


def _curva(texto: str) -> list[tuple[float, float]]:
    """ "0:0 1:1 2:0" vira os pares de tempo e multiplicador."""
    return [(numero(a), numero(b)) for a, _, b in (p.partition(":") for p in texto.split()) if b]


def _tres(v: list[str]) -> tuple[float, float, float] | None:
    return (numero(v[0]), numero(v[1]), numero(v[2])) if all(v[:3]) else None


def _do_modelo(lido: DadosDoEstudo, tipo: str, n: list[str]) -> None:
    """Linhas que descrevem o estudo: peças, cargas, vínculos, interações, malha e opções."""
    if tipo == "peca":
        e, nu, fy, fu, et = (numero(x) if x else None for x in n[3:8])
        m = s.Material(nome=n[1][:160], E_MPa=(e or 205e9) * 1e-6, nu=0.29 if nu is None else nu, fy_MPa=fy * 1e-6 if fy else None,
                       fu_MPa=fu * 1e-6 if fu else None, Et_MPa=et * 1e-6 if et else None, origem="Material do estudo do SolidWorks")
        lido.pecas.append(s.PecaDaRodada(nome=n[0][:200], material=m, elastica=bool(n[2]) and numero(n[2]) <= 2))
    elif tipo == "carga":
        direcao = _tres(n[3:6])
        lido.cargas.append(s.CargaDoEstudo(
            nome=n[0], tipo=n[1], valor=numero(n[2] or "0"), direcao=direcao if direcao and any(direcao) else None,  # type: ignore[arg-type]
            ponto=_tres(n[6:9]), pecas=n[9], curva=_curva(n[10])))
    elif tipo == "vinculo":
        qual = int(numero(n[1])) if n[1] else -1
        lido.vinculos.append(s.VinculoDoEstudo(
            nome=n[0], tipo=_VINCULOS[qual] if 0 <= qual < len(_VINCULOS) else "vínculo", imposto_mm=[numero(x) if x else None for x in n[2:5]],
            direcoes=list(_DIRECOES.get(qual, ("direção 1", "direção 2", "direção 3"))), pecas=n[5], curva=_curva(n[6])))
    elif tipo == "interacao":
        qual = int(numero(n[2] or "0"))
        lido.interacoes.append(s.InteracaoDoEstudo(
            nome=n[0], do_modelo_todo=n[1] == "1", tipo=_INTERACOES[qual] if 0 <= qual < len(_INTERACOES) else "interação",
            atrito=numero(n[3]) if n[3] else None))
    elif tipo == "qualidade":
        lido.qualidade = s.QualidadeDaMalha(
            ate_3_pct=numero(n[0]), acima_de_10_pct=numero(n[1]), pior_razao=numero(n[2]), pior_elemento=int(numero(n[3])) if n[3] else None,
            pior_ponto=_tres(n[4:7]), pior_jacobiano=numero(n[7]) if n[7] else None)
    else:
        def sim(x: str) -> bool | None:
            return x == "1" if x else None

        lido.opcoes = s.OpcoesDoEstudoFea(
            grandes_deslocamentos=sim(n[0]), grandes_deformacoes=sim(n[1]), tempo_inicial_s=numero(n[2]) if n[2] else None,
            tempo_final_s=numero(n[3]) if n[3] else None, etapas=int(numero(n[4])) if n[4] else None)


_TENSAO_DA_FADIGA: tuple[Any, ...] = ("intensidade", "von_mises", "principal")
_MEDIA: tuple[Any, ...] = ("nenhuma", "goodman", "gerber", "soderberg")
_EVENTOS: tuple[Any, ...] = ("alternado", "repetido", "razao", "picos", "variavel")
_FONTE_DA_CURVA: tuple[Any, ...] = ("usuario", "asme_inox", "asme_carbono", "equacao")
_EXTREMOS = {"vida": "fadiga_vida", "dano": "fadiga_dano", "fator": "fadiga_fator", "biaxialidade": "fadiga_biaxialidade"}


def _qual(opcoes: tuple[Any, ...], texto: str) -> Any:
    """Opção pelo código da API; vazio ou fora da lista fica sem valor."""
    i = int(numero(texto)) if texto else -1
    return opcoes[i] if 0 <= i < len(opcoes) else None


def _da_fadiga(f: DadosDaFadiga, tipo: str, n: list[str]) -> None:
    """Linhas do estudo de fadiga: método, eventos, estudos associados, curvas S-N e extremos."""
    if tipo == "fadiga":
        f.opcoes = s.OpcoesDaFadiga(
            tensao=_qual(_TENSAO_DA_FADIGA, n[0]), media=_qual(_MEDIA, n[1]), kf=numero(n[2]) if n[2] else None,
            interacao=_qual(("aleatoria", "nenhuma"), n[3]), vida_infinita=(numero(n[4]) or None) if n[4] else None)
    elif tipo == "evento":
        razao = {"alternado": -1.0, "repetido": 0.0}.get(qual := _qual(_EVENTOS, n[1]), numero(n[2]) if n[2] and qual == "razao" else None)
        # O Simulation guarda a última razão digitada, mesmo com um tipo de carga que não a usa. −1 e 0 podem ser só o padrão.
        digitada = numero(n[2]) if n[2] and qual in ("alternado", "repetido") else None
        sem_uso = digitada if digitada is not None and min(abs(digitada), abs(digitada + 1)) > 0.01 else None
        f.eventos.append(s.EventoDeFadiga(nome=n[0], tipo=qual, R=razao, R_sem_uso=sem_uso, ciclos=(numero(n[3]) or None) if n[3] else None,
                                          repeticoes=(numero(n[4]) or None) if n[4] else None))
    elif tipo == "evento_estudo":
        dono = next((e for e in f.eventos if e.nome == n[0]), None)
        if dono is None:
            raise ValueError("evento desconhecido")
        dono.estudos.append(s.EstudoDoEvento(estudo=n[1], escala=numero(n[2]) if n[2] else None,
                                             etapa=(int(numero(n[3])) or None) if n[3] else None))
    elif tipo == "curva_sn":
        pares = sorted(_curva(n[3]))
        ciclos, tensao = [a for a, _ in pares], [b for _, b in pares]
        # A API não diz a unidade da curva. Tensão de fadiga em MPa não chega a um milhão: acima disso, é Pa.
        fator = 1e-6 if max(tensao, default=0.0) > 1e6 else 1.0
        f.curvas.append(s.CurvaSN(material=n[0], origem=_qual(_FONTE_DA_CURVA, n[1]), R=numero(n[2]) if n[2] else None,
                                  ciclos=ciclos, tensao_MPa=[x * fator for x in tensao]))
    else:
        f.extremos[_EXTREMOS[simples(n[0])]] = int(numero(n[1])), numero(n[2]), int(numero(n[3])), numero(n[4])


def _ler_estudo(nome: str, dados: bytes, texto: str) -> Lido:
    """Uma linha por item, com ponto e vírgula. O que a macro grava está descrito na própria macro."""
    lido = DadosDoEstudo()
    linhas = texto.splitlines()
    cab = _cabecalho([x for x in linhas if ";" not in x.partition(":")[0]])
    avisos: list[str] = []
    nos: dict[int, list[list[float]]] = {}
    for i, linha in enumerate(linhas[1:], 2):
        partes = [p.strip() for p in linha.split(";")]
        tipo = simples(partes[0])
        if tipo not in _LINHAS:
            continue
        # A planilha do Excel completa a linha com separadores no fim.
        n = partes[1:] + [""] * 12
        try:
            if tipo == "material":
                e, nu, fy, fu, et = (numero(x) if x else None for x in n[1:6])
                if e and nu is not None:
                    lido.materiais.append(s.Material(
                        nome=n[0][:160], E_MPa=e * 1e-6, nu=nu, fy_MPa=fy * 1e-6 if fy else None, fu_MPa=fu * 1e-6 if fu else None,
                        Et_MPa=et * 1e-6 if et else None, origem="Material do estudo do SolidWorks"))
            elif tipo == "malha":
                lido.nos, lido.elementos = int(numero(n[0] or "0")), int(numero(n[1] or "0"))
                if n[2]:
                    tamanho = numero(n[2]) * _UNIDADE_DA_MALHA.get(int(numero(n[3] or "0")), 1.0)
                    # A primeira macro gravou metro dizendo que era mm.
                    lido.tamanho_mm = tamanho * (1000 if "resultados_fea v1" in cab.get("plotagem", "") and tamanho < 1 else 1) or None
            elif tipo == "reacao":
                fx, fy_, fz = numero(n[2]), numero(n[3]), numero(n[4])
                m = [numero(x) if x else 0.0 for x in n[6:10]]
                lido.reacoes.append(s.ReacaoDoEstudo(
                    etapa=int(numero(n[0])), tempo_s=numero(n[1]) if n[1] else None, forca_N=(fx, fy_, fz),
                    forca_total_N=numero(n[5]) if n[5] else float(np.hypot(np.hypot(fx, fy_), fz)),
                    momento_Nm=(m[0], m[1], m[2]), momento_total_Nm=m[3] or float(np.linalg.norm(m[:3]))))
            elif tipo == "no":
                nos.setdefault(int(numero(n[0])), []).append([numero(x) for x in n[2:8]])
                lido.pecas_dos_nos.setdefault(int(numero(n[0])), []).append(n[8])
            elif tipo == "conector":
                v, a, f, q = (abs(numero(x)) if x else 0.0 for x in n[2:6])
                lido.conectores.append(s.ConectorDoEstudo(etapa=int(numero(n[0])), nome=n[1], cortante_N=v, axial_N=a, fletor_Nm=f, torque_Nm=q))
            elif tipo in ("fadiga", "evento", "evento_estudo", "curva_sn", "fadiga_extremo"):
                lido.fadiga = lido.fadiga or DadosDaFadiga()
                _da_fadiga(lido.fadiga, tipo, n)
            elif tipo != "contato":
                _do_modelo(lido, tipo, n)
            else:
                x, y, z = (numero(v) if v else 0.0 for v in n[2:5])
                lido.contatos.append(s.ContatoDoEstudo(
                    etapa=int(numero(n[0])), nome=n[1], forca_N=(x, y, z),
                    normal_N=abs(numero(n[5])) if n[5] else float(np.linalg.norm([x, y, z])), atrito_N=abs(numero(n[6])) if n[6] else None))
        except (ValueError, KeyError, ValidationError):
            avisos.append(f"Linha {i} ({partes[0]}) sem número válido: ficou de fora.")
    lido.por_no = {k: np.asarray(v, dtype=np.float64) for k, v in nos.items()}
    total = len(lido.materiais) + len(lido.reacoes) + len(lido.conectores) + len(lido.contatos) + len(nos) + len(lido.pecas) + len(lido.cargas)
    fad = lido.fadiga
    if fad is not None:
        total += len(fad.eventos) + len(fad.curvas) + len(fad.extremos)
    if not total and not lido.nos:
        raise ArquivoIlegivel("O arquivo de dados do estudo não tem nenhuma linha de material, malha, reacao, conector ou contato.")
    estudo, _, configuracao = cab.get("estudo", "").partition("(")
    partes_lidas = [f"{n} {nome_}" for n, nome_ in (
        (len(lido.pecas), "peça(s)"), (len(lido.cargas), "carga(s)"), (len(lido.vinculos), "vínculo(s)"), (len(lido.materiais), "material(is)"), (len(lido.reacoes), "reação(ões)"), (len(lido.conectores), "linha(s) de conector"),
        (len(lido.contatos), "linha(s) de contato"), (len(fad.eventos) if fad else 0, "evento(s) de fadiga"),
        (sum(bool(c.ciclos) for c in fad.curvas) if fad else 0, "curva(s) S-N")) if n]
    return Lido(estudo=lido, meta=s.ArquivoFea(
        sha256=hashlib.sha256(dados).hexdigest(), nome=nome, tamanho=len(dados), tipo="estudo", modelo=cab.get("modelo", ""),
        estudo=estudo.strip(), configuracao=configuracao.strip(" -)"), analise=None if fad else _analise(cab, None),
        fadiga=fad is not None, estudos_da_fadiga=fad.estudos() if fad else [],
        plotagem="Dados do estudo: " + ", ".join(partes_lidas or ["malha"]), n=total, avisos=avisos))


# --------------------------------------------------------------------------- entrada


def e_stl(nome: str, dados: bytes) -> bool:
    if len(dados) >= 84 and len(dados) == 84 + 50 * int.from_bytes(dados[80:84], "little"):
        return True
    return nome.lower().endswith(".stl") or (dados[:5].lower() == b"solid" and b"facet" in dados[:2000])


def ler(nome: str, dados: bytes) -> Lido:
    """Interpreta um arquivo. Levanta ``ArquivoIlegivel`` com o motivo quando não dá."""
    if not dados:
        raise ArquivoIlegivel("O arquivo está vazio.")
    if e_stl(nome, dados):
        from app.calculo.fea import malha

        superficie = malha.ler_stl(dados)
        return Lido(meta=s.ArquivoFea(
            sha256=hashlib.sha256(dados).hexdigest(), nome=nome, tamanho=len(dados), tipo="stl",
            n=len(superficie.triangulos),
        ))
    if dados[:4] == b"PK\x03\x04":
        from app.calculo.gbcad import resultado

        if resultado.e_do_gbcad(dados):
            return resultado.ler(nome, dados)
        raise ArquivoIlegivel("Planilha do Excel ou pacote compactado não é lido aqui. Salve como CSV ou envie um .zip só com CSV e STL.")
    if b"\x00" in dados[:4000] and dados[:2] not in (b"\xff\xfe", b"\xfe\xff"):
        raise ArquivoIlegivel("O arquivo não é texto nem STL.")
    texto = decodificar(dados)
    if simples(texto[:200]).startswith(PRIMEIRA_LINHA_DO_ESTUDO):
        return _ler_estudo(nome, dados, texto)
    return _ler_campo(nome, dados, texto)


def abrir_pacotes(arquivos: list[tuple[str, bytes]]) -> list[tuple[str, bytes]]:
    """Troca cada .zip pelos CSV e STL que ele traz, e cada .gz pelo arquivo original, com teto de tamanho."""
    saida: list[tuple[str, bytes]] = []
    total = 0
    for nome, dados in arquivos:
        if nome.lower().endswith(".gz"):  # a tela compacta os arquivos grandes antes de enviar
            try:
                with gzip.GzipFile(fileobj=BytesIO(dados)) as aberto:
                    conteudo = aberto.read(LIMITE_ABERTO - total + 1)
            except (OSError, EOFError) as erro:
                raise ArquivoIlegivel(f"{nome}: o arquivo compactado está danificado.") from erro
            total += len(conteudo)
            if total > LIMITE_ABERTO:
                raise ArquivoIlegivel(f"{nome}: o arquivo aberto passa do limite de 250 MB.")
            saida.append((nome[:-3], conteudo))
            continue
        if not nome.lower().endswith(".zip"):
            saida.append((nome, dados))
            continue
        try:
            pacote = zipfile.ZipFile(BytesIO(dados))
        except zipfile.BadZipFile as erro:
            raise ArquivoIlegivel(f"{nome}: o .zip está danificado.") from erro
        for item in pacote.infolist():
            if item.is_dir() or not item.filename.lower().endswith((".csv", ".txt", ".stl")):
                continue
            total += item.file_size
            if total > LIMITE_ABERTO or len(saida) >= LIMITE_DE_ARQUIVOS:
                raise ArquivoIlegivel(f"{nome}: o pacote aberto passa do limite de 250 MB ou de 400 arquivos.")
            with pacote.open(item) as aberto:
                conteudo = aberto.read(item.file_size + 1)
            if len(conteudo) > item.file_size:
                raise ArquivoIlegivel(f"{nome}: o .zip está danificado.")
            saida.append((item.filename.replace("\\", "/").rsplit("/", 1)[-1], conteudo))
    return saida


_MEMORIA: dict[str, Lido] = {}


def ler_uma_vez(sha: str, nome: str, dados: bytes) -> Lido:
    """Leitura guardada por conteúdo: a prévia relê os mesmos arquivos a cada mudança na tela."""
    if (pronto := _MEMORIA.get(sha)) is None:
        pronto = ler(nome, dados)
        if len(_MEMORIA) >= 240:  # duas rodadas com todas as etapas, em dois arquivos cada
            _MEMORIA.pop(next(iter(_MEMORIA)))
        _MEMORIA[sha] = pronto
    return pronto

