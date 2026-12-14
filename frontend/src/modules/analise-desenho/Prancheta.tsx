import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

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
  const { t } = useTranslation()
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
    const sombra = raiz.current
    if (!sombra) return
    const comandos = [
      ["[data-f=mover]", "move"], ["[data-f=marcar]", "markTool"], ["[data-f=escala]", "scale"],
      ["[data-f=medir]", "measure"], ["[data-a=enquadrar]", "fit"], ["[data-a=tela]", "fullscreen"],
    ] as const
    for (const [seletor, chave] of comandos) {
      const botao = sombra.querySelector(seletor)
      if (!botao) continue
      botao.textContent = t(`drawing.board.${chave}`)
      botao.setAttribute("title", t(`drawing.board.${chave}Hint`))
    }
    sombra.querySelector("[role=toolbar]")?.setAttribute("aria-label", t("drawing.board.toolbar"))
    sombra.querySelector("svg")?.setAttribute("aria-label", t("drawing.board.canvas"))
    sombra.querySelector("[data-pergunta-valor]")?.setAttribute("aria-label", t("drawing.board.value"))
    const pergunta = sombra.querySelector("[data-pergunta-texto]")
    const aplicar = sombra.querySelector("[data-pergunta-ok]")
    const cancelar = sombra.querySelector("[data-pergunta-nao]")
    if (pergunta) pergunta.textContent = t("drawing.board.question")
    if (aplicar) aplicar.textContent = t("drawing.board.setScale")
    if (cancelar) cancelar.textContent = t("drawing.board.cancel")
  }, [t])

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
