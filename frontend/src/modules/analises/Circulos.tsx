import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Caixa as CaixaDeValores, type EdicaoNoDesenho } from "@/components/DesenhoEditavel"

import { Caixa } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

const cores = ["#0284c7", "#c2410c", "#0f766e"]

/** Um dado do estado de tensões escrito sobre o desenho; `texto` é o que se lê ("σx = 80 MPa"). */
export type DadoNoDesenho = EdicaoNoDesenho & { texto: string }

export function Circulos({ circulos, marcadores, dados = [] }: Pick<Projetos["ResultadoAnalise"], "circulos" | "marcadores"> & {
  dados?: DadoNoDesenho[]
}) {
  const { t } = useTranslation()
  const [aberto, setAberto] = useState<number | null>(null)
  if (!circulos.length) return null
  const xMin = Math.min(0, ...circulos.map((c) => c.centro - c.raio), ...marcadores.map((p) => p.normal))
  const xMax = Math.max(0, ...circulos.map((c) => c.centro + c.raio), ...marcadores.map((p) => p.normal))
  const raioMax = Math.max(0, ...circulos.map((c) => c.raio), ...marcadores.map((p) => Math.abs(p.cisalhamento)))
  const escala = Math.min(390 / (xMax - xMin || 1), 87 / (raioMax || 1))
  const x = (v: number) => 245 + (v - (xMax + xMin) / 2) * escala
  const y = (v: number) => 124 - v * escala
  return <Caixa nome="analysis.circlePlot">
    <div className="relative">
    {dados.length > 0 && <div className="absolute top-0 left-0 z-10 flex flex-col items-start gap-1">
      {dados.map((dado, i) => <button key={dado.titulo} type="button" aria-label={t("drawing.edit", { nome: dado.texto })}
        className="rounded-full border border-accent bg-panel px-2 py-0.5 whitespace-nowrap text-accent hover:bg-accent-soft"
        onClick={() => setAberto(aberto === i ? null : i)}>{dado.texto}</button>)}
    </div>}
    {aberto !== null && dados[aberto] && <CaixaDeValores key={aberto} edicao={dados[aberto]} x={0.2} y={0.05}
      fechar={() => setAberto(null)} />}
    <svg className="max-h-[calc(66vh-260px)] min-h-72 w-full text-muted" viewBox="0 0 490 248" role="img" aria-label={t("analysis.circlePlot")}>
      <line x1="26" x2="460" y1={y(0)} y2={y(0)} stroke="currentColor" />
      <line x1={x(0)} x2={x(0)} y1="20" y2="224" stroke="currentColor" />
      <text x="460" y="147" textAnchor="end" fontSize="12" fill="currentColor">σ (MPa)</text>
      <text x={x(0) + 6} y="17" fontSize="12" fill="currentColor">τ (MPa)</text>
      {circulos.map((c, i) => <circle key={c.nome} cx={x(c.centro)} cy={y(0)} r={Math.max(1.5, c.raio * escala)}
        fill="none" stroke={cores[i % cores.length]} strokeWidth="2"><title>{c.nome}</title></circle>)}
      {marcadores.map((p, i) => <g key={p.nome} fill="currentColor">
        <circle cx={x(p.normal)} cy={y(p.cisalhamento)} r="3.5">
          <title>{p.nome} ({p.normal.toPrecision(4)}, {p.cisalhamento.toPrecision(4)}) MPa</title>
        </circle>
        <text x={x(p.normal) + 6} y={y(p.cisalhamento) + (i % 2 ? 14 : -7)} fontSize="11">{p.nome}</text>
      </g>)}
    </svg>
    </div>
  </Caixa>
}
