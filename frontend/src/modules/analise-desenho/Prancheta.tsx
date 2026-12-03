import { useEffect, useRef } from "react"

import atualizar, { desmontar, type DadosDaPrancheta, type EventosDaPrancheta } from "./prancheta/analise.js"
import estilos from "./prancheta/analise.css?raw"
import html from "./prancheta/analise.html?raw"

const APLICACAO = `
  :host { display: block; height: 100%; min-height: 0; --st-font: var(--font-sans, sans-serif);
    --st-text-color: var(--text); --st-background-color: var(--bg);
    --st-secondary-background-color: var(--panel); --st-border-color: var(--line);
    --st-primary-color: var(--accent); }
  .pa { height: 100%; min-height: 0; } .pa-area { flex: 1; min-height: 0; }
  .pa svg { height: 100%; box-sizing: border-box; }
`

export function PranchetaDeAnalise({ dados, aoEvento }: {
  dados: DadosDaPrancheta
  aoEvento: <K extends keyof EventosDaPrancheta>(evento: K, dados: EventosDaPrancheta[K]) => void
}) {
  const elemento = useRef<HTMLDivElement>(null)
  const raiz = useRef<ShadowRoot | null>(null)
  const eventos = useRef(aoEvento)
  eventos.current = aoEvento

  useEffect(() => {
    const host = elemento.current
    if (!host) return
    const sombra = host.shadowRoot ?? host.attachShadow({ mode: "open" })
    sombra.innerHTML = `<style>${estilos}\n${APLICACAO}</style>${html}`
    raiz.current = sombra
    return () => { desmontar(sombra); raiz.current = null }
  }, [])

  useEffect(() => {
    if (!raiz.current) return
    const fundo = dados.fundo
    const imagem = fundo?.imagem
    const seguro = imagem && !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(imagem)
      ? { ...dados, fundo: null }
      : dados
    atualizar({ data: seguro, parentElement: raiz.current, setTriggerValue: (e, v) => eventos.current(e, v) })
  }, [dados])

  return <div ref={elemento} data-testid="prancheta-da-analise" className="min-h-0 flex-1" />
}
