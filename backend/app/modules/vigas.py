"""Documento da viga e composição do memorial em Word."""

from __future__ import annotations

from collections.abc import Sequence
from io import BytesIO
from typing import Any

from docx import Document as Word
from docx.shared import Cm

from app.calculo import vigas
from app.schemas import vigas as v


def _tabela(word: Any, cabecalho: Sequence[str], linhas_: Sequence[Sequence[str]]) -> None:
    tabela = word.add_table(rows=1, cols=len(cabecalho))
    tabela.style = "Table Grid"
    for celula, texto_ in zip(tabela.rows[0].cells, cabecalho, strict=True):
        celula.text = texto_
    for linha in linhas_:
        for celula, texto_ in zip(tabela.add_row().cells, linha, strict=True):
            celula.text = texto_


def _br2(valor: float | None, casas: int = 3) -> str:
    if valor is None:
        return "—"
    return f"{valor:.{casas}g}".replace(".", ",") if abs(valor) < 1e5 else f"{valor:.4g}".replace(".", ",")


def memorial(nome: str, modelo: v.ModeloDaViga) -> bytes:
    """O memorial da barra em Word: esquema, reações, extremos, verificações, diagramas e o texto."""
    word = Word()
    word.add_heading(nome, 0)
    escrever_barra(word, modelo, nivel=1)
    saida = BytesIO()
    word.save(saida)
    return saida.getvalue()


def escrever_barra(word: Any, modelo: v.ModeloDaViga, nivel: int = 1) -> None:
    """A barra reta pelo núcleo do original, dentro de um Word já aberto (títulos a partir de ``nivel``)."""
    resultado, envoltoria, escrito = vigas.analisar(modelo)
    r = vigas.resolver(modelo)
    s, mat = r.secao, r.material
    assert s is not None and mat is not None
    word.add_paragraph(
        f"Barra reta de {_br2(modelo.L_m, 4)} m, seção {s.nome} (A = {_br2(s.area_mm2, 4)} mm², "
        f"I = {_br2(s.inercia_mm4, 4)} mm⁴), material {mat.nome} (E = {_br2(mat.E_GPa, 4)} GPa"
        + (f", Sy = {_br2(mat.Sy_MPa, 4)} MPa" if mat.Sy_MPa else "") + "). "
        f"Grau de hiperestaticidade: {r.grau_hiperestaticidade}. Rigidez direta com elementos de "
        f"Euler-Bernoulli ({r.numero_elementos} elementos) e esforços analíticos em cada trecho."
    )
    figura, imagens = vigas.figuras_da_viga(resultado, envoltoria)
    word.add_picture(BytesIO(figura.png), width=Cm(16))
    word.add_heading("Reações de apoio", nivel)
    _tabela(word, ("Apoio", "x (m)", "Tipo", "Fy (kN)", "Fx (kN)", "Mz (kN·m)", "Mt (kN·m)"), [
        (x.apoio, _br2(x.x_m, 4), vigas.NOME_DO_APOIO.get(vigas.TIPO_DO_NUCLEO.get(x.tipo, ""), x.tipo), _br2(x.fy_kN, 4),
         _br2(x.fx_kN, 4), _br2(x.mz_kNm, 4), _br2(x.mt_kNm, 4))
        for x in r.reacoes
    ])
    eq = r.equilibrio
    word.add_paragraph(
        "Conferência do equilíbrio global (deve ser ~0): "
        f"ΣFy = {eq.get('residuo_fy_N', 0):.2e} N, ΣFx = {eq.get('residuo_fx_N', 0):.2e} N, "
        f"ΣM = {eq.get('residuo_mz_Nmm', 0):.2e} N·mm."
    )
    word.add_heading("Valores extremos", nivel)
    _tabela(word, ("Grandeza", "Valor", "Unidade", "x (m)"),
            [(e.rotulo, _br2(e.valor, 4), e.unidade, _br2(e.x_m, 4)) for e in r.extremos])
    word.add_heading("Verificações", nivel)
    if r.fator_seguranca is not None:
        word.add_paragraph(
            f"Fator de segurança ao escoamento (von Mises, Sy = {_br2(mat.Sy_MPa, 4)} MPa): "
            f"n = {_br2(r.fator_seguranca)}."
        )
    if r.flecha is not None:
        f = r.flecha
        word.add_paragraph(
            f"Flecha: {_br2(f.flecha_mm)} mm para o admissível {f.criterio} = {_br2(f.admissivel_mm)} mm "
            f"(vão {_br2(f.vao_m, 4)} m): utilização {f.utilizacao * 100:.0f} % — "
            + ("atende." if f.atende else "NÃO atende.")
        )
    if r.critica is not None:
        c = r.critica
        word.add_paragraph(
            f"Seção mais solicitada: x = {_br2(c.x_m, 4)} m, {c.ponto.lower()}: σ = {_br2(c.sigma_MPa)} MPa, "
            f"τ = {_br2(c.tau_MPa)} MPa, σ_VM = {_br2(c.von_mises_MPa)} MPa."
        )
    if r.fator_carga_critica is not None:
        word.add_paragraph(f"Fator de carga crítica (flambagem no plano): {_br2(r.fator_carga_critica)}.")
    for aviso in r.avisos:
        word.add_paragraph(aviso, style="List Bullet")
    if r.envoltoria is not None:
        word.add_heading("Envoltória das combinações", nivel)
        _tabela(word, ("Grandeza", "Combinação", "Valor", "Unidade", "x (m)"), [
            (g.grandeza, g.combinacao, _br2(g.valor, 4), g.unidade, _br2(g.x_m, 4)) for g in r.envoltoria.governantes
        ])
    word.add_heading("Diagramas", nivel)
    for imagem in imagens:
        word.add_picture(BytesIO(imagem.png), width=Cm(16))
        if imagem.legenda:
            word.add_paragraph(imagem.legenda)
    word.add_heading("Modelo em texto", nivel)
    word.add_paragraph(escrito)


def de_conteudo(conteudo: dict[str, Any] | None) -> v.ModeloDaViga | None:
    bruto = (conteudo or {}).get("modelo")
    if not isinstance(bruto, dict):
        return None
    try:
        return v.ModeloDaViga.model_validate(bruto)
    except ValueError:
        return None
