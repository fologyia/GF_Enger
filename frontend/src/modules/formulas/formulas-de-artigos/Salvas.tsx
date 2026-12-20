/** As fórmulas de artigos guardadas na biblioteca, por assunto. */
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, Search, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { BotaoIcone } from "@/components/ui"
import { apagarFormulaSalva, type FormulaSalva } from "@/services/api"
import { chaveDoCatalogo, useAreasDeFormulas, useFormulasSalvas } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"

import { tituloDaArea } from "./lib/areas"
import { porAssunto } from "./lib/digitar"

export function FormulasSalvas({ parte, acao, desabilitada, aoEscolher }: {
  parte: string
  /** O que o clique faz, dito na dica de cada fórmula. */
  acao: string
  desabilitada?: boolean
  aoEscolher: (f: FormulaSalva) => void | Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const cliente = useQueryClient()
  const areas = useAreasDeFormulas()
  const avisar = useMensagens((s) => s.avisar)
  const { data, isPending, error } = useFormulasSalvas(parte)
  const [busca, definirBusca] = useState("")
  const [fechados, definirFechados] = useState<ReadonlySet<string>>(new Set())
  if (error) return <p role="alert" className="text-[12px] text-err">{error.message}</p>
  if (isPending) return <p className="text-[12px] text-muted">{t("sheet.loading")}</p>
  if (!data.length) return <p className="text-[12px] text-muted">{t("sheet.savedEmpty")}</p>
  const grupos = porAssunto(data, busca, (f) =>
    [f.assunto, f.subtitulo, f.fonte, f.limites, ...f.formulas.map((x) => x.texto)].join(" "))

  const apagar = async (f: FormulaSalva) => {
    if (!window.confirm(t("sheet.deleteAsk", { nome: `${f.assunto}: ${f.subtitulo}` }))) return
    try {
      await apagarFormulaSalva(f.id)
      void cliente.invalidateQueries({ queryKey: ["formulas-salvas"] })
      void cliente.invalidateQueries({ queryKey: chaveDoCatalogo })
      avisar("ok", t("sheet.deleted"))
    } catch (erro) {
      avisar("erro", (erro as Error).message)
    }
  }

  return (
    <div data-testid="formulas-salvas">
      <label className="mb-1.5 flex h-7 items-center gap-1.5 rounded border border-line bg-surface px-2">
        <Search size={13} className="text-muted" aria-hidden />
        <input value={busca} onChange={(e) => definirBusca(e.target.value)} placeholder={t("sheet.searchSaved")}
          aria-label={t("sheet.searchSaved")} className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted" />
      </label>
      {grupos.map(([assunto, lista]) => {
        const aberto = !!busca.trim() || !fechados.has(assunto)
        return <div key={assunto}>
          <button type="button" aria-expanded={aberto} className="flex w-full items-center gap-1 py-1 text-left text-[12px] font-semibold"
            onClick={() => definirFechados((f) => {
              const novo = new Set(f)
              if (!novo.delete(assunto)) novo.add(assunto)
              return novo
            })}>
            {aberto ? <ChevronDown size={12} /> : <ChevronRight size={12} />}{assunto}
            <span className="ml-auto text-[11px] font-normal text-muted">{lista.length}</span>
          </button>
          {aberto && <ul>{lista.map((f) => (
            <li key={f.id} className="group flex items-start gap-1 rounded pl-4 hover:bg-surface">
              <button type="button" disabled={desabilitada} title={acao} onClick={() => void aoEscolher(f)}
                className="min-w-0 flex-1 py-1 text-left disabled:opacity-50">
                <span className="block text-[12px]">{f.subtitulo}</span>
                <span className="block truncate text-[11px] text-muted">
                  {f.fonte || t("sheet.noSource")} · {t("sheet.version", { versao: f.versao })}
                </span>
                <span className="block truncate text-[11px] text-muted">
                  {t("sheet.sentTo", { areas: f.areas.map((a) => tituloDaArea(a, areas.data, i18n.resolvedLanguage === "en")).join(", ") })}
                </span>
                {f.formulas[0] && <span className="block overflow-hidden text-[11.5px] text-muted">
                  <Tex latex={f.formulas[0].latex} bloco={false} />{f.formulas.length > 1 && ` +${f.formulas.length - 1}`}
                </span>}
              </button>
              {f.pode_alterar && <BotaoIcone rotulo={t("sheet.deleteSaved", { nome: f.subtitulo })} onClick={() => void apagar(f)}>
                <Trash2 size={13} />
              </BotaoIcone>}
            </li>
          ))}</ul>}
        </div>
      })}
      {!grupos.length && <p className="text-[12px] text-muted">{t("sheet.savedNone")}</p>}
    </div>
  )
}
