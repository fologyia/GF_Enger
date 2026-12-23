/** O começo: soltar os arquivos do SolidWorks, com o caminho em quatro passos ao lado. Vale para a tela da área e para a bancada vazia. */
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { LugarDeSoltar } from "@/components/soltar"
import { cx } from "@/components/ui"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"

import { useEstudoAberto, type useEnvio } from "./aberto"
import { rota } from "./modelo"

type Envio = ReturnType<typeof useEnvio>

export const ACEITOS = ".csv,.stl,.zip,.txt"

const LIGA = "text-accent underline-offset-2 hover:underline"

export function LinksDaMacro() {
  const { t } = useTranslation()
  return <>
    <a className={LIGA} href={rota + "/tools/macro"} download>{t("fea.macro")}</a>
    <a className={LIGA} href={rota + "/tools/forces-template"} download>{t("fea.forcesTemplate")}</a>
  </>
}

/** O que o último envio recusou ou avisou, e o que está sendo lido agora. */
export function RespostaDoEnvio({ envio }: { envio: Envio }) {
  const { t } = useTranslation()
  const resposta = useEstudoAberto((s) => s.envio)
  return <>
    {envio.isPending && <p role="status">{t("fea.sending")}</p>}
    <ErroProjeto erro={envio.error} />
    {!envio.isPending && resposta?.recusados?.map((r) => <p key={r.nome} role="alert" className="text-err"><b>{r.nome}</b>: {r.motivo}</p>)}
    {!envio.isPending && resposta?.avisos?.map((a) => <p key={a} role="status" className="text-warn">{a}</p>)}
  </>
}

function Passos({ className }: { className: string }) {
  const { t } = useTranslation()
  return <ol className={cx("grid content-start gap-x-6 gap-y-3 text-[12.5px] leading-snug", className)}>
    {[1, 2, 3, 4].map((n) => <li key={n} className="flex gap-2.5">
      <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full border border-(--cor) text-[11px] font-semibold text-(--cor)">{n}</span>
      <span><b className="block font-semibold">{t(`fea.startTitle.${n}`)}</b><span className="text-muted">{t(`fea.start.${n}`)}</span></span>
    </li>)}
  </ol>
}

/** `curto`: quem já tem estudos guardados vê só o lugar de soltar, e os passos abrem a pedido. */
export function Comeco({ envio, enviar, sobre, curto = false }: { envio: Envio; enviar: (arquivos: File[]) => void; sobre: boolean; curto?: boolean }) {
  const { t } = useTranslation()
  const [passos, abrirPassos] = useState(false)
  const soltar = <LugarDeSoltar titulo={t("fea.drop")} ajuda={t("fea.filesHelp")} rotulo={t("fea.files")} aceitos={ACEITOS} enviar={enviar}
    sobre={sobre} ocupado={envio.isPending} alto={!curto} />
  if (curto) return <section aria-label={t("fea.start")} className="@container rounded-[9px] border border-line bg-panel p-3 text-[12.5px]">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      {soltar}
      <div className="flex flex-col items-start gap-1 pr-2">
        <LinksDaMacro />
        <button type="button" aria-expanded={passos} className={LIGA} onClick={() => abrirPassos(!passos)}>{t(passos ? "fea.hideSteps" : "fea.showSteps")}</button>
      </div>
    </div>
    <div className="space-y-1 empty:hidden [&:not(:empty)]:mt-2"><RespostaDoEnvio envio={envio} /></div>
    {passos && <Passos className="mt-3 border-t border-line pt-3 @3xl:grid-cols-2 @6xl:grid-cols-4" />}
  </section>
  return <section aria-label={t("fea.start")} className="@container rounded-[9px] border border-line bg-panel">
    <div className="grid gap-x-7 gap-y-4 p-4 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex flex-col gap-2 text-[12.5px]">{soltar}<RespostaDoEnvio envio={envio} /></div>
      <div className="flex flex-col">
        <h2 className="mb-2.5 text-[14px] font-semibold">{t("fea.start")}</h2>
        <Passos className="flex-1 @3xl:grid-cols-2" />
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2.5 text-[12.5px]"><LinksDaMacro /></p>
      </div>
    </div>
  </section>
}
