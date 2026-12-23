/** O começo: soltar os arquivos do SolidWorks, com o caminho em quatro passos ao lado. Vale para a tela da área e para a bancada vazia. */
import { FileUp, Loader2 } from "lucide-react"
import { useState, type DragEvent } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { useMensagens } from "@/stores/mensagens"

import { useEstudoAberto, type useEnvio } from "./aberto"
import { rota } from "./modelo"

type Envio = ReturnType<typeof useEnvio>

export const ACEITOS = ".csv,.stl,.zip,.txt"

/** Os arquivos soltos; de uma pasta, os que estão dentro dela: a pasta da macro pode vir inteira. */
export async function arquivosSoltos(dados: DataTransfer): Promise<File[]> {
  const entradas = Array.from(dados.items, (i) => i.webkitGetAsEntry?.()).filter((e) => !!e)
  if (!entradas.some((e) => e.isDirectory)) return Array.from(dados.files)
  const abrir = async (e: FileSystemEntry): Promise<File[]> => {
    if (e.isFile) return [await new Promise<File>((ok, falha) => (e as FileSystemFileEntry).file(ok, falha))]
    const leitor = (e as FileSystemDirectoryEntry).createReader(), dentro: FileSystemEntry[] = []
    // O navegador entrega a pasta em partes; a última vem vazia.
    for (;;) {
      const parte = await new Promise<FileSystemEntry[]>((ok, falha) => leitor.readEntries(ok, falha))
      if (!parte.length) return (await Promise.all(dentro.map(abrir))).flat()
      dentro.push(...parte)
    }
  }
  return (await Promise.all(entradas.map(abrir))).flat().filter((f) => ACEITOS.split(",").some((fim) => f.name.toLowerCase().endsWith(fim)))
}

/** Solta arquivos em qualquer ponto de um lugar da tela. `sobre`: há arquivos pairando nele. */
export function useSoltar(receber: (arquivos: File[]) => void) {
  const { t } = useTranslation()
  const [sobre, pairar] = useState(false)
  const comArquivos = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  return { sobre, lugar: {
    onDragOver: (e: DragEvent) => { if (comArquivos(e)) { e.preventDefault(); pairar(true) } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) pairar(false) },
    onDrop: (e: DragEvent) => {
      if (!comArquivos(e)) return
      e.preventDefault()
      pairar(false)
      const { avisar } = useMensagens.getState()
      arquivosSoltos(e.dataTransfer).then((arquivos) => arquivos.length ? receber(arquivos) : avisar("alerta", t("fea.dropEmpty")),
        // O Windows recusa pastas de caminho muito comprido.
        () => avisar("erro", t("fea.dropFailed")))
    },
  } }
}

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
  const Icone = envio.isPending ? Loader2 : FileUp
  const soltar = <label className={cx("flex flex-1 justify-center rounded-lg border-2 border-dashed px-5 focus-within:border-accent",
    curto ? "min-h-16 min-w-80 items-center gap-3.5 py-2.5" : "min-h-44 flex-col items-center gap-1.5 py-4 text-center",
    envio.isPending ? "cursor-progress border-line" : sobre ? "cursor-pointer border-(--cor) bg-surface-2" : "cursor-pointer border-line bg-surface/50 hover:border-(--cor)")}>
    <Icone size={curto ? 24 : 30} strokeWidth={1.6} aria-hidden className={cx("shrink-0 text-(--cor)", envio.isPending && "animate-spin")} />
    <span className={cx("flex flex-col gap-1", !curto && "items-center")}>
      <span className="text-[15px] font-semibold">{t(sobre ? "fea.dropNow" : "fea.drop")}</span>
      <span className="max-w-lg text-muted">{t("fea.filesHelp")}</span>
    </span>
    <input type="file" multiple accept={ACEITOS} className="sr-only" aria-label={t("fea.files")} disabled={envio.isPending}
      onChange={(e) => { enviar(Array.from(e.currentTarget.files ?? [])); e.currentTarget.value = "" }} />
  </label>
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
