/** A fórmula salva que entra na montagem com uma letra que já existe: é a mesma, ou outra coisa? */
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { letrasRepetidas } from "@/services/api"
import type { EstadoDaMontagem, Grafo, No } from "@/types/montador"

import { fazerNaFolha } from "./contexto"

export interface LetrasRepetidas { documentoId: string; no: string; nome: string; letras: string[] }

/** A fórmula salva que acabou de entrar; nulo se nada entrou, ou se veio mais de um bloco. */
export function formulaNova(antes: Grafo, depois: Grafo): No | null {
  const ids = new Set(antes.nos.map((n) => n.id))
  const novos = depois.nos.filter((n) => !ids.has(n.id))
  return novos.length === 1 && novos[0]!.opcoes?.artigo ? novos[0]! : null
}

export async function conferirLetras(documentoId: string, parte: string, estado: EstadoDaMontagem, no: No): Promise<LetrasRepetidas | null> {
  const letras = await letrasRepetidas(parte, estado, no.id)
  return letras.length ? { documentoId, no: no.id, nome: `${String(no.opcoes!.assunto)}: ${String(no.opcoes!.subtitulo)}`, letras } : null
}

export function PerguntaDeLetras({ pergunta, fechar }: { pergunta: LetrasRepetidas; fechar: () => void }) {
  const { t } = useTranslation()
  const [separadas, definir] = useState<ReadonlySet<string>>(new Set())
  return (
    <div role="dialog" aria-label={t("sheet.repeated")}
      className="absolute top-4 left-1/2 z-10 w-[min(26rem,90%)] -translate-x-1/2 space-y-2 rounded-lg border border-accent bg-panel p-3 text-[12.5px] shadow-xl">
      <h2 className="font-semibold">{t("sheet.repeated")}</h2>
      <p className="text-muted">{t("sheet.repeatedHelp", { nome: pergunta.nome })}</p>
      {pergunta.letras.map((l) => (
        <fieldset key={l} className="flex items-center gap-3">
          <legend className="sr-only">{l}</legend>
          <strong className="w-12 font-mono">{l}</strong>
          {([false, true] as const).map((outra) => <label key={String(outra)} className="flex items-center gap-1">
            <input type="radio" name={`letra-${l}`} checked={separadas.has(l) === outra} onChange={() => {
              const novas = new Set(separadas)
              if (outra) novas.add(l)
              else novas.delete(l)
              definir(novas)
            }} />{t(outra ? "sheet.otherLetter" : "sheet.sameLetter")}
          </label>)}
        </fieldset>
      ))}
      <Botao variante="primario" onClick={() => {
        fechar()
        if (separadas.size) void fazerNaFolha(pergunta.documentoId, { acao: "artigo", no: pergunta.no, letras: [...separadas] })
      }}>{t("sheet.confirm")}</Botao>
    </div>
  )
}
