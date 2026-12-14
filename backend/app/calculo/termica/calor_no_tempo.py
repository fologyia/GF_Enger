"""Calor no tempo (TE-004): a página ``app_pages/calor_no_tempo.py`` do original sem o Streamlit.

As duas abas: a peça de uma dimensão (parede, tubo, cilindro, esfera; ``core.calor_no_tempo``) e a
seção desenhada (``core.calor_na_secao``), com a cena do tocador e o registro de
``core.calor_cenas``. Os textos das métricas saem como a página os escreve (``rotulo``/``texto``)
e, para a tela em outro idioma, com o que os forma (``chave``, ``nome``, ``alvo``, ``codigo``).
"""

from __future__ import annotations

import json
from collections import OrderedDict
from collections.abc import Callable, Mapping
from threading import Lock
from typing import Any, cast

from app.calculo import secoes
from app.calculo.capacidades import REGISTRO
from app.calculo.fluidos.rede_de_tubos import _sem_nan
from app.calculo.metalica.comum import linha_de_verificacao
from app.schemas import fluidos as sf
from app.schemas import termica as s
from core import calor_cenas as cc
from core import calor_na_secao as cs
from core import calor_no_tempo as ct
from core import secao_desenhada as sd
from core.animacao import UnidadeDeTempo, tempo_em_texto, unidade_de_tempo
from core.technical_records import normalizar_registro_tecnico

CAPACIDADE_PECA = "termica.calor_no_tempo"
CAPACIDADE_SECAO = "termica.calor_na_secao"
INFORMAR = "Informar"
UNIDADES = {"s": 1.0, "min": 60.0, "h": 3600.0}
_N = ct._n


def _face(h: float, t: float) -> s.FaceDoCalor:
    return s.FaceDoCalor(tipo="conveccao", h=h, t_fluido=t, t_fixa=t, fluxo=5000.0)


#: O primeiro valor de cada ``_face`` da página, por situação.
FACES_PADRAO = {
    "parede_a": _face(500.0, 200.0), "parede_b": _face(10.0, 20.0), "macica_b": _face(500.0, 150.0),
    "oca_a": _face(1000.0, 150.0), "oca_b": _face(10.0, 20.0), "fora": _face(10.0, 20.0),
    "furos": _face(1000.0, 150.0),
}


def catalogo() -> s.CatalogoDoCalor:
    return s.CatalogoDoCalor(
        materiais=[
            s.MaterialDaTabela(nome=n, k=m.condutividade, rho=m.massa_especifica, cp=m.calor_especifico,
                               alfa_mm2_s=m.difusividade * 1e6)
            for n, m in ct.MATERIAIS.items()
        ],
        fonte_materiais="Incropera, 300 K",
        modelos=[s.ModeloDeSecao.model_validate(m) for m in secoes.modelos()],
        faces_padrao=FACES_PADRAO, padrao=s.EntradaDoCalor(),
    )


def _material(m: s.MaterialDoCalor) -> ct.Material:
    if m.nome in ct.MATERIAIS:
        return ct.MATERIAIS[m.nome]
    return ct.Material("Material informado", float(m.k), float(m.rho), float(m.cp), fonte="informado")


def _face_do_motor(f: s.FaceDoCalor) -> ct.Face:
    if f.tipo == ct.CONVECCAO:
        return ct.Face(ct.CONVECCAO, h=float(f.h), t_fluido=float(f.t_fluido))
    if f.tipo == ct.TEMPERATURA:
        return ct.Face(ct.TEMPERATURA, t_fixa=float(f.t_fixa))
    if f.tipo == ct.FLUXO:
        return ct.Face(ct.FLUXO, fluxo=float(f.fluxo))
    return ct.Face(ct.ISOLADA)


def _duracao(t: s.TempoDoCalor) -> float | None:
    return None if t.automatico else float(t.duracao) * UNIDADES[t.unidade]


def _situacao(p: s.EntradaDaPeca) -> str:
    if p.forma == ct.PAREDE:
        return "parede"
    return "macica" if p.diametro_interno_mm <= 0 else "oca"


def _faces(p: s.EntradaDaPeca) -> tuple[ct.Face, ct.Face]:
    situacao = _situacao(p)
    b = _face_do_motor(p.face_b or FACES_PADRAO[f"{situacao}_b"])
    if situacao == "macica":
        return ct.Face(ct.ISOLADA), b
    return _face_do_motor(p.face_a or FACES_PADRAO[f"{situacao}_a"]), b


def _peca(p: s.EntradaDaPeca) -> ct.Peca:
    a, b = _faces(p)
    parede = p.forma == ct.PAREDE
    return ct.Peca(
        forma=p.forma, material=_material(p.material), t_inicial=float(p.t_inicial), face_a=a, face_b=b,
        espessura_mm=float(p.espessura_mm) if parede else 0.0,
        diametro_mm=0.0 if parede else float(p.diametro_mm),
        diametro_interno_mm=0.0 if parede else float(p.diametro_interno_mm),
    )


_CACHE: OrderedDict[str, Any] = OrderedDict()
_TRAVA = Lock()


def _em_cache(chave: str, conta: Callable[[], Any]) -> Any:
    """Como o ``st.cache_data(max_entries=6)`` da página."""
    with _TRAVA:
        if chave in _CACHE:
            _CACHE.move_to_end(chave)
            return _CACHE[chave]
    valor = conta()
    with _TRAVA:
        _CACHE[chave] = valor
        while len(_CACHE) > 6:
            _CACHE.popitem(last=False)
    return valor


def _metrica(chave: str, rotulo: str, texto: str, **outros: Any) -> s.MetricaDoCalor:
    return s.MetricaDoCalor(chave=chave, rotulo=rotulo, texto=texto, **outros)


def _tempo(chave: str, rotulo: str, valor: float | None, u: UnidadeDeTempo, *, vazio: str, codigo: str) -> s.MetricaDoCalor:
    if valor is None:
        return _metrica(chave, rotulo, vazio, codigo=codigo)
    return _metrica(chave, rotulo, tempo_em_texto(valor, u))


def _marcos(m: ct.Marcos, u: UnidadeDeTempo) -> list[s.MetricaDoCalor]:
    """``_marcos_na_tela``: estabiliza, equaliza e a maior diferença dentro da peça."""
    depois = "depois do tempo mostrado"
    linha = [_tempo("estabiliza", "Estabiliza em", m.estabiliza, u, vazio=depois, codigo="depois")]
    if m.equaliza is not None:
        linha.append(_metrica("equaliza", "Equaliza em", tempo_em_texto(m.equaliza, u)))
    elif m.gradiente_de_regime is not None and not m.equaliza_no_regime:
        fica = _N(m.gradiente_de_regime, 1)
        linha.append(_metrica("equaliza", "Equaliza em", f"não: fica {fica} °C", codigo="fica", valores={"fica": fica}))
    else:
        linha.append(_metrica("equaliza", "Equaliza em", depois, codigo="depois"))
    diferenca, quando = _N(m.maior_diferenca, 1), tempo_em_texto(m.quando_maior, u)
    linha.append(_metrica("diferenca", "Maior diferença dentro", f"{diferenca} °C aos {quando}",
                          codigo="aos", valores={"diferenca": diferenca, "quando": quando}))
    return linha


# ---------------------------------------------------------------------------------------------
# Aba 1: a peça
# ---------------------------------------------------------------------------------------------
def _conta_da_peca(e: s.EntradaDaPeca) -> tuple[ct.Peca, list[str], ct.ResultadoDoCalor | None]:
    peca = _peca(e)
    erros = ct.problemas(peca)
    if erros:
        return peca, erros, None
    duracao = _duracao(e.tempo)
    chave = json.dumps(["peca", repr(peca), duracao])
    try:
        r = _em_cache(chave, lambda: ct.calcular(peca, duracao))
    except ct.ErroDoCalor as erro:
        return peca, [str(erro)], None
    return peca, [], cast(ct.ResultadoDoCalor, r)


def _pergunta(e: s.EntradaDaPeca, r: ct.ResultadoDoCalor) -> tuple[float | None, ct.Ponto | None, float | None]:
    alvo = e.tempo.alvo
    if alvo is None:
        return None, None, None
    nomes = [p.nome for p in r.pontos]
    ponto = r.ponto(e.ponto if e.ponto in nomes else nomes[0])
    prazo = float(e.prazo) * UNIDADES[e.prazo_unidade] if e.prazo is not None and e.prazo > 0 else None
    return float(alvo), ponto, prazo


def calcular_peca(e: s.EntradaDaPeca) -> s.ResultadoDoCalor:
    situacao = _situacao(e)
    nomes = list(ct.nomes_dos_pontos(e.forma, situacao == "macica"))
    peca, erros, r = _conta_da_peca(e)
    saida = s.ResultadoDoCalor(erros=erros, nomes_dos_pontos=nomes, situacao=situacao)
    if r is None:
        return saida
    alvo, ponto, prazo = _pergunta(e, r)
    u = unidade_de_tempo(r.duracao)
    metricas = [
        _metrica("duracao", "Tempo mostrado", tempo_em_texto(r.duracao, u)),
        _metrica("tau", "Constante de tempo", "—" if r.tau is None else tempo_em_texto(r.tau, unidade_de_tempo(r.tau))),
    ]
    if ponto is not None and alvo is not None:
        t = r.tempo_para(ponto, alvo)
        metricas.append(_tempo("alvo", f"{ponto.nome} a {_N(alvo, 1)} °C", t, u, vazio="não chega", codigo="nao_chega")
                        .model_copy(update={"nome": ponto.nome, "alvo": alvo}))
    else:
        centro = r.pontos[0] if situacao == "macica" else r.pontos[1]
        metricas.append(_metrica("fim", f"{centro.nome} no fim", f"{_N(float(r.temperaturas[-1, centro.indice]), 1)} °C",
                                 nome=centro.nome))
    unidade_calor = {"J/m²": "kJ/m²", "J/m": "kJ/m", "J": "kJ"}[peca.unidade_de_calor]
    metricas.append(_metrica("calor", "Calor que entrou", f"{_N(float(r.energia()[-1]) / 1000.0, 1)} {unidade_calor}"))
    metricas += _marcos(ct.marcos(r), u)
    nao_chega = None
    if ponto is not None and alvo is not None and r.tempo_para(ponto, alvo) is None:
        final = None if r.permanente is None or not r.automatica else float(r.permanente[ponto.indice])
        nao_chega = s.NaoChega(nome=ponto.nome, alvo=alvo, ultimo=float(r.serie(ponto)[-1]), final=final)
    conferencias = ct.conferencias(r)
    return saida.model_copy(update={
        "calculado": True, "metricas": metricas, "avisos": list(r.avisos), "biot": r.biot, "uniforme": r.uniforme,
        "nao_chega": nao_chega, "cena": _sem_nan(cc.cena_da_peca(r, alvo, ponto)),
        "verificacoes": [linha_de_verificacao(v) for v in cc.verificacoes_da_peca(r, alvo, ponto, prazo)],
        "conferencias": None if not conferencias else sf.Tabela(
            colunas=["Instante", "Ponto", "Calculado (°C)", "Exato (°C)", "Diferença (°C)"],
            linhas=[[tempo_em_texto(c.tempo, u), c.ponto, _N(c.calculado, 3), _N(c.exato, 3), _N(c.diferenca, 3)]
                    for c in conferencias],
        ),
        "hipoteses": list(ct.hipoteses(r)),
    })


# ---------------------------------------------------------------------------------------------
# Aba 2: a seção desenhada
# ---------------------------------------------------------------------------------------------
def _partes(e: s.EntradaDaSecaoNoTempo) -> tuple[list[sd.Parte], str, list[str]]:
    """``_partes_da_secao``: as partes do modelo com as medidas, ou as da seção desenhada."""
    if e.esboco is not None:
        partes, problemas = secoes.derivar_partes(e.esboco)
        if problemas and not partes:
            return [], "desenhada", [str(p["mensagem"]) for p in problemas]
        try:
            return sd.partes_de_lista(partes), "desenhada", []
        except (sd.ErroDeSecao, TypeError, ValueError) as erro:
            return [], "desenhada", [str(erro)]
    modelo = sd.MODELOS_POR_ID.get(e.modelo_id or "")
    if modelo is None:
        return [], "", []
    medidas = {m.chave: float(e.medidas.get(m.chave, m.padrao)) for m in modelo.medidas}
    try:
        partes_ = sd.partes_do_modelo(modelo.id, medidas)
    except sd.ErroDeSecao as erro:
        return [], modelo.nome, [str(erro)]
    texto = " × ".join(_N(v, 1) for v in medidas.values())
    return partes_, f"{modelo.nome} {texto} mm", []


def _conta_da_secao(e: s.EntradaDaSecaoNoTempo) -> tuple[s.ResultadoDoCalor, Any, list[sd.Parte], str]:
    partes, nome, erros_secao = _partes(e)
    if erros_secao or not partes:
        return s.ResultadoDoCalor(erros=erros_secao or ["Desenhe ou escolha uma seção."], nome_da_secao=nome), None, [], ""
    try:
        grade = cs.montar_grade(partes)
    except ct.ErroDoCalor as erro:
        return s.ResultadoDoCalor(erros=[str(erro)], nome_da_secao=nome), None, [], ""
    info = s.GradeDoCalor(
        celulas=int(grade.ativa.sum()), area_mm2=float(grade.area_mm2), contorno_fora_mm=float(grade.contorno_fora_mm),
        contorno_furos_mm=float(grade.contorno_furos_mm), tem_furo=bool(grade.tem_furo),
    )
    saida = s.ResultadoDoCalor(grade=info, nome_da_secao=nome, situacao="furo" if grade.tem_furo else "sem_furo")
    material = _material(e.material)
    fora = _face_do_motor(e.fora or FACES_PADRAO["fora"])
    furos = _face_do_motor(e.furos or FACES_PADRAO["furos"]) if grade.tem_furo else ct.Face(ct.ISOLADA)
    erros = cs.problemas(material, fora, furos, grade)
    if erros:
        return saida.model_copy(update={"erros": erros}), None, partes, ""
    partes_json = json.dumps([p.como_dicionario() for p in partes], sort_keys=True)
    duracao = _duracao(e.tempo)
    chave = json.dumps(["secao", partes_json, repr(material), float(e.t_inicial), repr(fora), repr(furos), duracao])
    try:
        r = _em_cache(chave, lambda: cs.calcular(partes, material, float(e.t_inicial), fora, furos, duracao))
    except ct.ErroDoCalor as erro:
        return saida.model_copy(update={"erros": [str(erro)]}), None, partes, ""
    return saida, r, partes, partes_json


def calcular_secao(e: s.EntradaDaSecaoNoTempo) -> s.ResultadoDoCalor:
    saida, r, partes, partes_json = _conta_da_secao(e)
    if r is None:
        return saida
    alvo = e.tempo.alvo
    u = unidade_de_tempo(r.duracao)
    metricas = [
        _metrica("duracao", "Tempo mostrado", tempo_em_texto(r.duracao, u)),
        _metrica("quente", "Ponto mais quente no fim", f"{_N(float(r.maxima[-1]), 1)} °C"),
        _metrica("media", "Média no fim", f"{_N(float(r.media[-1]), 1)} °C"),
    ]
    if alvo is not None:
        qual = "max" if r.t_inicial > alvo else "min"
        metricas.append(_tempo("alvo_secao", f"Seção inteira a {_N(alvo, 1)} °C", r.tempo_para(qual, alvo), u,
                               vazio="não chega", codigo="nao_chega").model_copy(update={"alvo": float(alvo)}))
    else:
        metricas.append(_metrica("frio", "Ponto mais frio no fim", f"{_N(float(r.minima[-1]), 1)} °C"))
    metricas += _marcos(cs.marcos(r), u)
    # O identificador da cena sai do ``hash()`` da página, que muda a cada processo; aqui, das partes.
    identificador = f"secao-{abs(hash(partes_json)) & 0xFFFFFFFF:x}"
    return saida.model_copy(update={
        "calculado": True, "metricas": metricas, "avisos": list(r.avisos),
        "cena": _sem_nan(cc.cena_da_secao(r, partes, alvo, identificador=identificador)),
        "hipoteses": list(cs.hipoteses(r)),
    })


def calcular(e: s.EntradaDoCalor) -> s.ResultadoDoCalor:
    return calcular_peca(e.peca) if e.aba == "peca" else calcular_secao(e.secao)


def resumo(e: s.EntradaDoCalor) -> s.ResumoDoCalor:
    if e.aba == "peca":
        peca, _, r = _conta_da_peca(e.peca)
        return s.ResumoDoCalor(aba="peca", descricao=cc.descricao_da_peca(peca), calculado=r is not None)
    saida, r, _, _ = _conta_da_secao(e.secao)
    return s.ResumoDoCalor(aba="secao", descricao=saida.nome_da_secao or "", calculado=r is not None)


def registrar(dados: Mapping[str, Any]) -> dict[str, Any]:
    """O "Registrar no projeto ativo" da aba gravada, com a capacidade que fez a conta."""
    e = s.EntradaDoCalor.model_validate(dados)
    if e.aba == "peca":
        _, erros, r = _conta_da_peca(e.peca)
        if r is None:
            raise ValueError(erros[0] if erros else "A peça não tem resultado.")
        alvo, ponto, prazo = _pergunta(e.peca, r)
        registro = cc.registro_da_peca(r, alvo=alvo, ponto=ponto, prazo=prazo)
        capacidade = REGISTRO[CAPACIDADE_PECA]
    else:
        saida, rs, _, _ = _conta_da_secao(e.secao)
        if rs is None:
            raise ValueError(saida.erros[0] if saida.erros else "A seção não tem resultado.")
        registro = cc.registro_da_secao(rs, saida.nome_da_secao or "", alvo=e.secao.tempo.alvo)
        capacidade = REGISTRO[CAPACIDADE_SECAO]
    registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))
