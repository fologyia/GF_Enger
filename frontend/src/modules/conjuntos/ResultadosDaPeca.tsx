/**
 * Modo Forças, painel da direita: sem seleção, o resumo (reações e esforços máximos por peça);
 * com uma peça selecionada, o corpo livre dela, os diagramas N, V, M e flecha alinhados (cursor e
 * clique para fixar), a consulta numa seção (tensões, fadiga, Montador) e, na envoltória, o maior e
 * o menor de cada esforço ao longo da peça.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { ExternalLink } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx, Linha, Secao } from "@/components/ui"
import { consultaNaPeca } from "@/services/api"
import type { components } from "@/types/api"

import { VerificarNoMontador, useLevarAoMontador } from "./VerificarNoMontador"

import { leitura, valorEm } from "./lib/diagramas"
import {
  fmt, kN, kNm, NOME_DO_APOIO, pontoNaPeca, type Peca, type Portico, type ResultadoDaPeca, type ResultadoDoCaso,
} from "./lib/portico"

export function ResumoDasForcas({ portico, caso, selecionar }: { portico: Portico; caso: ResultadoDoCaso; selecionar: (id: string) => void }) {
  const nomeDaPeca = (id: string) => (portico.pecas ?? []).find((p) => p.id === id)?.nome || id
  return (
    <>
      <UsosDasResistencias caso={caso} selecionar={selecionar} />
      {(caso.reacoes.length > 0 || !caso.distribuidas?.length) && <Secao titulo="Reações nos apoios">
        <table className="w-full text-[12px]" aria-label="Reações nos apoios" data-testid="tabela-de-reacoes">
          <thead><tr className="text-left text-muted"><th>Apoio</th><th>Rx kN</th><th>Ry kN</th><th>M kN·m</th></tr></thead>
          <tbody>
            {caso.reacoes.map((r) => {
              const ap = (portico.apoios ?? []).find((a) => a.id === r.apoio)
              return (
                <tr key={r.apoio} className="cursor-pointer hover:bg-surface" onClick={() => selecionar(r.apoio)} data-testid={`linha-reacao-${r.apoio}`}>
                  <td>{r.apoio} <span className="text-muted">{ap ? NOME_DO_APOIO[ap.tipo].split(" ")[0] : ""}</span></td>
                  <td className="font-mono">{kN(r.rx)}</td><td className="font-mono">{kN(r.ry)}</td><td className="font-mono">{kNm(r.mz)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Secao>}
      <ReacoesDistribuidas portico={portico} caso={caso} selecionar={selecionar} />
      <Secao titulo="Esforços máximos por peça (clique para ver o corpo livre)">
        <table className="w-full text-[12px]" aria-label="Esforços máximos">
          <thead><tr className="text-left text-muted"><th>Peça</th><th>N kN</th><th>V kN</th><th>M kN·m</th><th>δ mm</th><th>σ MPa</th></tr></thead>
          <tbody>
            {caso.pecas.map((r) => (
              <tr key={r.peca} className="cursor-pointer hover:bg-surface" onClick={() => selecionar(r.peca)} data-testid={`maximos-${r.peca}`}>
                <td>{nomeDaPeca(r.peca)}</td>
                <td className="font-mono">{kN(r.N_max)}</td><td className="font-mono">{kN(r.V_max)}</td>
                <td className="font-mono">{kNm(r.M_max)}</td>
                <td className="font-mono">{r.secao_padrao ? "—" : fmt(r.flecha_max)}</td>
                <td className="font-mono">{r.sigma_max_MPa != null ? fmt(r.sigma_max_MPa) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Secao>
    </>
  )
}

/** A reação dos apoios distribuídos: a resultante, onde ela passa na peça e a força por metro. */
export function ReacoesDistribuidas({ portico, caso, selecionar, so }: {
  portico: Portico; caso: ResultadoDoCaso; selecionar?: (id: string) => void
  /** Só a deste apoio (o painel dele). */
  so?: string
}) {
  const { t } = useTranslation()
  const lista = (caso.distribuidas ?? []).filter((d) => !so || d.apoio === so)
  if (!lista.length) return null
  const emPontos = lista.flatMap((d) => (d.concentradas ?? []).map((r) => ({ ...r, apoio: d.apoio })))
  return (
    <Secao titulo={so ? "Reação do apoio" : "Reações dos apoios distribuídos"}>
      <table className="w-full text-[12px]" aria-label="Reações dos apoios distribuídos" data-testid="tabela-de-reacoes-distribuidas">
        <thead><tr className="text-left text-muted"><th>Apoio</th><th>Rx kN</th><th>Ry kN</th><th>em s mm</th><th>kN/m</th><th>MPa</th></tr></thead>
        <tbody>
          {lista.map((d) => {
            const largura = d.rigido ? null : (portico.apoios_distribuidos ?? []).find((a) => a.id === d.apoio)?.largura_mm
            const pico = Math.max(Math.abs(d.q_max), Math.abs(d.q_min))
            const limpo = (q: number) => fmt(Math.abs(q) < 1e-6 * pico ? 0 : q)
            return (
              <tr key={d.apoio} className={cx(selecionar && "cursor-pointer hover:bg-surface")} onClick={() => selecionar?.(d.apoio)}
                data-testid={`linha-reacao-distribuida-${d.apoio}`}>
                <td>{d.apoio}</td>
                <td className="font-mono">{kN(d.rx)}</td><td className="font-mono">{kN(d.ry)}</td>
                <td className="font-mono">{d.s_resultante == null ? "—" : fmt(d.s_resultante)}</td>
                <td className="font-mono">{d.rigido && pico < 1e-6 ? "—" : `${limpo(d.q_min)} a ${limpo(d.q_max)}`}</td>
                <td className="font-mono">{largura ? fmt(pico / largura) : "—"}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-muted">
        "em s": onde a resultante cruza a linha da peça, a partir do início dela. MPa: a maior pressão, com a largura informada no apoio.
      </p>
      {emPontos.length > 0 && <>
        <table className="mt-2 w-full text-[12px]" aria-label={t("structure.base.points")} data-testid="tabela-de-reacoes-em-pontos">
          <caption className="text-left text-[12px] font-semibold">{t("structure.base.points")}</caption>
          <thead><tr className="text-left text-muted"><th>Apoio</th><th>s mm</th><th>{t("structure.base.across")}</th><th>{t("structure.base.alongForce")}</th><th>M kN·m</th></tr></thead>
          <tbody>
            {emPontos.map((r) => (
              <tr key={`${r.apoio}-${r.s}`} className={cx(selecionar && "cursor-pointer hover:bg-surface")} onClick={() => selecionar?.(r.apoio)}>
                <td>{r.apoio}</td><td className="font-mono">{fmt(r.s)}</td><td className="font-mono">{kN(r.f)}</td>
                <td className="font-mono">{kN(r.ft)}</td><td className="font-mono">{kNm(r.mz)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-muted">{t("structure.base.pointsHelp")}</p>
      </>}
    </Secao>
  )
}

/** "Resiste a" contra o que passa: o uso de cada apoio e ligação com capacidade, no caso mostrado. */
export function UsosDasResistencias({ caso, selecionar, no }: { caso: ResultadoDoCaso; selecionar?: (id: string) => void; no?: string }) {
  const usos = (caso.usos ?? []).filter((u) => !no || u.no === no)
  if (!usos.length) return null
  const pct = (v: number) => `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %`
  return (
    <Secao titulo="Resiste a? (uso das capacidades)">
      <table className="w-full text-[12px]" aria-label="Uso das capacidades" data-testid="usos-das-capacidades">
        <thead><tr className="text-left text-muted"><th>Onde</th><th>|F| kN</th><th>M kN·m</th><th>Aguenta</th><th>Uso</th></tr></thead>
        <tbody>
          {usos.map((u) => (
            <tr key={u.alvo} className={cx(selecionar && "cursor-pointer hover:bg-surface")} onClick={() => selecionar?.(u.alvo)} data-testid={`uso-${u.alvo}`}>
              <td>{u.tipo === "apoio" ? `Apoio ${u.alvo}` : `Ligação ${u.alvo}`}</td>
              <td className="font-mono">{kN(u.forca_N)}</td>
              <td className="font-mono">{kNm(u.momento_Nmm)}</td>
              <td className="font-mono text-muted">
                {[u.capacidade_forca_N ? `${kN(u.capacidade_forca_N)} kN` : null, u.capacidade_momento_Nmm ? `${kNm(u.capacidade_momento_Nmm)} kN·m` : null].filter(Boolean).join(" · ")}
              </td>
              <td className={cx("font-mono font-semibold", u.uso > 1 ? "text-err" : u.uso > 0.9 ? "text-warn" : "text-ok")}>
                {pct(u.uso)}{u.uso > 1 ? " ✗" : " ✓"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-muted">Uso = esforço ÷ capacidade (a maior das duas). Na ligação, o maior esforço que ela passa a uma das peças.</p>
    </Secao>
  )
}

export function ResultadosDaPeca({ portico, peca, resultado, caso, documento }: { portico: Portico; peca: Peca; resultado: ResultadoDaPeca; caso: string; documento: string }) {
  const [cursor, definirCursor] = useState<number | null>(null)
  // A seção consultada (s em mm), fixada com um clique num diagrama, digitada ou escolhida.
  const [fixado, definirFixado] = useState<number | null>(null)
  useEffect(() => definirFixado(null), [peca.id])
  return (
    <>
      <Secao titulo={`Corpo livre — ${peca.nome || peca.id}`}>
        <CorpoLivre portico={portico} peca={peca} resultado={resultado} caso={caso} />
        <p className={resultado.residuo_forca < 1e-6 && resultado.residuo_momento < 1e-6 ? "text-[11px] text-ok" : "text-[11px] text-warn"} data-testid="conferencia-corpo-livre">
          ΣF = 0 e ΣM = 0 conferidos (resíduo {resultado.residuo_forca.toExponential(1)}).
        </p>
        <table className="mt-1 w-full text-[12px]" aria-label="Forças das ligações sobre a peça">
          <thead><tr className="text-left text-muted"><th>Nó</th><th>s mm</th><th>Fx kN</th><th>Fy kN</th><th>M kN·m</th></tr></thead>
          <tbody>
            {resultado.forcas_nas_ligacoes.map((f) => (
              <tr key={f.no}><td>{f.no}</td><td className="font-mono">{fmt(f.s)}</td><td className="font-mono">{kN(f.fx)}</td><td className="font-mono">{kN(f.fy)}</td><td className="font-mono">{kNm(f.mz)}</td></tr>
            ))}
          </tbody>
        </table>
      </Secao>
      <Secao titulo="Diagramas ao longo da peça">
        <LeituraNoPonto resultado={resultado} cursor={cursor} fixado={fixado} />
        {(["N", "V", "M", "flecha"] as const).map((g) => (
          <Grafico key={g} titulo={{ N: "Normal N (kN)", V: "Cortante V (kN)", M: "Momento M (kN·m)", flecha: "Flecha δ (mm)" }[g]}
            pontos={resultado.pontos.map((p) => [p.s, g === "M" ? p.M / 1e6 : g === "flecha" ? p.flecha : p[g] / 1000])}
            comprimento={resultado.comprimento} cursor={cursor} aoCursor={definirCursor} invertido={g === "M"}
            fixado={fixado} aoFixar={definirFixado}
            indicativo={g === "flecha" && resultado.secao_padrao} testId={`grafico-${g}`} />
        ))}
      </Secao>
      <ConsultaNaPeca portico={portico} peca={peca} resultado={resultado} caso={caso} documento={documento}
        fixado={fixado} aoFixar={definirFixado} />
      <VerificarNoMontador portico={portico} caso={caso} peca={peca.id} documento={documento} nome={peca.nome || peca.id} />
    </>
  )
}

/**
 * Os esforços no ponto sob o mouse ou, sem ele, na seção fixada. A caixa está sempre ali, do mesmo tamanho: se ela
 * aparecesse só com o mouse no gráfico, empurraria o gráfico para fora do cursor e sumiria em seguida.
 */
function LeituraNoPonto({ resultado, cursor, fixado }: { resultado: ResultadoDaPeca; cursor: number | null; fixado: number | null }) {
  const { t } = useTranslation()
  const s = cursor ?? fixado
  const lido = s == null ? null : leitura(resultado.pontos, s)
  const comTensao = resultado.pontos.some((p) => p.sigma_max_MPa != null)
  const sigma = s != null && comTensao ? valorEm(resultado.pontos, resultado.pontos.map((p) => p.sigma_max_MPa ?? 0), s) : null
  const valor = (texto: string | null | undefined, unidade: string) => (texto == null ? "—" : `${texto} ${unidade}`)
  return (
    <div className="sticky top-0 z-10 mb-1.5 rounded border border-line bg-surface px-2 py-1" data-testid="leitura-nos-graficos">
      <p className="truncate text-[11px] text-muted">
        {t(cursor != null ? "structure.reading.cursor" : fixado != null ? "structure.reading.pinned" : "structure.reading.hint")}
      </p>
      <div className="grid grid-cols-2 gap-x-3">
        <Linha rotulo="s" valor={valor(s == null ? null : fmt(s), "mm")} />
        <Linha rotulo="N" valor={valor(lido && kN(lido.N), "kN")} />
        <Linha rotulo="V" valor={valor(lido && kN(lido.V), "kN")} />
        <Linha rotulo="M" valor={valor(lido && kNm(lido.M), "kN·m")} />
        <Linha rotulo="δ" valor={valor(lido && fmt(lido.flecha), "mm")} />
        {comTensao && <Linha rotulo="σ" valor={valor(sigma == null ? null : fmt(sigma), "MPa")} />}
      </div>
    </div>
  )
}

/** Um nó (ligação ou apoio): as forças que passam por ele e as contas de pino e chapa. */
export function ResultadosDoNo({ portico, caso, no, documento }: { portico: Portico; caso: ResultadoDoCaso; no: string; documento: string }) {
  const forcas = caso.pecas.flatMap((r) => r.forcas_nas_ligacoes.filter((f) => f.no === no).map((f) => ({ ...f, peca: r.peca })))
  const reacao = caso.reacoes.find((r) => r.no === no)
  const nomeDaPeca = (id: string) => (portico.pecas ?? []).find((p) => p.id === id)?.nome || id
  return (
    <>
      <Secao titulo={`Nó ${no} — o que passa por ele`}>
        <table className="w-full text-[12px]" aria-label="Forças no nó" data-testid="forcas-no-no">
          <thead><tr className="text-left text-muted"><th>Sobre</th><th>Fx kN</th><th>Fy kN</th><th>|F| kN</th><th>M kN·m</th></tr></thead>
          <tbody>
            {forcas.map((f) => (
              <tr key={f.peca}><td>{nomeDaPeca(f.peca)}</td><td className="font-mono">{kN(f.fx)}</td><td className="font-mono">{kN(f.fy)}</td>
                <td className="font-mono">{kN(Math.hypot(f.fx, f.fy))}</td><td className="font-mono">{kNm(f.mz)}</td></tr>
            ))}
            {reacao && (
              <tr><td>Apoio {reacao.apoio}</td><td className="font-mono">{kN(reacao.rx)}</td><td className="font-mono">{kN(reacao.ry)}</td>
                <td className="font-mono">{kN(Math.hypot(reacao.rx, reacao.ry))}</td><td className="font-mono">{kNm(reacao.mz)}</td></tr>
            )}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-muted">Cada linha é a força que a ligação faz sobre aquela peça; a peça devolve o oposto (ação e reação).</p>
      </Secao>
      <UsosDasResistencias caso={caso} no={no} />
      <VerificarNoMontador portico={portico} caso={caso.caso} no={no} documento={documento} nome={`nó ${no}`} />
    </>
  )
}

function Grafico({ titulo, pontos, pontos2, comprimento, cursor, aoCursor, fixado, aoFixar, invertido, indicativo, testId }: {
  titulo: string; pontos: [number, number][]; comprimento: number; cursor: number | null; aoCursor: (s: number | null) => void
  /** Segunda curva (envoltória: o menor), em vermelho. */
  pontos2?: [number, number][]
  fixado?: number | null; aoFixar?: (s: number) => void
  invertido?: boolean; indicativo?: boolean; testId: string
}) {
  const W = 300, H = 74, M = 4
  const vals = [...pontos, ...(pontos2 ?? [])].map((p) => p[1])
  const maior = Math.max(1e-12, ...vals.map(Math.abs))
  const max = Math.max(...vals), min = Math.min(...vals)
  const sx = (s: number) => M + (s / (comprimento || 1)) * (W - 2 * M)
  const sy = (v: number) => H / 2 - (invertido ? -1 : 1) * (v / maior) * (H / 2 - 8)
  const area = (pts: [number, number][]) => `M ${sx(0)} ${H / 2} ` + pts.map(([s, v]) => `L ${sx(s)} ${sy(v)}`).join(" ") + ` L ${sx(comprimento)} ${H / 2} Z`
  const ponto = (v: number) => [...pontos, ...(pontos2 ?? [])].find((p) => p[1] === v)
  // Esforço constante: o maior e o menor diferem só no resto da conta, e a marca cairia num ponto qualquer.
  const constante = max - min <= 1e-6 * maior
  // O valor de cada curva sob o cursor, escrito ali mesmo, do lado do eixo em que a curva não está.
  const noCursor = cursor == null ? [] : [pontos, ...(pontos2 ? [pontos2] : [])].map((curva, i) => {
    const v = valorEm(curva.map(([s]) => ({ s })), curva.map((p) => p[1]), cursor)
    return { v, cor: i ? "#e5484d" : "#3e63dd", y: pontos2 ? (i ? H - 3 : 9) : sy(v) <= H / 2 ? H / 2 + 12 : H / 2 - 5 }
  })
  const sDoEvento = (e: { clientX: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.min(Math.max(((e.clientX - r.left) / r.width * W - M) / (W - 2 * M), 0), 1) * comprimento
  }
  const piso = 1e-9 * Math.max(1, maior)
  return (
    <div className="mb-1.5" data-testid={testId}>
      <div className="flex justify-between text-[11px] text-muted">
        <span>{titulo}{indicativo ? " — indicativa (sem seção)" : ""}</span>
        <span className="font-mono" data-testid={`${testId}-extremos`}>
          {max > piso && `máx ${fmt(max)}`}{max > piso && min < -piso && " · "}{min < -piso && `mín ${fmt(min)}`}{max <= piso && min >= -piso && "0"}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className={cx("w-full", aoFixar && "cursor-crosshair")} onPointerLeave={() => aoCursor(null)}
        onPointerMove={(e) => aoCursor(sDoEvento(e))} onClick={(e) => aoFixar?.(sDoEvento(e))}>
        <line x1={M} y1={H / 2} x2={W - M} y2={H / 2} stroke="var(--color-line)" />
        <path d={area(pontos)} fill="#3e63dd" fillOpacity={0.18} stroke="#3e63dd" strokeWidth={1.3} />
        {pontos2 && <path d={area(pontos2)} fill="#e5484d" fillOpacity={0.12} stroke="#e5484d" strokeWidth={1.2} />}
        {!constante && [...(max > piso ? [max] : []), ...(min < -piso ? [min] : [])].map((v) => {
          const q = ponto(v)
          return q ? <circle key={v} cx={sx(q[0])} cy={sy(v)} r={2.5} fill="#e5484d" data-testid={`${testId}-marca`} /> : null
        })}
        {cursor != null && <line x1={sx(cursor)} y1={0} x2={sx(cursor)} y2={H} stroke="var(--color-muted)" strokeDasharray="2 2" />}
        {fixado != null && <line x1={sx(fixado)} y1={0} x2={sx(fixado)} y2={H} stroke="var(--color-accent)" strokeWidth={1.3} />}
        {cursor != null && noCursor.map(({ v, cor, y }, i) => {
          const naDireita = sx(cursor) > W / 2
          return (
            <g key={i} pointerEvents="none">
              <circle cx={sx(cursor)} cy={sy(v)} r={2.5} fill="var(--color-panel)" stroke={cor} strokeWidth={1.3} />
              <text x={sx(cursor) + (naDireita ? -5 : 5)} y={y} fontSize={10} fontWeight={600} textAnchor={naDireita ? "end" : "start"} fill={cor}
                stroke="var(--color-panel)" strokeWidth={3} paintOrder="stroke" data-testid={`${testId}-no-cursor${i ? "-menor" : ""}`}>{fmt(v)}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

type SecaoConsultada = components["schemas"]["SecaoNaViga"]
type EnvoltoriaDaPecaApi = components["schemas"]["EnvoltoriaDaPeca"]

/** As seções que costumam importar: pontas e os extremos de M, V e N. */
function notaveis(resultado: ResultadoDaPeca): [string, number][] {
  const pts = resultado.pontos
  if (!pts.length) return []
  const em = (g: "N" | "V" | "M", maior: boolean) => pts.reduce((a, b) => ((maior ? b[g] > a[g] : b[g] < a[g]) ? b : a))
  // Resto de conta não vira seção notável: só o que passa de 0,5 N ou 0,5 N·m (como nas reações).
  const saida: [string, number][] = [["Ponta i", 0], ["Ponta j", resultado.comprimento]]
  const mMax = em("M", true), mMin = em("M", false)
  if (mMax.M > 500) saida.push([`Maior M (${kNm(mMax.M)} kN·m)`, mMax.s])
  if (mMin.M < -500) saida.push([`Menor M (${kNm(mMin.M)} kN·m)`, mMin.s])
  const v = pts.reduce((a, b) => (Math.abs(b.V) > Math.abs(a.V) ? b : a))
  if (Math.abs(v.V) > 0.5) saida.push([`Maior |V| (${kN(v.V)} kN)`, v.s])
  const n = pts.reduce((a, b) => (Math.abs(b.N) > Math.abs(a.N) ? b : a))
  if (Math.abs(n.N) > 0.5) saida.push([`Maior |N| (${kN(n.N)} kN)`, n.s])
  return saida
}

/** A consulta numa seção da peça: esforços, tensões e fadiga pelo núcleo do original, e o Montador. */
function ConsultaNaPeca({ portico, peca, resultado, caso, documento, fixado, aoFixar }: {
  portico: Portico; peca: Peca; resultado: ResultadoDaPeca; caso: string; documento: string
  fixado: number | null; aoFixar: (s: number | null) => void
}) {
  const [girante, definirGirante] = useState(false)
  const [texto, definirTexto] = useState("")
  useEffect(() => definirTexto(fixado != null ? fmt(fixado / 1000, 6) : ""), [fixado])
  const consulta = useQuery({
    queryKey: ["secao-da-peca", portico, caso, peca.id, fixado, girante],
    queryFn: ({ signal }) => consultaNaPeca({ portico, selecao: caso, peca: peca.id, s_mm: fixado ?? 0, eixo_girante: girante }, signal),
    enabled: fixado != null,
    placeholderData: keepPreviousData,
  })
  const levar = useLevarAoMontador(documento, `${peca.nome || peca.id}, ${caso}`)
  const c: SecaoConsultada | undefined = fixado != null ? consulta.data : undefined
  return (
    <Secao titulo="Consulta numa seção">
      <div className="mb-1.5 flex items-center gap-1 text-[12px]">
        <span className="text-muted">s =</span>
        <input className="h-7 w-20 rounded border border-line bg-surface px-1.5 text-right font-mono text-[12px]" value={texto} inputMode="decimal"
          data-testid="s-da-consulta" placeholder="clique" aria-label="Posição da seção ao longo da peça (m)"
          onChange={(e) => definirTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            const s = Number(texto.replace(",", "."))
            if (Number.isFinite(s)) aoFixar(Math.min(Math.max(s * 1000, 0), resultado.comprimento))
          }} />
        <span className="text-muted">m</span>
        <select className="ml-auto h-7 max-w-[160px] rounded border border-line bg-surface px-1 text-[11.5px]" value=""
          onChange={(e) => e.target.value && aoFixar(Number(e.target.value))} data-testid="secoes-notaveis-da-peca">
          <option value="">Seções notáveis…</option>
          {notaveis(resultado).map(([rotulo, s]) => <option key={rotulo} value={s}>{rotulo}</option>)}
        </select>
      </div>
      {fixado == null && <p className="text-[11.5px] text-muted">Clique num diagrama acima, digite s (de {peca.no_i} para {peca.no_j}) ou escolha uma seção notável.</p>}
      {consulta.isError && fixado != null && <p className="text-[11.5px] text-err">{consulta.error.message}</p>}
      {c && (
        <>
          <table className="w-full font-mono text-[12px]" data-testid="valores-da-consulta-da-peca">
            <tbody>
              {([["s", c.x_m, "m"], ["N", c.N_kN, "kN"], ["V", c.V_kN, "kN"], ["M", c.M_kNm, "kN·m"], ["T", c.T_kNm, "kN·m"],
                ["Flecha", c.flecha_mm, "mm"], ["σ", c.sigma_MPa, "MPa"], ["τ", c.tau_MPa, "MPa"],
                ["von Mises", c.von_mises_MPa, "MPa"]] as const).map(([r, v, u]) => (
                <tr key={r} data-testid={`consulta-peca-${r}`}><td className="font-sans text-muted">{r}</td><td className="text-right">{fmt(v)}</td><td className="pl-1 text-[11px] text-muted">{u}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-0.5 text-[11px] text-muted">Ponto governante: {c.ponto.toLowerCase()}. Tensões pelo núcleo do programa original, com a seção da peça.</p>
          <label className="mt-1.5 flex items-center gap-1.5 text-[12px]" title="Eixo girando: cada fibra passa por tração e compressão a cada volta.">
            <input type="checkbox" checked={girante} onChange={(e) => definirGirante(e.target.checked)} data-testid="peca-girante" />
            A peça gira (eixo): fadiga
          </label>
          {girante && (
            <p className="text-[11.5px] font-mono" data-testid="fadiga-da-peca">
              σa {fmt(c.sigma_alternada_MPa)} · σm {fmt(c.sigma_media_MPa)} · τ {fmt(c.tau_torcao_MPa)} MPa
            </p>
          )}
          <div className="mt-2 space-y-1" data-testid="consulta-ao-montador">
            <div className="text-[11.5px] font-semibold">Dimensionar esta seção no Montador</div>
            {levar.motivo && <p className="text-[11px] text-warn">{levar.motivo}</p>}
            {(c.montador ?? []).map((v) => (
              <div key={v.modelo}>
                <Botao className="w-full justify-between" disabled={levar.isPending || !!levar.motivo}
                  title={levar.motivo ?? undefined} onClick={() => levar.mutate(v)} data-testid={`consulta-montador-${v.modelo}`}>
                  {v.rotulo} <ExternalLink size={12} />
                </Botao>
                <p className="mt-0.5 text-[11px] text-muted">{v.explicacao}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </Secao>
  )
}

/** Na envoltória: o maior (azul) e o menor (vermelho) de cada esforço ao longo da peça. */
export function EnvoltoriaDaPeca({ peca, envoltoria }: { peca: Peca; envoltoria: EnvoltoriaDaPecaApi }) {
  const { t } = useTranslation()
  const [cursor, definirCursor] = useState<number | null>(null)
  const s = envoltoria.s
  const L = s[s.length - 1] ?? 0
  const curva = (vs: number[], k: number) => s.map((x, i) => [x, (vs[i] ?? 0) / k] as [number, number])
  return (
    <Secao titulo={`Envoltória — ${peca.nome || peca.id}`}>
      <p className="sticky top-0 z-10 mb-1.5 truncate rounded border border-line bg-surface px-2 py-1 text-[11.5px] text-muted" data-testid="leitura-da-envoltoria">
        {cursor == null ? t("structure.reading.envelopeHint") : `s = ${fmt(cursor)} mm`}
      </p>
      {([["N", "Normal N (kN)", 1000], ["V", "Cortante V (kN)", 1000], ["M", "Momento M (kN·m)", 1e6], ["flecha", "Flecha δ (mm)", 1]] as const).map(([g, titulo, k]) => (
        <Grafico key={g} titulo={titulo} pontos={curva(envoltoria[`${g}_max`], k)} pontos2={curva(envoltoria[`${g}_min`], k)}
          comprimento={L} cursor={cursor} aoCursor={definirCursor} invertido={g === "M"} testId={`envoltoria-${g}`} />
      ))}
      <p className="text-[11px] text-muted">Azul: o maior; vermelho: o menor, ponto a ponto entre as combinações. Para consultar uma seção, escolha uma combinação.</p>
    </Secao>
  )
}

/** O texto do desenho continua legível por cima de uma seta. */
const CONTORNO = { stroke: "var(--color-panel)", strokeWidth: 3, paintOrder: "stroke" } as const

/** A peça isolada e na horizontal, com as forças das ligações (verde) e as cargas próprias (vermelho). */
function CorpoLivre({ portico, peca, resultado, caso }: { portico: Portico; peca: Peca; resultado: ResultadoDaPeca; caso: string }) {
  // A margem cabe a maior seta (50) deitada na ponta da peça, com o valor escrito.
  const W = 300, H = 140, M = 56, y = H / 2
  const l = resultado.comprimento || 1
  const { c, sn } = pontoNaPeca(portico, peca, 0)
  const sx = (s: number) => M + (s / l) * (W - 2 * M)
  // global → local da peça (x ao longo, y perpendicular), depois tela (y para baixo)
  const paraTela = (fx: number, fy: number) => { const ax = fx * c + fy * sn, ay = -fx * sn + fy * c; return [ax, -ay] as const }
  const cargas = (portico.cargas ?? []).filter((k) => k.peca === peca.id && (k.caso ?? "C1") === caso)
  const todas = [...resultado.forcas_nas_ligacoes.map((f) => Math.hypot(f.fx, f.fy)),
    ...cargas.map((k) => (k.tipo === "forca" ? Math.hypot(k.fx ?? 0, k.fy ?? 0) : 0))]
  const maior = Math.max(1e-9, ...todas)
  /** Por onde a seta passa na tela: da cauda (qx, qy) à ponta (px, py), e a extremidade longe da peça (fora, alto). */
  const caminho = (s: number, fx: number, fy: number) => {
    const f = Math.hypot(fx, fy)
    if (f < maior * 1e-6) return null
    const [dx, dy] = paraTela(fx / f, fy / f)
    const comp = 16 + 34 * (f / maior)
    // Na ponta tracionada a seta sai da peça; nos outros casos, chega nela.
    const puxa = (s <= l * 1e-6 && dx < -0.35) || (s >= l * (1 - 1e-6) && dx > 0.35)
    const px = sx(s) + (puxa ? dx * comp : 0), py = y + (puxa ? dy * comp : 0), qx = px - dx * comp, qy = py - dy * comp
    return { dx, dy, px, py, qx, qy, fora: puxa ? px : qx, alto: puxa ? py : qy }
  }
  const seta = (s: number, fx: number, fy: number, cor: string, texto: string, chave: string) => {
    const c = caminho(s, fx, fy)
    if (!c) return null
    const { dx, dy, px, py, qx, qy, fora, alto } = c
    // O valor fica na extremidade de fora: ao lado da seta em pé; acima ou abaixo da deitada.
    const rotulo = Math.abs(dx) <= 0.35
      ? { x: fora + (dx > 0 ? -4 : 4), y: alto + (dy > 0 ? -3 : 11), textAnchor: dx > 0 ? "end" as const : "start" as const }
      : { x: Math.min(Math.max(fora, 24), W - 24), y: alto + (alto < y ? -6 : 13), textAnchor: "middle" as const }
    return (
      <g key={chave}>
        <line x1={qx} y1={qy} x2={px - dx * 5} y2={py - dy * 5} stroke={cor} strokeWidth={2} />
        <polygon points={`${px},${py} ${px - dx * 9 - dy * 4},${py - dy * 9 + dx * 4} ${px - dx * 9 + dy * 4},${py - dy * 9 - dx * 4}`} fill={cor} />
        <text {...rotulo} {...CONTORNO} fontSize={10} fill={cor} data-testid={`corpo-livre-${chave}`}>{texto}</text>
      </g>
    )
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" data-testid="corpo-livre">
      <line x1={sx(0)} y1={y} x2={sx(l)} y2={y} stroke="var(--color-text)" strokeWidth={5} strokeLinecap="round" />
      {resultado.forcas_nas_ligacoes.map((f) => (
        <g key={f.no}>
          {seta(f.s, f.fx, f.fy, "#30a46c", `${kN(Math.hypot(f.fx, f.fy))} kN`, `l-${f.no}`)}
          {Math.abs(f.mz) > 1 && <text x={sx(f.s)} y={y + 30} {...CONTORNO} fontSize={10} fill="#30a46c" textAnchor="middle" data-testid={`corpo-livre-m-${f.no}`}>↺ {kNm(f.mz)} kN·m</text>}
          {/* o nome do nó, junto dele e do lado em que a seta não está */}
          <text x={sx(f.s)} y={(caminho(f.s, f.fx, f.fy)?.alto ?? H) < y ? y + 15 : y - 8} {...CONTORNO} fontSize={10} fill="var(--color-muted)" textAnchor="middle">{f.no}</text>
        </g>
      ))}
      {cargas.map((k) => k.tipo === "forca"
        ? seta(k.s ?? 0, k.fx ?? 0, k.fy ?? 0, "#e5484d", `${kN(Math.hypot(k.fx ?? 0, k.fy ?? 0))} kN`, k.id)
        : k.tipo === "momento"
          ? <text key={k.id} x={sx(k.s ?? 0)} y={y - 12} fontSize={10} fill="#e5484d" textAnchor="middle">↺ {kNm(k.mz ?? 0)} kN·m</text>
          : k.tipo === "torque" ? null : <rect key={k.id} x={sx(k.a ?? 0)} y={y - 10} width={Math.max(1, sx(k.b ?? l) - sx(k.a ?? 0))} height={6} fill="#e5484d" opacity={0.35} />)}
    </svg>
  )
}
