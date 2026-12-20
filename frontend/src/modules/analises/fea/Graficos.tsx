/** Gráficos da tela, em Plotly: passar o mouse lê o valor. O Word desenha os mesmos números no servidor. */
import * as Plotly from "plotly.js-basic-dist-min"
import type { Data, Layout, Shape } from "plotly.js"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import type { CampoAberto } from "@/components/cena-3d/campo"
import { useEstacao } from "@/stores/workspace"

import { numero, type ResultadoDaRodada } from "./modelo"

/** Três cores fixas, conferidas para daltonismo nos dois temas; a ordem segue a série, nunca o valor. */
const CORES = { light: ["#257de0", "#f47230", "#00b894"], dark: ["#338ced", "#e76624", "#00a888"] }

type Serie = { nome: string; x: (number | string)[]; y: number[]; modo: "lines" | "markers" | "lines+markers" | "bar"; cor: number | "muted"; tracejada?: boolean; texto?: string[] }
type Reta = { valor: number; nome: string; eixo: "x" | "y" }

export default function Grafico({ titulo, x, y, series, retas = [], altura = 260 }: {
  titulo: string; x: string; y: string; series: Serie[]; retas?: Reta[]; altura?: number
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
      const comum = { name: s.nome, x: s.x, y: s.y, text: s.texto, hovertemplate: `${s.texto ? "%{text}<br>" : ""}%{x} · %{y:,.4~g}<extra>${series.length > 1 ? s.nome : ""}</extra>` }
      return (s.modo === "bar" ? { ...comum, type: "bar", marker: { color: cor } }
        : { ...comum, type: "scatter", mode: s.modo, line: { width: 2, color: cor, dash: s.tracejada ? "dash" : "solid" }, marker: { size: s.modo === "markers" ? 5 : 8, color: cor } }) as Data
    })
    const linha = { width: 1.5, color: token("err") }
    const layout: Partial<Layout> = {
      autosize: true, height: altura, paper_bgcolor: "transparent", plot_bgcolor: "transparent", bargap: 0.12,
      font: { color: token("text"), family: "Inter, Segoe UI, sans-serif", size: 11 },
      xaxis: { title: { text: x }, gridcolor: token("grid"), zerolinecolor: token("line"), automargin: true },
      yaxis: { title: { text: y }, gridcolor: token("grid"), zerolinecolor: token("line"), automargin: true, rangemode: "tozero" },
      margin: { l: 52, r: 16, t: 8, b: 40 }, showlegend: series.length > 1, legend: { orientation: "h", y: 1.02, yanchor: "bottom", x: 0 },
      separators: i18n.resolvedLanguage === "en" ? ".," : ",.",
      shapes: retas.map((r): Partial<Shape> => r.eixo === "y"
        ? { type: "line", xref: "paper", x0: 0, x1: 1, y0: r.valor, y1: r.valor, line: linha }
        : { type: "line", yref: "paper", y0: 0, y1: 1, x0: r.valor, x1: r.valor, line: linha }),
      annotations: retas.map((r) => ({
        text: r.nome, showarrow: false, font: { size: 11, color: token("text") }, bgcolor: token("panel"),
        ...(r.eixo === "y" ? { xref: "paper" as const, x: 1, xanchor: "right" as const, y: r.valor, yanchor: "bottom" as const }
          : { yref: "paper" as const, y: 1, yanchor: "top" as const, x: r.valor, xanchor: "left" as const }),
      })),
    }
    let atual = true
    void Plotly.react(div, dados, layout, { responsive: true, displaylogo: false, displayModeBar: false }).then(
      () => { if (atual) falhar(false) }, () => { if (atual) falhar(true) })
    const tamanho = new ResizeObserver(() => { if (div.clientWidth > 0 && div.querySelector("svg")) void Plotly.Plots.resize(div) })
    tamanho.observe(div)
    return () => { atual = false; tamanho.disconnect(); Plotly.purge(div) }
  }, [x, y, series, retas, altura, tema, i18n.resolvedLanguage])
  return <figure aria-label={titulo} className="min-w-0 rounded border border-line bg-panel p-2">
    <figcaption className="mb-1 font-medium">{titulo}</figcaption>
    <div ref={area} className="w-full" style={{ minHeight: altura }} />
    {falhou && <p role="alert" className="text-err">{t("fea.chartError")}</p>}
  </figure>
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
  return <div className="grid gap-3 lg:grid-cols-2">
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
  return <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)]">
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

export function Evolucao({ r, unidade }: { r: ResultadoDaRodada; unidade: string }) {
  const { t } = useTranslation()
  const pontos = useMemo(() => (r.evolucao ?? []).filter((e) => e.valores.tensao_vm != null), [r.evolucao])
  const usaCarga = pontos.every((e) => e.carga != null)
  const series = useMemo<Serie[]>(() => [{
    nome: t("fea.peak"), modo: "lines+markers", cor: 0, x: pontos.map((e) => usaCarga ? e.carga! : e.etapa ?? 0), y: pontos.map((e) => e.valores.tensao_vm!),
  }], [pontos, usaCarga, t])
  if (pontos.length < 2) return <p className="text-muted">{t("fea.evolutionNeeds")}</p>
  return <Grafico titulo={t("fea.chart.evolution")} x={usaCarga ? `${t("fea.load")} (${unidade})` : t("fea.step")} y="σvM (MPa)" series={series} />
}
