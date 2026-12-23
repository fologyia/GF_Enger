"""Orquestra a leitura de um estudo: junta os arquivos em campos, mede, verifica e conclui."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
from scipy.spatial import cKDTree

from app.calculo.fea import (
    METODO,
    VERSAO_DO_MOTOR,
    campos,
    convergencia,
    criterios,
    fadiga,
    historico,
    inventario,
    ligacoes,
    linearizacao,
    malha,
    modelos,
    parecer,
    solver,
    verificacoes,
)
from app.calculo.fea.leitura import (
    COMPONENTES_DA_DEFORMACAO,
    ESCALA_DE_TELA,
    MENOR_E_PIOR,
    ROTULOS,
    UNIDADES,
    DadosDoEstudo,
    Lido,
    Tabela,
    Vetor,
    ler_uma_vez,
    simples,
)
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

#: Busca um arquivo guardado pelo sha256: devolve o nome e o conteúdo.
Carregar = Callable[[str], tuple[str, bytes]]

REFERENCIAS = [
    "SolidWorks Simulation, ajuda: componentes de tensão e de deformação (ESTRN, P1, P2, P3, von Mises)",
    verificacoes.EN_1993 + ": limite de 5 % para a deformação principal de membrana em análise por elementos finitos",
    "Bäumel, A.; Seeger, T. Materials Data for Cyclic Loading, Supplement 1. Elsevier, 1990: lei uniforme de materiais (baixo ciclo)",
    "Neuber, H. Theory of stress concentration for shear-strained prismatical bodies. J. Appl. Mech., 1961",
]
#: Só entram quando há um estudo de fadiga do SolidWorks.
REFERENCIAS_DA_FADIGA = [
    "SolidWorks Simulation, ajuda: estudos de fadiga (vida, dano, fator de carga, correção da tensão média e Kf)",
    "Miner, M. A. Cumulative damage in fatigue. J. Appl. Mech., 1945",
]


@dataclass(slots=True)
class Campo:
    grandeza: str
    etapa: int | None
    tempo: float | None
    tabela: Tabela
    valores: Vetor
    arquivos: list[str]
    sha: str


@dataclass(slots=True)
class Conteudo:
    """Arquivos de uma rodada já lidos."""

    campos: list[Campo]
    superficie: malha.Superficie | None
    avisos: list[str]
    fos_informado: float | None = None
    solver: s.DadosDoSolver = field(default_factory=s.DadosDoSolver)
    #: Estudos de fadiga ligados à rodada, com o de maior dano na frente. Os campos deles não têm etapa e ficam fora de ``campos``.
    fadigas: list[fadiga.FadigaLida] = field(default_factory=list)

    def campo(self, grandeza: str, etapa: int | None) -> Campo | None:
        if grandeza.startswith("fadiga_"):
            return next((f.campos[grandeza] for f in self.fadigas if grandeza in f.campos), None)
        return next((c for c in self.campos if c.grandeza == grandeza and c.etapa == etapa), None)

    def etapas(self) -> list[int | None]:
        return sorted({c.etapa for c in self.campos}, key=lambda e: -1 if e is None else e)


def juntar_campos(a: Campo, t: Tabela, v: Vetor, nome: str) -> Campo:
    """Dois CSVs da mesma grandeza e etapa (um por face, por exemplo) viram um campo, sem repetir nó."""
    novos = ~np.isin(t.ids, a.tabela.ids)
    nomes = list(dict.fromkeys([*a.tabela.componentes, *t.componentes]))
    codigo = {n: i for i, n in enumerate(nomes)}
    comp_a = np.array([codigo[a.tabela.componentes[i]] for i in a.tabela.componente], dtype=np.int64)
    comp_b = np.array([codigo[t.componentes[i]] for i in t.componente[novos]], dtype=np.int64)
    junta = Tabela(ids=np.r_[a.tabela.ids, t.ids[novos]], xyz=np.r_[a.tabela.xyz, t.xyz[novos]], colunas={},
                   componentes=nomes, componente=np.r_[comp_a, comp_b], local=a.tabela.local)
    return Campo(a.grandeza, a.etapa, a.tempo, junta, np.r_[a.valores, v[novos]], [*a.arquivos, nome], a.sha)


def abrir(rodada: s.Rodada, carregar: Carregar) -> Conteudo:
    juntos: dict[tuple[str, int | None, str], Campo] = {}
    avisos: list[str] = []
    fos_informado: float | None = None
    dados_do_estudo: list[DadosDoEstudo] = []
    fadigas: dict[str, fadiga.FadigaLida] = {}
    for item in rodada.arquivos:
        nome, dados = carregar(item.sha256)
        lido: Lido = ler_uma_vez(item.sha256, nome, dados)
        if lido.meta.fadiga or (item.grandeza or "").startswith("fadiga_"):
            avisos += [f"{nome}: {a}" for a in lido.meta.avisos]
            _da_fadiga(fadigas.setdefault(simples(lido.meta.estudo), fadiga.FadigaLida(lido.meta.estudo or nome)), item, lido, nome)
            continue
        if lido.estudo is not None:
            dados_do_estudo.append(lido.estudo)
            avisos += [f"{nome}: {a}" for a in lido.meta.avisos]
        if lido.tabela is None:
            continue
        fos_informado = lido.meta.fos_minimo_informado or fos_informado
        etapa = item.etapa if item.etapa is not None else lido.meta.etapa
        tempo = item.tempo_s if item.tempo_s is not None else lido.meta.tempo_s
        for g, v in lido.tabela.colunas.items():
            escolhida = item.grandeza if item.grandeza and len(lido.tabela.colunas) == 1 else g
            if escolhida == "outra":
                avisos.append(f"{nome}: escolha a grandeza deste arquivo para ele entrar na análise.")
                continue
            chave = (escolhida, etapa, lido.tabela.local)
            if (atual := juntos.get(chave)) is not None:
                if atual.sha != item.sha256:
                    juntos[chave] = juntar_campos(atual, lido.tabela, v, nome)
            else:
                juntos[chave] = Campo(escolhida, etapa, tempo, lido.tabela, v, [nome], item.sha256)
        avisos += [f"{nome}: {a}" for a in lido.meta.avisos]
    superficie = None
    if rodada.stl:
        fator = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "in": 25.4}[rodada.stl_unidade]
        superficie = superficie_guardada(rodada.stl, fator, carregar)
    etapa_unica = bool(juntos) and all(c.etapa is None for c in juntos.values())
    for f in fadigas.values():
        fadiga.acertar_dano(f)
    return Conteudo(list(juntos.values()), superficie, avisos, fos_informado, solver.resumir(dados_do_estudo, etapa_unica),
                    sorted(fadigas.values(), key=lambda f: -fadiga.gravidade_dos_campos(f)))


def _da_fadiga(f: fadiga.FadigaLida, item: s.ArquivoDoEstudo, lido: Lido, nome: str) -> None:
    """Põe um arquivo no estudo de fadiga dele: os dados do estudo ou um ou mais campos por nó."""
    f.arquivos.append(nome)
    if lido.estudo is not None:
        f.dados = lido.estudo.fadiga or f.dados
    if lido.tabela is None:
        return
    for coluna in lido.meta.colunas:
        v = lido.tabela.colunas[coluna.grandeza]
        g = item.grandeza if item.grandeza and len(lido.meta.colunas) == 1 else coluna.grandeza
        if not g.startswith("fadiga_"):
            continue
        if g == "fadiga_dano" and coluna.unidade_original == "%":
            f.dano_em_pct = True
            v = v if coluna.grandeza == g else v * 0.01
        atual = f.campos.get(g)
        f.campos[g] = Campo(g, None, None, lido.tabela, v, [nome], item.sha256) if atual is None else juntar_campos(atual, lido.tabela, v, nome)


_SUPERFICIES: dict[tuple[str, float], malha.Superficie] = {}


def superficie_guardada(sha: str, fator: float, carregar: Carregar) -> malha.Superficie:
    if (pronta := _SUPERFICIES.get((sha, fator))) is None:
        lida = malha.ler_stl(carregar(sha)[1])
        pronta = malha.Superficie(lida.vertices * fator, lida.triangulos)
        if len(_SUPERFICIES) >= 8:
            _SUPERFICIES.pop(next(iter(_SUPERFICIES)), None)
        _SUPERFICIES[sha, fator] = pronta
    return pronta


# --------------------------------------------------------------------------- medidas da rodada


def etapa_de_avaliacao(rodada: s.Rodada, conteudo: Conteudo) -> int | None:
    """Etapa que decide: a de maior carga informada; sem carga informada, a de maior tensão ou deformação."""
    carga = {e.etapa: abs(e.carga) for e in rodada.etapas if e.carga is not None and e.fase == "carga"}

    def nota(etapa: int | None) -> tuple[float, float, float]:
        do_passo = {c.grandeza: float(c.valores.max()) for c in conteudo.campos if c.etapa == etapa}
        deformacao = max(do_passo.get("deformacao_total", -1), do_passo.get("deformacao_plastica", -1))
        return carga.get(etapa, -1.0), do_passo.get("tensao_vm", -1.0), deformacao

    return max(conteudo.etapas(), key=nota)


def dados_da_etapa(rodada: s.Rodada, etapa: int | None, conteudo: Conteudo | None = None) -> s.Etapa:
    """Carga e reação da etapa. Com o conteúdo, a reação que não foi digitada vem do arquivo de dados do estudo."""
    dados = next((e for e in rodada.etapas if e.etapa == etapa), s.Etapa(etapa=etapa))
    if conteudo is not None and dados.reacao is None:
        lida = solver.reacao_na_unidade(conteudo.solver, etapa, rodada.unidade_da_carga)
        return dados.model_copy(update={"reacao": lida})
    return dados


def _saturacao(fos: Campo) -> tuple[int, float | None]:
    """Quantos nós estão no teto da plotagem do FOS, e qual é o teto."""
    teto = float(fos.valores.max())
    no_teto = int((fos.valores >= teto * (1 - 1e-6)).sum())
    return (no_teto, teto) if no_teto > 1 else (0, None)


def _deduzir_fy(vm: Campo, fos: Campo, teto: float | None) -> tuple[float | None, int]:
    """fy usado no FOS: σvM · FOS nos nós comuns abaixo do teto da plotagem."""
    uteis = fos.valores < teto * 0.999 if teto else np.ones(len(fos.valores), dtype=bool)
    _, i, j = np.intersect1d(vm.tabela.ids, fos.tabela.ids[uteis], return_indices=True)
    produto = vm.valores[i] * fos.valores[uteis][j]
    if len(produto) < 3:
        return None, 0
    p10, mediana, p90 = np.percentile(produto, [10, 50, 90])
    # Produto espalhado quer dizer que o FOS não veio de von Mises contra um fy único.
    return (float(mediana), len(produto)) if p90 - p10 <= 0.1 * mediana else (None, 0)


def fy_do_estudo(conteudo: Conteudo, etapa: int | None, informado: float | None) -> float | None:
    """fy com que o Simulation calculou o FOS: o deduzido dos nós comuns ou, sem eles, o informado."""
    vm, fos = conteudo.campo("tensao_vm", etapa), conteudo.campo("fos", etapa)
    deduzido = _deduzir_fy(vm, fos, _saturacao(fos)[1])[0] if vm is not None and fos is not None else None
    return deduzido or informado


def _lei(m: s.Material, fy: float | None, vm: Campo | None, total: Campo | None) -> s.LeiDoMaterial | None:
    if vm is None or total is None:
        return None
    teorica = verificacoes.razao_teorica(m)
    raio = 1.5 * campos.espacamento(total.tabela.xyz)
    e, _ = campos.na_posicao(total.tabela, total.valores, vm.tabela.xyz, raio)
    tensao = vm.valores
    bons = np.isfinite(e) & (e > 0) & (tensao > 0.02 * (fy or float(tensao.max())))
    if bons.sum() < 10:
        return s.LeiDoMaterial(fonte="", razao_teorica_MPa=teorica, comportamento="indefinido")
    e, tensao = e[bons], tensao[bons]
    razao = tensao / e
    limite = fy or float("inf")
    abaixo = (tensao >= 0.15 * min(limite, float(tensao.max()))) & (tensao <= 0.98 * limite)
    acima = tensao > 1.02 * limite
    elastica = float(np.median(razao[abaixo])) if abaixo.sum() >= 5 else None
    passa = float(np.median(razao[acima])) if acima.sum() >= 5 else None
    comportamento = "indefinido"
    bilinear = None
    if fy is not None:
        ey = verificacoes.deformacao_de_escoamento(m, fy)
        no_fy = tensao >= 0.95 * fy
        if passa is not None:
            comportamento = "elastico" if passa >= 0.8 * (elastica or teorica) else "elastoplastico"
        elif no_fy.any() and float(e[no_fy].max()) > 1.5 * ey:
            comportamento = "elastoplastico"
        else:
            comportamento = "abaixo_do_escoamento"
        fim = max(float(e.max()), 3 * ey)
        bilinear = s.Curva(rotulo="Lei bilinear", x=[0, 100 * ey, 100 * fim],
                           y=[0, fy, fy + (m.Et_MPa or 0.0) * (fim - ey)])
    ordem = np.argsort(tensao)
    amostra = ordem[np.unique(np.linspace(0, len(ordem) - 1, min(600, len(ordem))).astype(int))]
    t_max = float(tensao.max())
    return s.LeiDoMaterial(
        fonte=f"{num(len(e), 0)} nós de {vm.arquivos[0]}, com a deformação de {total.arquivos[0]} até {num(raio, 1)} mm",
        razao_teorica_MPa=teorica, razao_elastica_MPa=elastica, razao_acima_fy_MPa=passa, n_acima_fy=int(acima.sum()),
        E_aparente_MPa=elastica * 2 * (1 + m.nu) / 3 if elastica else None,
        comportamento=comportamento,  # type: ignore[arg-type]
        deformacao=[round(100 * float(x), 6) for x in e[amostra]], tensao=[round(float(x), 3) for x in tensao[amostra]],
        curva_elastica=s.Curva(rotulo="Lei elástica", x=[0, 100 * t_max / teorica], y=[0, t_max]), curva_bilinear=bilinear,
    )


def _resumir(c: Campo, fy: float | None) -> s.CampoLido:
    v = c.valores * ESCALA_DE_TELA[c.grandeza]
    limites = None
    if c.grandeza == "tensao_vm" and fy:
        limites = [k * fy for k in (0.1, 0.25, 0.5, 0.75, 1.0, 1.5, 2, 3, 5, 8) if v.min() < k * fy < v.max()]
    elif c.grandeza == "fadiga_vida":  # a vida se espalha por ordens de grandeza: uma faixa por década
        limites = [10.0**k for k in range(0, 13) if v.min() < 10.0**k < v.max()]
    return s.CampoLido(
        grandeza=c.grandeza, rotulo=ROTULOS[c.grandeza], unidade=UNIDADES[c.grandeza],  # type: ignore[arg-type]
        etapa=c.etapa, tempo_s=c.tempo, local=c.tabela.local,  # type: ignore[arg-type]
        arquivo="; ".join(c.arquivos), sha256=c.sha, estatistica=campos.estatistica(v),
        maximo=campos.medido(c.tabela, v, int(np.argmax(v))), minimo=campos.medido(c.tabela, v, int(np.argmin(v))),
        histograma=campos.histograma(v, limites), piores=campos.piores(c.tabela, v, menor=c.grandeza in MENOR_E_PIOR),
    )


#: Parte dos nós que precisa cair no STL. O resto são os nós de dentro, que a macro manda só onde a tensão é alta.
NOS_NO_STL = 0.6
#: Acima desta parte de arestas soltas, em %, a superfície tem rasgos que se veem no 3D.
ARESTAS_SOLTAS_PCT = 2.0
SUPERFICIE_COM_RASGOS = ("A superfície do arquivo tem triângulos trocados e aparece rasgada no 3D. Os números não mudam. Baixe a macro nova e "
                         "exporte de novo, ou salve o STL direto pelo SolidWorks.")


def faces_da_rodada(conteudo: Conteudo, t: Tabela) -> tuple[list[campos.Face], bool]:
    """Faces pelos triângulos do STL quando ele encaixa nos nós; senão, só pelos nós. Na montagem, separadas por peça."""
    if conteudo.superficie is not None and t.local == "no" and malha.encaixa(conteudo.superficie, t.xyz) >= NOS_NO_STL:
        return historico.faces_por_peca(t, malha.faces_dos_nos(conteudo.superficie, t.xyz)), True
    return historico.faces_por_peca(t, campos.faces_dos_pontos(t.xyz)), False


def verificadas(rodada: s.Rodada) -> list[str] | None:
    """Peças que entram na verificação; ``None`` quando são todas."""
    nomes = [p.nome for p in rodada.pecas if p.verificar]
    return nomes if nomes and len(nomes) < len(rodada.pecas) else None


def so_das_pecas(c: Campo | None, nomes: list[str] | None) -> Campo | None:
    """O campo só nos pontos das peças pedidas."""
    if c is None or nomes is None:
        return c
    m = historico.da_peca(c.tabela, nomes)
    if m.all() or not m.any():
        return c if m.all() else None
    t = c.tabela
    parte = Tabela(t.ids[m], t.xyz[m], {}, t.componentes, t.componente[m], t.local)
    return Campo(c.grandeza, c.etapa, c.tempo, parte, c.valores[m], c.arquivos, c.sha)


def fy_dos_pontos(rodada: s.Rodada, t: Tabela, fy: float | None) -> float | Vetor | None:
    """fy de cada ponto, pelo material da peça dele. Com um material só, o próprio número."""
    proprios = {p.nome: p.material.fy_MPa or fy for p in rodada.pecas}
    valores = [proprios.get(n, fy) for n in t.componentes]
    if fy is None or len({v for v in valores if v}) <= 1:
        return next((v for v in valores if v), fy)
    return np.array([v or fy for v in valores])[t.componente]


def nomes_da_rodada(estudo: s.EstudoFea, chave: str) -> dict[str, str]:
    prefixo = f"{chave}:"
    return {k.removeprefix(prefixo): v for k, v in estudo.nomes_das_faces.items() if k.startswith(prefixo) and v.strip()}


def _cobertura(vm: Campo | None, fos: Campo | None, total: Campo | None, fy: float | None,
               informado: float | None) -> tuple[list[str], int, s.PontoMedido | None]:
    """Picos dos outros campos que não estão no CSV de tensão; e a tensão que o FOS mínimo representa."""
    fora: list[str] = []
    so_no_fos, deduzido = 0, None
    if fos is not None:
        minimo = float(fos.valores.min())
        if informado and minimo > informado * 1.06 + 0.01:
            fora.append(f"A plotagem informa FOS mínimo {num(informado, 2)} no modelo, mas o menor do CSV é {num(minimo, 3)}: "
                        "o ponto crítico ficou fora das faces exportadas.")
        if vm is not None:
            so_no_fos = int((~np.isin(fos.tabela.ids, vm.tabela.ids)).sum())
            i = int(np.argmin(fos.valores))
            sigma = fy / max(minimo, 1e-9) if fy else 0.0
            if int(fos.tabela.ids[i]) not in set(vm.tabela.ids.tolist()) and sigma > 1.02 * float(vm.valores.max()):
                deduzido = campos.medido(fos.tabela, (fy or 0.0) / np.maximum(fos.valores, 1e-9), i, origem="fos")
                x, y, z = deduzido.ponto
                fora.append(
                    f"O menor FOS ({num(minimo, 3)}) está no nó {deduzido.id}, em ({num(x, 1)}; {num(y, 1)}; {num(z, 1)}) mm, "
                    f"que não está no CSV de tensão. Ele equivale a {num(sigma, 0)} MPa; o CSV de tensão para em "
                    f"{num(float(vm.valores.max()), 1)} MPa."
                )
    if vm is not None and total is not None:
        i = int(np.argmax(total.valores))
        distancia = float(np.asarray(cKDTree(vm.tabela.xyz).query(total.tabela.xyz[i])[0]))
        if distancia > 3 * max(campos.espacamento(vm.tabela.xyz), campos.espacamento(total.tabela.xyz)):
            x, y, z = campos.ponto(total.tabela.xyz[i])
            fora.append(f"A maior deformação ({pct(100 * float(total.valores[i]), 3)}) está em ({num(x, 1)}; {num(y, 1)}; "
                        f"{num(z, 1)}) mm, a {num(distancia, 0)} mm do nó de tensão mais próximo.")
    return fora, so_no_fos, deduzido


def _aresta_do_pico(vm: Campo, faces: list[campos.Face], nomes: dict[str, str]) -> str:
    """Diz quando o pico fica na quina entre duas faces, onde a singularidade é comum."""
    i = int(np.argmax(vm.valores))
    perto = 1.2 * campos.espacamento(vm.tabela.xyz)
    dona = next((f for f in faces if i in f.indices), None)
    for f in faces:
        if f is dona or f.tipo != "plana" or dona is None or not len(f.indices):
            continue
        if float(np.linalg.norm(vm.tabela.xyz[f.indices] - vm.tabela.xyz[i], axis=1).min()) <= perto:
            a = nomes.get(dona.id) or campos.nome_da_face(dona)
            b = nomes.get(f.id) or campos.nome_da_face(f)
            return f"O ponto fica junto da aresta entre “{a}” e “{b}”."
    return ""


def _maximo_do_deslocamento(conteudo: Conteudo, etapa: int | None) -> float | None:
    if (c := conteudo.campo("ures", etapa)) is not None:
        return float(np.abs(c.valores).max())
    partes = [c for g in ("ux", "uy", "uz") if (c := conteudo.campo(g, etapa)) is not None]
    if len(partes) == 3 and all(np.array_equal(p.tabela.ids, partes[0].tabela.ids) for p in partes):
        return float(np.linalg.norm(np.column_stack([p.valores for p in partes]), axis=1).max())
    return max((float(np.abs(c.valores).max()) for c in partes), default=None)


def avaliar(estudo: s.EstudoFea, rodada: s.Rodada, carregar: Carregar) -> s.ResultadoDaRodada:
    """Mede e verifica uma rodada na etapa que decide."""
    nome = rodada.nome or " · ".join(x for x in (rodada.modelo, rodada.estudo) if x) or rodada.chave
    conteudo = abrir(rodada, carregar)
    r = s.ResultadoDaRodada(chave=rodada.chave, nome=nome, analise=rodada.analise, avisos=conteudo.avisos)
    if not conteudo.campos:
        r.conclusao, r.bloqueios = "BLOQUEADO", [
            f"Só veio o estudo de fadiga. Envie também os resultados do estudo “{rodada.estudo}”, que ele usa." if conteudo.fadigas
            else "Nenhum CSV de resultados foi enviado para esta rodada."]
        r.resumo = r.bloqueios[0]
        return r
    m = estudo.material
    etapa = r.etapa_avaliada = etapa_de_avaliacao(rodada, conteudo)
    quais = verificadas(rodada)
    vm, fos, total, plastica = (so_das_pecas(conteudo.campo(g, etapa), quais)
                                for g in ("tensao_vm", "fos", "deformacao_total", "deformacao_plastica"))
    if conteudo.superficie is not None and malha.arestas_soltas_pct(conteudo.superficie) > ARESTAS_SOLTAS_PCT:
        r.avisos.append(SUPERFICIE_COM_RASGOS)

    teto: float | None = None
    if fos is not None:
        r.nos_saturados, teto = _saturacao(fos)
        if vm is not None:
            r.fy_deduzido_MPa, r.fy_deduzido_n = _deduzir_fy(vm, fos, teto)
    fy = m.fy_MPa or r.fy_deduzido_MPa
    # O FOS foi calculado com o fy do estudo: para virar tensão, vale esse, e não o informado.
    fy_do_estudo = r.fy_deduzido_MPa or m.fy_MPa
    fora, r.nos_so_no_fos, deduzido = _cobertura(vm, fos, total or plastica, fy_do_estudo, conteudo.fos_informado)

    r.campos = [_resumir(c, fy) for x in conteudo.campos if x.grandeza not in COMPONENTES_DA_DEFORMACAO and (c := so_das_pecas(x, quais)) is not None]
    r.pecas = historico.pecas(rodada, m, conteudo)
    if rodada.analise == "nao_linear" and (dona_ciclos := historico.peca_dos_ciclos(r.pecas)) is not None:
        r.peca_dos_ciclos = dona_ciclos.nome
        r.ciclos = historico.ciclos(rodada, conteudo, dona_ciclos,
                                    next((p.material for p in rodada.pecas if p.nome == dona_ciclos.nome), m))
    dos_ciclos, r.regime = historico.derivados(rodada, m, conteudo)
    r.campos += [_resumir(c, None) for x in dos_ciclos.values() if (c := so_das_pecas(x, quais)) is not None]
    r.campos += [_resumir(so, None) for f in conteudo.fadigas[:1] for c in f.campos.values() if (so := so_das_pecas(c, quais)) is not None]
    r.fadigas = fadiga.avaliar(estudo, rodada, conteudo, etapa, fy, dos_ciclos.get("regime"))
    r.avisos += [f"Estudo de fadiga “{f.estudo}”: {a}" for f in r.fadigas for a in f.avisos]
    r.solver = conteudo.solver
    nomes = nomes_da_rodada(estudo, rodada.chave)
    faces: list[campos.Face] = []
    base = vm or next((x for x in conteudo.campos if x.etapa == etapa and x.tabela.local == "no"), None)
    if base is not None:
        faces, do_stl = faces_da_rodada(conteudo, base.tabela)
        if conteudo.superficie is not None and not do_stl:
            r.avisos.append(
                "O STL não encaixa nos nós dos CSVs. Salve o STL da mesma montagem, com “Não converter dados de saída STL "
                "para espaço positivo” marcado, e confira a unidade. Por enquanto o 3D mostra só os pontos.")
    if vm is not None:
        maximo = float(vm.valores.max())
        face_do_no = {int(vm.tabela.ids[i]): nomes.get(f.id) or campos.nome_da_face(f) for f in faces for i in f.indices}
        for lido in r.campos:
            if lido.local == "no":
                for p in lido.piores:
                    p.face = face_do_no.get(p.id, "")
        r.faces = campos.descrever_faces(vm.tabela, vm.valores, faces, nomes, fy_dos_pontos(rodada, vm.tabela, fy), limite_sem_carga=0.02 * max(fy or 0.0, maximo / 2))
        r.simetria = campos.simetrias(vm.tabela, vm.valores, piso=max(0.25 * (fy or 0.0), 0.05 * maximo))
        r.decaimento = campos.decaimento(vm.tabela, vm.valores)
        i = int(np.argmax(vm.valores))
        dona = next((f.nome for f in r.faces if f.pico.id == int(vm.tabela.ids[i])), "")
        r.pico = campos.medido(vm.tabela, vm.valores, i, face=dona, origem="campo")
        r.tensao_maxima_MPa, r.tensao_maxima_origem = r.pico.valor, "campo"
    if deduzido is None and vm is None and fos is not None and fy_do_estudo:
        deduzido = campos.medido(fos.tabela, fy_do_estudo / np.maximum(fos.valores, 1e-9), int(np.argmin(fos.valores)), origem="fos")
    if deduzido is not None:
        r.pico, r.tensao_maxima_MPa, r.tensao_maxima_origem = deduzido, deduzido.valor, "fos"
    if base is not None:
        descritas = r.faces or campos.descrever_faces(base.tabela, base.valores, faces, nomes, None)
        r.medidas = campos.medidas(base.tabela.xyz, descritas, "Pontos exportados")
        r.aberturas = solver.aberturas(conteudo, base.tabela.ids.tolist(), faces, descritas)
    if vm is not None and vm.tabela.local == "no":
        r.mohr = solver.mohr(conteudo, vm)
    r.para_fadiga = ligacoes.para_fadiga(rodada, conteudo, m, etapa, r.ciclos, fy, r.fadigas)
    r.para_juntas = ligacoes.para_juntas(conteudo.solver, r.ciclos)

    _achar_zonas(r, rodada, m, fy, vm, total, plastica)
    # A lei se mede nas peças que têm o material do estudo; na não linear, a elástica não segue a curva de propósito.
    nao_linear = rodada.analise == "nao_linear"
    do_material = [p.nome for p in rodada.pecas if p.verificar and not (nao_linear and p.elastica) and p.material.fy_MPa == fy] if rodada.pecas else None
    r.lei = _lei(m, fy, so_das_pecas(vm, do_material), so_das_pecas(total, do_material))
    r.evolucao = _evolucao(rodada, conteudo)
    r.verificacoes = _verificar(estudo, rodada, r, conteudo, fy, fora, teto, (vm, fos, total))
    _inventariar(rodada, r, conteudo, carregar, fy)
    if vm is not None:
        depois = next(i for i, v in enumerate(r.verificacoes) if v.codigo == "cobertura") + 1
        r.verificacoes.insert(depois, verificacoes.pico_localizado(
            r.decaimento, float(vm.valores.max()), estudo.criterios.raio_do_pico_mm, _aresta_do_pico(vm, faces, nomes)))
    if estudo.projeto.usar:
        criterios.aplicar(estudo, rodada, r, conteudo, fy)
    if estudo.linhas:
        linearizacao.aplicar(estudo, r, conteudo)
        if (v := linearizacao.verificar(r, fy, estudo.criterios.fs_requerido, rodada.analise == "nao_linear")) is not None:
            r.verificacoes.append(v)
    _declarar_vinculos(rodada, r)
    r.bloqueios = _bloquear(r, m, vm, fy, historico.maior_pico_que_falta(rodada, r.solver))
    parecer.aplicar(estudo, rodada, r)
    r.pendencias = _pender(r, rodada, estudo, conteudo)
    r.conclusao, r.governa = parecer.concluir(r.verificacoes, r.bloqueios)
    r.resumo = _resumo(r)
    r.roteiro = parecer.roteiro(r)
    return r


def _achar_zonas(r: s.ResultadoDaRodada, rodada: s.Rodada, m: s.Material, fy: float | None, vm: Campo | None, total: Campo | None,
                 plastica: Campo | None) -> None:
    """Zonas que escoam: pela plástica, pela deformação total ou, sem elas, pela tensão."""
    if fy is None:
        return
    alvo, limite = vm, fy
    if plastica is not None:
        alvo, limite = plastica, 1e-5
    elif total is not None:
        alvo, limite = total, verificacoes.deformacao_de_escoamento(m, fy)
    if alvo is None:
        return
    escala = ESCALA_DE_TELA[alvo.grandeza]
    por_ponto: float | Vetor = limite * escala
    if plastica is None and isinstance(fys := fy_dos_pontos(rodada, alvo.tabela, fy), np.ndarray):
        por_ponto = limite * escala * fys / fy
    achadas, r.zonas_n = campos.zonas(alvo.tabela, alvo.valores * escala, por_ponto, 2.4 * campos.espacamento(alvo.tabela.xyz))
    r.zonas = achadas[:40]
    r.zonas_total, r.zonas_limite = len(alvo.valores), limite * escala
    r.zonas_grandeza = alvo.grandeza  # type: ignore[assignment]


def _evolucao(rodada: s.Rodada, conteudo: Conteudo) -> list[s.PontoDaEvolucao]:
    """Pior valor de cada grandeza em cada etapa exportada, nas peças verificadas."""
    saida = []
    quais = verificadas(rodada)
    for etapa in conteudo.etapas():
        dados = dados_da_etapa(rodada, etapa, conteudo)
        do_passo = [c for c in conteudo.campos if c.etapa == etapa]
        valores = {}
        for bruto in do_passo:
            c = so_das_pecas(bruto, quais)
            if c is None or c.grandeza in COMPONENTES_DA_DEFORMACAO:
                continue
            pior = c.valores.min() if c.grandeza == "fos" else c.valores[int(np.argmax(np.abs(c.valores)))]
            valores[c.grandeza] = float(pior) * ESCALA_DE_TELA[c.grandeza]
        tempo = dados.tempo_s if dados.tempo_s is not None else next((c.tempo for c in do_passo if c.tempo is not None), None)
        saida.append(s.PontoDaEvolucao(etapa=etapa, tempo_s=tempo, carga=dados.carga, reacao=dados.reacao, fase=dados.fase, valores=valores))
    return saida


def _verificar(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, conteudo: Conteudo, fy: float | None,
               fora: list[str], teto: float | None, da_vez: tuple[Campo | None, Campo | None, Campo | None]) -> list[s.VerificacaoFea]:
    m, c = estudo.material, estudo.criterios
    nao_linear = rodada.analise == "nao_linear"
    etapa = r.etapa_avaliada
    da_etapa = dados_da_etapa(rodada, etapa, conteudo)
    vm, fos, total = da_vez
    uteis = [p for p in r.pecas if p.verificada]
    falta = historico.maior_pico_que_falta(rodada, conteudo.solver) if nao_linear else None
    sem_pico = falta is not None
    lista: list[s.VerificacaoFea] = []
    if nao_linear:
        lista.append(verificacoes.deformacao_plastica(c.limite_plastico_pct, [p for p in uteis if not p.elastica], r.evolucao))
        for p in uteis:
            if p.elastica and (pico := max((x for x in p.tensao_MPa if x is not None), default=None)) is not None:
                lista.append(verificacoes.escoamento(m, p.fy_MPa, pico, c.fs_requerido, peca=p.nome))
        lista.append(verificacoes.carga_de_verificacao(da_etapa.carga, rodada.carga_de_verificacao, rodada.unidade_da_carga, sem_pico=sem_pico))
        if sem_pico or r.ciclos or any(p.carga_do_escoamento for p in uteis):
            lista.append(verificacoes.inicio_do_escoamento([p for p in uteis if not p.elastica], rodada.carga_nominal, rodada.unidade_da_carga, sem_pico=sem_pico))
        if any(x.alivio is not None for x in r.ciclos):
            dona = next(p for p in r.pecas if p.nome == r.peca_dos_ciclos)
            material = next((p.material for p in rodada.pecas if p.nome == dona.nome), m)
            lista += [verificacoes.faixa_de_tensao(r.ciclos, dona, verificacoes.razao_teorica(material)), verificacoes.deformacao_progressiva(r.ciclos, dona),
                      *([verificacoes.segunda_subida(r.regime)] if r.regime is not None else []),
                      verificacoes.baixo_ciclo(r.ciclos, dona, c.ciclos_exigidos)]
    else:
        fator = rodada.carga_nominal / abs(da_etapa.carga) if rodada.carga_nominal and da_etapa.carga else 1.0
        pior = max((p for p in uteis if p.nome and p.fy_MPa and _na_etapa(p, etapa)),
                   key=lambda p: (_na_etapa(p, etapa) or 0.0) / (p.fy_MPa or 1.0), default=None)
        if pior is not None and r.tensao_maxima_origem != "fos":
            lista.append(verificacoes.escoamento(m, pior.fy_MPa, _na_etapa(pior, etapa), c.fs_requerido, fator_de_carga=fator, peca=pior.nome))
        else:
            lista.append(verificacoes.escoamento(m, fy, r.tensao_maxima_MPa, c.fs_requerido, fator_de_carga=fator,
                                                 do_fos=r.tensao_maxima_origem == "fos"))
    lista.append(verificacoes.fator_de_seguranca(
        float(fos.valores.min()) if fos else None, c.fs_requerido, r.nos_saturados, len(fos.valores) if fos else 0, teto,
        obrigatoria=not nao_linear))
    lista.append(verificacoes.coerencia_do_material(m.fy_MPa, r.fy_deduzido_MPa, r.fy_deduzido_n, c.tolerancia_material_pct,
                                                   obrigatoria=nao_linear))
    lista.append(verificacoes.lei_do_material(r.lei, rodada.analise))
    lista.append(verificacoes.cobertura(fora, conferiu=vm is not None and (fos is not None or total is not None)))
    maximo = max((x for p in uteis if (x := p.deslocamento_mm[p.etapas.index(etapa)]) is not None), default=None)
    if maximo is None or not rodada.pecas:
        maximo = _maximo_do_deslocamento(conteudo, etapa)
    lista.append(verificacoes.deslocamento(maximo, c.limite_deslocamento_mm))
    lista.append(verificacoes.equilibrio(r.evolucao, etapa, c.tolerancia_equilibrio_pct, rodada.unidade_da_carga,
                                         pico=(falta or 0.0) * (rodada.carga_nominal or 0.0)))
    if conteudo.solver.vinculos:
        lista.append(verificacoes.deslocamento_imposto(conteudo.solver.vinculos))
    if len(r.evolucao) > 1:
        lista.append(verificacoes.tensao_sem_carga(r.pecas, r.evolucao, sem_pico=sem_pico))
    if conteudo.solver.qualidade is not None:
        lista.append(verificacoes.qualidade_da_malha(conteudo.solver.qualidade, r.pico))
    return lista


def _inventariar(rodada: s.Rodada, r: s.ResultadoDaRodada, conteudo: Conteudo, carregar: Carregar, fy: float | None) -> None:
    """Lista os arquivos com as unidades, mede a cobertura e confere a ordem de grandeza."""
    r.inventario = inventario.linhas(rodada, carregar)
    r.cobertura = cob = inventario.cobertura(rodada, conteudo, r.etapa_avaliada)
    depois = next((i for i, v in enumerate(r.verificacoes) if v.codigo == "cobertura"), len(r.verificacoes) - 1) + 1
    novas = [inventario.unidades(conteudo, fy, inventario.assumidas(r.inventario))]
    if (sem := inventario.pecas_sem_dado(cob, rodada)) is not None:
        novas.append(sem)
    r.verificacoes[depois:depois] = novas
    v = next((x for x in r.verificacoes if x.codigo == "cobertura"), None)
    parcial = cob.superficie_coberta_pct is not None and cob.superficie_coberta_pct < inventario.COBERTURA_MINIMA_PCT
    if v is not None and parcial:
        antes = v.texto if v.status == "FAIL" else ""
        v.status = "FAIL"
        v.texto = f"{cob.avisos[0]} {antes}".strip()
        v.demanda, v.capacidade, v.unidade = cob.superficie_coberta_pct, inventario.COBERTURA_MINIMA_PCT, "%"


def _declarar_vinculos(rodada: s.Rodada, r: s.ResultadoDaRodada) -> None:
    """Deslocamento imposto declarado como montagem ou operação, com justificativa, deixa de ser erro do modelo."""
    v = next((x for x in r.verificacoes if x.codigo == "vinculo" and x.status == "FAIL"), None)
    if v is None:
        return
    impostos = {x.nome for x in r.solver.vinculos if any(d for d in x.imposto_mm)}
    declarados = {d.nome: d for d in rodada.vinculos_declarados if d.nome in impostos}
    validos = [d for d in declarados.values() if d.intencao != "erro" and d.justificativa.strip()]
    if impostos and len(validos) == len(impostos):
        v.status = "PASS"
        v.texto = "Deslocamento imposto declarado: " + "; ".join(
            f"“{d.nome}” representa {'a montagem' if d.intencao == 'montagem' else 'a operação'} ({d.justificativa.strip()})" for d in validos) + \
            ". A coerência física e os demais requisitos são avaliados com ele."
        if (sem := next((x for x in r.verificacoes if x.codigo == "sem_carga" and x.status == "FAIL"), None)) is not None:
            sem.texto += " Parte disso pode vir do deslocamento imposto declarado."
    elif any(d.intencao == "erro" for d in declarados.values()):
        v.texto = "Declarado como erro: corrija o vínculo no Simulation e envie a rodada nova. Esta rodada continua bloqueada."


def _na_etapa(p: s.PecaLida, etapa: int | None) -> float | None:
    return p.tensao_MPa[p.etapas.index(etapa)]


def _bloquear(r: s.ResultadoDaRodada, m: s.Material, vm: Campo | None, fy: float | None, falta: float | None) -> list[str]:
    """Unidade trocada, e na não linear dado que desmente o próprio modelo de material, impedem qualquer conclusão."""
    falhas = {v.codigo for v in r.verificacoes if v.status == "FAIL"}
    bloqueios = []
    if "unidades" in falhas:
        v = next(x for x in r.verificacoes if x.codigo == "unidades")
        bloqueios.append(f"Os valores não cabem nas unidades lidas: {v.substituicao}. Confira a unidade da exportação no "
                         "Simulation e envie os arquivos de novo.")
    if r.analise != "nao_linear":
        return bloqueios
    if falta is not None:
        etapas = [str(e.etapa) for e in r.evolucao if e.etapa is not None]
        quais = "só a etapa " + etapas[0] if len(etapas) == 1 else "só as etapas " + ", ".join(etapas[:-1]) + f" e {etapas[-1]}" if etapas else "outras etapas"
        bloqueios.append(f"O pico da carga ({pct(100 * falta, 0)} da nominal) não está nos arquivos: vieram {quais}. "
                         "As tensões deste memorial não são as da carga máxima. Exporte os picos e os alívios e envie de novo.")
        if "vinculo" in falhas:
            vinculo = next(v for v in r.verificacoes if v.codigo == "vinculo")
            bloqueios.append(f"O vínculo {vinculo.substituicao}. Se ele era só para travar, ponha zero e rode o estudo de novo.")
    if "lei" in falhas:
        bloqueios.append("A tensão passa do fy sem que o material escoe: a rodada se comportou como elástica. "
                         "Confira o modelo de material (plasticidade de von Mises, fy, Et) e rode de novo.")
    if "material" in falhas:
        bloqueios.append(f"O estudo usou fy = {num(r.fy_deduzido_MPa, 1)} MPa e o informado é {num(m.fy_MPa, 1)} MPa. "
                         "Acerte o material antes de concluir.")
    if {"vinculo", "sem_carga"} <= falhas:
        vinculo = next(v for v in r.verificacoes if v.codigo == "vinculo")
        bloqueios.append(f"O vínculo {vinculo.substituicao}, e a tensão cresce mesmo sem carga. O resultado mistura a carga com esse "
                         "empurrão. Se ele representa a montagem ou a operação, declare e justifique em “Vínculos com deslocamento imposto”; "
                         "se for erro, ponha zero no vínculo e rode o estudo de novo.")
    if fy and vm is not None and (r.lei is None or r.lei.comportamento == "indefinido"):
        maximo = float(vm.valores.max())
        exigida = verificacoes.plastica_na_bilinear(m, fy, maximo)
        if exigida is not None and exigida > 0.5:
            bloqueios.append(f"Para chegar a {num(maximo, 0)} MPa, a lei bilinear pediria {pct(100 * exigida, 0)} de "
                             "deformação plástica. O campo não é compatível com o material informado.")
    return bloqueios


def _pender(r: s.ResultadoDaRodada, rodada: s.Rodada, estudo: s.EstudoFea, conteudo: Conteudo) -> list[s.PendenciaFea]:
    """O que falta para fechar a análise, e como conseguir no Simulation."""
    tem = {c.grandeza for c in conteudo.campos}
    nao_linear = rodada.analise == "nao_linear"
    da_etapa = dados_da_etapa(rodada, r.etapa_avaliada, conteudo)
    lista: list[s.PendenciaFea] = []

    def falta(codigo: str, texto: str, como: str = "") -> None:
        alvo, campo = parecer.destino(codigo, pendencia=True)
        lista.append(s.PendenciaFea(codigo=codigo, texto=texto, como=como, destino=alvo, campo=campo))

    salvar = "Botão direito na plotagem › Sonda › Em entidades selecionadas › Atualizar › Salvar."
    if "tensao_vm" not in tem:
        falta("tensao", "Falta a tensão de von Mises.", "Plotagem de tensão nodal, VON. " + salvar)
    if any(v.codigo == "cobertura" and v.status == "FAIL" for v in r.verificacoes):
        falta("cobertura", "O pico está fora das faces exportadas.", "Exporte a tensão da peça inteira, e não só de algumas faces.")
    if any(v.codigo == "plastica" and v.status == "NOT_EVALUATED" for v in r.verificacoes):
        falta("plastica", "Falta a deformação plástica.", "Plotagem de deformação, tipo Plástica, ESTRN, no pico e no alívio. " + salvar)
    if not nao_linear and "fos" not in tem:
        falta("fos", "Falta o fator de segurança, que confere o material e a cobertura.", "Plotagem de fator de segurança. " + salvar)
    if not tem & {"ures", "ux", "uy", "uz"}:
        falta("deslocamento", "Falta o deslocamento (deformada, abertura e flecha).", "Plotagem de deslocamento, UX, UY e UZ. " + salvar)
    if SUPERFICIE_COM_RASGOS in r.avisos:
        falta("superficie", "A superfície do 3D veio com rasgos.", "Baixe a macro nova nesta tela, rode no estudo e envie o pacote de novo.")
    if instantes := historico.picos_que_faltam(rodada, r.solver):
        falta("instantes", "A curva de tempo da carga vira em " + "; ".join(num(t, 2) for t in instantes) + " s, e essas etapas não foram exportadas.",
              "Na macro, responda P para exportar todos os picos e alívios.")
    if any(v.codigo == "vinculo" and v.status == "FAIL" for v in r.verificacoes):
        falta("vinculo", "Confirme o deslocamento imposto no vínculo. Se ele era só para travar, ponha zero e rode o estudo de novo.")
    if estudo.material.fy_MPa is None:
        falta("fy", "Informe o fy do material" + (f"; o estudo usou {num(r.fy_deduzido_MPa, 0)} MPa." if r.fy_deduzido_MPa else "."))
    if nao_linear and rodada.carga_de_verificacao is None:
        falta("carga_verificacao", "Informe a carga de verificação.")
    if da_etapa.carga is None:
        falta("carga_etapa", "Informe a carga aplicada na etapa exportada.")
    if da_etapa.reacao is None:
        falta("reacao", "Falta a reação para conferir o equilíbrio.",
              "Resultados › Listar força resultante › Força de reação, no apoio e na etapa exportada.")
    if r.mohr is None and "tensao_vm" in tem:
        falta("principais", "Sem P1, P2 e P3, não dá para separar tração de compressão no ponto crítico.",
              "A macro exporta todas; à mão, uma plotagem de tensão para cada, com a Sonda nas mesmas faces.")
    if not r.solver.conectores and not r.solver.contatos:
        falta("conectores", "Se o modelo tem pinos, parafusos ou contato, faltam os esforços deles.",
              "A macro exporta, ou preencha o modelo de planilha de forças com Resultados › Listar força resultante.")
    if rodada.stl is None:
        falta("stl", "Sem o STL, o 3D mostra só os pontos.",
              "Salvar como STL, com “Não converter dados de saída STL para espaço positivo” marcado.")
    if not rodada.vinculos.strip() or not rodada.malha.strip():
        falta("modelo", "Descreva os vínculos, o contato e a malha, para o memorial.")
    return lista


def _resumo(r: s.ResultadoDaRodada) -> str:
    if r.bloqueios:
        return r.bloqueios[0]
    obrigatorias = [v for v in r.verificacoes if v.obrigatoria]
    falhas = [v.titulo for v in obrigatorias if v.status == "FAIL"]
    ausentes = [v.titulo for v in obrigatorias if v.status == "NOT_EVALUATED"]
    if falhas:
        dona = next(v for v in obrigatorias if v.codigo == r.governa)
        uso_ = f", com {pct(100 * dona.utilizacao, 1)} do limite" if dona.utilizacao is not None else ""
        cabeca = f"Não atende: {dona.titulo}{uso_}." if len(falhas) == 1 else "Não atende: " + "; ".join(falhas) + f". Governa: {dona.titulo}{uso_}."
        return (cabeca
                + (" Ainda falta avaliar: " + "; ".join(ausentes) + "." if ausentes else ""))
    governa = max((v for v in obrigatorias if v.utilizacao is not None), key=lambda v: v.utilizacao or 0, default=None)
    cauda = f" Governa: {governa.titulo}, com {pct(100 * (governa.utilizacao or 0), 1)} do limite." if governa else ""
    if not obrigatorias:
        return "Nenhum requisito obrigatório definido: defina o escopo do estudo."
    if ausentes:
        return "Falta avaliar: " + "; ".join(ausentes) + "." + cauda
    return "Todas as verificações obrigatórias atendem." + cauda


# --------------------------------------------------------------------------- estudo inteiro


def _comparar(estudo: s.EstudoFea, rodadas: list[s.ResultadoDaRodada],
              principal: s.ResultadoDaRodada) -> list[s.LinhaDeComparacao]:
    entrada = {x.chave: x for x in estudo.rodadas}
    ref = entrada[principal.chave]
    carga_ref = dados_da_etapa(ref, principal.etapa_avaliada).carga

    def medida(r: s.ResultadoDaRodada, grandeza: str) -> s.Estatistica | None:
        return next((c.estatistica for c in r.campos if c.grandeza == grandeza and c.etapa == r.etapa_avaliada), None)

    saida = []
    for r in rodadas:
        e = entrada[r.chave]
        carga = dados_da_etapa(e, r.etapa_avaliada).carga
        vm, deformacao, fos = medida(r, "tensao_vm"), medida(r, "deformacao_total"), medida(r, "fos")
        motivo = ""
        if r.chave == principal.chave:
            motivo = "rodada principal"
        elif e.modelo.strip().lower() != ref.modelo.strip().lower():
            motivo = "outro modelo"
        elif e.analise != ref.analise:
            motivo = "outro tipo de análise"
        elif (carga is None) != (carga_ref is None):
            motivo = "carga não informada"
        elif carga is not None and carga_ref is not None and (
                e.unidade_da_carga != ref.unidade_da_carga or abs(carga - carga_ref) > 0.01 * abs(carga_ref)):
            motivo = "outra carga"
        diferenca = None
        if r.tensao_maxima_MPa and principal.tensao_maxima_MPa and r.chave != principal.chave:
            diferenca = 100 * (r.tensao_maxima_MPa / principal.tensao_maxima_MPa - 1)
        saida.append(s.LinhaDeComparacao(
            chave=r.chave, nome=r.nome, etapa=r.etapa_avaliada, carga=carga, unidade_da_carga=e.unidade_da_carga,
            n=vm.n if vm else 0, media=vm.media if vm else None, p95=vm.p95 if vm else None, tensao_maxima_MPa=r.tensao_maxima_MPa,
            deformacao_maxima=deformacao.maximo if deformacao else None, fos_minimo=fos.minimo if fos else None,
            tamanho_do_elemento_mm=e.tamanho_do_elemento_mm, diferenca_pct=diferenca, comparavel=not motivo, motivo=motivo,
        ))
    return saida


def _malhas(estudo: s.EstudoFea, comparacao: list[s.LinhaDeComparacao], principal: s.ResultadoDaRodada,
            carregar: Carregar) -> list[tuple[s.LinhaDeComparacao, Campo | None]]:
    """A tensão de cada rodada comparável (e da principal) na etapa avaliada, só nas peças verificadas."""
    linhas = [x for x in comparacao if x.comparavel or x.chave == principal.chave]
    if not linhas:
        rodada = next(x for x in estudo.rodadas if x.chave == principal.chave)
        linhas = [s.LinhaDeComparacao(chave=principal.chave, nome=principal.nome, etapa=principal.etapa_avaliada, carga=None,
                                      unidade_da_carga=rodada.unidade_da_carga, n=0, media=None, p95=None,
                                      tensao_maxima_MPa=principal.tensao_maxima_MPa, deformacao_maxima=None, fos_minimo=None,
                                      tamanho_do_elemento_mm=rodada.tamanho_do_elemento_mm)]
    saida = []
    for linha in linhas:
        rodada = next(x for x in estudo.rodadas if x.chave == linha.chave)
        conteudo = abrir(rodada, carregar)
        saida.append((linha, so_das_pecas(conteudo.campo("tensao_vm", linha.etapa), verificadas(rodada))))
    return saida


def analisar(estudo: s.EstudoFea, carregar: Carregar) -> s.ResultadoFea:
    from app.calculo.fea import interpretacao

    if not estudo.rodadas:
        raise ValueError("Envie ao menos um arquivo de resultados do SolidWorks.")
    if len({r.chave for r in estudo.rodadas}) != len(estudo.rodadas):
        raise ValueError("Duas rodadas estão com a mesma chave. Envie os arquivos de novo.")
    rodadas = [avaliar(estudo, r, carregar) for r in estudo.rodadas]
    principal = next((r for r in rodadas if r.chave == estudo.principal), rodadas[0])
    comparacao = _comparar(estudo, rodadas, principal) if len(rodadas) > 1 else []
    tolerancia = estudo.criterios.tolerancia_entre_malhas_pct
    novas = [verificacoes.entre_malhas(comparacao, tolerancia)] if comparacao else []
    conv = None
    if comparacao or estudo.escopo.convergencia:
        conv = convergencia.avaliar(estudo, _malhas(estudo, comparacao, principal, carregar), principal)
        novas.append(convergencia.verificar(conv, tolerancia))
    if novas:
        parecer.acrescentar(estudo, principal, novas)
        principal.resumo = _resumo(principal)
        principal.roteiro = parecer.roteiro(principal)
    entrada = json.dumps(estudo.model_dump(mode="json"), sort_keys=True, ensure_ascii=False)
    resultado = s.ResultadoFea(
        conclusao=principal.conclusao, resumo=principal.resumo, principal=principal.chave, rodadas=rodadas,
        comparacao=comparacao, referencias=REFERENCIAS + (REFERENCIAS_DA_FADIGA if any(r.fadigas for r in rodadas) else []), motor={"metodo": METODO, "versao": VERSAO_DO_MOTOR},
        hash_entrada=hashlib.sha256(entrada.encode()).hexdigest(), revisao_das_regras=parecer.REVISAO_DAS_REGRAS, convergencia=conv,
        mudancas_do_modelo=modelos.diferencas(estudo),
        utilizacao=None if principal.bloqueios else parecer.aproveitamento(principal.verificacoes),
    )
    resultado.interpretacao = interpretacao.escrever(estudo, resultado, principal)
    resultado.hipoteses = interpretacao.hipoteses(estudo, principal)
    return resultado
