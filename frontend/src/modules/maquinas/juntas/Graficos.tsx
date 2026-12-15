/** Gráficos em SVG: Fb(P) e Fclamp(P) do parafuso, e o diagrama de fadiga (σa × σm). */
import { useTranslation } from "react-i18next"

import { numero, type Resultado } from "./modelo"

type Ponto = [number, number]
type Serie = { nome: string; pontos: Ponto[]; cor: string; tracejada?: boolean }
type Marca = { x: number; nome: string; cor: string }

const L = 620, A = 300, E = 56, D = 14, T = 16, B = 40

function ticks(maximo: number, n = 5): number[] {
  if (!(maximo > 0)) return [0]
  const bruto = maximo / n, p = 10 ** Math.floor(Math.log10(bruto))
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= bruto) ?? bruto
  return Array.from({ length: Math.floor(maximo / passo) + 1 }, (_, i) => i * passo)
}

function Grafico({ titulo, x, y, series, marcas = [], ponto, maxX, maxY }: {
  titulo: string; x: string; y: string; series: Serie[]; marcas?: Marca[]; ponto?: { x: number; y: number; nome: string }
  maxX: number; maxY: number
}) {
  const px = (v: number) => E + (L - E - D) * v / maxX
  const py = (v: number) => A - B - (A - B - T) * v / maxY
  return <svg role="img" aria-label={titulo} viewBox={`0 0 ${L} ${A}`} className="max-h-72 w-full max-w-3xl rounded border border-line bg-panel">
    <g fontSize={10} fill="currentColor" className="text-muted">
      {ticks(maxX).map((v) => <g key={"x" + v}>
        <line x1={px(v)} x2={px(v)} y1={T} y2={A - B} stroke="currentColor" opacity={0.12} />
        <text x={px(v)} y={A - B + 14} textAnchor="middle">{numero(v, 1)}</text>
      </g>)}
      {ticks(maxY).map((v) => <g key={"y" + v}>
        <line x1={E} x2={L - D} y1={py(v)} y2={py(v)} stroke="currentColor" opacity={0.12} />
        <text x={E - 6} y={py(v) + 3} textAnchor="end">{numero(v, 1)}</text>
      </g>)}
      <text x={(L + E) / 2} y={A - 8} textAnchor="middle">{x}</text>
      <text x={10} y={T - 4}>{y}</text>
    </g>
    <line x1={E} x2={L - D} y1={A - B} y2={A - B} stroke="currentColor" opacity={0.5} />
    <line x1={E} x2={E} y1={T} y2={A - B} stroke="currentColor" opacity={0.5} />
    {marcas.filter((m) => m.x >= 0 && m.x <= maxX).map((m) => <g key={m.nome}>
      <line x1={px(m.x)} x2={px(m.x)} y1={T} y2={A - B} stroke={m.cor} strokeDasharray="4 3" />
      <text x={px(m.x) + 3} y={T + 10} fontSize={10} fill={m.cor}>{m.nome}</text>
    </g>)}
    {series.map((s) => <polyline key={s.nome} fill="none" stroke={s.cor} strokeWidth={2} strokeDasharray={s.tracejada ? "6 4" : undefined}
      points={s.pontos.filter(([a, b]) => a <= maxX && b <= maxY * 1.5).map(([a, b]) => `${px(a)},${py(Math.min(b, maxY))}`).join(" ")} />)}
    {ponto && <g><circle cx={px(ponto.x)} cy={py(ponto.y)} r={5} fill="var(--color-err, #c0392b)" />
      <text x={px(ponto.x) + 8} y={py(ponto.y) - 6} fontSize={10} fill="currentColor">{ponto.nome}</text></g>}
    <g fontSize={10.5} fill="currentColor">
      {series.map((s, i) => <g key={s.nome} transform={`translate(${E + 10 + i * 190} ${A - 22})`}>
        <line x1={0} x2={16} y1={0} y2={0} stroke={s.cor} strokeWidth={2} strokeDasharray={s.tracejada ? "6 4" : undefined} />
        <text x={21} y={3}>{s.nome}</text></g>)}
    </g>
  </svg>
}

export function CurvasDaJunta({ r }: { r: Resultado }) {
  const { t } = useTranslation()
  const c = r.curvas
  if (!c || !c.P_N.length) return <p className="text-muted">{t("joints.noCurves")}</p>
  const kN = (v: number) => v / 1000
  const maxX = kN(Math.max(...c.P_N)), maxY = kN(Math.max(...c.Fb_N, ...c.Fclamp_N, c.Fi_N)) * 1.05
  const marcas: Marca[] = [
    ...(c.P_separacao_N != null ? [{ x: kN(c.P_separacao_N), nome: "Psep", cor: "var(--color-warn, #d98a00)" }] : []),
    ...(c.P_prova_N != null ? [{ x: kN(c.P_prova_N), nome: t("joints.proof"), cor: "var(--color-err, #c0392b)" }] : []),
  ]
  return <div className="space-y-2">
    <p className="text-muted">{t("joints.curvesOf", { bolt: c.parafuso || "—", caso: c.caso || "—" })}</p>
    <Grafico titulo={t("joints.curves")} x="P (kN)" y={t("joints.forceKN")} maxX={maxX} maxY={maxY} marcas={marcas}
      series={[
        { nome: "Fb", pontos: c.P_N.map((p, i): Ponto => [kN(p), kN(c.Fb_N[i] ?? 0)]), cor: "var(--color-accent, #1f5fbe)" },
        { nome: "Fclamp", pontos: c.P_N.map((p, i): Ponto => [kN(p), kN(c.Fclamp_N[i] ?? 0)]), cor: "var(--color-ok, #2a8a4f)" },
      ]}
      ponto={c.P_operacional_N != null && c.Fb_operacional_N != null
        ? { x: kN(c.P_operacional_N), y: kN(c.Fb_operacional_N), nome: t("joints.operating") } : undefined} />
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
      {([["Fi", c.Fi_N], ["Psep", c.P_separacao_N], [t("joints.proofLoad"), c.P_prova_N], [t("joints.yieldLoad"), c.P_escoamento_N]] as const)
        .map(([n, v]) => <div key={n}><dt className="text-[10.5px] text-muted">{n} (N)</dt><dd className="tabular-nums">{numero(v, 0)}</dd></div>)}
    </dl>
  </div>
}

export function DiagramaDeFadiga({ r }: { r: Resultado }) {
  const { t } = useTranslation()
  const f = r.fadiga
  if (!f) return <p className="text-muted">{t("joints.noFatigue")}</p>
  const maxX = f.Sut_MPa * 1.05, maxY = Math.max(f.Se_MPa * 1.4, f.sigma_a_MPa * 1.3)
  return <div className="space-y-2">
    <Grafico titulo={t("joints.fatigueDiagram")} x="σm (MPa)" y="σa (MPa)" maxX={maxX} maxY={maxY}
      series={[
        { nome: f.criterio, pontos: f.curva_criterio, cor: "var(--color-accent, #1f5fbe)" },
        { nome: t("joints.proofLine"), pontos: f.reta_de_prova, cor: "var(--color-err, #c0392b)", tracejada: true },
        { nome: t("joints.loadLine"), pontos: f.reta_de_carga, cor: "var(--color-warn, #d98a00)" },
      ]}
      ponto={{ x: f.sigma_m_MPa, y: f.sigma_a_MPa, nome: `σa = ${numero(f.sigma_a_MPa, 1)} MPa` }} />
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
      {([["σa (MPa)", f.sigma_a_MPa], ["σm (MPa)", f.sigma_m_MPa], ["σi (MPa)", f.sigma_i_MPa], ["Se (MPa)", f.Se_MPa],
        [t("joints.fsLoad"), f.fs_carga], [t("joints.fsProportional"), f.fs_proporcional], [t("joints.fsProof"), f.fs_prova]] as const)
        .map(([n, v]) => <div key={n}><dt className="text-[10.5px] text-muted">{n}</dt><dd className="tabular-nums">{numero(v, 2)}</dd></div>)}
    </dl>
    {f.avisos.map((a) => <p key={a} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
  </div>
}
