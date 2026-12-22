/** O que as telas dos Cálculos dividem: a escrita da língua, as mensagens e a conta colorida. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { traduzir } from "@/idioma"
import { letraGrega } from "@/lib/calculo/bonita"
import type { Aviso, Resultado } from "@/lib/calculo/caderno"
import { chaveDoNome, ErroDeFormula, pedacos, type Escrita } from "@/lib/calculo/ler"
import { mostrarExpressao } from "@/lib/calculo/linha"
import { Falha } from "@/lib/calculo/valores"

export function useEscrita(): Escrita {
  const { i18n } = useTranslation()
  return i18n.resolvedLanguage === "en" ? "en" : "pt-BR"
}

const letras = (nome: string) => /^\p{L}(?:[_\p{Nd}]|$)/u.test(nome)
/** Um nome de fórmula como se lê: `F_t` com o t embaixo, `Preço_do_aço` com espaços. */
export function NomeBonito({ nome }: { nome: string }) {
  const grega = letraGrega(nome)
  if (grega) return <>{grega[0]}{grega[2] && <sub className="text-[0.72em]">{grega[2].replace(/^_/, "").replaceAll("_", ",")}</sub>}</>
  if (!letras(nome)) return nome.replaceAll("_", " ")
  const m = /^(\p{L})_?(.+)$/u.exec(nome)
  return m ? <>{m[1]}<sub className="text-[0.72em]">{m[2]!.replaceAll("_", ",")}</sub></> : nome
}
export function nomeLido(nome: string): string {
  const grega = letraGrega(nome)
  return grega ? grega[0] + grega[2] : letras(nome) ? nome : nome.replaceAll("_", " ")
}

/** O nome parecido que existe, para "seria L?". */
function parecido(nome: string, r: Resultado): string | undefined {
  const alvo = chaveDoNome(nome).toLowerCase(), nomes = [...r.contas.values()].flatMap((c) => (c.nome ? [c.nome] : []))
  const distancia = (a: string, b: string) => {
    let antes = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) { const linha = [i]; for (let j = 1; j <= b.length; j++) linha.push(Math.min(antes[j]! + 1, linha[j - 1]! + 1, antes[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))); antes = linha }
    return antes[b.length]!
  }
  return nomes.map((n) => [n, distancia(alvo, chaveDoNome(n).toLowerCase())] as const).filter(([n, d]) => d <= Math.min(2, Math.floor(n.length / 2))).sort((a, b) => a[1] - b[1])[0]?.[0]
}
/** Os argumentos de uma função, para a dica: "condição; se sim; se não". */
export const usoDaFuncao = (uso: string) => (uso ? traduzir(`calc.args.${uso}`) : "")

export function textoDoErro(e: ErroDeFormula | Falha | Aviso, r?: Resultado): string {
  const familia = e instanceof ErroDeFormula ? "error" : e instanceof Falha ? "fault" : "notice"
  const dados = e.chave === "arguments" ? { ...e.dados, uso: usoDaFuncao(String(e.dados.uso)) } : e.dados
  const base = traduzir(`calc.${familia}.${e.chave}`, dados), sugestao = r && e.chave === "unknown" ? parecido(String(e.dados.nome), r) : undefined
  return sugestao ? `${base} ${traduzir("calc.didYouMean", { nome: sugestao })}` : base
}

const CORES = { num: "text-text", unidade: "text-muted", moeda: "text-muted", txt: "text-ok", data: "text-text", fn: "text-purple", op: "text-muted" } as const
/** A conta escrita com cor em cada parte e expoente em cima, para ler de relance. */
export function Expressao({ neutra, escrita, resultado }: { neutra: string; escrita: Escrita; resultado: Resultado }) {
  const texto = mostrarExpressao(neutra, escrita)
  let partes
  try { partes = pedacos(texto, escrita) } catch { return <>{texto}</> }
  const dados = new Set([...resultado.contas.values()].flatMap((c) => (c.dado && c.nome ? [chaveDoNome(c.nome)] : [])))
  const saida: ReactNode[] = []
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i]!, depois = partes[i + 1]
    if (p.tipo === "espaco") { saida.push(p.texto); continue }
    if (p.texto === "^" && depois && (depois.tipo === "num" || depois.tipo === "nome")) {
      saida.push(<sup key={i} className="text-[0.74em]">{depois.tipo === "nome" ? <NomeBonito nome={depois.texto} /> : depois.texto}</sup>)
      i++
      continue
    }
    if (p.tipo === "nome") {
      const [a, b] = p.texto.split("."), cor = b ? "text-(--teal)" : dados.has(chaveDoNome(p.texto)) ? "text-(--blue)" : "text-text"
      saida.push(<span key={i} className={cor}><NomeBonito nome={a!} />{b && <>.<NomeBonito nome={b} /></>}</span>)
    } else saida.push(<span key={i} className={CORES[p.tipo]}>{p.texto}</span>)
  }
  return <>{saida}</>
}

/**
 * Uma caixinha que abre embaixo de um botão e fecha clicando fora ou com Esc. Ela fica por cima de tudo, e
 * não dentro da coluna em que o botão está: nada a corta nem é empurrado por ela.
 */
export function Balao({ botao, children, lado = "direita", className, rotulo, daConta = false, aoFechar }: {
  botao: (p: { aberto: boolean; alternar: () => void }) => ReactNode; children: (fechar: () => void) => ReactNode; lado?: "direita" | "esquerda"; className?: string; rotulo: string
  /** Aberto por cima de uma conta que se está escrevendo: ela continua aberta. */ daConta?: boolean; aoFechar?: () => void
}) {
  const [aberto, abrir] = useState(false), fechou = useRef(aoFechar), ancora = useRef<HTMLSpanElement>(null), caixa = useRef<HTMLDivElement>(null)
  fechou.current = aoFechar
  useEffect(() => { if (aberto) return () => fechou.current?.() }, [aberto])
  useEffect(() => {
    if (!aberto) return
    const fora = (e: PointerEvent) => { if (!ancora.current?.contains(e.target as Node) && !caixa.current?.contains(e.target as Node)) abrir(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); abrir(false); ancora.current?.querySelector<HTMLElement>("button")?.focus() } }
    document.addEventListener("pointerdown", fora)
    document.addEventListener("keydown", esc, true)
    return () => { document.removeEventListener("pointerdown", fora); document.removeEventListener("keydown", esc, true) }
  }, [aberto])
  useLayoutEffect(() => {
    if (!aberto) return
    const por = () => {
      const c = caixa.current, r = ancora.current?.getBoundingClientRect()
      if (!c || !r) return
      const { innerWidth: w, innerHeight: h } = window, abaixo = h - r.bottom - 12, acima = r.top - 12, embaixo = c.scrollHeight <= abaixo || abaixo >= acima
      c.style.maxHeight = `${Math.max(120, embaixo ? abaixo : acima)}px`
      c.style.left = `${Math.max(8, Math.min(lado === "direita" ? r.right - c.offsetWidth : r.left, w - c.offsetWidth - 8))}px`
      c.style.top = `${embaixo ? r.bottom + 4 : Math.max(8, r.top - 4 - Math.min(c.scrollHeight + 2, acima))}px`
    }
    por()
    const olho = new ResizeObserver(por)
    if (caixa.current) olho.observe(caixa.current)
    window.addEventListener("scroll", por, true)
    window.addEventListener("resize", por)
    return () => { olho.disconnect(); window.removeEventListener("scroll", por, true); window.removeEventListener("resize", por) }
  }, [aberto, lado])
  return <span ref={ancora} className="relative inline-flex">
    {botao({ aberto, alternar: () => abrir((a) => !a) })}
    {aberto && createPortal(<div ref={caixa} role="dialog" aria-label={rotulo} data-da-conta={daConta || undefined} className={cx("fixed z-40 overflow-y-auto rounded-lg border border-line bg-panel p-3 text-left text-[12.5px] font-normal text-text shadow-2xl", className)}>
      {children(() => abrir(false))}</div>, document.body)}
  </span>
}
