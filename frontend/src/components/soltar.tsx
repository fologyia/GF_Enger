/** Soltar arquivos numa tela. A pasta também serve: vão dela os que a ferramenta lê. */
import { FileUp, Loader2 } from "lucide-react"
import { useState, type DragEvent } from "react"
import { useTranslation } from "react-i18next"

import { useMensagens } from "@/stores/mensagens"

import { cx } from "./ui"

/** Os arquivos soltos; de uma pasta, os que estão dentro dela e terminam como os aceitos (".csv,.stl"). */
export async function arquivosSoltos(dados: DataTransfer, aceitos: string): Promise<File[]> {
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
  return (await Promise.all(entradas.map(abrir))).flat().filter((f) => aceitos.split(",").some((fim) => f.name.toLowerCase().endsWith(fim)))
}

/** Solta arquivos em qualquer ponto de um lugar da tela. `sobre`: há arquivos pairando nele. */
export function useSoltar(receber: (arquivos: File[]) => void, aceitos: string) {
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
      const tipos = aceitos.toUpperCase().replaceAll(".", "").replaceAll(",", ", ")
      arquivosSoltos(e.dataTransfer, aceitos).then((arquivos) => arquivos.length ? receber(arquivos) : avisar("alerta", t("drop.empty", { tipos })),
        // O Windows recusa pastas de caminho muito comprido.
        () => avisar("erro", t("drop.failed")))
    },
  } }
}

/** O lugar tracejado, que também abre a escolha de arquivos. `alto`: quando ele é o centro da tela. */
export function LugarDeSoltar({ titulo, ajuda, rotulo, aceitos, enviar, sobre, ocupado, alto = false }: {
  titulo: string; ajuda: string; rotulo: string; aceitos: string; enviar: (arquivos: File[]) => void
  sobre: boolean; ocupado: boolean; alto?: boolean
}) {
  const { t } = useTranslation()
  const Icone = ocupado ? Loader2 : FileUp
  return <label className={cx("flex flex-1 justify-center rounded-lg border-2 border-dashed px-5 focus-within:border-accent",
    alto ? "min-h-44 flex-col items-center gap-1.5 py-4 text-center" : "min-h-16 min-w-80 items-center gap-3.5 py-2.5",
    ocupado ? "cursor-progress border-line" : sobre ? "cursor-pointer border-(--cor) bg-surface-2" : "cursor-pointer border-line bg-surface/50 hover:border-(--cor)")}>
    <Icone size={alto ? 30 : 24} strokeWidth={1.6} aria-hidden className={cx("shrink-0 text-(--cor)", ocupado && "animate-spin")} />
    <span className={cx("flex flex-col gap-1", alto && "items-center")}>
      <span className="text-[15px] font-semibold">{sobre ? t("drop.now") : titulo}</span>
      <span className="max-w-lg text-muted">{ajuda}</span>
    </span>
    <input type="file" multiple accept={aceitos} className="sr-only" aria-label={rotulo} disabled={ocupado}
      onChange={(e) => { const arquivos = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; if (arquivos.length) enviar(arquivos) }} />
  </label>
}
