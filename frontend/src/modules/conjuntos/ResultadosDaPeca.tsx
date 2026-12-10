/**
 * Modo Forças, painel da direita: sem seleção, o resumo (reações e esforços máximos por peça);
 * com uma peça selecionada, o corpo livre dela e os diagramas N, V, M e flecha com cursor.
 */
import { useState } from "react"

import { cx, Linha, Secao } from "@/components/ui"

import { VerificarNoMontador } from "./VerificarNoMontador"

import {
  fmt, kN, kNm, NOME_DO_APOIO, pontoNaPeca, type Peca, type Portico, type ResultadoDaPeca, type ResultadoDoCaso,
} from "./lib/portico"

export function ResumoDasForcas({ portico, caso, selecionar }: { portico: Portico; caso: ResultadoDoCaso; selecionar: (id: string) => void }) {
  const nomeDaPeca = (id: string) => (portico.pecas ?? []).find((p) => p.id === id)?.nome || id
  return (
    <>
      <UsosDasResistencias caso={caso} selecionar={selecionar} />
      <Secao titulo="Reações nos apoios">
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
      </Secao>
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
  const ponto = cursor == null ? null : resultado.pontos.reduce((a, b) => (Math.abs(b.s - cursor) < Math.abs(a.s - cursor) ? b : a))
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
        {ponto && (
          <div className="mb-1 grid grid-cols-2 gap-x-3 rounded bg-surface px-2 py-1 text-[11.5px]">
            <Linha rotulo="s" valor={`${fmt(ponto.s)} mm`} />
            <Linha rotulo="N" valor={`${kN(ponto.N)} kN`} />
            <Linha rotulo="V" valor={`${kN(ponto.V)} kN`} />
            <Linha rotulo="M" valor={`${kNm(ponto.M)} kN·m`} />
            <Linha rotulo="δ" valor={`${fmt(ponto.flecha)} mm`} />
            {ponto.sigma_max_MPa != null && <Linha rotulo="σ" valor={`${fmt(ponto.sigma_max_MPa)} MPa`} />}
          </div>
        )}
        {(["N", "V", "M", "flecha"] as const).map((g) => (
          <Grafico key={g} titulo={{ N: "Normal N (kN)", V: "Cortante V (kN)", M: "Momento M (kN·m)", flecha: "Flecha δ (mm)" }[g]}
            pontos={resultado.pontos.map((p) => [p.s, g === "M" ? p.M / 1e6 : g === "flecha" ? p.flecha : p[g] / 1000])}
            comprimento={resultado.comprimento} cursor={cursor} aoCursor={definirCursor} invertido={g === "M"}
            indicativo={g === "flecha" && resultado.secao_padrao} testId={`grafico-${g}`} />
        ))}
      </Secao>
      <VerificarNoMontador portico={portico} caso={caso} peca={peca.id} documento={documento} nome={peca.nome || peca.id} />
    </>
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

function Grafico({ titulo, pontos, comprimento, cursor, aoCursor, invertido, indicativo, testId }: {
  titulo: string; pontos: [number, number][]; comprimento: number; cursor: number | null; aoCursor: (s: number | null) => void
  invertido?: boolean; indicativo?: boolean; testId: string
}) {
  const W = 300, H = 74, M = 4
  const vals = pontos.map((p) => p[1])
  const maior = Math.max(1e-12, ...vals.map(Math.abs))
  const ext = vals.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
  const sx = (s: number) => M + (s / (comprimento || 1)) * (W - 2 * M)
  const sy = (v: number) => H / 2 - (invertido ? -1 : 1) * (v / maior) * (H / 2 - 8)
  const caminho = `M ${sx(0)} ${H / 2} ` + pontos.map(([s, v]) => `L ${sx(s)} ${sy(v)}`).join(" ") + ` L ${sx(comprimento)} ${H / 2} Z`
  const iExt = vals.indexOf(ext)
  return (
    <div className="mb-1.5" data-testid={testId}>
      <div className="flex justify-between text-[11px] text-muted">
        <span>{titulo}{indicativo ? " — indicativa (sem seção)" : ""}</span>
        <span className="font-mono">máx {fmt(ext)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onPointerLeave={() => aoCursor(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          aoCursor(Math.min(Math.max(((e.clientX - r.left) / r.width * W - M) / (W - 2 * M), 0), 1) * comprimento)
        }}>
        <line x1={M} y1={H / 2} x2={W - M} y2={H / 2} stroke="var(--color-line)" />
        <path d={caminho} fill="#3e63dd" fillOpacity={0.18} stroke="#3e63dd" strokeWidth={1.3} />
        {iExt >= 0 && pontos[iExt] && <circle cx={sx(pontos[iExt]![0])} cy={sy(ext)} r={2.5} fill="#e5484d" />}
        {cursor != null && <line x1={sx(cursor)} y1={0} x2={sx(cursor)} y2={H} stroke="var(--color-muted)" strokeDasharray="2 2" />}
      </svg>
    </div>
  )
}

/** A peça isolada e na horizontal, com as forças das ligações (verde) e as cargas próprias (vermelho). */
function CorpoLivre({ portico, peca, resultado, caso }: { portico: Portico; peca: Peca; resultado: ResultadoDaPeca; caso: string }) {
  const W = 300, H = 140, M = 30, y = H / 2
  const l = resultado.comprimento || 1
  const { c, sn } = pontoNaPeca(portico, peca, 0)
  const sx = (s: number) => M + (s / l) * (W - 2 * M)
  // global → local da peça (x ao longo, y perpendicular), depois tela (y para baixo)
  const paraTela = (fx: number, fy: number) => { const ax = fx * c + fy * sn, ay = -fx * sn + fy * c; return [ax, -ay] as const }
  const cargas = (portico.cargas ?? []).filter((k) => k.peca === peca.id && (k.caso ?? "C1") === caso)
  const todas = [...resultado.forcas_nas_ligacoes.map((f) => Math.hypot(f.fx, f.fy)),
    ...cargas.map((k) => (k.tipo === "forca" ? Math.hypot(k.fx ?? 0, k.fy ?? 0) : 0))]
  const maior = Math.max(1e-9, ...todas)
  const seta = (s: number, fx: number, fy: number, cor: string, texto: string, chave: string) => {
    const f = Math.hypot(fx, fy)
    if (f < maior * 1e-6) return null
    const [dx, dy] = paraTela(fx / f, fy / f)
    const comp = 16 + 34 * (f / maior)
    const px = sx(s), py = y, qx = px - dx * comp, qy = py - dy * comp
    return (
      <g key={chave}>
        <line x1={qx} y1={qy} x2={px - dx * 5} y2={py - dy * 5} stroke={cor} strokeWidth={2} />
        <polygon points={`${px},${py} ${px - dx * 9 - dy * 4},${py - dy * 9 + dx * 4} ${px - dx * 9 + dy * 4},${py - dy * 9 - dx * 4}`} fill={cor} />
        <text x={qx + (dx > 0 ? -4 : 4)} y={qy + (dy > 0 ? -3 : 11)} fontSize={10} fill={cor} textAnchor={dx > 0 ? "end" : "start"}>{texto}</text>
      </g>
    )
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" data-testid="corpo-livre">
      <line x1={sx(0)} y1={y} x2={sx(l)} y2={y} stroke="var(--color-text)" strokeWidth={5} strokeLinecap="round" />
      {resultado.forcas_nas_ligacoes.map((f) => (
        <g key={f.no}>
          {seta(f.s, f.fx, f.fy, "#30a46c", `${kN(Math.hypot(f.fx, f.fy))} kN`, `l-${f.no}`)}
          {Math.abs(f.mz) > 1 && <text x={sx(f.s)} y={y + 30} fontSize={10} fill="#30a46c" textAnchor="middle">↺ {kNm(f.mz)} kN·m</text>}
          <text x={sx(f.s)} y={y - 46} fontSize={10} fill="var(--color-muted)" textAnchor="middle">{f.no}</text>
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
