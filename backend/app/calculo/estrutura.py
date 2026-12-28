"""Estruturas: o pórtico plano desenhado (vigas, eixos, barras inclinadas, pórticos, conjuntos).

Um modelo só (``app.schemas.portico.Portico``) e dois motores:

* o **pórtico plano** (``app.calculo.conjuntos.portico``, rigidez direta) resolve qualquer desenho
  e dá o que se vê nele: reações, N, V, M e flecha de cada peça, por caso e por combinação, e a
  envoltória;
* quando todas as peças estão numa linha reta, a estrutura também vira a barra do programa original
  (``app.calculo.vigas``, núcleo ``beam_analysis``) para o detalhe da barra: torque, τ, von Mises,
  fadiga, flambagem, segunda ordem e o memorial de viga. Os dois concordam (os testes conferem).

Aqui só se traduz e organiza: a física é dos dois motores. Só plano (2D), regra de projeto.
"""

from __future__ import annotations

import json
import math
from collections.abc import Iterable
from functools import lru_cache

from app.calculo import nucleo, vigas
from app.calculo.conjuntos import complemento
from app.calculo.conjuntos import portico as fr
from app.calculo.conjuntos import verificacoes as vf
from app.schemas import barras as b
from app.schemas import portico as p
from app.schemas import vigas as v
from core import beam_script as escrita
from core.beam_sections import MaterialViga, SecaoViga

GRAVIDADE = 9.80665
CASO_PADRAO = "Permanente"
TODAS = "Todas as cargas"


class ErroDaPeca(ValueError):
    pass


# ----------------------------------------------------------------------------- seção pela forma


def _marca(forma: b.SecaoDaViga, material: b.MaterialDaViga) -> tuple[tuple[int, int], ...]:
    """A versão dos catálogos, para o que é lido deles pelo nome; a forma por medidas não depende deles."""
    pelo_nome = forma.tipo in ("perfil", "texto") or material.tipo in ("catalogo", "texto")
    return nucleo.marca_dos_catalogos() if pelo_nome else ()


@lru_cache(maxsize=512)
def _do_nucleo(forma_json: str, material_json: str, marca: tuple[tuple[int, int], ...]) -> tuple[SecaoViga, MaterialViga]:
    forma = b.SecaoDaViga.model_validate_json(forma_json)
    material = b.MaterialDaViga.model_validate_json(material_json)
    texto = f"viga 1\n{vigas.linha_da_secao(forma)}\n{vigas.linha_do_material(material)}\napoio 0 engaste\n"
    try:
        with nucleo.TRAVA:
            nucleo.preparar()
            viga = escrita.interpretar(texto)
    except escrita.ErroDeScript as erro:
        raise ErroDaPeca(vigas._erro(str(erro))) from None
    return viga.secao, viga.material


def do_nucleo(forma: b.SecaoDaViga, material: b.MaterialDaViga | None) -> tuple[SecaoViga, MaterialViga]:
    """A seção e o material como o interpretador do original os lê (com Q, t, Av e a inércia do outro eixo)."""
    material = material or b.MaterialDaViga()
    return _do_nucleo(forma.model_dump_json(), material.model_dump_json(), _marca(forma, material))


@lru_cache(maxsize=256)
def _propriedades(
    forma_json: str, material_json: str, marca: tuple[tuple[int, int], ...],
) -> tuple[p.SecaoDaPeca, float, float, b.PropriedadesDaSecaoDaViga, b.MaterialUsado]:
    s, m = _do_nucleo(forma_json, material_json, marca)
    c = max(s.c_superior_mm, s.c_inferior_mm)
    secao = p.SecaoDaPeca(
        nome=s.nome, origem="forma", area_mm2=s.area_mm2, inercia_mm4=s.inercia_mm4,
        modulo_resistente_mm3=s.inercia_mm4 / c if c > 0 else None,
        complemento=complemento.da_forma(b.SecaoDaViga.model_validate_json(forma_json), s),
    )
    usada = b.PropriedadesDaSecaoDaViga(
        nome=s.nome, descricao=s.descricao, area_mm2=s.area_mm2, inercia_mm4=s.inercia_mm4,
        c_superior_mm=s.c_superior_mm, c_inferior_mm=s.c_inferior_mm, W_mm3=s.inercia_mm4 / c if c > 0 else 0.0,
        modulo_torcao_mm3=s.modulo_torcao_mm3,
    )
    usado = b.MaterialUsado(
        nome=m.nome, E_GPa=m.modulo_elasticidade_MPa / 1e3, G_GPa=m.modulo_cisalhamento_MPa / 1e3,
        Sy_MPa=m.escoamento_MPa, densidade_kg_m3=m.densidade_kg_m3, fonte=m.fonte,
    )
    return secao, m.modulo_elasticidade_MPa, m.densidade_kg_m3, usada, usado


def propriedades(
    forma: b.SecaoDaViga, material: b.MaterialDaViga | None
) -> tuple[p.SecaoDaPeca, float, float, b.PropriedadesDaSecaoDaViga, b.MaterialUsado]:
    """A seção (A, I, W), o E (MPa), a densidade (kg/m³) e o que o núcleo leu da forma e do material."""
    material = material or b.MaterialDaViga()
    return _propriedades(forma.model_dump_json(), material.model_dump_json(), _marca(forma, material))


def _caso_do_peso(portico: p.Portico) -> str:
    casos = portico.casos or ["C1"]
    return CASO_PADRAO if CASO_PADRAO in casos else casos[0]


def preparar(portico: p.Portico, usadas: list[p.PropriedadesDaPeca] | None = None) -> tuple[p.Portico, list[p.Pendencia]]:
    """O pórtico com a seção de cada peça tirada da forma e o peso próprio como carga.

    ``usadas``, se vier, recebe o que o núcleo leu da forma e do material de cada peça."""
    pendencias: list[p.Pendencia] = []
    pecas: list[p.Peca] = []
    densidades: dict[str, float] = {}
    for pc in portico.pecas:
        densidades[pc.id] = 7850.0
        if pc.forma is None:
            if pc.secao is not None:
                pc = pc.model_copy(update={"secao": complemento.completar(pc.secao)})
            if pc.material is not None:
                try:
                    _, e, rho, _, mat = propriedades(b.SecaoDaViga(), pc.material)
                    pc = pc.model_copy(update={"modulo_elasticidade_MPa": e})
                    densidades[pc.id] = rho
                    if usadas is not None:
                        usadas.append(p.PropriedadesDaPeca(peca=pc.id, material=mat))
                except ErroDaPeca as erro:
                    pendencias.append(p.Pendencia(mensagem=f"{pc.nome or pc.id}: {erro}", alvo=pc.id))
            pecas.append(pc)
            continue
        try:
            secao, e, rho, sec, mat = propriedades(pc.forma, pc.material)
        except ErroDaPeca as erro:
            pendencias.append(p.Pendencia(mensagem=f"{pc.nome or pc.id}: {erro}", alvo=pc.id))
            pecas.append(pc)
            continue
        densidades[pc.id] = rho
        if usadas is not None:
            usadas.append(p.PropriedadesDaPeca(peca=pc.id, secao=sec, material=mat))
        if pc.forma.tipo == "texto" and pc.secao is not None and pc.secao.complemento is not None:
            # a seção desenhada, que o memorial escreve por extenso: a torção continua a do desenho
            secao = secao.model_copy(update={"complemento": pc.secao.complemento})
        pecas.append(pc.model_copy(update={"secao": secao, "modulo_elasticidade_MPa": e}))
    cargas = list(portico.cargas)
    if portico.peso_proprio:
        caso = _caso_do_peso(portico)
        for pc in pecas:
            if pc.secao is None:
                continue
            # A (mm²) · ρ (kg/m³) · g → N/m; /1000 → N/mm; para baixo.
            w = pc.secao.area_mm2 * 1e-6 * densidades[pc.id] * GRAVIDADE / 1000.0
            if w > 0:
                cargas.append(p.Distribuida(id=f"pp:{pc.id}", peca=pc.id, a=0.0, wi=-w, direcao="global", caso=caso))
        if not any(pc.secao for pc in pecas):
            pendencias.append(p.Pendencia(mensagem="Peso próprio pede a seção das peças.", grave=False))
    return portico.model_copy(update={"pecas": pecas, "cargas": cargas}), pendencias


# ----------------------------------------------------------------------------- combinações


def _combinacoes(portico: p.Portico) -> list[b.CombinacaoDaViga]:
    if portico.combinacoes:
        return list(portico.combinacoes)
    casos = portico.casos or ["C1"]
    return [b.CombinacaoDaViga(nome=TODAS, fatores=dict.fromkeys(casos, 1.0))] if len(casos) > 1 else []


def _soma(pares: list[tuple[float, float]]) -> float:
    return float(sum(f * x for f, x in pares))


def combinar(portico: p.Portico, resultado: p.ResultadoDoPortico, comb: b.CombinacaoDaViga) -> p.ResultadoDoCaso:
    """A soma dos casos com os fatores (o sistema é linear: as estações das peças são as mesmas)."""
    pesos = [(comb.fatores.get(c.caso, 0.0), c) for c in resultado.casos]
    pesos = [(f, c) for f, c in pesos if f] or [(0.0, resultado.casos[0])]
    base = pesos[0][1]
    secoes = {pc.id: pc.secao for pc in portico.pecas}
    reacoes = []
    for k, r in enumerate(base.reacoes):
        partes = [(f, c.reacoes[k]) for f, c in pesos]
        reacoes.append(p.ReacaoDoApoio(
            apoio=r.apoio, no=r.no, rx=_soma([(f, x.rx) for f, x in partes]),
            ry=_soma([(f, x.ry) for f, x in partes]), mz=_soma([(f, x.mz) for f, x in partes]),
        ))
    pecas = []
    for j, rp in enumerate(base.pecas):
        partes_p = [(f, c.pecas[j]) for f, c in pesos]
        secao = secoes.get(rp.peca)
        pontos = []
        for i, pt in enumerate(rp.pontos):
            val = {
                nome: _soma([(f, getattr(x.pontos[i], nome)) for f, x in partes_p])
                for nome in ("N", "V", "M", "flecha", "ux", "uy")
            }
            sigma = None
            if secao and secao.modulo_resistente_mm3:
                sigma = abs(val["N"]) / secao.area_mm2 + abs(val["M"]) / secao.modulo_resistente_mm3
            pontos.append(p.PontoDoDiagrama(s=pt.s, sigma_max_MPa=sigma, **val))
        ligacoes = []
        for i, lg in enumerate(rp.forcas_nas_ligacoes):
            ligacoes.append(p.ForcaNaPeca(
                no=lg.no, s=lg.s,
                fx=_soma([(f, x.forcas_nas_ligacoes[i].fx) for f, x in partes_p]),
                fy=_soma([(f, x.forcas_nas_ligacoes[i].fy) for f, x in partes_p]),
                mz=_soma([(f, x.forcas_nas_ligacoes[i].mz) for f, x in partes_p]),
            ))
        sigmas = [pt.sigma_max_MPa for pt in pontos if pt.sigma_max_MPa is not None]
        pecas.append(p.ResultadoDaPeca(
            peca=rp.peca, comprimento=rp.comprimento, pontos=pontos, forcas_nas_ligacoes=ligacoes,
            residuo_forca=max(abs(f) * x.residuo_forca for f, x in partes_p),
            residuo_momento=max(abs(f) * x.residuo_momento for f, x in partes_p),
            N_max=fr._maior(pontos, "N"), V_max=fr._maior(pontos, "V"), M_max=fr._maior(pontos, "M"),
            flecha_max=fr._maior(pontos, "flecha"), sigma_max_MPa=max(sigmas) if sigmas else None,
            secao_padrao=rp.secao_padrao,
        ))
    deslocamentos = {
        no: [_soma([(f, c.deslocamentos[no][0]) for f, c in pesos]), _soma([(f, c.deslocamentos[no][1]) for f, c in pesos])]
        for no in base.deslocamentos
    }
    return p.ResultadoDoCaso(
        caso=comb.nome, reacoes=reacoes, pecas=pecas, deslocamentos=deslocamentos,
        usos=fr._usos(portico, reacoes, pecas), distribuidas=_somar_distribuidas(portico, pesos),
    )


def _somar_distribuidas(portico: p.Portico, pesos: list[tuple[float, p.ResultadoDoCaso]]) -> list[p.ReacaoDistribuida]:
    saida = []
    apoios = {a.id: a for a in portico.apoios_distribuidos}
    for k, d in enumerate(pesos[0][1].distribuidas):
        partes = [(f, c.distribuidas[k]) for f, c in pesos]
        pontos = [
            p.PontoDaReacao(
                s=pt.s, q=_soma([(f, x.pontos[i].q) for f, x in partes]), qt=_soma([(f, x.pontos[i].qt) for f, x in partes]),
            )
            for i, pt in enumerate(d.pontos)
        ]
        rx, ry, mz = (_soma([(f, getattr(x, nome)) for f, x in partes]) for nome in ("rx", "ry", "mz"))
        c, sn = _direcao(portico, d.peca)
        em_s: dict[float, dict[str, float]] = {}
        for f, x in partes:
            for r in x.concentradas:
                soma = em_s.setdefault(r.s, {"f": 0.0, "ft": 0.0, "mz": 0.0})
                for nome in soma:
                    soma[nome] += f * getattr(r, nome)
        concentradas = [p.ReacaoConcentrada(s=s, **soma) for s, soma in sorted(em_s.items())]
        saida.append(fr.reacao_distribuida(apoios[d.apoio], d.a, d.b, rx, ry, mz, -rx * sn + ry * c, pontos, concentradas))
    return saida


def _direcao(portico: p.Portico, peca: str) -> tuple[float, float]:
    """Cosseno e seno do eixo da peça, de i para j."""
    pos = {n.id: (n.x, n.y) for n in portico.nos}
    pc = next(x for x in portico.pecas if x.id == peca)
    (xi, yi), (xj, yj) = pos[pc.no_i], pos[pc.no_j]
    comp = math.hypot(xj - xi, yj - yi)
    return (xj - xi) / comp, (yj - yi) / comp


def envoltoria(combinados: list[p.ResultadoDoCaso]) -> tuple[list[p.EnvoltoriaDaPeca], list[p.GovernanteDaEstrutura]]:
    if not combinados:
        return [], []
    saida = []
    for j, rp in enumerate(combinados[0].pecas):
        serie: dict[str, list[list[float]]] = {g: [] for g in ("N", "V", "M", "flecha")}
        for c in combinados:
            for g in serie:
                serie[g].append([getattr(pt, g) for pt in c.pecas[j].pontos])
        maximo = {g: [max(col) for col in zip(*linhas, strict=True)] for g, linhas in serie.items()}
        minimo = {g: [min(col) for col in zip(*linhas, strict=True)] for g, linhas in serie.items()}
        saida.append(p.EnvoltoriaDaPeca(
            peca=rp.peca, s=[pt.s for pt in rp.pontos],
            N_max=maximo["N"], N_min=minimo["N"], V_max=maximo["V"], V_min=minimo["V"],
            M_max=maximo["M"], M_min=minimo["M"], flecha_max=maximo["flecha"], flecha_min=minimo["flecha"],
        ))
    governantes = []
    for g in ("N", "V", "M", "flecha"):
        melhor: tuple[float, str, str, float, float] | None = None
        for c in combinados:
            for rp in c.pecas:
                for pt in rp.pontos:
                    valor = getattr(pt, g)
                    if melhor is None or abs(valor) > abs(melhor[0]):
                        melhor = (valor, c.caso, rp.peca, pt.s, valor)
        if melhor and abs(melhor[0]) > 1e-9:
            governantes.append(p.GovernanteDaEstrutura(
                grandeza=g, combinacao=melhor[1], peca=melhor[2], s=melhor[3], valor=melhor[4],  # type: ignore[arg-type]
            ))
    return saida, governantes


# ----------------------------------------------------------------------------- barra reta


def _rel(theta: float, alfa: float) -> float:
    """Ângulo entre duas direções (0 a 90°), sem importar o sentido."""
    d = (theta - alfa) % 180.0
    return min(d, 180.0 - d)


def _eixo(pos: dict[str, tuple[float, float]], usados: list[str]) -> tuple[float, float, float, float, float] | None:
    """A linha da barra reta: origem, direção (x crescente; na vertical, para cima) e comprimento."""

    def dist(a: str, c: str) -> float:
        return math.hypot(pos[a][0] - pos[c][0], pos[a][1] - pos[c][1])

    b_ = max(usados, key=lambda n: dist(usados[0], n))
    a_ = max(usados, key=lambda n: dist(b_, n))
    L = dist(a_, b_)
    if L < fr.TOL_MM:
        return None
    ux, uy = (pos[b_][0] - pos[a_][0]) / L, (pos[b_][1] - pos[a_][1]) / L
    if ux < -1e-9 or (abs(ux) <= 1e-9 and uy < 0):
        ux, uy, a_ = -ux, -uy, b_
    return pos[a_][0], pos[a_][1], ux, uy, L


def para_viga(portico: p.Portico, selecao: str | None = None) -> tuple[v.ModeloDaViga | None, str]:
    """A estrutura como a barra do original, se todas as peças estão numa linha reta.

    ``selecao``: um caso (só as cargas dele), uma combinação (as cargas com os fatores) ou None
    (todas as cargas, cada uma com o seu caso, e as combinações do modelo para a envoltória).
    """
    if not portico.pecas:
        return None, "Não há peças."
    if portico.apoios_distribuidos:
        return None, "O apoio distribuído é resolvido pelo pórtico; a barra reta só tem apoios em pontos."
    pos = {n.id: (n.x, n.y) for n in portico.nos}
    nos_por_id = {n.id: n for n in portico.nos}
    if any(pc.no_i not in pos or pc.no_j not in pos for pc in portico.pecas):
        return None, "Há peça sem nó."
    usados = sorted({pc.no_i for pc in portico.pecas} | {pc.no_j for pc in portico.pecas})

    def dist(a: str, c: str) -> float:
        return math.hypot(pos[a][0] - pos[c][0], pos[a][1] - pos[c][1])

    eixo = _eixo(pos, usados)
    if eixo is None:
        return None, "A barra tem comprimento zero."
    ox, oy, ux, uy, L = eixo
    tol = max(1e-6 * L, 1e-6)

    def proj(no: str) -> tuple[float, float]:
        x, y = pos[no]
        return (x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux

    def na_linha(no: str) -> float | None:
        s, d = proj(no)
        return min(max(s, 0.0), L) if abs(d) <= tol else None

    alfa = math.degrees(math.atan2(uy, ux))
    if any(na_linha(n) is None for n in usados):
        return None, "As peças não estão numa linha reta: é um pórtico."
    xn: dict[str, float] = {n: na_linha(n) or 0.0 for n in usados}
    # As peças cobrem a linha de ponta a ponta, sem sobrepor nem deixar vão.
    intervalos = sorted(
        ((min(xn[pc.no_i], xn[pc.no_j]), max(xn[pc.no_i], xn[pc.no_j]), pc) for pc in portico.pecas),
        key=lambda t: t[0],
    )
    fim = 0.0
    for ini, fim_, _ in intervalos:
        if abs(ini - fim) > tol:
            return None, "As peças se sobrepõem ou deixam um vão na linha."
        fim = fim_
    if abs(fim - L) > tol:
        return None, "As peças se sobrepõem ou deixam um vão na linha."
    # Uma seção e um material para a barra toda.
    assinaturas = {
        json.dumps([
            pc.forma.model_dump() if pc.forma else None, pc.material.model_dump() if pc.material else None,
            None if pc.forma else (pc.secao.model_dump(include={"area_mm2", "inercia_mm4", "modulo_resistente_mm3"}) if pc.secao else None),
            None if pc.material else pc.modulo_elasticidade_MPa,
        ], sort_keys=True)
        for pc in portico.pecas
    }
    if len(assinaturas) > 1:
        return None, "As peças têm seções ou materiais diferentes; a barra reta pede uma seção só."
    pc0 = portico.pecas[0]
    if pc0.forma is not None:
        secao = pc0.forma
    else:
        s0 = pc0.secao or fr.SECAO_PADRAO
        c = s0.inercia_mm4 / s0.modulo_resistente_mm3 if s0.modulo_resistente_mm3 else math.sqrt(12 * s0.inercia_mm4 / s0.area_mm2) / 2
        secao = b.SecaoDaViga(
            tipo="texto",
            linha=f"secao manual A={vigas._n(s0.area_mm2)} I={vigas._n(s0.inercia_mm4)} c={vigas._n(c)}",
        )
    material = pc0.material or b.MaterialDaViga(tipo="proprio", nome="", E_GPa=pc0.modulo_elasticidade_MPa / 1000.0)
    # Sentido de cada peça na linha e onde ela começa.
    sentido = {pc.id: (1.0 if xn[pc.no_j] >= xn[pc.no_i] else -1.0) for pc in portico.pecas}
    inicio = {pc.id: xn[pc.no_i] for pc in portico.pecas}

    def x_na_peca(peca: str, s: float) -> float:
        return min(max(inicio[peca] + sentido[peca] * s, 0.0), L)

    # Articulações: pino no nó interno, ponta articulada no meio da linha.
    soltos_na_ponta: set[str] = set()
    rotulas: list[v.RotulaDaViga] = []
    marcados: set[str] = set()
    for pc in portico.pecas:
        for no, solta in ((pc.no_i, pc.articulada_i), (pc.no_j, pc.articulada_j)):
            x = xn[no]
            interno = tol < x < L - tol
            if (solta or nos_por_id[no].ligacao == "pino") and interno and no not in marcados:
                marcados.add(no)
                rotulas.append(v.RotulaDaViga(id=f"R:{no}", x_m=x / 1000.0))
            elif solta and not interno:
                soltos_na_ponta.add(no)
    apoios: list[v.ApoioDaViga] = []
    for a in portico.apoios:
        if a.no not in pos:
            continue
        x_ap = na_linha(a.no)
        if x_ap is None:
            return None, f"O apoio {a.id} está fora da linha da barra."
        x = x_ap
        solto = a.no in soltos_na_ponta
        tipo: str
        extras: dict[str, float | None] = {}
        if a.tipo == "engaste":
            tipo = "pino" if solto else "engaste"
        elif a.tipo == "pino":
            tipo = "pino"
        elif a.tipo == "rolete":
            r = _rel(a.angulo_graus, alfa)
            if r < 1e-6:
                tipo = "rolete"
            elif abs(r - 90.0) < 1e-6:
                tipo = "trava_axial"
            else:
                return None, f"O rolete {a.id} rola inclinado em relação à barra."
        elif a.tipo == "deslizante":
            if abs(_rel(a.angulo_graus, alfa) - 90.0) >= 1e-6:
                return None, f"O deslizante {a.id} corre ao longo da barra; a barra reta só tem o que desce livre."
            tipo = "trava_axial" if solto else "deslizante"
        else:
            ka = a.kx_N_mm * ux * ux + a.ky_N_mm * uy * uy
            kt = a.kx_N_mm * uy * uy + a.ky_N_mm * ux * ux
            if ka > 1e-9 * max(kt, 1.0) or abs((a.ky_N_mm - a.kx_N_mm) * ux * uy) > 1e-9 * max(kt, 1.0):
                return None, f"A mola {a.id} tem rigidez ao longo da barra; a barra reta só tem kv e kr."
            tipo = "mola"
            extras = {"kv_N_mm": kt or None, "kr_Nmm_rad": (None if solto else a.kr_Nmm_rad) or None}
        apoios.append(v.ApoioDaViga(id=a.id, tipo=tipo, x_m=x / 1000.0, **extras))  # type: ignore[arg-type]
    # Cargas do caso, da combinação ou todas.
    combinacao = next((c for c in portico.combinacoes if c.nome == selecao), None)
    if selecao == TODAS and combinacao is None:
        combinacao = b.CombinacaoDaViga(nome=TODAS, fatores=dict.fromkeys(portico.casos or ["C1"], 1.0))

    def fator(caso: str) -> float:
        if selecao is None:
            return 1.0
        if combinacao is not None:
            return combinacao.fatores.get(caso, 0.0)
        return 1.0 if caso == selecao else 0.0

    def caso_de(carga: p.Carga) -> str:
        return carga.caso if selecao is None else ""

    cargas: list[v.CargaDaViga] = []
    for carga in portico.cargas:
        f = fator(carga.caso)
        if not f:
            continue
        peca = getattr(carga, "peca", None)
        if peca is not None and peca not in sentido:
            continue
        if isinstance(carga, p.Distribuida):
            x1 = x_na_peca(carga.peca, carga.a)
            x2 = x_na_peca(carga.peca, carga.b) if carga.b is not None else None
            if x2 is None:
                x2 = xn[next(q for q in portico.pecas if q.id == carga.peca).no_j]
            wi, wf = carga.wi * f, (carga.wf if carga.wf is not None else carga.wi) * f
            sg = sentido[carga.peca]
            if carga.direcao == "local":
                partes = [("distribuida", sg * wi, sg * wf, "")]
            elif carga.direcao == "axial":
                partes = [("axial_distribuida", sg * wi, sg * wf, "")]
            else:
                partes = [("distribuida", wi * ux, wf * ux, ""), ("axial_distribuida", wi * uy, wf * uy, "·N")]
            for tipo_, w1, w2, sufixo in partes:
                if abs(w1) < 1e-12 and abs(w2) < 1e-12:
                    continue
                cargas.append(v.CargaDaViga(
                    id=carga.id + sufixo, tipo=tipo_, x_m=x1 / 1000.0, x2_m=x2 / 1000.0,  # type: ignore[arg-type]
                    valor=w1, valor2=None if abs(w2 - w1) < 1e-12 else w2, caso=caso_de(carga),
                ))
            continue
        if peca:
            x_c: float | None = x_na_peca(peca, carga.s)
        else:
            no_c = getattr(carga, "no", None)
            x_c = na_linha(no_c) if no_c in pos else None
        if x_c is None:
            return None, f"A carga {carga.id} está fora da linha da barra."
        x = x_c
        if isinstance(carga, p.Torque):
            cargas.append(v.CargaDaViga(id=carga.id, tipo="torque", x_m=x / 1000.0, valor=sentido[carga.peca] * carga.t * f / 1e6, caso=caso_de(carga)))
            continue
        if isinstance(carga, p.Momento):
            cargas.append(v.CargaDaViga(id=carga.id, tipo="momento", x_m=x / 1000.0, valor=carga.mz * f / 1e6, caso=caso_de(carga)))
            continue
        fx, fy = carga.fx * f, carga.fy * f
        if carga.direcao == "local" and peca:
            pc = next(q for q in portico.pecas if q.id == peca)
            (xi, yi), (xj, yj) = pos[pc.no_i], pos[pc.no_j]
            comp = math.hypot(xj - xi, yj - yi)
            c_, s_ = (xj - xi) / comp, (yj - yi) / comp
            fx, fy = fx * c_ - fy * s_, fx * s_ + fy * c_
        axial, transversal = fx * ux + fy * uy, -fx * uy + fy * ux
        if abs(transversal) > 1e-9:
            cargas.append(v.CargaDaViga(id=carga.id, tipo="forca", x_m=x / 1000.0, valor=transversal / 1000.0, caso=caso_de(carga)))
        if abs(axial) > 1e-9:
            e = carga.excentricidade_mm * sentido[peca] if carga.excentricidade_mm and peca else None
            cargas.append(v.CargaDaViga(
                id=carga.id if abs(transversal) <= 1e-9 else f"{carga.id}·N", tipo="axial", x_m=x / 1000.0,
                valor=axial / 1000.0, excentricidade_mm=e, caso=caso_de(carga),
            ))
    return v.ModeloDaViga(
        nome="Barra", L_m=L / 1000.0, secao=secao, material=material, apoios=apoios, rotulas=rotulas, cargas=cargas,
        combinacoes=list(portico.combinacoes) if selecao is None else [],
        peso_proprio=False, segunda_ordem=portico.segunda_ordem, limite_flecha=portico.limite_flecha,
    ), ""


def detalhe(portico: p.Portico, selecao: str | None = None) -> v.ResultadoDaViga:
    """A barra reta pelo núcleo de vigas (com o peso próprio já como carga)."""
    preparado, _ = preparar(portico)
    modelo, motivo = para_viga(preparado, selecao)
    if modelo is None:
        return v.ResultadoDaViga(erro=motivo)
    return vigas.resolver(modelo)


# ----------------------------------------------------------------------------- texto


def texto(portico: p.Portico) -> p.TextoDaEstrutura:
    """A estrutura na linguagem do programa original, quando ela é uma barra reta.

    Usa o desenho como está (peso próprio como opção, não como carga), para que o texto volte ao
    mesmo desenho por ``/beams/from-text`` e ``/assemblies/frame/from-beam``."""
    modelo, motivo = para_viga(portico)
    if modelo is None:
        return p.TextoDaEstrutura(texto="", motivo=motivo)
    modelo = modelo.model_copy(update={"peso_proprio": portico.peso_proprio})
    try:
        _, _, escrito = vigas.interpretar(modelo)
    except vigas.ErroDoModelo as erro:
        return p.TextoDaEstrutura(texto="", motivo=erro.mensagem)
    return p.TextoDaEstrutura(texto=escrito, motivo="")


# ----------------------------------------------------------------------------- seção de uma peça

LIGACOES = "__ligacoes"
SELECAO = "__selecao"


#: Trechos lineares que levam a reação de um apoio distribuído à peça isolada.
TRECHOS_DA_REACAO = 8


def _cargas_do_rigido(d: p.ReacaoDistribuida, k: int, comprimento: float) -> list[p.Carga]:
    """A reação do apoio distribuído rígido: as forças em pontos e as faixas em que devolve a carga distribuída."""
    cargas: list[p.Carga] = []
    for i, r in enumerate(d.concentradas):
        if abs(r.s - comprimento) <= fr.TOL_MM:
            continue  # o engaste da peça isolada faz este papel
        cargas.append(p.Forca(id=f"base{k}f{i}", peca=d.peca, s=r.s, fx=r.ft, fy=r.f, direcao="local", caso=LIGACOES))
        if r.mz:
            cargas.append(p.Momento(id=f"base{k}m{i}", peca=d.peca, s=r.s, mz=r.mz, caso=LIGACOES))
    segmentos = [d.pontos[i : i + 3] for i in range(0, len(d.pontos), 3)]
    for letra, direcao in (("q", "local"), ("qt", "axial")):
        faixas: list[list[float]] = []  # a, b, wi, wf
        for seg in segmentos:
            a, b_, wi, wf = seg[0].s, seg[2].s, getattr(seg[0], letra), getattr(seg[2], letra)
            if faixas:
                fa, fb, fi, ff = faixas[-1]
                seguiria = ff + (ff - fi) / (fb - fa) * (b_ - fb)
                tol = 1e-9 * max(abs(fi), abs(ff), abs(wi), abs(wf))
                if abs(wi - ff) <= tol and abs(wf - seguiria) <= tol * max(1.0, (b_ - fb) / (fb - fa)):
                    faixas[-1] = [fa, b_, fi, wf]
                    continue
            faixas.append([a, b_, wi, wf])
        cargas += [
            p.Distribuida(id=f"base{k}{letra}{i}", peca=d.peca, a=a, b=b_, wi=wi, wf=wf, direcao=direcao, caso=LIGACOES)  # type: ignore[arg-type]
            for i, (a, b_, wi, wf) in enumerate(faixas) if wi or wf
        ]
    return cargas


def _cargas_da_base(d: p.ReacaoDistribuida, k: int) -> list[p.Carga]:
    """A reação do apoio distribuído como poucas cargas lineares, no caso das ligações. Cada uma tem a mesma
    força e o mesmo momento da curva no trecho dela, e os trechos são mais curtos onde a reação é maior."""
    # Os pontos vêm de três em três (as pontas e o meio de cada segmento): Simpson integra a cúbica sem erro.
    segmentos = [d.pontos[i : i + 3] for i in range(0, len(d.pontos) - 2, 2)]

    def integral(seg: list[p.PontoDaReacao], valores: list[float]) -> float:
        return (seg[2].s - seg[0].s) * (valores[0] + 4 * valores[1] + valores[2]) / 6

    peso = [integral(seg, [abs(pt.q) + abs(pt.qt) for pt in seg]) for seg in segmentos]
    media = sum(peso) / max(d.b - d.a, 1e-9)
    peso = [w + media * (seg[2].s - seg[0].s) for w, seg in zip(peso, segmentos, strict=True)]
    total = sum(peso)
    if total <= 0:
        return []
    grupos: dict[int, list[list[p.PontoDaReacao]]] = {}
    feito = 0.0
    for w, seg in zip(peso, segmentos, strict=True):
        grupos.setdefault(min(TRECHOS_DA_REACAO - 1, int((feito + w / 2) / total * TRECHOS_DA_REACAO)), []).append(seg)
        feito += w
    cargas: list[p.Carga] = []
    for i, grupo in grupos.items():
        a, b_ = grupo[0][0].s, grupo[-1][2].s
        for letra, direcao in (("q", "local"), ("qt", "axial")):
            forca = sum(integral(seg, [getattr(pt, letra) for pt in seg]) for seg in grupo)
            momento = sum(integral(seg, [getattr(pt, letra) * (pt.s - (a + b_) / 2) for pt in seg]) for seg in grupo)
            meio, inclina = forca / (b_ - a), 6 * momento / (b_ - a) ** 2
            if forca or momento:
                cargas.append(p.Distribuida(
                    id=f"base{k}{letra}{i}", peca=d.peca, a=a, b=b_, wi=meio - inclina, wf=meio + inclina,
                    direcao=direcao, caso=LIGACOES))  # type: ignore[arg-type]
    return cargas


def _isolada(
    preparado: p.Portico, peca: p.Peca, resultado: p.ResultadoDaPeca, selecao: str,
    distribuidas: Iterable[p.ReacaoDistribuida] = (),
) -> p.Portico:
    """A peça sozinha, engastada na ponta j, com o que as ligações e os apoios distribuídos fazem sobre
    ela (caso à parte) e as cargas próprias dela. Pelo equilíbrio, N, V e M ao longo dela são os mesmos
    do pórtico."""
    nos = [n.model_copy(update={"ligacao": "rigida", "capacidade": None}) for n in preparado.nos if n.id in (peca.no_i, peca.no_j)]
    L = resultado.comprimento
    cargas: list[p.Carga] = [c for c in preparado.cargas if getattr(c, "peca", None) == peca.id]
    for k, lg in enumerate(resultado.forcas_nas_ligacoes):
        if lg.no == peca.no_j and abs(lg.s - L) <= fr.TOL_MM:
            continue  # o engaste faz este papel
        cargas.append(p.Forca(id=f"lig{k}", peca=peca.id, s=lg.s, fx=lg.fx, fy=lg.fy, direcao="global", caso=LIGACOES))
        if abs(lg.mz) > 0:
            cargas.append(p.Momento(id=f"ligM{k}", peca=peca.id, s=lg.s, mz=lg.mz, caso=LIGACOES))
    for k, d in enumerate(x for x in distribuidas if x.peca == peca.id):
        cargas += _cargas_do_rigido(d, k, L) if d.rigido else _cargas_da_base(d, k)
    casos = list(preparado.casos or ["C1"])
    combinacao = next((c for c in _combinacoes(preparado) if c.nome == selecao), None)
    fatores = dict(combinacao.fatores) if combinacao else {selecao: 1.0}
    return preparado.model_copy(update={
        "nos": nos, "apoios": [p.Apoio(id="engaste", no=peca.no_j, tipo="engaste")], "apoios_distribuidos": [],
        "pecas": [peca.model_copy(update={"articulada_i": False, "articulada_j": False})],
        "cargas": cargas, "casos": [*casos, LIGACOES],
        "combinacoes": [b.CombinacaoDaViga(nome=SELECAO, fatores={**fatores, LIGACOES: 1.0})],
        "peso_proprio": False, "segunda_ordem": False,
    })


def secao_da_peca(pedido: p.PedidoDeSecaoDaPeca) -> v.SecaoNaViga:
    """A consulta numa seção de qualquer peça: esforços, tensões, fadiga e as contas do Montador.

    Barra reta: pelo núcleo de vigas na linha toda (com o torque). Pórtico: a peça isolada com o
    que as ligações fazem sobre ela, pelo mesmo núcleo; a flecha vem do pórtico. Valores no eixo
    da peça (de i para j), como os diagramas do desenho.
    """
    portico = pedido.portico
    preparado, pendencias = preparar(portico)
    grave = next((x for x in pendencias if x.grave), None)
    if grave is not None:
        raise ValueError(grave.mensagem)
    peca = next((x for x in preparado.pecas if x.id == pedido.peca), None)
    if peca is None:
        raise ValueError(f"A peça {pedido.peca} não existe.")
    resultado = resolver(portico)
    if resultado.estado not in ("isostatico", "hiperestatico"):
        raise ValueError(next((x.mensagem for x in resultado.pendencias if x.grave), "A estrutura não tem solução."))
    alvo = next((c for c in [*resultado.casos, *resultado.combinacoes] if c.caso == pedido.selecao), None)
    if alvo is None:
        raise ValueError(f"O caso {pedido.selecao} não existe.")
    rp = next(r for r in alvo.pecas if r.peca == peca.id)
    s = min(max(pedido.s_mm, 0.0), rp.comprimento)
    pos = {n.id: (n.x, n.y) for n in preparado.nos}
    (xi, yi), (xj, yj) = pos[peca.no_i], pos[peca.no_j]
    c_, s_ = (xj - xi) / rp.comprimento, (yj - yi) / rp.comprimento
    px, py = xi + c_ * s, yi + s_ * s

    if resultado.reta:
        selecao = pedido.selecao if pedido.selecao in (preparado.casos or ["C1"]) or any(
            c.nome == pedido.selecao for c in preparado.combinacoes) else None
        modelo, motivo = para_viga(preparado, selecao)
        linha = preparado
    else:
        linha = _isolada(preparado, peca, rp, pedido.selecao, alvo.distribuidas)
        modelo, motivo = para_viga(linha, SELECAO)
    if modelo is None:
        raise ValueError(motivo)
    usados = sorted({q.no_i for q in linha.pecas} | {q.no_j for q in linha.pecas})
    eixo = _eixo({n.id: (n.x, n.y) for n in linha.nos}, usados)
    if eixo is None:
        raise ValueError("A barra tem comprimento zero.")
    ox, oy, ux, uy, _ = eixo
    x = (px - ox) * ux + (py - oy) * uy
    sentido = 1.0 if c_ * ux + s_ * uy >= 0 else -1.0
    try:
        saida = vigas.secao_em(v.PedidoDeSecaoNaViga(modelo=modelo, x_m=x / 1000.0, eixo_girante=pedido.eixo_girante))
    except vigas.ErroDoModelo as erro:
        dica = "" if peca.forma is not None else " Dê a forma da seção da peça (Pela forma) para as tensões."
        raise ValueError(erro.mensagem + dica) from None
    # O núcleo responde na estação dele mais perto de x: a posição devolvida é a que ele usou.
    xr = saida.x_m * 1000.0
    s = min(max((ox + ux * xr - xi) * c_ + (oy + uy * xr - yi) * s_, 0.0), rp.comprimento)
    pontos = rp.pontos
    flecha = float(_interpolar([q.s for q in pontos], [q.flecha for q in pontos], s))
    return saida.model_copy(update={
        "x_m": s / 1000.0, "M_kNm": sentido * saida.M_kNm, "T_kNm": sentido * saida.T_kNm, "flecha_mm": flecha,
    })


def _interpolar(xs: list[float], ys: list[float], x: float) -> float:
    if not xs:
        return 0.0
    for k in range(1, len(xs)):
        if x <= xs[k]:
            t = (x - xs[k - 1]) / (xs[k] - xs[k - 1]) if xs[k] > xs[k - 1] else 1.0
            return ys[k - 1] + t * (ys[k] - ys[k - 1])
    return ys[-1]


# ----------------------------------------------------------------------------- resolver


def resolver(portico: p.Portico) -> p.ResultadoDoPortico:
    usadas: list[p.PropriedadesDaPeca] = []
    preparado, pendencias = preparar(portico, usadas)
    modelo, motivo = para_viga(preparado)
    torques = [c for c in portico.cargas if isinstance(c, p.Torque)]
    if torques and modelo is None:
        pendencias.append(p.Pendencia(
            mensagem=f"Torque só vale numa barra reta (eixo): {motivo}", alvo=torques[0].id,
        ))
    if any(x.grave for x in pendencias):
        return p.ResultadoDoPortico(
            estado="invalido", pendencias=pendencias, reta=modelo is not None, por_que_nao_reta=motivo, propriedades=usadas,
        )
    resultado = fr.resolver(preparado)
    resultado.pendencias = pendencias + resultado.pendencias
    resultado.reta, resultado.por_que_nao_reta = modelo is not None, motivo
    resultado.propriedades = usadas
    if resultado.casos:
        regras = _combinacoes(preparado)
        combinados = [combinar(preparado, resultado, c) for c in regras]
        resultado.combinacoes = combinados
        if portico.combinacoes:
            resultado.envoltoria, resultado.governantes = envoltoria(combinados)
        vf.aplicar(preparado, resultado, secoes_verificadas(preparado), [c.fatores for c in regras])
        resultado.avisos += _avisos_de_sentido(preparado, combinados or resultado.casos)
    return resultado


def _avisos_de_sentido(portico: p.Portico, resultados: list[p.ResultadoDoCaso]) -> list[str]:
    """A base é uma mola nos dois sentidos: onde a reação troca de lado, a peça só encostada levantaria."""
    onde: dict[str, str] = {}
    for r in resultados:
        for apoio in fr.aviso_de_sentido(r.distribuidas):
            onde.setdefault(apoio, r.caso)
    return [
        f"No apoio distribuído {ad.id} a reação muda de sentido ao longo do trecho ({onde[ad.id]}): em parte dele a "
        "base puxa a peça. Vale para peça encaixada, colada ou parafusada; se ela só encosta, levanta ali e a conta "
        "não vê isso."
        for ad in portico.apoios_distribuidos if ad.id in onde
    ]


def secoes_verificadas(preparado: p.Portico) -> dict[str, vf.SecaoVerificada]:
    """O que as verificações pedem de cada peça com seção."""
    saida: dict[str, vf.SecaoVerificada] = {}
    for pc in preparado.pecas:
        try:
            if pc.forma is not None:
                saida[pc.id] = vf.do_nucleo(*do_nucleo(pc.forma, pc.material), pc.secao.complemento if pc.secao else None)
            elif pc.secao is not None:
                material = do_nucleo(b.SecaoDaViga(), pc.material)[1] if pc.material else None
                saida[pc.id] = vf.da_peca(
                    pc.secao, pc.modulo_elasticidade_MPa, material.escoamento_MPa if material else None,
                    material.modulo_cisalhamento_MPa if material else pc.modulo_elasticidade_MPa / 2.6,
                )
        except ErroDaPeca:
            continue
    return saida


# ----------------------------------------------------------------------------- viga → estrutura


def _livre(prefixo: str, usados: set[str]) -> str:
    k = 1
    while f"{prefixo}{k}" in usados:
        k += 1
    usados.add(f"{prefixo}{k}")
    return f"{prefixo}{k}"


def _casos(cargas: Iterable[v.CargaDaViga], peso: bool) -> list[str]:
    casos = [CASO_PADRAO] if peso else []
    for c in cargas:
        nome = c.caso.strip() or CASO_PADRAO
        if nome not in casos:
            casos.append(nome)
    return casos or [CASO_PADRAO]


def de_viga(modelo: v.ModeloDaViga) -> p.Portico:
    """A barra de Vigas e eixos como estrutura: peças cortadas nas rótulas, apoios nos nós."""
    L = modelo.L_m * 1000.0
    usados = {a.id for a in modelo.apoios} | {r.id for r in modelo.rotulas} | {c.id for c in modelo.cargas}
    cortes = sorted({0.0, L} | {r.x_m * 1000.0 for r in modelo.rotulas if 0 < r.x_m * 1000.0 < L})
    marcas = sorted(set(cortes) | {min(max(a.x_m * 1000.0, 0.0), L) for a in modelo.apoios})
    nos: list[p.No] = []
    no_em: dict[float, str] = {}
    rotulas = {r.x_m * 1000.0 for r in modelo.rotulas}
    for x in marcas:
        nid = _livre("N", usados)
        no_em[x] = nid
        nos.append(p.No(id=nid, x=x, y=0.0, ligacao="pino" if x in rotulas and 0 < x < L else "rigida"))
    pecas: list[p.Peca] = []
    trechos: list[tuple[float, float, str]] = []
    for x0, x1 in zip(cortes, cortes[1:], strict=False):
        pid = _livre("P", usados)
        pecas.append(p.Peca(id=pid, no_i=no_em[x0], no_j=no_em[x1], forma=modelo.secao, material=modelo.material))
        trechos.append((x0, x1, pid))

    def peca_em(x: float) -> tuple[str, float]:
        for x0, x1, pid in trechos:
            if x0 - 1e-9 <= x < x1 - 1e-9 or (x1 >= L - 1e-9 and abs(x - L) <= 1e-9):
                return pid, x - x0
        x0, _, pid = trechos[-1]
        return pid, x - x0

    tipo_do_apoio = {"pino": ("pino", 0.0), "rolete": ("rolete", 0.0), "engaste": ("engaste", 0.0),
                     "deslizante": ("deslizante", 90.0), "trava_axial": ("rolete", 90.0), "mola": ("mola", 0.0)}
    apoios = []
    for a in modelo.apoios:
        tipo, angulo = tipo_do_apoio[a.tipo]
        x = min(max(a.x_m * 1000.0, 0.0), L)
        apoios.append(p.Apoio(
            id=a.id, no=no_em[x], tipo=tipo, angulo_graus=angulo,  # type: ignore[arg-type]
            ky_N_mm=(a.kv_N_mm or 0.0) if a.tipo == "mola" else 0.0,
            kr_Nmm_rad=(a.kr_Nmm_rad or 0.0) if a.tipo == "mola" else 0.0,
        ))
    cargas: list[p.Carga] = []
    for c in modelo.cargas:
        caso = c.caso.strip() or CASO_PADRAO
        if c.tipo in vigas.TRECHO:
            x1, x2 = c.x_m * 1000.0, (c.x2_m if c.x2_m is not None else modelo.L_m) * 1000.0
            w1, w2 = c.valor, c.valor2 if c.valor2 is not None else c.valor
            if x2 < x1:
                x1, x2, w1, w2 = x2, x1, w2, w1

            def w(x: float, x1: float = x1, x2: float = x2, w1: float = w1, w2: float = w2) -> float:
                return w1 + (w2 - w1) * (x - x1) / (x2 - x1) if x2 > x1 else w1

            pedacos = [(max(x1, t0), min(x2, t1), t0, pid) for t0, t1, pid in trechos if min(x2, t1) - max(x1, t0) > 1e-9]
            for k, (a_, b_, t0, pid) in enumerate(pedacos):
                cargas.append(p.Distribuida(
                    id=c.id if k == 0 else f"{c.id}.{k + 1}", peca=pid, a=a_ - t0, b=b_ - t0, wi=w(a_), wf=w(b_),
                    direcao="axial" if c.tipo == "axial_distribuida" else "global", caso=caso,
                ))
            continue
        pid, s = peca_em(min(max(c.x_m * 1000.0, 0.0), L))
        if c.tipo == "forca":
            cargas.append(p.Forca(id=c.id, peca=pid, s=s, fy=c.valor * 1000.0, caso=caso))
        elif c.tipo == "axial":
            cargas.append(p.Forca(id=c.id, peca=pid, s=s, fx=c.valor * 1000.0, excentricidade_mm=c.excentricidade_mm, caso=caso))
        elif c.tipo == "momento":
            cargas.append(p.Momento(id=c.id, peca=pid, s=s, mz=c.valor * 1e6, caso=caso))
        else:
            cargas.append(p.Torque(id=c.id, peca=pid, s=s, t=c.valor * 1e6, caso=caso))
    combinacoes = [
        b.CombinacaoDaViga(nome=cb.nome, fatores={(k.strip() or CASO_PADRAO): f for k, f in cb.fatores.items()})
        for cb in modelo.combinacoes
    ]
    return p.Portico(
        nos=nos, pecas=pecas, apoios=apoios, cargas=cargas, casos=_casos(modelo.cargas, modelo.peso_proprio),
        combinacoes=combinacoes, peso_proprio=modelo.peso_proprio, segunda_ordem=modelo.segunda_ordem,
        limite_flecha=modelo.limite_flecha,
    )


def secao_do_catalogo(nome: str) -> p.SecaoDaPeca:
    from core import section_catalog as catalogo

    try:
        perfil = catalogo.obter_perfil(nome)
    except Exception as erro:  # noqa: BLE001 - o catálogo levanta tipos variados
        raise LookupError(f"Seção {nome!r} não encontrada no catálogo.") from erro
    c_y = perfil.centroide_y_mm or perfil.altura_mm / 2
    fibra = max(c_y, perfil.altura_mm - c_y)
    return p.SecaoDaPeca(
        nome=nome,
        origem="catalogo",
        area_mm2=perfil.area_mm2,
        inercia_mm4=perfil.ix_mm4,
        modulo_resistente_mm3=perfil.ix_mm4 / fibra if fibra > 0 else None,
        complemento=complemento.do_catalogo(nome),
    )
