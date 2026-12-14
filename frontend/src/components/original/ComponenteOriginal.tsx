/**
 * Um componente JS do programa original (prancheta da rede, prancheta do circuito, tocador de
 * cenas) dentro do Studio, com o mesmo contrato do `st.components.v2`: `data` entra, os eventos
 * (`setTriggerValue`) saem. O componente vive numa sombra, com o próprio HTML e CSS do original e
 * as cores do Studio nas variáveis `--st-*` que ele usa.
 */
import { useEffect, useRef } from "react"

import type { ComponenteDoOriginal } from "./contrato"

const CORES = `
  :host { display: block; min-width: 0; --st-font: var(--font-sans, sans-serif);
    --st-text-color: var(--text); --st-background-color: var(--bg);
    --st-secondary-background-color: var(--panel); --st-border-color: var(--line);
    --st-primary-color: var(--accent); }
`

export function ComponenteOriginal({ modulo, html, css, dados, aoEvento, rotulo }: {
  modulo: ComponenteDoOriginal
  html: string
  css: string
  dados: unknown
  aoEvento?: (evento: string, valor: unknown) => void
  rotulo?: string
}) {
  const elemento = useRef<HTMLDivElement>(null)
  const raiz = useRef<ShadowRoot | null>(null)
  const retorno = useRef(aoEvento)
  retorno.current = aoEvento

  useEffect(() => {
    const host = elemento.current
    if (!host) return
    const sombra = host.shadowRoot ?? host.attachShadow({ mode: "open" })
    sombra.innerHTML = `<style>${css}\n${CORES}</style>${html}`
    raiz.current = sombra
    return () => {
      modulo.desmontar(sombra)
      raiz.current = null
    }
  }, [modulo, html, css])

  useEffect(() => {
    if (!raiz.current) return
    modulo.default({
      data: dados,
      parentElement: raiz.current,
      setTriggerValue: (evento, valor) => retorno.current?.(evento, valor),
    })
  }, [modulo, dados])

  return <div ref={elemento} data-testid={rotulo} className="min-w-0" />
}
