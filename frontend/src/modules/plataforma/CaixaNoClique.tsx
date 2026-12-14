/**
 * Uma prancheta do original com os dados do item clicado numa caixa ao lado dele. A prancheta não
 * muda: ela já avisa o que está selecionado; aqui só se guarda onde foi o clique no desenho.
 */
import { X } from "lucide-react"
import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { BotaoIcone } from "@/components/ui"

type Lugar = { x: number; y: number; largura: number; altura: number }

const LARGURA = 256
/** Acima disto o ponteiro arrastou uma peça (ou o desenho) em vez de clicar. */
const ARRASTO_PX = 5

export function CaixaNoClique({ caixa, children }: {
  /** Os dados do item selecionado, ou `null` sem seleção. */
  caixa: ReactNode
  /** A prancheta. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [lugar, setLugar] = useState<Lugar | null>(null)
  const inicio = useRef<{ x: number; y: number } | null>(null)
  const propria = useRef<HTMLDivElement>(null)

  const naCaixa = (ev: PointerEvent) => !!propria.current?.contains(ev.target as Node)
  // A prancheta vive numa sombra: o caminho do evento diz se o clique foi no desenho ou nos botões.
  const noDesenho = (ev: PointerEvent) => ev.nativeEvent.composedPath().some((no) => no instanceof SVGSVGElement)

  return <div className="relative"
    onPointerDownCapture={(ev) => {
      if (naCaixa(ev)) return
      setLugar(null)
      inicio.current = ev.button === 0 && noDesenho(ev) ? { x: ev.clientX, y: ev.clientY } : null
    }}
    onPointerUpCapture={(ev) => {
      const de = inicio.current
      inicio.current = null
      if (!de || Math.hypot(ev.clientX - de.x, ev.clientY - de.y) > ARRASTO_PX) return
      const quadro = ev.currentTarget.getBoundingClientRect()
      setLugar({ x: ev.clientX - quadro.left, y: ev.clientY - quadro.top, largura: quadro.width, altura: quadro.height })
    }}>
    {children}
    {caixa && lugar && <div ref={propria} role="dialog" aria-label={t("screen.selectedItem")} style={posicao(lugar)}
      className="absolute z-20 overflow-y-auto rounded-lg border border-accent bg-panel p-2.5 shadow-xl"
      onKeyDown={(ev) => { if (ev.key === "Escape") setLugar(null) }}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <strong>{t("screen.selectedItem")}</strong>
        <BotaoIcone rotulo={t("drawing.close")} onClick={() => setLugar(null)}><X size={13} /></BotaoIcone>
      </div>
      {caixa}
    </div>}
  </div>
}

/** Ao lado do clique, para não cobrir o item, e sem sair do quadro. */
function posicao({ x, y, largura, altura }: Lugar): CSSProperties {
  const left = x + 24 + LARGURA <= largura ? x + 24 : Math.max(0, x - 24 - LARGURA)
  // Da metade para baixo a caixa cresce para cima.
  if (y > altura / 2) {
    const bottom = Math.max(0, altura - y - 40)
    return { left, bottom, width: LARGURA, maxHeight: altura - bottom }
  }
  const top = Math.max(0, y - 40)
  return { left, top, width: LARGURA, maxHeight: altura - top }
}
