/** As fórmulas que o módulo Fórmulas enviou a uma área: escolher uma abre uma folha no projeto. */
import { useQueryClient } from "@tanstack/react-query"
import { Search } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { ErroProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { obterRecebida, type FormulaSalva } from "@/services/api"
import { useAreasDeFormulas, useModulos, useRecebidas } from "@/services/consultas"
import { motivoDoModulo } from "@/services/liberacao"
import { useEstacao } from "@/stores/workspace"
import type { Grafo } from "@/types/montador"

import { abrirNovaFolha } from "./lib/abrir"
import { tituloDaArea } from "./lib/areas"
import { porAssunto } from "./lib/digitar"

/** Com `area`, a de um módulo; sem ela, a pessoa escolhe (Geral e as escritas à mão ficam aqui). */
export function FormulasRecebidas({ area: fixa }: { area?: string }) {
  const { t, i18n } = useTranslation()
  const ingles = i18n.resolvedLanguage === "en"
  const projetoId = useEstacao((s) => s.projetoId)
  const cliente = useQueryClient()
  const modulos = useModulos()
  // A lista das áreas é do módulo Fórmulas: só a pede quem escolhe a área.
  const areas = useAreasDeFormulas(!fixa)
  const [escolhida, escolher] = useState("geral")
  const area = fixa ?? escolhida
  const recebidas = useRecebidas(area)
  const [busca, definirBusca] = useState("")
  const [abrindo, definirAbrindo] = useState<string | null>(null)
  const [erro, definirErro] = useState<unknown>(null)
  // A folha calcula pelo motor do Montador: precisa das Fórmulas ou de Cálculo e desenho.
  const bloqueio = motivoDoModulo(modulos.data, "formulas") && motivoDoModulo(modulos.data, "calculo")
    ? t("received.blocked") : null
  const motivo = bloqueio ?? (projetoId ? null : t("formulaParts.noProject"))

  const abrir = async (f: FormulaSalva) => {
    if (!projetoId || motivo) return
    definirAbrindo(f.id)
    definirErro(null)
    try {
      const completa = await obterRecebida(f.id, area)
      await abrirNovaFolha(cliente, projetoId, `${f.assunto}: ${f.subtitulo}`, f.parte, completa.grafo as unknown as Grafo)
    } catch (falha) {
      definirErro(falha)
    } finally {
      definirAbrindo(null)
    }
  }

  const grupos = porAssunto(recebidas.data ?? [], busca, (f) =>
    [f.assunto, f.subtitulo, f.fonte, f.limites, ...f.formulas.map((x) => x.texto)].join(" "))

  return <PaginaProjeto titulo="received.title">
    <p className="max-w-4xl text-muted">{t("received.about")}</p>
    <div className="flex flex-wrap items-end gap-3">
      {!fixa && <label className="block w-64 text-[12px]">{t("received.area")}
        <select value={escolhida} onChange={(e) => escolher(e.target.value)}
          className="mt-0.5 block h-7 w-full rounded border border-line bg-surface px-1.5">
          {(areas.data ?? [{ id: "geral", titulo_pt_br: "Geral", titulo_en: "General", quantas: 0 }]).map((a) =>
            <option key={a.id} value={a.id}>{ingles ? a.titulo_en : a.titulo_pt_br} ({a.quantas})</option>)}
        </select>
      </label>}
      <label className="flex h-7 w-72 items-center gap-1.5 rounded border border-line bg-surface px-2">
        <Search size={13} className="text-muted" aria-hidden />
        <input value={busca} onChange={(e) => definirBusca(e.target.value)} placeholder={t("sheet.searchSaved")}
          aria-label={t("sheet.searchSaved")} className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted" />
      </label>
    </div>
    {motivo && <p className="text-[12px] text-warn">{motivo}</p>}
    <ErroProjeto erro={erro ?? recebidas.error} />
    {recebidas.isPending ? <p className="text-muted">{t("sheet.loading")}</p>
      : !recebidas.data?.length ? <p className="text-muted" data-testid="sem-recebidas">
        {t("received.empty", { area: tituloDaArea(area, areas.data, ingles) })}</p>
      : !grupos.length ? <p className="text-muted">{t("sheet.savedNone")}</p>
      : <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3" data-testid="formulas-recebidas">
        {grupos.map(([assunto, lista]) => <section key={assunto} aria-label={assunto} className="rounded border border-line p-3">
          <h2 className="mb-1.5 text-[13px] font-semibold">{assunto}</h2>
          <ul className="space-y-1">{lista.map((f) => <li key={f.id}>
            <button type="button" disabled={!!motivo || !!abrindo} onClick={() => void abrir(f)}
              title={motivo ?? t("received.open")}
              className="w-full rounded px-2 py-1.5 text-left hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60">
              <span className="block text-[12.5px]">{f.subtitulo}</span>
              <span className="block truncate text-[11px] text-muted">
                {t(`newAssembly.kind.${f.parte}`)} · {f.fonte || t("sheet.noSource")} · {t("sheet.version", { versao: f.versao })}
              </span>
              {f.formulas.map((x, i) => <span key={i} className="block overflow-hidden text-[11.5px] text-muted">
                <Tex latex={x.latex} bloco={false} /></span>)}
              {abrindo === f.id && <span className="block text-[11px] text-accent">{t("sheet.loading")}</span>}
            </button>
          </li>)}</ul>
        </section>)}
      </div>}
  </PaginaProjeto>
}
