/** Um botão que abre um quadro junto dele. Fecha com Esc, com um clique fora ou no próprio botão. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react"

import { BotaoIcone, cx } from "@/components/ui"

export function Flutuante({ rotulo, icone, className, ativo, children, "data-testid": testid }: {
  rotulo: string; icone: ReactNode
  /** Do quadro: a largura e o lado em que ele abre. */
  className?: string
  ativo?: boolean
  children: ReactNode | ((fechar: () => void) => ReactNode)
  "data-testid"?: string
}) {
  const [aberto, abrir] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    if (!aberto) return
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Element
      // Um menu ou uma dica aberta de dentro do quadro mora no fim da página, mas é dele.
      if (!raiz.current?.contains(alvo) && !alvo.closest("[data-radix-popper-content-wrapper]")) abrir(false)
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      abrir(false)
      raiz.current?.querySelector("button")?.focus()
    }
    document.addEventListener("pointerdown", fora)
    document.addEventListener("keydown", tecla)
    return () => {
      document.removeEventListener("pointerdown", fora)
      document.removeEventListener("keydown", tecla)
    }
  }, [aberto])
  return <div ref={raiz} className="relative flex">
    <BotaoIcone rotulo={rotulo} ativo={aberto || ativo} aria-expanded={aberto} aria-controls={id} data-testid={testid} onClick={() => abrir(!aberto)}>{icone}</BotaoIcone>
    {aberto && <div id={id} role="group" aria-label={rotulo}
      className={cx("absolute top-full z-40 mt-1.5 overflow-y-auto rounded-md border border-line bg-panel p-2.5 text-[12px] text-text shadow-xl", className)}>
      {typeof children === "function" ? children(() => abrir(false)) : children}
    </div>}
  </div>
}
