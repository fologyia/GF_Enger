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
  /* As pranchetas da rede e do circuito pintam o fundo e os traços com cores fixas de papel branco:
     aqui elas seguem o tema do Studio (claro ou escuro), sem mexer nos arquivos do original. */
  .area { background: var(--bg); }
  svg > rect:first-child { fill: var(--bg); }
  .grelha { stroke: color-mix(in srgb, var(--line) 45%, var(--bg)); }
  .grelha.forte { stroke: var(--line); }
  .tubo, .previa, .fantasma { stroke: var(--accent); }
  .seta { fill: var(--accent); }
  .tubo.ruim, .no.ruim { stroke: var(--err); }
  .seta.ruim, .rot.ruim { fill: var(--err); }
  .no { fill: var(--panel); stroke: var(--text); }
  .res { fill: color-mix(in srgb, #5dade2 22%, var(--panel)); stroke: var(--text); }
  .rot { fill: var(--text); stroke: var(--bg); }
  .peca .corpo { fill: var(--panel); stroke: var(--text); }
  .peca .corpo.quente { fill: color-mix(in srgb, #f08a4b 35%, var(--panel)); }
  .peca .corpo.frio { fill: color-mix(in srgb, #6fa8f0 30%, var(--panel)); }
  .peca .corpo.gelado { fill: color-mix(in srgb, #4a8de8 45%, var(--panel)); }
  .peca .corpo.agua { fill: color-mix(in srgb, #6fa8f0 38%, var(--panel)); }
  .peca .miolo, .peca .sigla, .sigla { fill: var(--text); }
  .peca .risco, .haste { stroke: var(--text); }
  .vaso { fill: color-mix(in srgb, #f5c542 30%, var(--panel)); stroke: var(--text); }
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
