import * as Plotly from "plotly.js-basic-dist-min"
import type { Data, Layout } from "plotly.js"
import { useEffect, useRef, useState } from "react"

import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

type Grafico = components["schemas"]["GraficoDeExploracao"] | components["schemas"]["MapaDaBusca"]

export default function GraficoDeExploracao({
  dados, titulo, limite,
}: {
  dados: Grafico
  titulo: string
  limite?: boolean
}) {
  const area = useRef<HTMLDivElement>(null)
  const tema = useEstacao((s) => s.tema)
  const [falhou, definirFalha] = useState(false)

  useEffect(() => {
    const div = area.current
    if (!div) return
    const raiz = getComputedStyle(div)
    const cor = (token: string) => raiz.getPropertyValue(`--${token}`).trim()
    const cores = ["accent", "teal", "purple", "warn", "err", "ok", "gray", "yellow"].map(cor)
    const mapa = !("series" in dados)
    const plano = mapa && dados.pontos[0]?.length === 3
    const series: Data[] = "series" in dados
      ? dados.series.map((s, i) => ({
        name: s.nome, x: s.pontos.map(([x]) => x), y: s.pontos.map(([, y]) => y),
        type: "scatter", mode: s.pontos.length === 1 ? "markers" : "lines",
        line: { width: 2, color: cores[i % cores.length] },
        hovertemplate: "%{x:.5g} · %{y:.5g}",
      }))
      : [
        {
          name: "Uso", x: dados.pontos.map(([x]) => x ?? null), y: dados.pontos.map(([, y]) => y ?? null),
          type: "scatter", mode: plano ? "markers" : "lines",
          ...(plano && {
            marker: {
              symbol: "square", size: 7, color: dados.pontos.map(([, , uso]) => uso ?? 0),
              colorscale: [[0, "#16836f"], [0.5, "#e8eaee"], [1, "#c2415d"]],
              cmin: 0, cmax: 2, showscale: true, colorbar: { title: { text: "Uso" } },
            },
            customdata: dados.pontos.map(([, , uso]) => uso ?? null),
            hovertemplate: "%{x:.5g} · %{y:.5g}<br>Uso %{customdata:.3f}",
          }),
        },
        {
          name: "Convergência", x: [dados.convergencia[0] ?? null], y: [dados.convergencia[1] ?? null],
          type: "scatter", mode: "markers", marker: { symbol: "cross", size: 13, color: cor("text") },
        },
      ]
    const layout: Partial<Layout> = {
      autosize: true,
      height: 310,
      paper_bgcolor: "transparent",
      plot_bgcolor: cor("panel"),
      font: { color: cor("text"), family: "Inter, Segoe UI, sans-serif", size: 11 },
      xaxis: { title: { text: dados.x }, gridcolor: cor("line"), automargin: true },
      yaxis: { title: { text: dados.y }, gridcolor: cor("line"), automargin: true },
      margin: { l: 56, r: 18, t: 10, b: 58 },
      legend: { orientation: "h", y: -0.24, yanchor: "top" },
      showlegend: (!!limite || ("series" in dados && dados.series.length > 1)) && !mapa,
      separators: ",.",
      shapes: (limite || (mapa && !plano)) ? [{
        type: "line", xref: "paper", x0: 0, x1: 1, y0: 1, y1: 1,
        line: { color: cor("muted"), dash: "dash", width: 1 },
      }] : [],
    }
    let atual = true
    void Plotly.react(div, series, layout, { responsive: true, displaylogo: false }).then(
      () => { if (atual) definirFalha(false) },
      () => { if (atual) definirFalha(true) },
    )
    const tamanho = new ResizeObserver(() => {
      if (div.clientWidth > 0 && div.querySelector("svg")) void Plotly.Plots.resize(div)
    })
    tamanho.observe(div)
    return () => {
      atual = false
      tamanho.disconnect()
      Plotly.purge(div)
    }
  }, [dados, limite, tema])

  return (
    <figure aria-label={titulo} className="min-w-0 rounded border border-line bg-panel">
      <div ref={area} className="min-h-[310px] w-full" />
      {falhou && <p role="alert" className="px-2 py-1 text-err">O gráfico não pôde ser exibido.</p>}
    </figure>
  )
}
