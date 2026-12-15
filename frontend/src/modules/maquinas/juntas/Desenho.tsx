/** Vista XY do grupo e corte da pilha de membros, em SVG, desenhados do mesmo resultado que as tabelas. */
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"

import { numero, type Junta, type Resultado } from "./modelo"

const COR_UTIL = (u: number | null | undefined, separada: boolean) =>
  separada ? "var(--color-err, #c0392b)" : u == null ? "var(--color-accent, #1f5fbe)" : u > 1 ? "var(--color-err, #c0392b)"
    : u > 0.9 ? "var(--color-warn, #d98a00)" : "var(--color-ok, #2a8a4f)"

export function VistaXY({ resultado, caso, selecionado, selecionar }: {
  resultado: Resultado | undefined; caso: string; selecionado: string; selecionar: (id: string) => void
}) {
  const { t } = useTranslation()
  const parafusos = resultado?.grupo?.parafusos ?? []
  const d = resultado?.geometria?.d_mm ?? 16
  if (!parafusos.length) return <p role="status" className="text-muted">{t("joints.noGroup")}</p>
  const xs = parafusos.map((p) => p.x_mm), ys = parafusos.map((p) => p.y_mm)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const vao = Math.max(x1 - x0, y1 - y0, 4 * d)
  const margem = Math.max(0.35 * vao, 3 * d)
  const largura = x1 - x0 + 2 * margem, altura = y1 - y0 + 2 * margem
  const linhas = new Map((resultado?.por_parafuso ?? []).filter((l) => l.caso === caso).map((l) => [l.parafuso, l]))
  const maior = Math.max(0, ...[...linhas.values()].map((l) => l.V_N))
  const comprimentoSeta = 0.45 * vao
  const gx = resultado?.grupo?.xc_mm ?? 0, gy = resultado?.grupo?.yc_mm ?? 0
  const traco = vao / 220
  return <figure className="m-0 space-y-1">
    <svg role="img" aria-label={t("joints.xyView")} viewBox={`${x0 - margem} ${-(y1 + margem)} ${largura} ${altura}`}
      className="max-h-[48vh] min-h-48 w-full rounded border border-line bg-panel" preserveAspectRatio="xMidYMid meet">
      <g strokeWidth={traco} fill="none" stroke="currentColor" className="text-muted">
        <line x1={x0 - margem} y1={0} x2={x1 + margem} y2={0} strokeDasharray={`${4 * traco} ${4 * traco}`} opacity={0.4} />
        <line x1={0} y1={-(y1 + margem)} x2={0} y2={-(y0 - margem)} strokeDasharray={`${4 * traco} ${4 * traco}`} opacity={0.4} />
      </g>
      {parafusos.map((p) => {
        const l = linhas.get(p.id)
        // A análise agrega por mecanismo: só o parafuso crítico tem a utilização do que governa.
        const cor = COR_UTIL(p.id === resultado?.parafuso_critico ? resultado.governante?.utilizacao : null, l?.estado === "separada")
        const ativo = p.id === selecionado
        const ux = l ? l.Vx_dir_N + l.Vx_sec_N : 0, uy = l ? l.Vy_dir_N + l.Vy_sec_N : 0
        const norma = Math.hypot(ux, uy)
        const comp = maior > 0 && norma > 0 ? comprimentoSeta * (l?.V_N ?? 0) / maior : 0
        return <g key={p.id} role="button" tabIndex={0} aria-label={`${t("joints.bolt")} ${p.id}`} aria-pressed={ativo}
          className="cursor-pointer outline-none" onClick={() => selecionar(ativo ? "" : p.id)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selecionar(ativo ? "" : p.id) } }}>
          <circle cx={p.x_mm} cy={-p.y_mm} r={d * 0.9} fill={ativo ? cor : "none"} fillOpacity={0.25} stroke={cor} strokeWidth={ativo ? 3 * traco : 2 * traco} />
          <circle cx={p.x_mm} cy={-p.y_mm} r={d / 2} fill="none" stroke={cor} strokeWidth={traco} />
          {comp > 0 && <line x1={p.x_mm} y1={-p.y_mm} x2={p.x_mm + comp * ux / norma} y2={-(p.y_mm + comp * uy / norma)}
            stroke="var(--color-warn, #d98a00)" strokeWidth={2.5 * traco} markerEnd="url(#ponta)" />}
          <text x={p.x_mm + d} y={-p.y_mm - d} fontSize={d * 0.85} fill="currentColor" className="select-none">{p.id}</text>
        </g>
      })}
      <defs><marker id="ponta" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" fill="var(--color-warn, #d98a00)" /></marker></defs>
      <g stroke="var(--color-ok, #2a8a4f)" strokeWidth={1.5 * traco}>
        <line x1={gx - d} y1={-gy} x2={gx + d} y2={-gy} /><line x1={gx} y1={-gy - d} x2={gx} y2={-gy + d} />
      </g>
      <text x={gx + 0.6 * d} y={-gy + 1.6 * d} fontSize={d * 0.8} fill="var(--color-ok, #2a8a4f)">G</text>
    </svg>
    <figcaption className="text-muted">
      {t("joints.xyLegend", { caso, xc: numero(gx, 1), yc: numero(gy, 1) })}
    </figcaption>
  </figure>
}

/** Corte da pilha: cabeça, membros na escala das espessuras, haste e porca (ou rosca no último membro). */
export function CorteDaPilha({ junta, resultado }: { junta: Junta; resultado: Resultado | undefined }) {
  const { t } = useTranslation()
  const g = resultado?.geometria
  const d = g?.d_mm ?? 16
  const total = junta.membros.reduce((s, m) => s + m.espessura_mm, 0)
  if (!(total > 0)) return null
  const escala = 160 / total
  const cabeca = 0.65 * d * escala + 6, h = Math.max(cabeca, 10)
  const larguraPlaca = Math.max(8 * d, 60) * Math.min(escala, 1.2) + 40
  const cx0 = larguraPlaca / 2 + 20
  let y = 20 + h
  const blocos = junta.membros.map((m, i) => {
    const alt = Math.max(m.espessura_mm * escala, 4)
    const bloco = { m, y, alt, i }
    y += alt
    return bloco
  })
  const base = y
  const roscado = junta.fixacao === "furo_roscado"
  const comprimento = g?.L_mm ?? total + 1.5 * d
  const haste = Math.max(comprimento * escala, base - 20 - h)
  const raio = Math.max(d * escala / 2, 3)
  return <figure className="m-0 space-y-1">
    <svg role="img" aria-label={t("joints.sectionView")} viewBox={`0 0 ${larguraPlaca + 150} ${base + h + 40}`}
      className="max-h-[48vh] min-h-48 w-full rounded border border-line bg-panel" preserveAspectRatio="xMidYMid meet">
      {blocos.map(({ m, y: yy, alt, i }) => <g key={i}>
        <rect x={cx0 - larguraPlaca / 2} y={yy} width={larguraPlaca} height={alt} fill={m.tipo === "arruela" ? "#9aa3ad" : "#c9d2dc"}
          fillOpacity={0.85} stroke="currentColor" className="text-muted" strokeWidth={1} />
        <text x={cx0 + larguraPlaca / 2 + 8} y={yy + alt / 2 + 4} fontSize={11} fill="currentColor">
          {m.nome || t("joints.member")} · {numero(m.espessura_mm, 1)} mm
        </text>
      </g>)}
      <rect x={cx0 - raio} y={20 + h} width={2 * raio} height={Math.max(haste - h, 8)} fill="#566370" />
      <rect x={cx0 - 0.8 * d * escala - 4} y={20} width={1.6 * d * escala + 8} height={h} fill="#3f4a55" />
      {!roscado && <rect x={cx0 - 0.8 * d * escala - 4} y={base} width={1.6 * d * escala + 8} height={h} fill="#3f4a55" />}
      <line x1={cx0 + larguraPlaca / 2 + 4} y1={20 + h} x2={cx0 + larguraPlaca / 2 + 4} y2={base} stroke="currentColor" className="text-accent" strokeWidth={1.5} />
      <text x={cx0 - larguraPlaca / 2} y={base + h + 26} fontSize={11} fill="currentColor">
        {t("joints.gripLegend", { l: numero(g?.L_grip_mm ?? total, 1), d: numero(d, 1) })}
      </text>
    </svg>
  </figure>
}

export function Selecao({ id, resultado, caso }: { id: string; resultado: Resultado | undefined; caso: string }) {
  const { t } = useTranslation()
  const l = resultado?.por_parafuso.find((x) => x.parafuso === id && x.caso === caso)
  if (!id || !l) return null
  return <dl className={cx("grid grid-cols-3 gap-1.5 rounded border border-line bg-panel p-2")} aria-label={`${t("joints.bolt")} ${id}`}>
    {([["V", l.V_N, "N"], ["P", l.P_N, "N"], ["Fb", l.Fb_N, "N"], ["Fclamp", l.Fclamp_N, "N"]] as const).map(([r, v, u]) =>
      <div key={r}><dt className="text-[10.5px] text-muted">{r}</dt><dd className="tabular-nums">{numero(v, 0)} {u}</dd></div>)}
    <div><dt className="text-[10.5px] text-muted">{t("joints.state")}</dt><dd>{t(`joints.state_${l.estado}`)}</dd></div>
    <div><dt className="text-[10.5px] text-muted">{t("joints.utilization")}</dt><dd className="tabular-nums">{l.utilizacao == null ? "—" : numero(100 * l.utilizacao, 1) + " %"}</dd></div>
  </dl>
}
