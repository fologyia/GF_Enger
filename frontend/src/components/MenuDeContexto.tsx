/**
 * Menu do botão direito e nome editável no lugar. O menu abre onde o mouse está, fecha com Esc, com
 * um clique fora ou ao escolher; as setas e o Enter também escolhem.
 */
import { useTranslation } from "react-i18next"
import { useEffect, useRef, useState, type MouseEvent as ME, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { cx } from "./ui"

export interface ItemDoMenu {
  rotulo: string
  aoEscolher: () => void
  icone?: ReactNode
  atalho?: string
  desligado?: boolean
  perigo?: boolean
}

type Aberto = { x: number; y: number; itens: ItemDoMenu[] } | null

export function useMenuDeContexto() {
  const [aberto, definirAberto] = useState<Aberto>(null)
  const abrir = (e: ME, itens: ItemDoMenu[]) => {
    e.preventDefault()
    e.stopPropagation()
    // O botão de ações acionado pelo teclado não tem ponteiro: o menu abre debaixo dele.
    const botao = e.type === "click" && e.detail === 0 ? e.currentTarget.getBoundingClientRect() : null
    definirAberto({ x: botao?.left ?? e.clientX, y: botao?.bottom ?? e.clientY, itens })
  }
  const menu = aberto ? <MenuFlutuante {...aberto} fechar={() => definirAberto(null)} /> : null
  return { abrir, menu }
}

function MenuFlutuante({ x, y, itens, fechar }: { x: number; y: number; itens: ItemDoMenu[]; fechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null)
  const [foco, definirFoco] = useState(0)
  const [pos, definirPos] = useState({ x, y })
  useEffect(() => {
    // Não deixa o menu sair da janela.
    const r = caixa.current?.getBoundingClientRect()
    if (r) definirPos({ x: Math.min(x, window.innerWidth - r.width - 4), y: Math.min(y, window.innerHeight - r.height - 4) })
    caixa.current?.focus()
  }, [x, y])
  useEffect(() => {
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) fechar() }
    const rolar = () => fechar()
    window.addEventListener("pointerdown", fora, true)
    window.addEventListener("blur", rolar)
    return () => { window.removeEventListener("pointerdown", fora, true); window.removeEventListener("blur", rolar) }
  }, [fechar])
  const usaveis = itens.map((it, i) => [it, i] as const).filter(([it]) => !it.desligado)
  return createPortal(
    <div ref={caixa} role="menu" tabIndex={-1} data-testid="menu-de-contexto"
      className="fixed z-[60] min-w-44 rounded border border-line bg-panel py-1 text-[12px] shadow-xl outline-none"
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); fechar() }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          const atual = usaveis.findIndex(([, i]) => i === foco)
          const passo = e.key === "ArrowDown" ? 1 : -1
          const prox = usaveis[(Math.max(atual, 0) + passo + usaveis.length) % usaveis.length]
          if (prox) definirFoco(prox[1])
        }
        if (e.key === "Enter") {
          const it = itens[foco]
          if (it && !it.desligado) { e.preventDefault(); fechar(); it.aoEscolher() }
        }
      }}>
      {itens.map((it, i) => (
        <button key={it.rotulo} type="button" role="menuitem" disabled={it.desligado}
          onPointerEnter={() => definirFoco(i)}
          onClick={() => { fechar(); it.aoEscolher() }}
          className={cx("flex w-full items-center gap-2 px-3 py-1 text-left disabled:opacity-40",
            foco === i && !it.desligado && "bg-surface", it.perigo && "text-err")}>
          <span className="w-4 shrink-0 text-muted">{it.icone}</span>
          <span className="flex-1">{it.rotulo}</span>
          {it.atalho && <kbd className="text-[10px] text-muted">{it.atalho}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  )
}

/**
 * Campo para renomear no lugar: Enter ou sair do campo grava, Esc desiste. Nome vazio ou igual ao de
 * antes não grava nada.
 */
export function NomeEditavel({ nome, aoGravar, aoSair, className }: {
  nome: string; aoGravar: (nome: string) => void; aoSair: () => void; className?: string
}) {
  const { t } = useTranslation()
  const campo = useRef<HTMLInputElement>(null)
  const feito = useRef(false)
  useEffect(() => { campo.current?.focus(); campo.current?.select() }, [])
  const terminar = (gravar: boolean) => {
    if (feito.current) return
    feito.current = true
    const novo = campo.current?.value.trim() ?? ""
    if (gravar && novo && novo !== nome) aoGravar(novo)
    aoSair()
  }
  return (
    <input ref={campo} defaultValue={nome} aria-label={t("shell.newName")} data-testid="novo-nome" maxLength={200}
      className={cx("h-6 min-w-0 rounded border border-accent bg-surface px-1 text-[12px] text-text outline-none", className)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Enter") terminar(true)
        if (e.key === "Escape") terminar(false)
      }}
      onBlur={() => terminar(true)} />
  )
}
