/**
 * Adendo A, P3: a solução global no modo Avançado. Mostra o valor da incógnita na trajetória, quem
 * governa (critério, peça, região e caso), U = S/R de cada condição com o rastreamento de S, as
 * curvas de utilização e a comparação com uma referência A guardada.
 */
import { lazy, Suspense, useState } from "react"

import { Botao, cx, Secao } from "@/components/ui"
import type { ResultadoDoConjunto } from "@/services/api"
import type { components } from "@/types/api"

import type { Conjunto } from "./lib/conjunto"

const Grafico = lazy(() => import("@/modules/formula-studio/GraficoDeExploracao"))

type Capacidade = components["schemas"]["Capacidade"]
type Condicao = components["schemas"]["LimiteDoCriterio"]
export interface Referencia { conjunto: Conjunto; capacidade: Capacidade }

const num = (v: number, casas = 4) => new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: casas }).format(v)
const naTela = (v: number, unidade: string) => (unidade === "N·mm" ? `${num(v / 1e6)} kN·m` : `${num(v / 1e3)} kN`)
const nomeDoParametro = (p: string | null | undefined) => (p === "lambda" ? "λ" : p ?? "")

/** "chapaA (Esmagamento da chapa A), caso c1". */
function quem(cap: Capacidade, nomeDoCaso: Record<string, string>): string {
  const ativos = cap.condicoes.filter((k) => k.ativo)
  if (!ativos.length) return "nenhum critério"
  return ativos.map((k) => `${k.instancia} (${k.condicao}), ${nomeDoCaso[k.caso] ?? k.caso}`).join("; ")
}

export function CapacidadeDoConjunto({ conjunto, resultado, referencia, guardar, restaurar }: {
  conjunto: Conjunto; resultado: ResultadoDoConjunto; referencia: Referencia | null
  guardar: (r: Referencia) => void; restaurar: () => void
}) {
  const cap = resultado.capacidade
  const [aberta, abrir] = useState<string | null>(null)
  if (!cap) return null
  const nomeDoCaso = Object.fromEntries(conjunto.casos.map((k) => [k.id, k.nome]))
  const t = nomeDoParametro(cap.parametro)
  const unidadeDaFonte = (id: string) => (conjunto.fontes.find((f) => f.id === id)?.tipo === "momento" ? "N·mm" : "N")
  const total = Object.entries(cap.fontes ?? {}).filter(([id]) => unidadeDaFonte(id) === "N").reduce((s, [, v]) => s + v, 0)
  const nomeDoCriterio = Object.fromEntries(conjunto.criterios.map((k) => [k.id, k.condicao]))

  return (
    <>
      <Secao titulo={cap.parametro ? `Solução global — ${cap.objetivo === "minimo" ? "mínimo" : "máximo"} de ${t}` : "Verificação nos valores dados"}>
        <div data-testid="capacidade" className="space-y-1 text-[12px]">
          {cap.parametro && (
            <p className="text-[14px]">
              <b data-testid="valor-da-trajetoria">{cap.valor != null ? `${t} = ${num(cap.valor)}` : `sem ${t} admissível`}</b>
              {cap.de != null || cap.ate != null ? (
                <span className="ml-2 text-[12px] text-muted">
                  trecho admissível: {cap.de != null ? num(cap.de) : "−∞"} ≤ {t} ≤ {cap.ate != null ? num(cap.ate) : "∞"}
                </span>
              ) : null}
            </p>
          )}
          <p>Governa: <b data-testid="governante">{quem(cap, nomeDoCaso)}</b></p>
          {Object.keys(cap.fontes ?? {}).length > 0 && (
            <p className="text-muted">
              Ações {cap.parametro ? "na solução" : ""}: {Object.entries(cap.fontes ?? {}).map(([id, v]) => `${id} = ${naTela(v, unidadeDaFonte(id))}`).join(" · ")}
              {total > 0 && <> · <span data-testid="total-das-acoes">total {naTela(total, "N")}</span></>}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1 pt-1">
            <Botao onClick={() => guardar({ conjunto, capacidade: cap })} data-testid="guardar-referencia">Guardar como A</Botao>
            {referencia && <Botao onClick={restaurar} data-testid="restaurar-referencia">Voltar para A</Botao>}
          </div>
        </div>
      </Secao>

      {referencia && <Comparacao a={referencia.capacidade} b={cap} nomeDoCaso={nomeDoCaso} nomeDoCriterio={nomeDoCriterio} />}

      <Secao titulo="Condições por critério, peça e caso (U = S/R)">
        <table className="w-full border-collapse text-[12px]" aria-label="Condições" data-testid="tabela-de-condicoes">
          <thead>
            <tr className="text-left text-muted">
              <th>Critério</th><th>Peça</th><th>Caso</th><th>S</th><th>R</th><th className="w-32">U</th>{cap.parametro && <th>Admissível</th>}
            </tr>
          </thead>
          <tbody>
            {cap.condicoes.map((k) => {
              const chave = `${k.criterio}-${k.caso}`
              return [
                <tr key={chave} data-testid={`condicao-${chave}`} data-ativo={k.ativo ? "sim" : "nao"}
                  onClick={() => abrir(aberta === chave ? null : chave)} title="Clique para ver de onde vem S"
                  className={cx("cursor-pointer hover:bg-surface", k.ativo && "bg-accent-soft font-semibold")}>
                  <td>{k.criterio} <span className="font-normal text-muted">{k.condicao}</span></td>
                  <td>{k.instancia}{k.regiao ? `/${k.regiao}` : ""}</td>
                  <td>{nomeDoCaso[k.caso] ?? k.caso}</td>
                  <td className="font-mono">{k.solicitacao != null ? naTela(k.solicitacao, k.unidade) : "—"}</td>
                  <td className="font-mono">{naTela(k.limite, k.unidade)}</td>
                  <td><Barra u={k.utilizacao} /></td>
                  {cap.parametro && <td className="font-mono">{faixa(k, t)}</td>}
                </tr>,
                aberta === chave && (
                  <tr key={`${chave}-trilha`}>
                    <td colSpan={7} className="bg-surface px-2 py-1 text-[11.5px]" data-testid={`trilha-${chave}`}>
                      {k.trilha.map((linha) => <p key={linha}>{linha}</p>)}
                    </td>
                  </tr>
                ),
              ]
            })}
          </tbody>
        </table>
      </Secao>

      {cap.parametro && cap.curvas.length > 0 && (
        <Secao titulo={`Utilização ao longo de ${t}`}>
          <div data-testid="curvas-de-utilizacao">
            <Suspense fallback={<p className="text-[12px] text-muted">Carregando o gráfico…</p>}>
              <Grafico titulo="Utilização" limite dados={{
                x: t, y: "U = S/R",
                series: cap.curvas.map((k) => ({
                  nome: `${k.criterio} ${nomeDoCriterio[k.criterio] ?? ""}${conjunto.casos.length > 1 ? ` (${nomeDoCaso[k.caso] ?? k.caso})` : ""}`,
                  pontos: k.x.map((x, j) => [x, k.u[j]!] as [number, number]),
                })),
              }} />
            </Suspense>
          </div>
        </Secao>
      )}
    </>
  )
}

function faixa(k: Condicao, t: string): string {
  if (!k.admissivel) return "nenhum"
  if (k.de == null && k.ate == null) return "qualquer"
  if (k.de == null) return `${t} ≤ ${num(k.ate!)}`
  if (k.ate == null) return `${t} ≥ ${num(k.de)}`
  return `${num(k.de)} … ${num(k.ate)}`
}

function Barra({ u }: { u: number | null | undefined }) {
  if (u == null) return <span className="text-muted">—</span>
  const cor = u > 1 + 1e-6 ? "bg-err" : u >= 0.999 ? "bg-warn" : "bg-ok"
  return (
    <div className="flex items-center gap-1.5">
      <div className="h-1.5 w-16 overflow-hidden rounded bg-surface-2">
        <div className={cx("h-full", cor)} style={{ width: `${Math.min(u, 1) * 100}%` }} />
      </div>
      <span className="font-mono">{num(u, 3)}</span>
    </div>
  )
}

/** A contra B: valor da incógnita, governante e U de cada condição. */
function Comparacao({ a, b, nomeDoCaso, nomeDoCriterio }: {
  a: Capacidade; b: Capacidade; nomeDoCaso: Record<string, string>; nomeDoCriterio: Record<string, string>
}) {
  const ga = a.governantes.join(", "), gb = b.governantes.join(", ")
  const mudou = ga !== gb
  const chaves = [...new Set([...a.condicoes, ...b.condicoes].map((k) => `${k.criterio}|${k.caso}`))]
  const u = (cap: Capacidade, chave: string) => cap.condicoes.find((k) => `${k.criterio}|${k.caso}` === chave)?.utilizacao
  const t = nomeDoParametro(b.parametro ?? a.parametro)
  return (
    <Secao titulo="Comparação com a referência A">
      <div className="text-[12px]" data-testid="comparacao">
        <table className="w-full border-collapse" aria-label="Comparação A e atual">
          <thead><tr className="text-left text-muted"><th /><th>A</th><th>Atual</th></tr></thead>
          <tbody>
            {(a.parametro || b.parametro) && (
              <tr><td>{t}</td><td className="font-mono">{a.valor != null ? num(a.valor) : "—"}</td>
                <td className="font-mono" data-testid="comparacao-valor">{b.valor != null ? num(b.valor) : "—"}</td></tr>
            )}
            <tr><td>Governa</td><td>{ga || "—"}</td><td data-testid="comparacao-governante">{gb || "—"}</td></tr>
            {chaves.map((chave) => {
              const [criterio, caso] = chave.split("|") as [string, string]
              const ua = u(a, chave), ub = u(b, chave)
              return (
                <tr key={chave} className="text-muted">
                  <td>U {criterio} {nomeDoCriterio[criterio] ?? ""}{Object.keys(nomeDoCaso).length > 1 ? ` (${nomeDoCaso[caso] ?? caso})` : ""}</td>
                  <td className="font-mono">{ua != null ? num(ua, 3) : "—"}</td>
                  <td className="font-mono">{ub != null ? num(ub, 3) : "—"}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {mudou && <p className="mt-1 font-semibold text-warn" data-testid="governante-mudou">O governante mudou: {ga || "nenhum"} → {gb || "nenhum"}.</p>}
      </div>
    </Secao>
  )
}
