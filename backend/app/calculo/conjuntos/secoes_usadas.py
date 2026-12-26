"""A seção de cada peça da estrutura, para o memorial: o desenho, as propriedades e de onde ela veio.

Na tela, a peça com uma seção desenhada guarda só o nome, A, I e W. O memorial precisa do resto: o desenho com
as medidas e o que o cisalhamento, a torção e a flambagem fora do plano pedem (Q, t, J, Wt e a inércia do
outro eixo). Aqui a peça volta à fonte: o documento de seção do projeto, a seção salva no catálogo, o perfil
laminado ou a forma por medidas. As contas continuam com o A, o I e o W da peça; o desenho só entra como o
usado quando dá os mesmos valores.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from app.calculo import estrutura, nucleo, secoes
from app.calculo.conjuntos import complemento
from app.calculo.conjuntos.desenho import n
from app.schemas import barras as b
from app.schemas import portico as p
from core import esboco as eb
from core import secao_desenhada as sd
from core import section_catalog as catalogo
from core.beam_script import formatar_numero, texto_entre_aspas
from core.beam_sections import SecaoViga

#: Diferença de A, I ou W entre o desenho e a peça que ainda é arredondamento.
TOLERANCIA = 0.005
#: As medidas da forma da peça na ordem dela → o modelo pronto que a desenha.
MODELO_DA_FORMA = {"retangular": "chapa", "circular": "barra_circ", "tubo": "tubo_circ", "tubo_retangular": "tubo_ret", "perfil_i": "i"}
NOME_DA_FORMA = {
    "retangular": "Retangular", "circular": "Circular Ø", "tubo": "Tubo Ø", "tubo_retangular": "Tubo retangular",
    "perfil_i": "Perfil I",
}


@dataclass(frozen=True)
class FonteDeSecao:
    """Um documento de seção do projeto, na versão gravada hoje."""

    documento: str
    nome: str
    versao: int
    esboco: Mapping[str, Any]


@dataclass
class SecaoUsada:
    nome: str
    origem: str
    area: float
    inercia: float
    w: float | None
    #: As peças com esta seção (id).
    pecas: list[str] = field(default_factory=list)
    #: O desenho analisado (girado quando a flexão é em torno do eixo y da seção); ``None`` sem desenho.
    analise: sd.Analise | None = None
    #: O esboço, quando a seção foi desenhada no programa: traz as cotas e as letras.
    esboco: Mapping[str, Any] | None = None
    letras: list[tuple[str, float]] = field(default_factory=list)
    eixo: str = "x"
    #: Perfil laminado: o desenho vai sem os raios de concordância; os valores são os do catálogo.
    sem_raios: bool = False
    #: A forma com que o memorial refaz as contas da peça, quando ela só tem A, I e W.
    forma: b.SecaoDaViga | None = None
    #: O que limita o resultado: o desenho que não entrou, ou não é o da peça.
    avisos: list[str] = field(default_factory=list)
    #: De onde veio o desenho, quando não é do lugar de sempre (não limita nada).
    notas: list[str] = field(default_factory=list)
    #: Como o interpretador de vigas leu a seção (Q, t, J, Wt…), depois de resolvida.
    lida: SecaoViga | None = None

    @property
    def desenhada(self) -> bool:
        return self.esboco is not None


def _girar(parte: sd.Parte) -> sd.Parte:
    """Um quarto de volta: a flexão em torno do y da seção vira em torno do eixo horizontal."""
    return replace(parte, x=-parte.y, y=parte.x, giro=(parte.giro + 90.0) % 180.0 if parte.forma == sd.RET else parte.giro,
                   pontos=tuple((-y, x) for x, y in parte.pontos))


def _analisar(partes: Sequence[Mapping[str, Any]], eixo: str) -> sd.Analise | None:
    if not partes:
        return None
    lista = list(partes)
    if eixo == "y":
        lista = [_girar(q).como_dicionario() for q in sd.partes_de_lista(lista)]
    try:
        return secoes.analisar(secoes.impressao(lista))
    except (sd.ErroDeSecao, ValueError):
        return None


def _letras(esboco: Mapping[str, Any]) -> list[tuple[str, float]]:
    try:
        return [(v.nome, float(v.valor)) for v in eb.esboco_de_dicionario(esboco).variaveis]
    except (eb.ErroDeEsboco, ValueError, KeyError, TypeError):
        return []


def _do_esboco(usada: SecaoUsada, esboco: Mapping[str, Any]) -> None:
    try:
        partes = secoes.derivar_partes(esboco)[0]
    except (eb.ErroDeEsboco, sd.ErroDeSecao, ValueError, KeyError):
        partes = []
    analise = _analisar(partes, usada.eixo)
    if analise is None:
        usada.avisos.append("O desenho da seção não fecha um contorno: ficaram só os valores guardados na peça.")
        return
    prop = analise.prop
    diferencas = [
        (rotulo, da_peca, do_desenho, unidade)
        for rotulo, da_peca, do_desenho, unidade in (
            ("A", usada.area, prop.area, "mm²"), ("I", usada.inercia, prop.ix, "mm⁴"),
            ("W", usada.w, min(prop.wx_topo, prop.wx_base), "mm³"),
        )
        if da_peca and abs(do_desenho - da_peca) > TOLERANCIA * abs(da_peca)
    ]
    if diferencas:
        usada.avisos.append(
            f"O desenho da seção {usada.nome} não é o que a peça usa: "
            + "; ".join(f"{r} = {n(d)} {u} no desenho e {n(q)} {u} na peça" for r, q, d, u in diferencas)
            + ". As contas são com os valores da peça, e o desenho não entrou. Escolha a seção de novo na peça para os "
              "dois ficarem iguais."
        )
        return
    usada.analise, usada.esboco, usada.letras = analise, esboco, _letras(esboco)


def _do_catalogo(usada: SecaoUsada, nome: str) -> bool:
    """A seção salva ou o perfil do catálogo com esse nome; falso se não há."""
    with nucleo.TRAVA:
        nucleo.preparar()
        try:
            item = catalogo.obter(nome)
        except catalogo.ErroDeCatalogo:
            return False
        esboco = secoes.abrir_salva(nome)[0] if item.esboco or item.desenho else None
    if esboco is not None:
        usada.origem = "seção desenhada, salva no catálogo"
        _do_esboco(usada, esboco)
        return True
    usada.origem = f"perfil do catálogo, {item.perfil.familia}"
    try:
        partes = [q.como_dicionario() for q in sd.partes_do_perfil(item.perfil)]
    except sd.ErroDeSecao:
        partes = []
    usada.analise, usada.sem_raios = _analisar(partes, usada.eixo), True
    return True


def _da_forma(usada: SecaoUsada, forma: b.SecaoDaViga) -> None:
    usada.eixo = forma.eixo if forma.tipo == "perfil" else "x"
    if forma.tipo == "perfil":
        usada.nome = forma.perfil
        _do_catalogo(usada, forma.perfil)
        return
    if forma.tipo == "texto":
        usada.origem = "valores informados, sem desenho"
        return
    usada.origem = "forma por medidas"
    usada.nome = f"{NOME_DA_FORMA[forma.tipo]} {' × '.join(n(x) for x in forma.medidas)}"
    m = forma.medidas
    chaves: dict[str, float]
    try:
        chaves = {
            "retangular": lambda: {"b": m[0], "h": m[1]}, "circular": lambda: {"d": m[0]},
            "tubo": lambda: {"d": m[0], "t": (m[0] - m[1]) / 2}, "tubo_retangular": lambda: {"b": m[0], "h": m[1], "t": m[2]},
            "perfil_i": lambda: {"d": m[0], "bf": m[1], "tw": m[2], "tf": m[3]},
        }[forma.tipo]()
        partes = sd.partes_do_modelo(MODELO_DA_FORMA[forma.tipo], secoes.medidas(sd.MODELOS_POR_ID[MODELO_DA_FORMA[forma.tipo]], chaves))
    except (IndexError, KeyError, sd.ErroDeSecao):
        return
    usada.analise = _analisar([q.como_dicionario() for q in partes], "x")


def _forma_do_memorial(usada: SecaoUsada) -> b.SecaoDaViga | None:
    """A mesma seção (A, I e W da peça) com o que falta tirado do desenho: Q, t, J, Wt e a outra inércia."""
    if usada.analise is None or usada.sem_raios:
        return None
    pr = usada.analise.prop
    topo, base = pr.y0 + pr.altura - pr.yc, pr.yc - pr.y0
    ajuste = usada.inercia / usada.w / max(topo, base) if usada.w else 1.0
    campos = {
        "A": usada.area, "I": usada.inercia, "c_sup": topo * ajuste, "c_inf": base * ajuste, "J": pr.j, "Wt": pr.w_torcao,
        "Iy": pr.i2 if pr.eixos_girados else pr.iy, "e_cc": abs(pr.x_s) if pr.pedacos == 1 and abs(pr.x_s) > 1e-2 * pr.largura else 0.0,
    }
    if pr.bx > 0 and pr.qx > 0:
        campos |= {"Q": pr.qx, "t": pr.bx}
    valores = " ".join(f"{k}={formatar_numero(v)}" for k, v in campos.items() if v > 0)
    return b.SecaoDaViga(tipo="texto", linha=f"secao manual {valores} nome={texto_entre_aspas(usada.nome or 'Seção')}")


def _usada(pc: p.Peca, secao: p.SecaoDaPeca, fontes: Mapping[str, FonteDeSecao]) -> SecaoUsada:
    usada = SecaoUsada(secao.nome, "", secao.area_mm2, secao.inercia_mm4, secao.modulo_resistente_mm3)
    if pc.forma is not None:
        _da_forma(usada, pc.forma)
        return usada
    fonte = fontes.get(secao.documento or "")
    if fonte is not None:
        usada.origem = f"seção desenhada no projeto: documento {fonte.nome}, versão {secao.versao or fonte.versao}"
        _do_esboco(usada, fonte.esboco)
        if usada.desenhada and secao.versao and secao.versao != fonte.versao:
            usada.notas.append(f"A seção {fonte.nome} está na versão {fonte.versao}, com a mesma geometria da versão "
                               f"{secao.versao}, a da peça.")
    elif secao.origem in ("catalogo", "secao") and secao.nome and _do_catalogo(usada, secao.nome):
        if secao.documento:
            usada.notas.append("O documento da seção não está no projeto: o desenho veio da seção de mesmo nome no catálogo.")
    else:
        usada.origem = "valores informados, sem desenho"
        if secao.origem == "secao":
            usada.avisos.append("O documento da seção não está no projeto: ficaram só os valores guardados na peça.")
    usada.forma = _forma_do_memorial(usada)
    if usada.sem_raios and (forma := _perfil_igual(usada)):
        usada.forma = forma
    return usada


def _perfil_igual(usada: SecaoUsada) -> b.SecaoDaViga | None:
    """O perfil do catálogo como forma, se ele dá o A, o I e o W da peça."""
    forma = b.SecaoDaViga(tipo="perfil", perfil=usada.nome)
    try:
        lida = estrutura.propriedades(forma, None)[0]
    except estrutura.ErroDaPeca:
        return None
    pares = ((lida.area_mm2, usada.area), (lida.inercia_mm4, usada.inercia), (lida.modulo_resistente_mm3, usada.w))
    iguais = all(a is not None and q is not None and abs(a - q) <= 1e-9 * abs(q) for a, q in pares)
    return forma if iguais else None


def levantar(
    portico: p.Portico, fontes: Mapping[str, FonteDeSecao],
) -> tuple[p.Portico, list[SecaoUsada]]:
    """As seções da estrutura e o pórtico do memorial: a peça que só tem A, I e W ganha a forma completa
    (com os mesmos A, I e W), para o cisalhamento e o núcleo de vigas também saírem."""
    preparado, _ = estrutura.preparar(portico)
    por_chave: dict[str, SecaoUsada] = {}
    pecas = []
    for pc, pronta in zip(portico.pecas, preparado.pecas, strict=True):
        if pronta.secao is None:
            pecas.append(pc)
            continue
        chave = pc.forma.model_dump_json() if pc.forma else pronta.secao.model_dump_json()
        if chave not in por_chave:
            por_chave[chave] = _usada(pc, pronta.secao, fontes)
        usada = por_chave[chave]
        usada.pecas.append(pc.id)
        if pc.forma is None and usada.forma is not None:
            material = pc.material or b.MaterialDaViga(tipo="proprio", nome="", E_GPa=pc.modulo_elasticidade_MPa / 1000.0)
            secao = pronta.secao
            if secao.complemento is None and usada.analise is not None:
                secao = secao.model_copy(update={"complemento": complemento.da_analise(usada.analise)})
            pc = pc.model_copy(update={"forma": usada.forma, "material": material, "secao": secao})
        if usada.lida is None and pc.forma is not None:
            try:
                usada.lida = estrutura.do_nucleo(pc.forma, pc.material)[0]
            except estrutura.ErroDaPeca:
                pass
        pecas.append(pc)
    return portico.model_copy(update={"pecas": pecas}), list(por_chave.values())


def propriedades(usada: SecaoUsada, densidade: float) -> list[tuple[str, str, str]]:
    """Grandeza, valor e unidade, na ordem de quem confere: o que entra na conta primeiro."""
    x, y = ("x", "y") if usada.eixo == "x" else ("y", "x")
    linhas: list[tuple[str, float | None, str]] = [
        ("Área A", usada.area, "mm²"),
        ("Massa por metro", usada.area * 1e-6 * densidade, "kg/m"),
        (f"Inércia I{x} (da flexão)", usada.inercia, "mm⁴"),
        (f"Módulo resistente W{x}", usada.w, "mm³"),
    ]
    lida = usada.lida
    if usada.analise is not None and not usada.sem_raios:
        pr = usada.analise.prop
        inclinada = abs(pr.ixy) > 1e-6 * pr.ix
        desigual = abs(pr.wx_topo - pr.wx_base) > 1e-6 * pr.wx_topo
        linhas += [
            (f"Inércia I{y}", pr.iy, "mm⁴"),
            ("Produto de inércia Ixy", pr.ixy if inclinada else None, "mm⁴"),
            ("Inércia principal menor", pr.i2 if inclinada else None, "mm⁴"),
            (f"Módulo resistente W{x}, topo", pr.wx_topo if desigual else None, "mm³"),
            (f"Módulo resistente W{x}, base", pr.wx_base if desigual else None, "mm³"),
            (f"Módulo plástico Z{x}", pr.zx, "mm³"),
            (f"Raio de giração r{x}", pr.rx, "mm"),
            (f"Raio de giração r{y}", pr.ry, "mm"),
            ("Altura", pr.altura, "mm"),
            ("Largura", pr.largura, "mm"),
            ("G, a partir da base", pr.yc - pr.y0, "mm"),
            ("G, a partir da esquerda", pr.xc - pr.x0, "mm"),
            ("Momento estático Q no G", pr.qx, "mm³"),
            ("Espessura t no G", pr.bx, "mm"),
            ("Constante de torção J", pr.j, "mm⁴"),
            ("Módulo de torção Wt", pr.w_torcao, "mm³"),
        ]
    elif lida is not None:
        linhas += [
            (f"Inércia I{y}", lida.inercia_transversal_mm4 or None, "mm⁴"),
            ("Fibra de cima, a partir do G", lida.c_superior_mm, "mm"),
            ("Fibra de baixo, a partir do G", lida.c_inferior_mm, "mm"),
            ("Momento estático Q no G", lida.momento_estatico_mm3 or None, "mm³"),
            ("Espessura t no G", lida.espessura_cisalhamento_mm or None, "mm"),
            ("Área de cisalhamento Av", lida.area_cisalhamento_mm2 or None, "mm²"),
            ("Constante de torção J", lida.constante_torcao_mm4 or None, "mm⁴"),
            ("Módulo de torção Wt", lida.modulo_torcao_mm3 or None, "mm³"),
        ]
    return [(nome, n(valor), unidade) for nome, valor, unidade in linhas if valor is not None]
