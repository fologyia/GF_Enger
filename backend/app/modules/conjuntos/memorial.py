"""Memorial do conjunto mecânico em Word (Adendo A, §10.4: premissas, esquema, equações,
resultados, revisão, procedência e limitações).

O documento ``assembly`` guarda dois modelos, e o memorial traz os que tiverem conteúdo:

- o conjunto desenhado (pórtico plano, v2): peças, seções, ligações, apoios, cargas, o esquema em
  figura, as reações e os esforços máximos de cada peça, por caso;
- o modelo das tabelas (v1): componentes, interfaces, fontes e casos, o método (equilíbrio ou
  rigidez), as reações por interface, os deslocamentos e a solução global da trajetória (P3).

As contas são refeitas aqui, pelos mesmos solucionadores da tela: o memorial não copia números
guardados no navegador.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from io import BytesIO
from typing import Any

from docx import Document as Word
from docx.document import Document as Documento
from docx.shared import Cm
from PIL import Image, ImageDraw

from app.engines import nucleo
from app.modules.conjuntos import equilibrio
from app.schemas import conjuntos as c
from app.schemas import portico as pt
from core.beam_charts import _fonte  # a mesma escolha de fonte das figuras do núcleo (com acentos)

NOME_DO_ESTADO_V2 = {
    "vazio": "vazio", "isostatico": "isostático (as reações saem só do equilíbrio)",
    "hiperestatico": "hiperestático (resolvido pela rigidez das peças)", "mecanismo": "mecanismo (falta vínculo)",
    "invalido": "incompleto",
}
NOME_DO_ESTADO_V1 = {
    "valido": "válido", "desatualizado": "desatualizado", "indeterminado": "indeterminado",
    "incompativel": "incompatível", "fora_do_dominio": "fora do domínio", "sem_convergencia": "sem convergência",
    "sem_solucao_admissivel": "sem solução admissível",
}


def _n(valor: float | None, casas: int = 4) -> str:
    if valor is None or not math.isfinite(valor):
        return "—"
    if abs(valor) < 1e-12:
        valor = 0.0
    return f"{valor:.{casas}g}".replace(".", ",")


def _kn(n: float | None) -> str:
    return _n(None if n is None else n / 1e3)


def _knm(nmm: float | None) -> str:
    return _n(None if nmm is None else nmm / 1e6)


def _tabela(doc: Documento, cabecalho: Sequence[str], linhas: Iterable[Sequence[str]]) -> None:
    tabela = doc.add_table(rows=1, cols=len(cabecalho))
    tabela.style = "Table Grid"
    for celula, texto in zip(tabela.rows[0].cells, cabecalho, strict=True):
        celula.text = texto
    for linha in linhas:
        for celula, texto in zip(tabela.add_row().cells, linha, strict=True):
            celula.text = texto


def tem_portico(dados: pt.Portico | None) -> bool:
    return bool(dados and dados.pecas)


def tem_conjunto(dados: c.Conjunto | None) -> bool:
    return bool(dados and dados.instancias)


def gerar(nome: str, versao: int | None, dados_portico: pt.Portico | None, dados_conjunto: c.Conjunto | None) -> bytes:
    """O Word do memorial. Levanta ``ValueError`` quando nenhum dos dois modelos tem conteúdo."""
    if not tem_portico(dados_portico) and not tem_conjunto(dados_conjunto):
        raise ValueError("O conjunto está vazio: desenhe peças ou preencha as tabelas antes do memorial.")
    doc = Word()
    doc.add_heading(f"Memorial da estrutura — {nome}", 0)
    motor = nucleo.procedencia()
    doc.add_paragraph(
        f"Versão do documento: {versao if versao is not None else 'não gravada'} · emitido em "
        f"{datetime.now(UTC).strftime('%d/%m/%Y %H:%M')} (UTC) · GBEnger Studio {motor['versao_app']}, núcleo "
        f"{motor['repositorio']} no commit {motor['commit_nucleo']}."
    )
    limitacoes: list[str] = []
    if dados_portico is not None and tem_portico(dados_portico):
        _secao_portico(doc, dados_portico, limitacoes)
    if dados_conjunto is not None and tem_conjunto(dados_conjunto):
        _secao_conjunto(doc, dados_conjunto, limitacoes)
    doc.add_heading("Limitações", 1)
    for texto in dict.fromkeys(limitacoes):
        doc.add_paragraph(texto, style="List Bullet")
    saida = BytesIO()
    doc.save(saida)
    return saida.getvalue()


# ------------------------------------------------------------------ conjunto desenhado (v2)


def _secao_portico(doc: Documento, p: pt.Portico, limitacoes: list[str]) -> None:
    from app.modules import estrutura  # a seção pela forma, o peso próprio e as combinações

    original = p
    p, _ = estrutura.preparar(p)
    doc.add_heading("Estrutura desenhada (2D): conjunto desenhado no plano", 1)
    doc.add_heading("Premissas e método", 2)
    for texto in (
        "Cada peça é uma barra reta no plano, com três graus de liberdade por nó (ux, uy, rz).",
        "Método da rigidez direta: K·u = f, com as cargas distribuídas levadas aos nós por forças "
        "equivalentes. Pino entre peças libera a rotação; mola de apoio entra como rigidez.",
        "Esforços N, V e M e flecha de cada peça a partir dos deslocamentos dos nós; o corpo livre de "
        "cada peça confere ΣF = 0 e ΣM = 0.",
        "Unidades de cálculo: N, mm e rad (tabelas em kN e kN·m).",
    ):
        doc.add_paragraph(texto, style="List Bullet")

    doc.add_heading("Esquema", 2)
    imagem = _figura_do_portico(p)
    doc.add_picture(BytesIO(imagem), width=Cm(15.5))

    nos = {n.id: n for n in p.nos}
    doc.add_heading("Peças e seções", 2)
    _tabela(doc, ("Peça", "Nós", "L (mm)", "Seção", "A (mm²)", "I (cm⁴)", "W (cm³)", "E (GPa)"), [
        (pc.nome or pc.id, f"{pc.no_i} → {pc.no_j}",
         _n(math.dist((nos[pc.no_i].x, nos[pc.no_i].y), (nos[pc.no_j].x, nos[pc.no_j].y))),
         f"{pc.secao.nome} ({pc.secao.origem or '—'})" if pc.secao else "sem seção",
         _n(pc.secao.area_mm2) if pc.secao else "—", _n(pc.secao.inercia_mm4 / 1e4) if pc.secao else "—",
         _n(pc.secao.modulo_resistente_mm3 / 1e3) if pc.secao and pc.secao.modulo_resistente_mm3 else "—",
         _n(pc.modulo_elasticidade_MPa / 1e3))
        for pc in p.pecas
    ])
    if any(pc.secao is None for pc in p.pecas):
        limitacoes.append("Peça sem seção: as reações do isostático valem, mas flecha e tensão são só indicativas.")
    doc.add_heading("Nós, ligações e apoios", 2)
    apoios = {a.no: a for a in p.apoios}
    _tabela(doc, ("Nó", "x (mm)", "y (mm)", "Ligação", "Apoio"), [
        (n.id, _n(n.x), _n(n.y), n.ligacao or "rígida",
         f"{apoios[n.id].tipo}" + (f" ({_n(apoios[n.id].angulo_graus)}°)" if apoios[n.id].tipo == "rolete" else "")
         if n.id in apoios else "—")
        for n in p.nos
    ])
    doc.add_heading("Cargas", 2)
    _tabela(doc, ("Carga", "Caso", "Onde", "Valor"), [(k.id, k.caso, *_carga(k)) for k in p.cargas])

    res = estrutura.resolver(original)
    doc.add_heading("Resultados", 2)
    doc.add_paragraph(f"Estado: {NOME_DO_ESTADO_V2.get(res.estado, res.estado)}"
                      + (f", grau {res.grau}." if res.estado == "hiperestatico" else "."))
    for pend in res.pendencias:
        doc.add_paragraph(f"Pendência: {pend.mensagem}", style="List Bullet")
    for aviso in res.avisos:
        limitacoes.append(aviso)
    for caso in res.casos:
        doc.add_heading(f"Caso {caso.caso}", 3)
        _tabela(doc, ("Apoio", "Nó", "Rx (kN)", "Ry (kN)", "M (kN·m)"),
                [(r.apoio, r.no, _kn(r.rx), _kn(r.ry), _knm(r.mz)) for r in caso.reacoes])
        doc.add_paragraph()
        nome_da_peca = {pc.id: pc.nome or pc.id for pc in p.pecas}
        _tabela(doc, ("Peça", "N máx (kN)", "V máx (kN)", "M máx (kN·m)", "δ máx (mm)", "σ máx (MPa)", "Corpo livre"), [
            (nome_da_peca[r.peca], _kn(r.N_max), _kn(r.V_max), _knm(r.M_max),
             "—" if r.secao_padrao else _n(r.flecha_max), _n(r.sigma_max_MPa),
             f"resíduo {r.residuo_forca:.1e} N")
            for r in caso.pecas
        ])
    if res.combinacoes and original.combinacoes:
        doc.add_heading("Combinações", 3)
        _tabela(doc, ("Combinação", "Fatores"), [
            (cb.nome, " + ".join(f"{_n(f, 3)}·{caso}" for caso, f in cb.fatores.items() if f)) for cb in original.combinacoes
        ])
        doc.add_paragraph()
        nome_da_peca = {pc.id: pc.nome or pc.id for pc in p.pecas}
        for comb in res.combinacoes:
            doc.add_heading(f"Combinação {comb.caso}", 3)
            _tabela(doc, ("Apoio", "Nó", "Rx (kN)", "Ry (kN)", "M (kN·m)"),
                    [(r.apoio, r.no, _kn(r.rx), _kn(r.ry), _knm(r.mz)) for r in comb.reacoes])
            doc.add_paragraph()
            _tabela(doc, ("Peça", "N máx (kN)", "V máx (kN)", "M máx (kN·m)", "δ máx (mm)", "σ máx (MPa)"), [
                (nome_da_peca[r.peca], _kn(r.N_max), _kn(r.V_max), _knm(r.M_max),
                 "—" if r.secao_padrao else _n(r.flecha_max), _n(r.sigma_max_MPa))
                for r in comb.pecas
            ])
        if res.governantes:
            doc.add_heading("Envoltória: quem governa", 3)
            unidade = {"N": ("kN", 1e3), "V": ("kN", 1e3), "M": ("kN·m", 1e6), "flecha": ("mm", 1.0)}
            _tabela(doc, ("Grandeza", "Valor", "Combinação", "Peça", "s (mm)"), [
                (g.grandeza, f"{_n(g.valor / unidade[g.grandeza][1])} {unidade[g.grandeza][0]}", g.combinacao,
                 nome_da_peca.get(g.peca, g.peca), _n(g.s))
                for g in res.governantes
            ])
            limitacoes.append("Envoltória: o maior e o menor de cada esforço vêm, cada um, da combinação que o "
                              "governa; N, V e M da envoltória não acontecem juntos.")
    if res.reta and res.estado in ("isostatico", "hiperestatico"):
        modelo, _ = estrutura.para_viga(p)
        if modelo is not None:
            from app.modules import vigas

            doc.add_heading("Barra reta pelo núcleo do programa original", 2)
            doc.add_paragraph(
                "A estrutura é uma barra reta: além do pórtico plano, ela foi resolvida pelo núcleo de "
                "vigas do programa original (seção, tensões, verificações e diagramas abaixo)."
            )
            try:
                vigas.escrever_barra(doc, modelo, nivel=3)
            except vigas.ErroDoModelo as erro:
                limitacoes.append(f"Barra reta pelo núcleo: {erro.mensagem}")
    if res.estado in ("mecanismo", "invalido", "vazio"):
        limitacoes.append("O conjunto desenhado não tem solução de equilíbrio: os resultados dele não entram.")
    limitacoes.append("Conjunto desenhado: análise linear e elástica no plano; sem instabilidade, contato ou "
                      "plasticidade. A verificação de resistência de cada peça é feita no Montador.")


DIRECAO = {"local": "perpendicular", "global": "vertical", "axial": "ao longo da peça"}


def _carga(k: pt.Carga) -> tuple[str, str]:
    if isinstance(k, pt.Distribuida):
        fim = "fim" if k.b is None else f"{_n(k.b)} mm"
        wf = k.wi if k.wf is None else k.wf
        return (f"peça {k.peca}, de {_n(k.a)} mm a {fim}",
                f"{_n(k.wi)} a {_n(wf)} kN/m ({DIRECAO.get(k.direcao, k.direcao)})")
    onde = f"peça {k.peca}, s = {_n(k.s)} mm" if k.peca else f"nó {getattr(k, 'no', '')}"
    if isinstance(k, pt.Forca):
        eixos = ("ao longo", "perpendicular") if k.direcao == "local" else ("Fx", "Fy")
        e = f", e = {_n(k.excentricidade_mm)} mm" if k.excentricidade_mm else ""
        return onde, f"{eixos[0]} = {_kn(k.fx)} kN, {eixos[1]} = {_kn(k.fy)} kN{e}"
    if isinstance(k, pt.Torque):
        return onde, f"T = {_knm(k.t)} kN·m (torque no eixo da peça)"
    return onde, f"M = {_knm(k.mz)} kN·m (anti-horário +)"


def _figura_do_portico(p: pt.Portico, largura: int = 1400, altura: int = 700) -> bytes:
    """Peças, nós, apoios e cargas, em escala, num PNG."""
    xs = [n.x for n in p.nos] or [0.0]
    ys = [n.y for n in p.nos] or [0.0]
    vao = max(max(xs) - min(xs), max(ys) - min(ys), 1.0)
    margem = 120
    k = min((largura - 2 * margem) / max(max(xs) - min(xs), vao * 0.2),
            (altura - 2 * margem) / max(max(ys) - min(ys), vao * 0.2))
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2

    def tela(x: float, y: float) -> tuple[float, float]:
        return largura / 2 + (x - cx) * k, altura / 2 - (y - cy) * k

    imagem = Image.new("RGB", (largura, altura), "white")
    d = ImageDraw.Draw(imagem)
    letra = _fonte(22)
    menor = _fonte(18)
    nos = {n.id: n for n in p.nos}
    for pc in p.pecas:
        a, b = nos[pc.no_i], nos[pc.no_j]
        d.line([tela(a.x, a.y), tela(b.x, b.y)], fill=(40, 40, 40), width=8)
        mx, my = tela((a.x + b.x) / 2, (a.y + b.y) / 2)
        d.text((mx + 6, my - 32), pc.nome or pc.id, fill=(40, 40, 40), font=letra)
    for n in p.nos:
        x, y = tela(n.x, n.y)
        if n.ligacao == "pino":
            d.ellipse([x - 9, y - 9, x + 9, y + 9], fill="white", outline=(40, 40, 40), width=3)
        else:
            d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(40, 40, 40))
        d.text((x + 10, y + 8), n.id, fill=(110, 110, 110), font=menor)
    for ap in p.apoios:
        n = nos[ap.no]
        x, y = tela(n.x, n.y)
        azul = (30, 90, 200)
        if ap.tipo == "engaste":
            d.line([(x - 24, y + 4), (x + 24, y + 4)], fill=azul, width=5)
            for i in range(-24, 25, 10):
                d.line([(x + i, y + 4), (x + i - 8, y + 16)], fill=azul, width=2)
        else:
            d.polygon([(x, y + 4), (x - 16, y + 30), (x + 16, y + 30)], outline=azul, width=3)
            if ap.tipo == "rolete":
                d.ellipse([x - 14, y + 32, x - 4, y + 42], outline=azul, width=2)
                d.ellipse([x + 4, y + 32, x + 14, y + 42], outline=azul, width=2)
            if ap.tipo == "mola":
                d.text((x + 20, y + 14), "mola", fill=azul, font=menor)
        d.text((x - 24, y + 46), ap.id, fill=azul, font=menor)
    vermelho = (200, 40, 40)
    for carga in p.cargas:
        if isinstance(carga, pt.Distribuida):
            pc = next(x for x in p.pecas if x.id == carga.peca)
            a, b = nos[pc.no_i], nos[pc.no_j]
            for t in (0.0, 0.25, 0.5, 0.75, 1.0):
                x, y = tela(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
                sinal = 1 if carga.wi < 0 else -1
                d.line([(x, y - 40 * sinal), (x, y - 8 * sinal)], fill=vermelho, width=2)
            continue
        if carga.peca:
            pc = next(x for x in p.pecas if x.id == carga.peca)
            a, b = nos[pc.no_i], nos[pc.no_j]
            comp = math.dist((a.x, a.y), (b.x, b.y)) or 1.0
            px, py = a.x + (b.x - a.x) * carga.s / comp, a.y + (b.y - a.y) * carga.s / comp
        else:
            px, py = nos[getattr(carga, "no", None) or ""].x, nos[getattr(carga, "no", None) or ""].y
        x, y = tela(px, py)
        if isinstance(carga, pt.Forca):
            f = math.hypot(carga.fx, carga.fy) or 1.0
            ux, uy = carga.fx / f, -carga.fy / f
            d.line([(x - ux * 70, y - uy * 70), (x - ux * 8, y - uy * 8)], fill=vermelho, width=4)
            d.polygon([(x, y), (x - ux * 18 - uy * 8, y - uy * 18 + ux * 8), (x - ux * 18 + uy * 8, y - uy * 18 - ux * 8)],
                      fill=vermelho)
            d.text((x - ux * 70 + 6, y - uy * 70 - 24), f"{carga.id}: {_kn(f)} kN", fill=vermelho, font=letra)
        elif isinstance(carga, pt.Torque):
            d.text((x + 10, y - 34), f"{carga.id}: T = {_knm(carga.t)} kN·m", fill=vermelho, font=letra)
        else:
            d.arc([x - 26, y - 26, x + 26, y + 26], 200, 520, fill=vermelho, width=3)
            d.text((x + 28, y - 34), f"{carga.id}: {_knm(carga.mz)} kN·m", fill=vermelho, font=letra)
    saida = BytesIO()
    imagem.save(saida, "PNG")
    return saida.getvalue()


# ------------------------------------------------------------------ modelo das tabelas (v1)


def _texto_afim(fixo: float, coeficientes: dict[str, float], fator: float, unidade: str, valor: float | None) -> str:
    if valor is not None:
        return f"{_n(valor * fator)} {unidade}"
    termos = [f"{_n(v * fator)}·{'λ' if p == 'lambda' else p}" for p, v in coeficientes.items() if v]
    partes = ([_n(fixo * fator)] if fixo or not termos else []) + termos
    return " + ".join(partes).replace("+ -", "− ") + f" {unidade}"


def _secao_conjunto(doc: Documento, cj: c.Conjunto, limitacoes: list[str]) -> None:
    doc.add_heading(f"Modelo das tabelas — {cj.nome} (revisão {cj.revisao})", 1)
    res = equilibrio.resolver(c.PedidoDeSolucao.model_validate({"conjunto": cj, "revisao_de_entrada": cj.revisao}))
    doc.add_heading("Premissas e método", 2)
    if res.metodo == "rigidez_linear":
        metodo = ("Rigidez linear: peças como corpos rígidos, molas com a lei força–deslocamento (ou "
                  "momento–rotação) e as demais interfaces rígidas, com compatibilidade dos movimentos.")
    else:
        metodo = ("Equilíbrio determinado no plano: três equações por corpo (ΣFx, ΣFy, ΣMz) e uma incógnita por "
                  "grau transferido em cada interface, transportando os esforços com M_O = M_P + r_OP × F.")
    doc.add_paragraph(metodo, style="List Bullet")
    doc.add_paragraph("Reação: o esforço que o lado b (ou o solo) faz sobre o lado a, nos eixos da interface.",
                      style="List Bullet")
    doc.add_paragraph("As ações ligadas a um parâmetro (λ) entram como coeficientes: o problema é linear.",
                      style="List Bullet")

    doc.add_heading("Componentes, interfaces e ações", 2)
    _tabela(doc, ("Componente", "Nome", "Portas (mm)"), [
        (i.id, i.nome, " ".join(f"{p.id} ({_n(p.ponto.coordenadas[0])}; {_n(p.ponto.coordenadas[1])})" for p in i.portas))
        for i in cj.instancias
    ])
    doc.add_paragraph()
    _tabela(doc, ("Interface", "Tipo", "Lado a", "Lado b", "Graus", "Rigidez"), [
        (itf.id, itf.tipo.value, f"{itf.a.instancia}.{itf.a.porta}", f"{itf.b.instancia}.{itf.b.porta}" if itf.b else "solo",
         " ".join(sorted(g.value for g in itf.graus())),
         f"{_n(itf.rigidez.valor)} {itf.rigidez.unidade}" if itf.rigidez else "—")
        for itf in cj.interfaces
    ])
    doc.add_paragraph()
    _tabela(doc, ("Fonte", "Componente", "Ponto (mm)", "Vetor", "Multiplicador"), [
        (f.id, f.instancia, f"({_n(f.ponto.coordenadas[0])}; {_n(f.ponto.coordenadas[1])})",
         f"({_n(f.vetor.componentes[0])}; {_n(f.vetor.componentes[1])}) {f.vetor.unidade}", f.variavel or "—")
        for f in cj.fontes
    ])
    doc.add_paragraph("Casos: " + "; ".join(
        f"{k.nome} = " + " + ".join(f"{_n(p.fator)}×{p.fonte}" if p.fator != 1 else p.fonte for p in k.parcelas)
        for k in cj.casos) + ".")

    doc.add_heading("Resultados", 2)
    doc.add_paragraph(f"Estado: {NOME_DO_ESTADO_V1.get(res.estado.value, res.estado.value)}.")
    for falta in res.faltam:
        doc.add_paragraph(f"Falta: {falta}", style="List Bullet")
    nome_do_caso = {k.id: k.nome for k in cj.casos}
    if res.reacoes:
        _tabela(doc, ("Interface", "Caso", "Grau", "Reação"), [
            (r.interface, nome_do_caso.get(r.caso, r.caso), r.grau.value,
             _texto_afim(r.fixo, r.coeficientes, 1e-6 if r.unidade == "N·mm" else 1e-3,
                         "kN·m" if r.unidade == "N·mm" else "kN", r.valor))
            for r in res.reacoes
        ])
    if res.deslocamentos:
        doc.add_paragraph()
        _tabela(doc, ("Corpo", "Caso", "Grau", "Deslocamento"), [
            (d.instancia, nome_do_caso.get(d.caso, d.caso), d.grau.value,
             _texto_afim(d.fixo, d.coeficientes, 1.0, d.unidade, d.valor))
            for d in res.deslocamentos
        ])
    for caso, residuos in res.equilibrio.items():
        doc.add_paragraph(f"Equilíbrio em {nome_do_caso.get(caso, caso)}: maior resíduo "
                          f"{max(residuos.values(), default=0):.1e} (N ou N·mm).")
    for caso, caminhos in res.caminho.items():
        for caminho in caminhos:
            doc.add_paragraph(f"Caminho de carga ({nome_do_caso.get(caso, caso)}): {' → '.join(caminho)}",
                              style="List Bullet")
    if res.capacidade:
        _capacidade(doc, cj, res.capacidade, nome_do_caso)
    limitacoes.extend(res.avisos)
    limitacoes.append("Modelo das tabelas: problema no plano (ux, uy, rz); peças como corpos rígidos na rigidez "
                      "linear; momento máximo só com cargas pontuais em peça reta.")
    if any(k.limite is not None and k.modelo is None for k in cj.criterios):
        limitacoes.append("Os limites R dos critérios foram dados à mão (não vêm de um subfluxo do Montador).")


def _capacidade(doc: Documento, cj: c.Conjunto, cap: c.Capacidade, nome_do_caso: dict[str, str]) -> None:
    t = "λ" if cap.parametro == "lambda" else (cap.parametro or "")
    doc.add_heading("Solução global (critérios)", 2)
    if cap.parametro:
        alvo = "máximo" if cap.objetivo == "maximo" else "mínimo"
        doc.add_paragraph(f"Trajetória: {alvo} de {t}. Resultado: "
                          + (f"{t} = {_n(cap.valor)}." if cap.valor is not None else f"nenhum {t} admissível."))
    governa = [k for k in cap.condicoes if k.ativo]
    doc.add_paragraph("Governa: " + ("; ".join(f"{k.criterio} — {k.instancia} ({k.condicao}), "
                                                f"{nome_do_caso.get(k.caso, k.caso)}" for k in governa) or "nenhum critério") + ".")
    _tabela(doc, ("Critério", "Peça", "Caso", "S", "R", "U", "Origem de S"), [
        (f"{k.criterio} {k.condicao}", k.instancia, nome_do_caso.get(k.caso, k.caso),
         (_knm(k.solicitacao) + " kN·m") if k.unidade == "N·mm" else (_kn(k.solicitacao) + " kN"),
         (_knm(k.limite) + " kN·m") if k.unidade == "N·mm" else (_kn(k.limite) + " kN"),
         _n(k.utilizacao, 3), " ".join(k.trilha))
        for k in cap.condicoes
    ])


def de_conteudo(conteudo: dict[str, Any]) -> tuple[pt.Portico | None, c.Conjunto | None]:
    """Os dois modelos guardados num documento ``assembly`` (o que não estiver no formato fica de fora)."""
    p = conteudo.get("portico")
    cj = conteudo.get("conjunto")
    return (pt.Portico.model_validate(p) if isinstance(p, dict) and p.get("formato") == pt.FORMATO_V2 else None,
            c.Conjunto.model_validate(cj) if isinstance(cj, dict) and cj.get("instancias") else None)
