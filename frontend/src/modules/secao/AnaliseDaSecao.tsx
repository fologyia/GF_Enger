/**
 * Modo Análise da seção: os esforços, o mapa de tensões (a figura do original), os cartões, as
 * verificações contra o escoamento, o cisalhamento nas junções e os pontos de análise do esboço.
 * Extraído de `_tensoes` em `components/desenhar_secao_ui.py`; a conta é do núcleo (malha).
 */
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { cx, Vazio } from "@/components/ui"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"
import { tensoesDaSecao, type EsforcosDaSecao } from "@/services/api"

import { type TipoDeMapa } from "./lib/campo"
import { MapaDeTensoes } from "./MapaDeTensoes"

const MAPAS = ["σ normal", "τ cisalhamento", "von Mises"] as const
const TIPO: Record<(typeof MAPAS)[number], TipoDeMapa> = { "σ normal": "sigma", "τ cisalhamento": "tau", "von Mises": "mises" }

function pontosDoMapa(linhas: Record<string, unknown>[]) {
  return linhas.flatMap((l) => {
    const x = l["x (mm)"], y = l["y (mm)"]
    return typeof x === "number" && typeof y === "number" ? [{ nome: String(l["Ponto"] ?? ""), x, y }] : []
  })
}
const PADRAO: EsforcosDaSecao = {
  n: 0, mx: 10, my: 0, t: 0, vx: 0, vy: 0, pelo: "Centro de cisalhamento", fy: 250, fs: 1.5,
}
const CAMPOS: [keyof EsforcosDaSecao, string, string][] = [
  ["n", "N (força normal, tração +)", "kN"],
  ["mx", "Mx (momento em x)", "kN·m"],
  ["my", "My (momento em y)", "kN·m"],
  ["t", "T (torção)", "kN·m"],
  ["vx", "Vx (cortante em x)", "kN"],
  ["vy", "Vy (cortante em y)", "kN"],
  ["fy", "f_y", "MPa"],
  ["fs", "FS", ""],
]

function Tabela({ titulo, linhas, legenda }: { titulo: string; linhas: Record<string, unknown>[]; legenda?: string }) {
  if (!linhas.length) return null
  const colunas = Object.keys(linhas[0] as object)
  return (
    <section className="rounded-md border border-line bg-panel p-3">
      <h3 className="mb-1 text-[12px] font-semibold">{titulo}</h3>
      <table className="w-full text-[12px]">
        <thead><tr className="text-left text-[11px] text-muted">{colunas.map((c) => <th key={c} className="font-medium">{c}</th>)}</tr></thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} className="border-t border-line">
              {colunas.map((c) => {
                const v = l[c]
                return <td key={c} className="py-1 pr-2 font-mono">{typeof v === "number" ? v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : String(v ?? "—")}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {legenda && <p className="mt-1.5 text-[11.5px] text-muted">{legenda}</p>}
    </section>
  )
}

export function AnaliseDaSecao({ esboco }: { esboco: Record<string, unknown> | null }) {
  const [esforcos, definirEsforcos] = useState<EsforcosDaSecao>(PADRAO)
  const [mapa, escolherMapa] = useState<(typeof MAPAS)[number]>("σ normal")
  const [figuraOriginal, definirFiguraOriginal] = useState(false)
  const conta = useQuery({
    queryKey: ["tensoes-da-secao", esboco, esforcos],
    queryFn: ({ signal }) => tensoesDaSecao(esboco!, esforcos, signal),
    enabled: !!esboco,
    placeholderData: (anterior) => anterior,
    retry: false,
  })
  if (!esboco) return <Vazio titulo="Sem seção">Desenhe ou abra uma seção no modo Geometria.</Vazio>
  const r = conta.data
  return (
    <div className="grid h-full min-h-0 grid-cols-[260px_minmax(0,1fr)]">
      <aside className="min-h-0 overflow-y-auto border-r border-line bg-panel p-3" aria-label="Esforços na seção">
        <h3 className="mb-1 text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">Esforços</h3>
        {CAMPOS.map(([chave, rotulo, unidade]) => (
          <CampoDeValor key={chave} rotulo={rotulo} unidade={unidade} valor={esforcos[chave] as number}
            testId={`esforco-${chave}`}
            aoConfirmar={(v) => v != null && definirEsforcos((e) => ({ ...e, [chave]: v }))} />
        ))}
        <label className="mt-1 block text-[11px] text-muted">O cortante passa pelo
          <select className="mt-0.5 h-7 w-full rounded border border-line bg-surface px-1 text-[12px] text-text" value={esforcos.pelo}
            onChange={(e) => definirEsforcos((x) => ({ ...x, pelo: e.target.value as EsforcosDaSecao["pelo"] }))}>
            <option>Centro de cisalhamento</option>
            <option>Centro de gravidade</option>
          </select>
        </label>
        <p className="mt-2 text-[11px] text-muted">Tensões elásticas da seção, sem flambagem; o cortante é distribuído pela malha (Saint-Venant).</p>
      </aside>
      <div className="min-h-0 overflow-y-auto p-4">
        {conta.isError && <p className="mb-2 text-[12px] text-err">{conta.error.message}</p>}
        {!r ? <Vazio titulo={conta.isFetching ? "Calculando…" : "Sem resultado"} /> : (
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <section className="rounded-md border border-line bg-panel p-3">
                <div className="mb-2 flex items-center gap-2">
                  <div role="tablist" aria-label="Mapa" className="flex gap-0.5">
                    {MAPAS.map((m) => (
                      <button key={m} type="button" role="tab" aria-selected={mapa === m} onClick={() => escolherMapa(m)}
                        className={cx("h-7 rounded px-2.5 text-[12px]", mapa === m ? "bg-surface-2 font-semibold" : "text-muted hover:text-text")}>{m}</button>
                    ))}
                  </div>
                  <label className="ml-auto flex items-center gap-1 text-[11px] text-muted" title="A figura do memorial, como o programa antigo desenhava">
                    <input type="checkbox" checked={figuraOriginal} onChange={(e) => definirFiguraOriginal(e.target.checked)} data-testid="figura-original" />
                    Figura do memorial
                  </label>
                </div>
                {figuraOriginal ? (
                  <img src={r.figuras[mapa]?.png} alt={`Mapa de ${mapa}`} className="mx-auto max-w-full rounded bg-white" data-testid="figura-de-tensoes" />
                ) : (
                  <MapaDeTensoes campo={r.campo} tipo={TIPO[mapa]} pontos={pontosDoMapa(r.pontos)} />
                )}
                <p className="mt-1 text-[11.5px] text-muted">
                  {figuraOriginal ? r.figuras[mapa]?.legenda
                    : "Valores interpolados nos nós da malha, recortados pela geometria exata. Roda do mouse aproxima, arrastar move, duplo clique enquadra; parado sobre a seção, lê σ, τ e von Mises."}
                </p>
              </section>
              <section className="grid content-start gap-1.5 sm:grid-cols-2" data-testid="cartoes-de-tensao">
                {r.cartoes.map((c) => {
                  // f_y ÷ von Mises sozinho não diz se atende: compara com o coeficiente pedido.
                  const pedido = c.rotulo.startsWith("f_y ÷") ? Number(r.esforcos.fs) : null
                  const razao = Number(String(c.valor).replace(/\./g, "").replace(",", "."))
                  const falta = pedido !== null && Number.isFinite(razao) && razao < pedido
                  return (
                    <div key={c.rotulo} className={cx("rounded border bg-panel px-2 py-1", falta ? "border-err" : "border-line")} title={c.ajuda}>
                      <div className="text-[10.5px] text-muted">{c.rotulo}</div>
                      <div className={cx("font-mono text-[13px] font-semibold", falta && "text-err")}>{c.valor} <span className="font-sans text-[11px] font-normal text-muted">{c.unidade}</span></div>
                      {pedido !== null && Number.isFinite(pedido) && (
                        <div className={cx("text-[10.5px]", falta ? "text-err" : "text-muted")} data-testid="coeficiente-pedido">
                          pede {pedido.toLocaleString("pt-BR")}{falta ? ": não atende" : ": atende"}
                        </div>
                      )}
                    </div>
                  )
                })}
              </section>
            </div>
            {[...r.avisos, ...r.avisos_da_norma].map((a) => <p key={a} className="text-[12px] text-warn">{a}</p>)}
            <section className="rounded-md border border-line bg-panel p-3">
              <h3 className="mb-1 text-[12px] font-semibold">Verificações</h3>
              <table className="w-full text-[12px]" data-testid="verificacoes-de-tensao">
                <thead><tr className="text-left text-[11px] text-muted"><th className="font-medium">Verificação</th><th className="font-medium">Solicitante</th><th className="font-medium">Resistente</th><th className="font-medium">Uso</th><th className="font-medium">Situação</th><th className="font-medium">Referência</th></tr></thead>
                <tbody>
                  {r.verificacoes.map((v, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="py-1 pr-2">{String(v.nome)}<div className="font-mono text-[10.5px] text-muted">{String(v.formula ?? "")}</div></td>
                      <td className="font-mono">{typeof v.solicitante === "number" ? v.solicitante.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "—"} {String(v.unidade)}</td>
                      <td className="font-mono">{typeof v.resistente === "number" ? v.resistente.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "—"}</td>
                      <td className="font-mono">{typeof v.aproveitamento === "number" ? `${(v.aproveitamento * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %` : "—"}</td>
                      <td className={cx(v.status === "OK" ? "text-ok" : "text-err")}>{String(v.status)}</td>
                      <td className="text-muted">{String(v.referencia)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <Tabela titulo="Cisalhamento nas junções (para a solda)" linhas={r.juncoes}
              legenda="q = V·Q/I na altura onde a largura pula: o fluxo que a solda entre as partes precisa levar." />
            <Tabela titulo="Nos pontos de análise" linhas={r.pontos}
              legenda="Valores da malha no ponto K mais próximo: a conferência do que o Montador calcula ali." />
          </div>
        )}
      </div>
    </div>
  )
}
