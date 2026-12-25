/** As peças das telas que cadastram com a lista de um lado e a ficha do outro: Materiais do projeto e Cálculos externos. */
import { ChevronRight } from "lucide-react"
import { useEffect, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"

export const CAMPOS = "grid gap-3 sm:grid-cols-2"

const COR = { ok: "border-ok/50 text-ok", accent: "border-accent/50 text-accent", warn: "border-warn/50 text-warn", err: "border-err/50 text-err", neutra: "border-line text-muted" }
export type Cor = keyof typeof COR

export function Marca({ cor, children }: { cor: Cor; children: ReactNode }) {
  return <span className={cx("inline-flex shrink-0 rounded-full border px-2 py-px text-[11.5px] font-semibold whitespace-nowrap", COR[cor])}>{children}</span>
}

/** Um grupo de campos que fecha. */
export function ParteDoFormulario({ titulo, ajuda, aberta = true, children }: { titulo: string; ajuda?: string; aberta?: boolean; children: ReactNode }) {
  return <details open={aberta} className="group border-b border-line">
    <summary className="flex cursor-pointer list-none items-baseline gap-1.5 px-5 py-2.5 select-none [&::-webkit-details-marker]:hidden">
      <ChevronRight size={13} aria-hidden className="shrink-0 self-center text-muted group-open:rotate-90" />
      <span className="text-[13px] font-semibold">{titulo}</span>
      {ajuda && <span className="min-w-0 truncate text-[12px] text-muted">{ajuda}</span>}
    </summary>
    <div className="px-5 pt-0.5 pb-4">{children}</div>
  </details>
}

/** O pé do formulário, sempre à vista: gravar, desistir e o erro da última tentativa. */
export function PeDoFormulario({ gravar, gravando, cancelar, erro, aviso }: {
  gravar: string; gravando: boolean; cancelar?: () => void; erro?: ReactNode; aviso?: string
}) {
  const { t } = useTranslation()
  return <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-line bg-panel px-5 py-3">
    <Botao type="submit" variante="primario" className="h-8 px-3.5" disabled={gravando}>{gravar}</Botao>
    {cancelar && <Botao className="h-8 px-3.5" onClick={cancelar}>{t("project.cancel")}</Botao>}
    {aviso && <span className="text-[12px] text-warn">{aviso}</span>}
    {erro && <div className="basis-full">{erro}</div>}
  </div>
}

/** Pergunta antes de perder o que foi digitado, na tela e ao fechar a página. */
export function useDescartar(sujo: boolean) {
  const { t } = useTranslation()
  useEffect(() => {
    if (!sujo) return
    const segurar = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", segurar)
    return () => window.removeEventListener("beforeunload", segurar)
  }, [sujo])
  return () => !sujo || window.confirm(t("record.discardAsk"))
}

/** Os dados preenchidos de uma ficha, um por linha. */
export function Preenchidos({ dados }: { dados: [string, ReactNode][] }) {
  const cheios = dados.filter(([, valor]) => valor !== "" && valor != null)
  return cheios.length ? <dl>{cheios.map(([nome, valor]) => <div key={nome} className="flex items-baseline justify-between gap-4 border-t border-line py-1.5 first:border-t-0">
    <dt className="shrink-0 text-muted">{nome}</dt><dd className="min-w-0 text-right break-words">{valor}</dd>
  </div>)}</dl> : null
}
