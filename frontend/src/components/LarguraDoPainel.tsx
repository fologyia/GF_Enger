/**
 * Largura arrastável do painel de dados à direita do desenho.
 *
 * Arraste a borda esquerda do painel para alargar ou estreitar; duplo clique volta ao padrão.
 * O puxador vai dentro do contêiner (posicionado) que tem o painel encostado à direita.
 * A largura fica guardada por painel entre sessões.
 */
import { useCallback, useEffect, useState } from "react"

const LIMITE_MINIMO = 240
const LIMITE_MAXIMO = 900

function lida(chave: string, padrao: number) {
  try {
    const n = Number(localStorage.getItem(`gbenger-studio:largura:${chave}`))
    return Number.isFinite(n) && n >= LIMITE_MINIMO ? Math.min(n, LIMITE_MAXIMO) : padrao
  } catch {
    return padrao
  }
}

export function useLarguraDoPainel(chave: string, padrao: number) {
  const [largura, definir] = useState(() => lida(chave, padrao))
  useEffect(() => definir(lida(chave, padrao)), [chave, padrao])
  const gravar = useCallback((n: number) => {
    const v = Math.round(Math.min(Math.max(n, LIMITE_MINIMO), LIMITE_MAXIMO))
    definir(v)
    try { localStorage.setItem(`gbenger-studio:largura:${chave}`, String(v)) } catch { /* sem armazenamento */ }
  }, [chave])

  const puxador = (
    <div role="separator" aria-orientation="vertical" aria-label="Largura do painel" aria-valuenow={largura}
      aria-valuemin={LIMITE_MINIMO} aria-valuemax={LIMITE_MAXIMO} tabIndex={0}
      title="Arraste para alargar o painel · duplo clique volta ao padrão" data-testid={`puxador-${chave}`}
      className="absolute top-0 bottom-0 z-20 w-2 cursor-col-resize touch-none hover:bg-accent/40 focus-visible:bg-accent/40"
      style={{ right: largura - 4 }}
      onDoubleClick={() => gravar(padrao)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") { e.preventDefault(); gravar(largura + 20) }
        if (e.key === "ArrowRight") { e.preventDefault(); gravar(largura - 20) }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        const x0 = e.clientX
        const l0 = largura
        // Não deixa o painel tomar o desenho todo: o resto da linha guarda ao menos 280 px.
        const linha = e.currentTarget.parentElement?.getBoundingClientRect().width ?? Infinity
        const mover = (ev: PointerEvent) => gravar(Math.min(l0 + x0 - ev.clientX, linha - 280))
        const soltar = () => {
          window.removeEventListener("pointermove", mover)
          window.removeEventListener("pointerup", soltar)
          document.body.style.cursor = ""
          document.body.style.userSelect = ""
        }
        document.body.style.cursor = "col-resize"
        document.body.style.userSelect = "none"
        window.addEventListener("pointermove", mover)
        window.addEventListener("pointerup", soltar)
      }} />
  )
  return { largura, puxador }
}
