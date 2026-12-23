/**
 * O padrão das telas de cálculo (`documentation/paginas_a_melhorar.md`), nos três lugares da
 * estação: no centro, a barra do item e o desenho; no painel da direita, a resposta no alto e os
 * dados em grupos; no painel de baixo, tudo em abas.
 *
 * A tela continua dona do seu estado: o que vai para os painéis sai dela por portal, para os lugares
 * que o registro de telas pede à estação (`LugarDoInspetor` e `LugarInferior`).
 */
import { ChevronDown, ChevronRight } from "lucide-react"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { create } from "zustand"

import { cx } from "@/components/ui"

const usePaineis = create<{ inspetor: HTMLElement | null; inferior: HTMLElement | null; barra: HTMLElement | null }>(
  () => ({ inspetor: null, inferior: null, barra: null }))
const noInspetor = (inspetor: HTMLElement | null) => usePaineis.setState({ inspetor })
const noInferior = (inferior: HTMLElement | null) => usePaineis.setState({ inferior })
const naBarra = (barra: HTMLElement | null) => usePaineis.setState({ barra })

export function LugarDoInspetor() {
  return <div ref={noInspetor} data-testid="lugar-do-inspetor" className="min-h-0 flex-1 overflow-y-auto" />
}

export function LugarInferior() {
  return <div ref={noInferior} data-testid="lugar-inferior" className="h-full min-h-0 bg-panel" />
}

/** O meio da barra do alto, livre nas áreas sem menus: uma tela inteira põe ali as ações dela e não gasta outra linha. */
export const LugarDaBarra = () => <div ref={naBarra} className="@container ml-2 flex min-w-0 flex-1 items-center self-stretch" />

export function NaBarra({ children }: { children: ReactNode }) {
  const barra = usePaineis((s) => s.barra)
  return barra && createPortal(children, barra)
}

export type AbaDaTela = { id: string; titulo: string; contagem?: number; conteudo: ReactNode }

export function TelaDeCalculo({ titulo, barra, children, resposta, dados, abas }: {
  titulo: ReactNode; barra?: ReactNode
  /** O desenho (ou o que ocupar o seu lugar). */
  children: ReactNode
  resposta?: ReactNode; dados: ReactNode; abas: AbaDaTela[]
}) {
  const inspetor = usePaineis((s) => s.inspetor)
  const inferior = usePaineis((s) => s.inferior)
  return <>
    <div className="flex h-full min-h-0 flex-col text-[12px]">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel px-3 py-2">
        <div className="flex items-center gap-1.5 text-[14px] font-semibold">{titulo}</div>
        {barra}
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-3">{children}</div>
    </div>
    {inspetor && createPortal(<div className="text-[12px]">
      {resposta && <div className="sticky top-0 z-10 border-b border-line bg-panel">{resposta}</div>}
      {dados}
    </div>, inspetor)}
    {inferior && createPortal(<Abas abas={abas} />, inferior)}
  </>
}

export function Abas({ abas }: { abas: AbaDaTela[] }) {
  const [escolhida, escolher] = useState<string>()
  const base = useId()
  const ativa = abas.find((a) => a.id === escolhida) ?? abas[0]
  if (!ativa) return null
  return <div className="flex h-full min-h-0 flex-col text-[12px]">
    <div role="tablist" className="flex shrink-0 flex-wrap gap-x-1 border-b border-line px-2">
      {abas.map((a) => <button key={a.id} type="button" role="tab" id={`${base}-${a.id}`} aria-selected={a.id === ativa.id}
        className={cx("flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 whitespace-nowrap",
          a.id === ativa.id ? "border-accent font-semibold text-text" : "border-transparent text-muted hover:text-text")}
        onClick={() => escolher(a.id)}>
        {a.titulo}
        {a.contagem != null && <span className="rounded-full bg-surface px-1.5 text-[10.5px] font-normal">{a.contagem}</span>}
      </button>)}
    </div>
    <div role="tabpanel" aria-labelledby={`${base}-${ativa.id}`} className="min-h-0 flex-1 overflow-auto p-3">
      {ativa.conteudo}
    </div>
  </div>
}

export type Tom = "ok" | "erro" | "alerta" | "neutro"

const TONS: Record<Tom, { caixa: string; texto: string }> = {
  ok: { caixa: "border-ok/40 bg-ok/10", texto: "text-ok" },
  erro: { caixa: "border-err/50 bg-err/10", texto: "text-err" },
  alerta: { caixa: "border-warn/50 bg-warn/10", texto: "text-warn" },
  neutro: { caixa: "border-line bg-bg", texto: "text-text" },
}

/** A resposta da tela, sempre à vista no alto do painel: atende ou não, quanto e o que governa. */
export function Resposta({ rotulo, tom, veredito, aproveitamento, percentual, governa, metricas, children, desatualizada }: {
  rotulo: string; tom: Tom; veredito: string
  /** Fração (1 = 100 %) para a barra; `percentual` é o texto ao lado do veredito. */
  aproveitamento?: number; percentual?: string; governa?: ReactNode
  metricas?: { rotulo: string; valor: string }[]; children?: ReactNode; desatualizada?: boolean
}) {
  const cores = TONS[tom]
  return <section aria-label={rotulo} aria-busy={desatualizada}
    className={cx("m-2 space-y-2 rounded-lg border p-2.5 transition-opacity", cores.caixa, desatualizada && "opacity-60")}>
    <div className="flex items-center justify-between gap-2">
      <span className={cx("leading-tight font-bold", tom === "neutro" ? "text-sm" : "text-xl uppercase", cores.texto)}>{veredito}</span>
      {percentual && <span className="text-2xl font-bold tabular-nums">{percentual}</span>}
    </div>
    {aproveitamento != null && <div aria-hidden className="h-2 overflow-hidden rounded-full bg-line/60">
      <div className={cx("h-full rounded-full", aproveitamento > 1 ? "bg-err" : aproveitamento > 0.9 ? "bg-warn" : "bg-ok")}
        style={{ width: `${Math.min(100, 100 * Math.max(0, aproveitamento))}%` }} />
    </div>}
    {governa && <p className="text-muted">{governa}</p>}
    {!!metricas?.length && <dl className="grid grid-cols-3 gap-1.5">
      {metricas.map((m) => <div key={m.rotulo} className="rounded-md border border-line bg-panel px-2 py-1">
        <dt className="truncate text-[10.5px] text-muted" title={m.rotulo}>{m.rotulo}</dt>
        <dd className="text-[13px] font-semibold tabular-nums">{m.valor}</dd>
      </div>)}
    </dl>}
    {children}
  </section>
}

/** Os campos marcados com `data-campo` viram uma linha: rótulo à esquerda, valor à direita. */
const EM_LINHA = "[&_[data-campo]]:grid [&_[data-campo]]:grid-cols-[minmax(0,1fr)_minmax(0,11rem)] "
  + "[&_[data-campo]]:items-center [&_[data-campo]]:gap-x-2"

/** Uma tela que mostra uma parte dos dados por vez ouve o mesmo pedido, para trazer a parte certa. */
export const ABRIR_GRUPO = "tela:abrir-grupo"

/** Abre o grupo de dados com esta âncora, leva a vista até ele e põe o foco no campo marcado com `data-alvo`. */
export function abrirGrupo(ancora: string, alvo = "") {
  window.dispatchEvent(new CustomEvent(ABRIR_GRUPO, { detail: { ancora, alvo } }))
}

/** Um grupo de dados do painel: fecha e, fechado, mostra o resumo do que tem dentro.
 * Com `ancora`, outro ponto da tela pode abri-lo e levar o foco a um campo dele (`abrirGrupo`).
 * `fixo`: sempre aberto e sem a linha do título, que já está no alto do painel. */
export function Grupo({ titulo, ajuda, resumo, fechado = false, fixo = false, ancora, children }: {
  titulo: string; ajuda?: ReactNode; resumo?: ReactNode; fechado?: boolean; fixo?: boolean; ancora?: string; children: ReactNode
}) {
  const { t } = useTranslation()
  const [aberto, abrir] = useState(!fechado)
  const id = useId()
  const secao = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!ancora) return
    const ouvir = (e: Event) => {
      const pedido = (e as CustomEvent<{ ancora: string; alvo: string }>).detail
      if (pedido.ancora !== ancora) return
      abrir(true)
      requestAnimationFrame(() => {
        const raiz = secao.current
        if (!raiz) return
        const lugar = (pedido.alvo && raiz.querySelector<HTMLElement>(`[data-alvo="${pedido.alvo}"]`)) || raiz
        lugar.scrollIntoView?.({ block: "center" })
        lugar.querySelector<HTMLElement>("input, select, textarea, button")?.focus({ preventScroll: true })
        lugar.animate?.([{ boxShadow: "0 0 0 2px var(--accent)" }, { boxShadow: "0 0 0 2px transparent" }], { duration: 1800 })
      })
    }
    window.addEventListener(ABRIR_GRUPO, ouvir)
    return () => window.removeEventListener(ABRIR_GRUPO, ouvir)
  }, [ancora])
  return <section ref={secao} aria-label={titulo} data-ancora={ancora} className={cx("border-line px-3 py-2", !fixo && "border-b")}>
    {!fixo && <div className="flex items-center gap-1.5">
      <button type="button" aria-expanded={aberto} aria-controls={id} title={t(aberto ? "screen.collapse" : "screen.expand")}
        className="flex min-w-0 items-center gap-1 text-left font-semibold" onClick={() => abrir(!aberto)}>
        {aberto ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
        {titulo}
      </button>
      {ajuda}
      {!aberto && resumo && <span className="ml-auto truncate text-muted">{resumo}</span>}
    </div>}
    <div id={id} hidden={!aberto && !fixo} className={cx("space-y-2", !fixo && "mt-2", EM_LINHA)}>{children}</div>
  </section>
}

/** Pares rótulo e valor em colunas, para "tudo o que entrou e tudo o que saiu". */
export function ListaDeValores({ titulo, itens }: { titulo: string; itens: [string, ReactNode][] }) {
  return <section aria-label={titulo} className="space-y-1">
    <h3 className="text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{titulo}</h3>
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-6">
      {itens.map(([rotulo, valor]) => <div key={rotulo} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1">
        <dt className="text-muted">{rotulo}</dt>
        <dd className="text-right tabular-nums">{valor}</dd>
      </div>)}
    </dl>
  </section>
}
