import type { ReactNode } from "react"

import { traduzir as t } from "@/idioma"
import { useVeredito } from "@/modules/metalica/comum"
import { Resposta } from "@/modules/plataforma/TelaDeCalculo"
import { Caixa, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

import { texto, type Resultado } from "./comum"

type Grafico = Projetos["GraficoMaquina"]
const cores = ["#0369a1", "#b45309", "#0f766e", "#a21caf", "#be123c"]

function Curvas({ grafico: g }: { grafico: Grafico }) {
  if (!g.pontos.length) return null
  const series = new Map<string, Grafico["pontos"]>()
  for (const p of g.pontos) {
    const pontos = series.get(p[2])
    if (pontos) pontos.push(p)
    else series.set(p[2], [p])
  }
  const coordenadas = [...g.pontos, ...g.destaques]
  const xs = coordenadas.map((p) => p[0])
  const ys = coordenadas.map((p) => p[1])
  const limites = (valores: number[], origem = false) => valores.reduce<[number, number]>(
    ([min, max], v) => [Math.min(min, v), Math.max(max, v)], origem ? [0, 0] : [valores[0] ?? 0, valores[0] ?? 0],
  )
  const [minX, maxX] = limites(xs)
  const [minY, maxY] = limites(ys, g.area)
  const escala = g.escala_x === "log" && minX > 0 ? Math.log10 : (v: number) => v
  const x = (a: number) => 62 + 435 * ((escala(a) - escala(minX)) / (escala(maxX) - escala(minX) || 1))
  const y = (a: number) => 174 - 146 * ((a - minY) / (maxY - minY || 1))
  const marcas = [0, 0.25, 0.5, 0.75, 1]
  return <Caixa nome={g.titulo}>
    <svg viewBox="0 0 515 218" className="max-h-80 w-full text-muted" role="img" aria-label={g.titulo}>
      {marcas.map((p) => {
        const a = escala === Math.log10 ? minX * (maxX / minX) ** p : minX + (maxX - minX) * p
        const b = minY + (maxY - minY) * p
        return <g key={p} fontSize="10" fill="currentColor">
          <line x1="62" x2="497" y1={y(b)} y2={y(b)} stroke="currentColor" opacity=".2" />
          <text x="56" y={y(b) + 3} textAnchor="end">{texto(b, 3)}</text>
          <text x={x(a)} y="192" textAnchor="middle">{texto(a, 3)}</text>
        </g>
      })}
      <text x="65" y="15" fontSize="11" fill="currentColor">{g.rotulo_y}</text>
      <text x="495" y="210" textAnchor="end" fontSize="11" fill="currentColor">{g.rotulo_x}</text>
      {[...series].map(([nome, pontos], i) => {
        const cor = g.cor || cores[i % cores.length]
        const coordenadas = pontos.map(([px, py]) => x(px) + "," + y(py)).join(" ")
        return <g key={nome}><title>{nome}</title>
          {g.area && <polygon points={x(pontos[0]![0]) + "," + y(0) + " " + coordenadas + " " + x(pontos.at(-1)![0]) + "," + y(0)}
            fill={cor} opacity=".16" />}
          <polyline points={coordenadas} fill="none" stroke={cor} strokeWidth="2" />
        </g>
      })}
      {g.destaques.map(([a, b, legenda], i) => <g key={i}>
        <circle cx={x(a)} cy={y(b)} r="3" fill="currentColor" />
        <text x={x(a)} y={y(b) - 5} textAnchor="middle" fontSize="9" fill="currentColor">{legenda}</text>
      </g>)}
    </svg>
    {series.size > 1 && <ul className="flex flex-wrap gap-3">
      {[...series.keys()].map((n, i) => <li key={n} className="flex items-center gap-1">
        <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: g.cor || cores[i % cores.length] }} />{n}
      </li>)}
    </ul>}
  </Caixa>
}

function Zonas({ zonas }: { zonas: Resultado["zonas"] }) {
  const min = Math.min(0, ...zonas.map((z) => z.inferior))
  const max = Math.max(0, ...zonas.map((z) => z.superior))
  const escala = (v: number) => 118 + 330 * (v - min) / (max - min || 1)
  return <Caixa nome="machines.zones">
    <svg viewBox="0 0 490 124" className="max-h-44 w-full text-text" role="img" aria-label={t("machines.zonesAria")}>
      <line x1={escala(0)} x2={escala(0)} y1="10" y2="99" stroke="currentColor" strokeDasharray="4 4" />
      {zonas.map((z, i) => {
        const y = 23 + 38 * i
        return <g key={z.classe}>
          <text x="10" y={y + 14} fill="currentColor" fontSize="13">{i ? t("machines.shaft") : t("machines.hole")}{z.classe}</text>
          <rect x={escala(z.inferior)} y={y} width={Math.max(2, escala(z.superior) - escala(z.inferior))}
            height="19" rx="2" fill={cores[i]}>
            <title>{texto(z.inferior)} {t("machines.to")} {texto(z.superior)} µm</title>
          </rect>
        </g>
      })}
      <text x={escala(0)} y="115" textAnchor="middle" fill="currentColor" fontSize="12">0 µm</text>
    </svg>
  </Caixa>
}

const temDesenho = (r: Resultado) => !!(r.zonas.length || r.graficos.length || r.figuras.length)

/** O que o resultado desenha, no centro da tela. */
export function DesenhoDoResultado({ r }: { r: Resultado }) {
  if (!temDesenho(r)) return null
  return <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(28rem,100%),1fr))]">
    {r.zonas.length > 0 && <Zonas zonas={r.zonas} />}
    {r.graficos.map((g, i) => <Curvas key={i} grafico={g} />)}
    {r.figuras.map(([titulo, png, legenda], i) => <Caixa nome={titulo} key={i}>
      <figure>
        <img src={"data:image/png;base64," + png} alt={titulo} className="desenho-no-tema mx-auto max-h-[28rem] max-w-full rounded bg-white" loading="lazy" />
        {legenda && <figcaption className="mt-1 text-muted">{legenda}</figcaption>}
      </figure>
    </Caixa>)}
  </div>
}

/** A resposta no alto do painel da direita. */
export function CartaoDoResultado({ r, desatualizado }: { r: Resultado; desatualizado?: boolean }) {
  const veredito = useVeredito()
  return <Resposta rotulo={t("screen.results")} desatualizada={desatualizado} {...veredito(r.status)} governa={r.resumo}
    metricas={r.metricas.slice(0, 4).map((m) => ({ rotulo: m.rotulo, valor: `${texto(m.valor, m.casas)} ${m.unidade}`.trim() }))} />
}

/** Tudo o que a conta devolveu, na aba de baixo. */
export function TabelasDoResultado({ r, escolher, detalhes }: {
  r: Resultado; escolher?: (classe: string) => void; detalhes?: ReactNode
}) {
  return <section aria-label={t("machines.resultAria")} className="min-w-0 space-y-3">
    <h2 className="font-semibold">{r.titulo}</h2>
    <p><span className="font-semibold" data-testid="status-maquinas">{r.status}</span>
      {r.resumo && <span className="text-muted"> · {r.resumo}</span>}</p>
    {r.alertas.map((a, i) => <p className="text-warn" key={i}>{a}</p>)}
    {r.metricas.length > 0 && <dl className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
      {r.metricas.map((m, i) => <div key={i} className="rounded border border-line bg-bg p-2">
        <dt className="text-[11px] text-muted">{m.rotulo}</dt>
        <dd className="font-semibold tabular-nums">{texto(m.valor, m.casas)} {m.unidade}</dd>
      </div>)}
    </dl>}
    {detalhes}
    {r.tabelas.map((tabela, i) => {
      const colunas = [...new Set(tabela.linhas.flatMap(Object.keys))]
      return <Caixa nome={tabela.titulo} key={i}>
        <TabelaProjeto colunas={colunas} linhas={tabela.linhas.map((l) => colunas.map((c) => {
          const valor = l[c]
          return c === "Ajuste" && typeof valor === "string" && escolher
            ? <button type="button" className="text-accent underline" onClick={() => escolher(valor)}>{valor}</button>
            : texto(valor)
        }))} />
        {tabela.legenda && <p className="mt-1 text-muted">{tabela.legenda}</p>}
      </Caixa>
    })}
  </section>
}

export function Hipoteses({ r }: { r: Resultado }) {
  return <ul className="max-w-4xl list-disc space-y-1 pl-5">{[...r.hipoteses, ...r.referencias].map((l, i) => <li key={i}>{l}</li>)}</ul>
}
