/** Dizer o que a fórmula verifica: sem isso ela não vai para a biblioteca nem para o Montador. */
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone } from "@/components/ui"
import { useFolha } from "@/modules/formula-studio/contexto"
import { salvarFormula } from "@/services/api"
import { chaveDoCatalogo, useAreasDeFormulas, useFormulasSalvas } from "@/services/consultas"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"

import { areaEscrita, areasPadrao, tituloDaArea } from "./lib/areas"
import { mesmaIdentificacao } from "./lib/digitar"

const CAMPO = "mt-0.5 block w-full rounded border border-line bg-bg px-2 py-1.5 text-[12.5px] outline-none focus:border-accent"

export function Identificar({ fechar }: { fechar: () => void }) {
  const { t, i18n } = useTranslation()
  const folha = useFolha()
  const parte = folha?.doc.parte ?? "solidos"
  const conhecidas = useAreasDeFormulas()
  const [areas, definirAreas] = useState<string[]>(() => folha?.doc.folha.areas ?? areasPadrao(parte))
  const [novaArea, definirNovaArea] = useState("")
  const ingles = i18n.resolvedLanguage === "en"
  const marcar = (area: string, sim: boolean) =>
    definirAreas((atuais) => sim ? (atuais.includes(area) ? atuais : [...atuais, area]) : atuais.filter((a) => a !== area))
  const incluirArea = () => {
    const area = areaEscrita(novaArea, conhecidas.data)
    if (area) marcar(area, true)
    definirNovaArea("")
  }
  // Na Geral não há Montador; as escritas à mão que só esta folha marcou também aparecem.
  const opcoes = [
    ...(conhecidas.data ?? []).map((a) => a.id).filter((id) => !(parte === "geral" && id === "montador")),
    ...areas.filter((a) => !conhecidas.data?.some((c) => c.id === a)),
  ]
  const cliente = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const caixa = useRef<HTMLDialogElement>(null)
  const salvas = useFormulasSalvas(folha?.doc.parte)
  const [quem, definir] = useState(() => folha?.doc.folha.identificacao ?? { assunto: "", subtitulo: "", fonte: "", limites: "" })
  useEffect(() => {
    if (caixa.current && !caixa.current.open) caixa.current.showModal?.()
  }, [])
  const salvar = useMutation({
    mutationFn: async () => {
      if (!folha) throw new Error(t("sheet.loading"))
      const limpa = { assunto: quem.assunto.trim(), subtitulo: quem.subtitulo.trim(), fonte: quem.fonte.trim(), limites: quem.limites.trim() }
      const ficha = await salvarFormula(folha.doc.parte, folha.estado, limpa, areas)
      useFormulas.getState().guardarNaFolha(folha.id, { identificacao: { ...limpa, assunto: ficha.assunto }, areas: ficha.areas })
      return ficha
    },
    onSuccess: (ficha) => {
      void cliente.invalidateQueries({ queryKey: ["formulas-salvas"] })
      void cliente.invalidateQueries({ queryKey: chaveDoCatalogo })
      avisar("ok", t("sheet.savedOk", {
        assunto: ficha.assunto, subtitulo: ficha.subtitulo, versao: ficha.versao,
        areas: ficha.areas.map((a) => tituloDaArea(a, conhecidas.data, ingles)).join(", "),
      }))
      fechar()
    },
  })
  const anterior = mesmaIdentificacao(salvas.data ?? [], quem.assunto, quem.subtitulo)
  const falta = !quem.assunto.trim() ? "sheet.missingSubject" : !quem.subtitulo.trim() ? "sheet.missingSubtitle"
    : !areas.length ? "sheet.missingArea" : null
  const assuntos = [...new Set((salvas.data ?? []).map((f) => f.assunto))].sort((a, b) => a.localeCompare(b, "pt-BR"))
  const muda = (chave: keyof typeof quem) => (e: { target: { value: string } }) => definir({ ...quem, [chave]: e.target.value })

  return (
    <dialog ref={caixa} onClose={fechar} aria-labelledby="identificar-titulo"
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-line bg-panel p-0 text-text shadow-2xl backdrop:bg-black/50">
      <form className="space-y-3 p-4" onSubmit={(e) => {
        e.preventDefault()
        if (!falta && !salvar.isPending) salvar.mutate()
      }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="identificar-titulo" className="text-[15px] font-semibold">{t("sheet.identify")}</h2>
            <p className="text-[12px] text-muted">{t("sheet.identifyHelp")}</p>
          </div>
          <BotaoIcone rotulo={t("newAssembly.close")} onClick={fechar}><X size={15} /></BotaoIcone>
        </div>
        <label className="block text-[12px]">{t("sheet.subject")} *
          <input autoFocus list="assuntos-das-formulas" maxLength={80} value={quem.assunto} onChange={muda("assunto")}
            placeholder={t("sheet.subjectExample")} className={CAMPO} />
        </label>
        <datalist id="assuntos-das-formulas">{assuntos.map((a) => <option key={a} value={a} />)}</datalist>
        {assuntos.length > 0 && <div className="flex flex-wrap items-center gap-1 text-[11.5px]">
          <span className="text-muted">{t("sheet.existing")}</span>
          {assuntos.slice(0, 12).map((a) => <button key={a} type="button" onClick={() => definir({ ...quem, assunto: a })}
            className="rounded bg-surface px-1.5 py-0.5 hover:bg-accent-soft">{a}</button>)}
        </div>}
        <label className="block text-[12px]">{t("sheet.subtitle")} *
          <input maxLength={120} value={quem.subtitulo} onChange={muda("subtitulo")} placeholder={t("sheet.subtitleExample")} className={CAMPO} />
        </label>
        <label className="block text-[12px]">{t("sheet.sourceField")}
          <input maxLength={300} value={quem.fonte} onChange={muda("fonte")} placeholder={t("sheet.sourceExample")} className={CAMPO} />
        </label>
        <label className="block text-[12px]">{t("sheet.limits")}
          <textarea rows={2} maxLength={500} value={quem.limites} onChange={muda("limites")} placeholder={t("sheet.limitsExample")} className={CAMPO} />
        </label>
        <fieldset className="space-y-1 text-[12px]">
          <legend>{t("sheet.sendTo")} *</legend>
          <p className="text-[11.5px] text-muted">{t("sheet.sendToHelp")}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="enviar-para">
            {opcoes.map((id) => <label key={id} className="flex items-center gap-1">
              <input type="checkbox" checked={areas.includes(id)} onChange={(e) => marcar(id, e.target.checked)} />
              {tituloDaArea(id, conhecidas.data, ingles)}
            </label>)}
          </div>
          <div className="flex gap-1">
            <input list="areas-das-formulas" maxLength={40} value={novaArea} onChange={(e) => definirNovaArea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  incluirArea()
                }
              }}
              placeholder={t("sheet.newArea")} aria-label={t("sheet.newArea")} className={CAMPO} />
            <BotaoIcone rotulo={t("sheet.addArea")} disabled={!novaArea.trim()} onClick={incluirArea}><Plus size={14} /></BotaoIcone>
          </div>
          <datalist id="areas-das-formulas">
            {(conhecidas.data ?? []).map((a) => <option key={a.id} value={ingles ? a.titulo_en : a.titulo_pt_br} />)}
          </datalist>
          {parte === "geral" && <p className="text-[11.5px] text-muted">{t("sheet.noMontadorInGeneral")}</p>}
        </fieldset>
        {anterior && <p className="text-[12px] text-warn">{t(anterior.pode_alterar ? "sheet.newVersion" : "sheet.notYours",
          { versao: anterior.versao + 1, autor: anterior.autor })}</p>}
        {salvar.isError && <p role="alert" className="text-[12px] text-err">{salvar.error.message}</p>}
        <Botao type="submit" variante="primario" disabled={!!falta || salvar.isPending || !folha || folha.doc.calculando} data-testid="confirmar-identificacao">
          {t(falta ?? "sheet.saveToLibrary")}
        </Botao>
      </form>
    </dialog>
  )
}
