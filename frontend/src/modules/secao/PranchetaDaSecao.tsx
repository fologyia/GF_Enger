/**
 * O editor de esboço do programa original dentro do Studio. Como na prancheta da Análise, a ponte
 * entrega o mesmo contrato do `st.components.v2` (`data`, `parentElement`, `setTriggerValue`):
 * o desenho e o solver de restrições rodam no navegador, e o Python recebe o esboço ao fim de cada
 * gesto. Para trocar o desenho por fora (modelo, abrir), a versão sobe 1.000.000.
 */
import { useEffect, useRef } from "react"

import atualizar, { desmontar, type DadosDoEsboco, type EventosDoEsboco } from "./prancheta/esboco.js"
import estilos from "./prancheta/esboco.css?raw"
import html from "./prancheta/esboco.html?raw"

const APLICACAO = `
  :host { display: block; height: 100%; min-height: 0; --st-font: var(--font-sans, sans-serif);
    --st-text-color: var(--text); --st-background-color: var(--bg);
    --st-secondary-background-color: var(--panel); --st-border-color: var(--line);
    --st-primary-color: var(--accent); }
  .es { height: 100%; min-height: 0; color: var(--text); }
  .es-area { flex: 1; min-height: 0; height: auto; }
`

/** A dica das letras que manda a cota para o Montador. */
const SEM_MONTADOR = ".es-nova + .es-ajuda { display: none; }"

export function PranchetaDaSecao({ dados, aoEditar, semMontador = false }: {
  dados: DadosDoEsboco
  /** Para o esboço que não vai ao Montador. */
  semMontador?: boolean
  aoEditar: (evento: EventosDoEsboco["edicao"]) => void
}) {
  const elemento = useRef<HTMLDivElement>(null)
  const raiz = useRef<ShadowRoot | null>(null)
  const retorno = useRef(aoEditar)
  retorno.current = aoEditar

  useEffect(() => {
    const host = elemento.current
    if (!host) return
    const sombra = host.shadowRoot ?? host.attachShadow({ mode: "open" })
    sombra.innerHTML = `<style>${estilos}\n${APLICACAO}${semMontador ? SEM_MONTADOR : ""}</style>${html}`
    raiz.current = sombra
    return () => {
      desmontar(sombra)
      raiz.current = null
    }
  }, [semMontador])

  useEffect(() => {
    if (!raiz.current) return
    atualizar({
      data: dados,
      parentElement: raiz.current,
      setTriggerValue: (evento, valor) => {
        if (evento === "edicao") retorno.current(valor as EventosDoEsboco["edicao"])
      },
    })
  }, [dados])

  return <div ref={elemento} data-testid="prancheta-da-secao" className="min-h-0 flex-1" />
}
