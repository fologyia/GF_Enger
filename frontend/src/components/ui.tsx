/** Peças pequenas e densas da interface, no estilo de software técnico. */
import * as Tooltip from "@radix-ui/react-tooltip"
import type { ButtonHTMLAttributes, ReactNode } from "react"

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ")
}

export function Botao({
  variante = "normal",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: "normal" | "primario" | "fantasma" }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45",
        variante === "primario" && "bg-accent text-white hover:brightness-110",
        variante === "normal" && "border border-line bg-surface text-text hover:bg-surface-2",
        variante === "fantasma" && "text-muted hover:bg-surface hover:text-text",
        className,
      )}
    />
  )
}

export function BotaoIcone({
  rotulo,
  atalho,
  ativo,
  dica,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { rotulo: string; atalho?: string; ativo?: boolean; dica?: string }) {
  return (
    <Dica texto={dica ?? (atalho ? `${rotulo} (${atalho})` : rotulo)}>
      <button
        type="button"
        aria-label={rotulo}
        aria-pressed={ativo}
        {...props}
        className={cx(
          "inline-flex h-7 w-7 items-center justify-center rounded text-muted transition-colors hover:bg-surface hover:text-text disabled:opacity-40",
          ativo && "bg-accent-soft text-accent",
          className,
        )}
      >
        {children}
      </button>
    </Dica>
  )
}

export function Dica({ texto, children }: { texto: ReactNode; children: ReactNode }) {
  return (
    <Tooltip.Root delayDuration={350}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="bottom"
          sideOffset={4}
          className="z-50 max-w-80 rounded border border-line bg-panel px-2 py-1 text-[11px] text-text shadow-lg"
        >
          {texto}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function TituloDePainel({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-center justify-between border-b border-line px-2.5">
      <span className="text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{titulo}</span>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  )
}

export function Secao({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <section className={cx("border-b border-line px-3 py-2.5", className)}>
      <h3 className="mb-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{titulo}</h3>
      {children}
    </section>
  )
}

export function Vazio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 p-6 text-center text-muted">
      <div className="text-[13px] font-medium text-text">{titulo}</div>
      {children && <div className="max-w-md text-[12px] leading-relaxed">{children}</div>}
    </div>
  )
}

const COR_DO_NIVEL = {
  ok: "text-ok",
  falta: "text-accent",
  alerta: "text-warn",
  erro: "text-err",
} as const

export function Nivel({ nivel, children }: { nivel: keyof typeof COR_DO_NIVEL; children: ReactNode }) {
  return <span className={COR_DO_NIVEL[nivel]}>{children}</span>
}

export function Linha({ rotulo, valor, mono = true }: { rotulo: ReactNode; valor: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1 text-[12px] last:border-0">
      <span className="text-muted">{rotulo}</span>
      <span className={cx("text-right", mono && "font-mono text-[11.5px]")}>{valor}</span>
    </div>
  )
}
