/** Gráficos da tela, em Plotly: passar o mouse lê o valor. O Word desenha os mesmos números no servidor. */
import * as Plotly from "plotly.js-basic-dist-min"
import type { Data, Layout, Shape } from "plotly.js"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import type { CampoAberto } from "@/components/cena-3d/campo"
import { useEstacao } from "@/stores/workspace"

import { ciclos, numero, type FadigaDoSolid, type Grandeza, type Resultado, type ResultadoDaRodada } from "./modelo"

/** Três cores fixas, conferidas para daltonismo nos dois temas; a ordem segue a série, nunca o valor. */
const CORES = { light: ["#257de0", "#f47230", "#00b894"], dark: ["#338ced", "#e76624", "#00a888"] }

type Serie = { nome: string; x: (number | string)[]; y: number[]; modo: "lines" | "markers" | "lines+markers" | "bar"; cor: number | "muted"; tracejada?: boolean; texto?: string[] }
type Reta = { valor: number; nome: string; eixo: "x" | "y" }

const SEM_RETAS: Reta[] = []

/** Eixo logarítmico: marcas nas décadas, em 1, 2 e 5 ou mais juntas, conforme a faixa. */
function eixoLog(valores: number[]) {
  const de = Math.log10(Math.min(...valores)), ate = Math.log10(Math.max(...valores)), folga = Math.max(0.04 * (ate - de), 0.02)
  const passos = ate - de > 2.2 ? [1] : ate - de > 0.9 ? [1, 2, 5] : ate - de > 0.4 ? [1, 1.5, 2, 3, 4, 5, 7] : [1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9]
  const lista: number[] = []
  for (let n = Math.floor(de - folga); n <= Math.ceil(ate + folga); n++) for (const p of passos) {
    const v = p * 10 ** n
    if (Math.log10(v) >= de - folga && Math.log10(v) <= ate + folga) lista.push(v)
  }
  return { type: "log" as const, range: [de - folga, ate + folga], tickmode: "array" as const, tickvals: lista, ticktext: lista.map(ciclos) }
}

export default function Grafico({ titulo, x, y, series, retas = SEM_RETAS, altura = 260, proporcional = false, logaritmico = false }: {
  titulo: string; x: string; y: string; series: Serie[]; retas?: Reta[]; altura?: number; proporcional?: boolean; logaritmico?: boolean
}) {
  const area = useRef<HTMLDivElement>(null)
  const tema = useEstacao((s) => s.tema)
  const { i18n, t } = useTranslation()
  const [falhou, falhar] = useState(false)
  useEffect(() => {
    const div = area.current
    if (!div) return
    const raiz = getComputedStyle(div)
    const token = (nome: string) => raiz.getPropertyValue(`--${nome}`).trim()
    const cores = CORES[document.documentElement.dataset.theme === "light" ? "light" : "dark"]
    const dados: Data[] = series.map((s) => {
      const cor = s.cor === "muted" ? token("muted") : cores[s.cor % 3]!
      const comum = { name: s.nome, x: s.x, y: s.y, text: s.texto, hovertemplate: `${s.texto ? "%{text}<br>" : ""}${logaritmico ? "%{x:,.0f}" : "%{x}"} · %{y:,.4~g}<extra>${series.length > 1 ? s.nome : ""}</extra>` }
      return (s.modo === "bar" ? { ...comum, type: "bar", marker: { color: cor } }
        : { ...comum, type: "scatter", mode: s.modo, line: { width: 2, color: cor, dash: s.tracejada ? "dash" : "solid" }, marker: { size: s.modo === "markers" ? 5 : 8, color: cor } }) as Data
    })
    const linha = { width: 1.5, color: token("err") }
    const dasRetas = (eixo: "x" | "y") => retas.filter((r) => r.eixo === eixo).map((r) => r.valor)
    const eixoX = logaritmico ? eixoLog([...series.flatMap((s) => s.x as number[]), ...dasRetas("x")]) : {}
    const eixoY = logaritmico ? eixoLog([...series.flatMap((s) => s.y), ...dasRetas("y")]) : { rangemode: "tozero" as const }
    // No eixo logarítmico a reta usa o valor, e o rótulo dela, o logaritmo.
    const doRotulo = (v: number) => logaritmico ? Math.log10(v) : v
    const layout: Partial<Layout> = {
      autosize: true, height: altura, paper_bgcolor: "transparent", plot_bgcolor: "transparent", bargap: 0.12,
      font: { color: token("text"), family: "Inter, Segoe UI, sans-serif", size: 11 },
      xaxis: { title: { text: x }, gridcolor: token("grid"), zerolinecolor: token("line"), automargin: true, ...eixoX },
      yaxis: { title: { text: y }, gridcolor: token("grid"), zerolinecolor: token("line"), automargin: true, ...eixoY, ...(proporcional ? { scaleanchor: "x" as const } : {}) },
      margin: { l: 52, r: 16, t: 8, b: 40 }, showlegend: series.length > 1, legend: { orientation: "h", y: 1.02, yanchor: "bottom", x: 0 },
      separators: i18n.resolvedLanguage === "en" ? ".," : ",.",
      shapes: retas.map((r): Partial<Shape> => r.eixo === "y"
        ? { type: "line", xref: "paper", x0: 0, x1: 1, y0: r.valor, y1: r.valor, line: linha }
        : { type: "line", yref: "paper", y0: 0, y1: 1, x0: r.valor, x1: r.valor, line: linha }),
      annotations: retas.map((r) => ({
        text: r.nome, showarrow: false, font: { size: 11, color: token("text") }, bgcolor: token("panel"),
        ...(r.eixo === "y" ? { xref: "paper" as const, x: 1, xanchor: "right" as const, y: doRotulo(r.valor), yanchor: "bottom" as const }
          : { yref: "paper" as const, y: 1, yanchor: "top" as const, x: doRotulo(r.valor), xanchor: "left" as const }),
      })),
    }
    let atual = true
    void Plotly.react(div, dados, layout, { responsive: true, displaylogo: false, displayModeBar: false }).then(
      () => { if (atual) falhar(false) }, () => { if (atual) falhar(true) })
    const tamanho = new ResizeObserver(() => { if (div.clientWidth > 0 && div.querySelector("svg")) void Plotly.Plots.resize(div) })
    tamanho.observe(div)
    return () => { atual = false; tamanho.disconnect(); Plotly.purge(div) }
  }, [x, y, series, retas, altura, proporcional, logaritmico, tema, i18n.resolvedLanguage])
  return <figure aria-label={titulo} className="min-w-0 rounded border border-line bg-panel p-2">
    <figcaption className="mb-1 font-medium">{titulo}</figcaption>
    <div ref={area} className="w-full" style={{ minHeight: altura }} />
    {falhou && <p role="alert" className="text-err">{t("fea.chartError")}</p>}
  </figure>
}

/** A curva S-N do estudo de fadiga, com o ponto crítico e a vida exigida. */
export function CurvaSN({ f }: { f: FadigaDoSolid }) {
  const { t } = useTranslation()
  const series = useMemo<Serie[]>(() => {
    const curvas = (f.curvas ?? []).filter((c) => (c.ciclos?.length ?? 0) > 1).slice(0, 2)
    const c = f.conferencia
    return [
      ...curvas.map((k, i): Serie => ({
        nome: [k.material, k.R != null && `R = ${numero(k.R, 1)}`].filter(Boolean).join(", "), modo: "lines+markers", cor: i ? 2 : 0, x: k.ciclos!, y: k.tensao_MPa!,
      })),
      ...(c && curvas.length ? [{ nome: t("fea.fat.criticalPoint"), modo: "lines+markers", cor: 1, x: [c.vida_pela_curva], y: [c.sigma_eq_MPa] } satisfies Serie] : []),
    ]
  }, [f, t])
  const retas = useMemo<Reta[]>(() => f.vida_exigida ? [{ valor: f.vida_exigida, nome: t("fea.fat.required"), eixo: "x" }] : [], [f.vida_exigida, t])
  return series.length ? <Grafico titulo={t("fea.fat.curve")} x={t("fea.fat.cycles")} y={t("fea.fat.alternating")} series={series} retas={retas} logaritmico altura={300} /> : null
}

/** Histograma, acumulada, perfil ao longo de um eixo e queda da tensão em volta do pico. */
export function Distribuicao({ r, campo, fy }: { r: ResultadoDaRodada; campo: CampoAberto | undefined; fy: number | null }) {
  const { t } = useTranslation()
  const [eixo, escolherEixo] = useState<number | null>(null)
  const vm = r.campos?.find((c) => c.grandeza === "tensao_vm" && c.etapa === r.etapa_avaliada)
  const doCampo = campo?.bruto.grandeza === "tensao_vm" ? campo : undefined
  const retaFy = useMemo<Reta[]>(() => fy ? [{ valor: fy, nome: "fy", eixo: "y" }] : [], [fy])
  const maior = doCampo ? [0, 1, 2].reduce((a, b) => doCampo.bruto.caixa_max[b]! - doCampo.bruto.caixa_min[b]! > doCampo.bruto.caixa_max[a]! - doCampo.bruto.caixa_min[a]! ? b : a, 0) : 0
  const k = eixo ?? maior

  const faixas = useMemo<Serie[]>(() => [{
    nome: t("fea.nodes"), modo: "bar", cor: 0, x: (vm?.histograma ?? []).map((f) => `${numero(f.de, 0)}–${numero(f.ate, 0)}`), y: (vm?.histograma ?? []).map((f) => f.n),
  }], [vm, t])
  const acumulada = useMemo<Serie[]>(() => {
    if (!doCampo) return []
    const v = Float32Array.from(doCampo.pontosValor).sort()
    const passos = Array.from({ length: Math.min(300, v.length) }, (_, i, a = Math.min(300, v.length)) => Math.round(i * (v.length - 1) / Math.max(a - 1, 1)))
    return [{ nome: t("fea.cumulative"), modo: "lines", cor: 0, x: passos.map((i) => v[i]!), y: passos.map((i) => 100 * (i + 1) / v.length) }]
  }, [doCampo, t])
  const perfil = useMemo<Serie[]>(() => {
    if (!doCampo) return []
    const contagem = new Map<number, number>()
    doCampo.pontosFace.forEach((f) => contagem.set(f, (contagem.get(f) ?? 0) + 1))
    const nomes = new Map((r.faces ?? []).map((f) => [f.id, f] as const))
    const piores = doCampo.bruto.faces_dos_pontos!.map((f, i) => ({ i, nome: nomes.get(f.id)?.nome ?? f.nome, maximo: nomes.get(f.id)?.estatistica.maximo ?? 0, n: contagem.get(i) ?? 0 }))
      .filter((f) => f.n >= 10).sort((a, b) => b.maximo - a.maximo).slice(0, 3)
    return piores.map((f, cor) => {
      const s: Serie = { nome: f.nome, modo: "markers", cor, x: [], y: [], texto: [] }
      doCampo.pontosFace.forEach((dona, j) => {
        if (dona !== f.i) return
        s.x.push(doCampo.pontos[3 * j + k]!)
        s.y.push(doCampo.pontosValor[j]!)
        s.texto!.push(t("fea.node", { id: doCampo.pontosId[j] }))
      })
      return s
    })
  }, [doCampo, k, r.faces, t])
  const queda = useMemo<Serie[]>(() => [
    { nome: t("fea.meanInRadius"), modo: "lines+markers", cor: 0, x: (r.decaimento ?? []).map((d) => d.raio_mm), y: (r.decaimento ?? []).map((d) => d.media) },
    { nome: t("fea.minInRadius"), modo: "lines+markers", cor: "muted", x: (r.decaimento ?? []).map((d) => d.raio_mm), y: (r.decaimento ?? []).map((d) => d.minimo) },
  ], [r.decaimento, t])
  const retaX = useMemo<Reta[]>(() => fy ? [{ valor: fy, nome: "fy", eixo: "x" }] : [], [fy])

  if (!vm) return <p className="text-muted">{t("fea.needsStress")}</p>
  return <div className="grid gap-3 @3xl:grid-cols-2">
    <Grafico titulo={t("fea.chart.histogram")} x="σvM (MPa)" y={t("fea.nodes")} series={faixas} />
    {doCampo ? <Grafico titulo={t("fea.chart.cumulative")} x="σvM (MPa)" y={t("fea.nodesBelow")} series={acumulada} retas={retaX} />
      : <p className="self-center text-center text-muted">{t("fea.chooseStress")}</p>}
    {perfil.length > 0 && <div className="relative">
      <Grafico titulo={t("fea.chart.profile", { eixo: "XYZ"[k] })} x={`${"XYZ"[k]} (mm)`} y="σvM (MPa)" series={perfil} retas={retaFy} altura={300} />
      <label className="absolute top-2 right-2 flex items-center gap-1 text-muted">{t("fea.along")}
        <select className="rounded border border-line bg-bg px-1 py-0.5 text-text" value={k} onChange={(e) => escolherEixo(Number(e.currentTarget.value))}>
          {["X", "Y", "Z"].map((n, i) => <option key={n} value={i}>{n}</option>)}
        </select>
      </label>
    </div>}
    {(r.decaimento?.length ?? 0) > 1 && <Grafico titulo={t("fea.chart.decay")} x={t("fea.radius")} y="σvM (MPa)" series={queda} retas={retaFy} altura={300} />}
  </div>
}

export function Lei({ r, fy }: { r: ResultadoDaRodada; fy: number | null }) {
  const { t } = useTranslation()
  const lei = r.lei
  const series = useMemo<Serie[]>(() => {
    if (!lei?.tensao?.length) return []
    const fim = 1.05 * Math.max(...lei.deformacao!)
    const ate = (c: { x: number[]; y: number[] }) => {
      const x = c.x.filter((v) => v < fim), y = c.y.slice(0, x.length)
      const i = x.length
      if (i < c.x.length && i > 0) { // corta a reta na borda do gráfico
        const q = (fim - c.x[i - 1]!) / (c.x[i]! - c.x[i - 1]!)
        x.push(fim); y.push(c.y[i - 1]! + q * (c.y[i]! - c.y[i - 1]!))
      }
      return { x, y }
    }
    return [
      { nome: t("fea.lawPoints"), modo: "markers", cor: 0, x: lei.deformacao!, y: lei.tensao },
      ...(lei.curva_elastica ? [{ nome: t("fea.lawElastic"), modo: "lines", cor: "muted", tracejada: true, ...ate(lei.curva_elastica) } as Serie] : []),
      ...(lei.curva_bilinear ? [{ nome: t("fea.lawBilinear"), modo: "lines", cor: 1, ...ate(lei.curva_bilinear) } as Serie] : []),
    ]
  }, [lei, t])
  const retas = useMemo<Reta[]>(() => fy ? [{ valor: fy, nome: "fy", eixo: "y" }] : [], [fy])
  if (!series.length) return <p className="text-muted">{t("fea.lawNeeds")}</p>
  const v = r.verificacoes?.find((x) => x.codigo === "lei")
  return <div className="grid gap-3 @3xl:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)]">
    <Grafico titulo={t("fea.chart.law")} x="ESTRN (%)" y="σvM (MPa)" series={series} retas={retas} altura={330} />
    <div className="space-y-2">
      <p className="font-medium">{t(`fea.behavior.${lei!.comportamento}`)}</p>
      {v && <p>{v.texto}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 tabular-nums">
        {([["fea.lawTheory", lei!.razao_teorica_MPa], ["fea.lawBelow", lei!.razao_elastica_MPa], ["fea.lawAbove", lei!.razao_acima_fy_MPa]] as const)
          .map(([nome, valor]) => <div key={nome} className="contents"><dt className="text-muted">{t(nome)}</dt><dd>{valor ? `${numero(valor, 0)} MPa` : "—"}</dd></div>)}
      </dl>
      <p className="text-muted">{lei!.fonte}</p>
    </div>
  </div>
}

/** Eixo das etapas: o tempo, quando há ciclos; a carga, quando todas têm; senão, o número da etapa. */
function useEixo(r: ResultadoDaRodada, unidade: string) {
  const { t } = useTranslation()
  return useMemo(() => {
    const tempo = new Map((r.evolucao ?? []).map((e) => [e.etapa ?? null, e.tempo_s] as const))
    if ((r.ciclos?.length ?? 0) > 1 && [...tempo.values()].every((x) => x != null)) {
      return { nome: t("fea.time"), de: (etapa: number | null | undefined) => tempo.get(etapa ?? null) ?? 0 }
    }
    const carga = new Map((r.evolucao ?? []).map((e) => [e.etapa ?? null, e.carga] as const))
    const usa = [...carga.values()].every((c) => c != null)
    return { nome: usa ? `${t("fea.load")} (${unidade})` : t("fea.step"), de: (etapa: number | null | undefined) => (usa ? carga.get(etapa ?? null) : etapa) ?? 0 }
  }, [r.evolucao, r.ciclos, unidade, t])
}

/** As três peças que mais interessam: primeiro as verificadas, da maior tensão sobre o fy para a menor. */
function tresPecas(r: ResultadoDaRodada) {
  const nota = (p: NonNullable<typeof r.pecas>[number]) => Math.max(0, ...p.tensao_MPa.map((x) => x ?? 0)) / (p.fy_MPa || 1)
  return [...(r.pecas ?? [])].sort((a, b) => Number(b.verificada) - Number(a.verificada) || nota(b) - nota(a)).slice(0, 3)
}

/** Cada peça ao longo das etapas, a carga no tempo e a resposta da peça que mais se deforma. */
export function PecasNoTempo({ r, unidade }: { r: ResultadoDaRodada; unidade: string }) {
  const { t } = useTranslation()
  const eixo = useEixo(r, unidade)
  const graficos = useMemo(() => {
    const carga = new Map((r.evolucao ?? []).map((e) => [e.etapa ?? null, e.carga] as const))
    const pecas = tresPecas(r)
    const porPeca = (y: (p: (typeof pecas)[number], i: number) => number | null | undefined, x?: typeof y) => pecas.flatMap((p, cor): Serie[] => {
      const pontos = p.etapas.flatMap((e, i) => {
        const a = x ? x(p, i) : eixo.de(e), b = y(p, i)
        return a == null || b == null ? [] : [[a, b] as const]
      })
      return pontos.length > 1 ? [{ nome: p.nome || t("fea.wholeModel"), modo: "lines+markers", cor, x: pontos.map((q) => q[0]), y: pontos.map((q) => q[1]) }] : []
    })
    const tempo = (r.evolucao ?? []).filter((e) => e.tempo_s != null && e.carga != null)
    const daCarga = `${t("fea.load")} (${unidade})`
    return [
      { titulo: t("fea.chart.loadInTime"), x: t("fea.time"), y: daCarga, series: tempo.length > 1
        ? [{ nome: t("fea.load"), modo: "lines+markers", cor: 0, x: tempo.map((e) => e.tempo_s!), y: tempo.map((e) => e.carga!) } satisfies Serie] : [] },
      { titulo: t("fea.chart.partStress"), x: eixo.nome, y: "σvM / fy (%)", retas: true, series: porPeca((p, i) => p.fy_MPa && p.tensao_MPa[i] != null ? 100 * p.tensao_MPa[i]! / p.fy_MPa : null) },
      { titulo: t("fea.chart.partStrain"), x: eixo.nome, y: "%", series: porPeca((p, i) => p.deformacao_pct[i]) },
      // Carga em pé e deslocamento deitado: a subida, o alívio e o que sobra aparecem como laços.
      { titulo: t("fea.chart.loadDisplacement"), x: t("fea.displacementAxis"), y: daCarga, series: porPeca((p, i) => carga.get(p.etapas[i] ?? null), (p, i) => p.deslocamento_mm[i]) },
    ].filter((g) => g.series.length)
  }, [r, eixo, unidade, t])
  const fy = useMemo<Reta[]>(() => [{ valor: 100, nome: "fy", eixo: "y" }], [])
  return <div className="grid gap-3 @3xl:grid-cols-2">
    {graficos.map((g) => <Grafico key={g.titulo} titulo={g.titulo} x={g.x} y={g.y} series={g.series} retas={g.retas ? fy : SEM_RETAS} altura={300} />)}
  </div>
}

const POR_ETAPA: Grandeza[] = ["tensao_vm", "deformacao_plastica", "deformacao_total", "ures"]

/** O pior valor de cada campo, a abertura entre faces e a reação, em cada etapa exportada. */
export function Evolucao({ r, unidade, fy }: { r: ResultadoDaRodada; unidade: string; fy: number | null }) {
  const { t } = useTranslation()
  const eixo = useEixo(r, unidade)
  const campos = useMemo(() => POR_ETAPA.flatMap((g) => {
    const pontos = (r.evolucao ?? []).filter((e) => e.valores[g] != null)
    if (pontos.length < 2) return []
    const series: Serie[] = [{ nome: t("fea.peak"), modo: "lines+markers", cor: 0, x: pontos.map((e) => eixo.de(e.etapa)), y: pontos.map((e) => e.valores[g]!) }]
    return [{ g, series }]
  }), [r.evolucao, eixo, t])
  const abertura = useMemo<Serie[]>(() => (r.aberturas ?? []).filter((a) => a.etapas.length > 1).slice(0, 3)
    .map((a, cor) => ({ nome: a.nome, modo: "lines+markers", cor, x: a.etapas.map(eixo.de), y: a.variacao_mm })), [r.aberturas, eixo])
  const reacao = useMemo<Serie[]>(() => {
    const pontos = (r.evolucao ?? []).filter((e) => e.reacao != null && e.carga != null)
    if (pontos.length < 2) return []
    const fim = Math.max(...pontos.map((e) => Math.abs(e.carga!)))
    return [{ nome: t("fea.reaction"), modo: "lines+markers", cor: 0, x: pontos.map((e) => e.carga!), y: pontos.map((e) => e.reacao!) },
      { nome: t("fea.balance"), modo: "lines", cor: "muted", tracejada: true, x: [0, fim], y: [0, fim] }]
  }, [r.evolucao, t])
  const retas = useMemo<Reta[]>(() => fy ? [{ valor: fy, nome: "fy", eixo: "y" }] : [], [fy])
  if (!campos.length && !abertura.length && !reacao.length) return <p className="text-muted">{t("fea.evolutionNeeds")}</p>
  return <div className="grid gap-3 @3xl:grid-cols-2">
    {campos.map(({ g, series }) => <Grafico key={g} titulo={t("fea.chart.byStep", { campo: t(`fea.q.${g}`) })} x={eixo.nome}
      y={g === "tensao_vm" ? "σvM (MPa)" : g === "ures" ? "mm" : "%"} series={series} retas={g === "tensao_vm" ? retas : SEM_RETAS} />)}
    {abertura.length > 0 && <Grafico titulo={t("fea.chart.opening")} x={eixo.nome} y="mm" series={abertura} />}
    {reacao.length > 0 && <Grafico titulo={t("fea.chart.reaction")} x={`${t("fea.load")} (${unidade})`} y={`${t("fea.reaction")} (${unidade})`} series={reacao} />}
  </div>
}

/** Pico contra tamanho do elemento, entre rodadas comparáveis; com três malhas, máximo e média de cada região e o valor extrapolado. */
export function Convergencia({ resultado }: { resultado: Resultado }) {
  const { t } = useTranslation()
  const regioes = useMemo(() => {
    const todos = resultado.convergencia?.resultados ?? []
    return [...new Set(todos.map((x) => x.regiao))].map((nome) => {
      const maximo = todos.find((x) => x.regiao === nome && x.grandeza === "maximo")
      const media = todos.find((x) => x.regiao === nome && x.grandeza === "media")
      const series: Serie[] = []
      if (maximo && maximo.valores.length >= 2) series.push({ nome: t("fea.mesh.max"), modo: "lines+markers", cor: 0, x: maximo.h_mm, y: maximo.valores })
      if (media && media.valores.length >= 2) series.push({ nome: t("fea.mesh.mean"), modo: "lines+markers", cor: 1, x: media.h_mm, y: media.valores })
      if (maximo?.extrapolado != null) series.push({ nome: t("fea.mesh.extrapolated"), modo: "lines", cor: "muted", tracejada: true, x: [0, maximo.h_mm[0]!], y: [maximo.extrapolado, maximo.valores[0]!] })
      return { nome, series }
    }).filter((x) => x.series.length)
  }, [resultado.convergencia, t])
  const series = useMemo<Serie[]>(() => {
    const linhas = (resultado.comparacao ?? []).filter((l) => (l.comparavel || l.chave === resultado.principal) && l.tamanho_do_elemento_mm && l.tensao_maxima_MPa)
      .sort((a, b) => a.tamanho_do_elemento_mm! - b.tamanho_do_elemento_mm!)
    return new Set(linhas.map((l) => l.tamanho_do_elemento_mm)).size < 2 ? [] : [{
      nome: t("fea.peak"), modo: "lines+markers", cor: 0, x: linhas.map((l) => l.tamanho_do_elemento_mm!), y: linhas.map((l) => l.tensao_maxima_MPa!), texto: linhas.map((l) => l.nome),
    }]
  }, [resultado, t])
  if (regioes.length) return <div className="grid gap-3 @3xl:grid-cols-2">
    {regioes.map((r) => <Grafico key={r.nome} titulo={t("fea.mesh.chart", { nome: r.nome })} x={t("fea.elementSize")} y="σvM (MPa)" series={r.series} />)}
  </div>
  return series.length ? <Grafico titulo={t("fea.chart.mesh")} x={t("fea.elementSize")} y="σvM (MPa)" series={series} /> : null
}

/** Cortante, axial e fletor dos três conectores mais carregados, um gráfico por esforço. */
export function Conectores({ r, unidade }: { r: ResultadoDaRodada; unidade: string }) {
  const { t } = useTranslation()
  const eixo = useEixo(r, unidade)
  const graficos = useMemo(() => {
    const todos = r.solver?.conectores ?? []
    const maior = (nome: string) => Math.max(...todos.filter((c) => c.nome === nome).map((c) => c.cortante_N))
    const nomes = [...new Set(todos.map((c) => c.nome))].sort((a, b) => maior(b) - maior(a)).slice(0, 3)
    return ([["fea.shear", "kN", "cortante_N", 1000], ["fea.axial", "kN", "axial_N", 1000], ["fea.bending", "N·m", "fletor_Nm", 1]] as const).flatMap(([titulo, y, campo, divisor]) => {
      const series: Serie[] = nomes.map((nome, cor) => {
        const deste = todos.filter((c) => c.nome === nome)
        return { nome, modo: "lines+markers", cor, x: deste.map((c) => eixo.de(c.etapa)), y: deste.map((c) => c[campo] / divisor) }
      })
      return series.some((s) => s.x.length > 1 && s.y.some((v) => v > 0)) ? [{ titulo, y, series }] : []
    })
  }, [r.solver, eixo])
  return <div className="grid gap-3 @4xl:grid-cols-3">
    {graficos.map((g) => <Grafico key={g.titulo} titulo={t("fea.chart.byStep", { campo: t(g.titulo) })} x={eixo.nome} y={g.y} series={g.series} />)}
  </div>
}

/** Abertura da boca em cada etapa e a curva da primeira subida contra a reta do método TES. */
export function Boca({ r, unidade, sobrecarga }: { r: ResultadoDaRodada; unidade: string; sobrecarga: number | null }) {
  const { t } = useTranslation()
  const eixo = useEixo(r, unidade)
  const abertura = useMemo<Serie[]>(() => (r.aberturas_da_boca ?? []).slice(0, 3)
    .map((a, cor) => ({ nome: a.nome, modo: "lines+markers", cor, x: a.etapas.map(eixo.de), y: a.abertura_mm })), [r.aberturas_da_boca, eixo])
  const tes = r.tes
  const curva = useMemo<Serie[]>(() => {
    if (!tes) return []
    const fim = Math.min(tes.origem_mm + 2 * Math.max(...tes.carga) / tes.rigidez, Math.max(...tes.abertura_mm, tes.abertura_tes_mm ?? 0) * 1.15)
    const reta = [tes.origem_mm, fim]
    return [
      { nome: t("fea.proj.firstRise", { par: tes.par }), modo: "lines+markers", cor: 0, x: tes.abertura_mm, y: tes.carga },
      { nome: t("fea.proj.tesLine"), modo: "lines", cor: 1, tracejada: true, x: reta, y: reta.map((x) => 0.5 * tes.rigidez * (x - tes.origem_mm)) },
      ...(tes.carga_tes != null && tes.abertura_tes_mm != null
        ? [{ nome: t("fea.proj.crossing"), modo: "markers", cor: 2, x: [tes.abertura_tes_mm], y: [tes.carga_tes] } satisfies Serie] : []),
    ]
  }, [tes, t])
  const retas = useMemo<Reta[]>(() => sobrecarga ? [{ valor: sobrecarga, nome: t("fea.proj.overload"), eixo: "y" }] : [], [sobrecarga, t])
  return <div className="grid gap-3 @3xl:grid-cols-2">
    {abertura.length > 0 && <Grafico titulo={t("fea.proj.openingTitle")} x={eixo.nome} y="Δa (mm)" series={abertura} altura={300} />}
    {curva.length > 0 && <Grafico titulo={t("fea.proj.tesTitle")} x="Δa (mm)" y={`${t("fea.load")} (${unidade})`} series={curva} retas={retas} altura={300} />}
  </div>
}

/** A tensão ao longo de uma linha na espessura, contra a reta de membrana mais flexão e a membrana. */
export function Linearizada({ x }: { x: NonNullable<ResultadoDaRodada["linearizacoes"]>[number] }) {
  const { t } = useTranslation()
  const series = useMemo<Serie[]>(() => [
    { nome: t("fea.lin.total"), modo: "lines", cor: 0, x: x.s_mm ?? [], y: x.total_MPa ?? [] },
    { nome: t("fea.lin.linear"), modo: "lines", cor: 1, tracejada: true, x: x.s_mm ?? [], y: x.linear_MPa ?? [] },
    { nome: t("fea.lin.membrane"), modo: "lines", cor: "muted", tracejada: true, x: [0, x.espessura_mm], y: [x.membrana_MPa ?? 0, x.membrana_MPa ?? 0] },
  ], [x, t])
  return <Grafico titulo={x.nome} x={t("fea.lin.position")} y="σvM (MPa)" series={series} altura={260} />
}

/** Círculos de Mohr do nó de maior von Mises. */
export function Mohr({ m }: { m: NonNullable<ResultadoDaRodada["mohr"]> }) {
  const { t } = useTranslation()
  const series = useMemo<Serie[]>(() => ([["P1 – P3", m.p3, m.p1], ["P1 – P2", m.p2, m.p1], ["P2 – P3", m.p3, m.p2]] as const).map(([nome, a, b], cor) => {
    const volta = Array.from({ length: 91 }, (_, i) => i * Math.PI / 45)
    return { nome, modo: "lines", cor, x: volta.map((q) => (a + b) / 2 + (b - a) / 2 * Math.cos(q)), y: volta.map((q) => (b - a) / 2 * Math.sin(q)) }
  }), [m])
  return <Grafico titulo={t("fea.chart.mohr", { id: m.no })} x="σ (MPa)" y="τ (MPa)" series={series} altura={360} proporcional />
}
