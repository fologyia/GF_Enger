/** As fórmulas que o módulo Fórmulas enviou a uma área: um cartão com cada uma escrita, que abre numa folha do projeto. */
import { ArrowRight, Plus } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { Botao } from "@/components/ui"
import { abrirRecebida, useAbertura } from "@/modules/inicio/abrir"
import { AREAS } from "@/modules/inicio/areas"
import { CampoDeBusca, corDaArea, Selo, Titulo } from "@/modules/inicio/pecas"
import { Pilulas } from "@/modules/plataforma/bibliotecas/Moldura"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { useAreasDeFormulas, useModulos, useRecebidas } from "@/services/consultas"
import { motivoDoModulo } from "@/services/liberacao"
import { useEstacao } from "@/stores/workspace"

import { tituloDaArea } from "./lib/areas"
import { porAssunto } from "./lib/digitar"

/** Com `area`, a de um módulo; sem ela, a pessoa escolhe (Geral e as escritas à mão ficam aqui). */
export function FormulasRecebidas({ area: fixa }: { area?: string }) {
  const { t, i18n } = useTranslation()
  const ingles = i18n.resolvedLanguage === "en"
  const irPara = useEstacao((s) => s.irPara)
  const modulos = useModulos().data
  // A lista das áreas é do módulo Fórmulas: só a pede quem escolhe a área.
  const areas = useAreasDeFormulas(!fixa)
  const [escolhida, escolher] = useState("geral")
  const area = fixa ?? escolhida
  const recebidas = useRecebidas(area)
  const [busca, definirBusca] = useState("")
  const { abrir, abrindo } = useAbertura()
  const semFormulas = motivoDoModulo(modulos, "formulas")
  // A folha calcula pelo motor do Montador: precisa das Fórmulas ou de Cálculo e desenho.
  const bloqueio = semFormulas && motivoDoModulo(modulos, "calculo") ? t("received.blocked") : null
  const daArea = AREAS.find((a) => a.modulos.includes(area)) ?? AREAS.find((a) => a.id === "formulas")!
  const nome = fixa ? undefined : tituloDaArea(area, areas.data, ingles)
  const grupos = porAssunto(recebidas.data ?? [], busca, (f) =>
    [f.assunto, f.subtitulo, f.fonte, f.limites, ...f.formulas.map((x) => x.texto)].join(" "))

  return <div className="h-full overflow-y-auto" style={corDaArea(daArea)}>
    <div className="mx-auto flex min-h-full max-w-[110rem] flex-col gap-4 px-5 py-4 text-[13px]">
      <header className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
        <Selo area={daArea} tamanho={38} />
        <div className="min-w-0 flex-1 basis-80"><h1 className="text-[19px] leading-tight font-semibold tracking-tight">{t("received.title")}</h1>
          <p className="text-muted">{t("received.about")}</p></div>
        {!!recebidas.data?.length && <CampoDeBusca rotulo={t("sheet.searchSaved")} valor={busca} mudar={definirBusca} className="w-full sm:w-72" />}
        <Botao className="h-9" disabled={!!semFormulas} title={semFormulas ?? undefined} onClick={() => irPara("ferramenta:formulas/formulas_de_artigos")}>
          <Plus size={14} aria-hidden />{t("received.create")}</Botao>
      </header>
      {!fixa && <Pilulas nome={t("received.area")} valor={escolhida} mudar={escolher}
        opcoes={(areas.data ?? [{ id: "geral", titulo_pt_br: "Geral", titulo_en: "General", quantas: 0 }]).map((a) => [a.id, ingles ? a.titulo_en : a.titulo_pt_br, a.quantas])} />}
      {bloqueio && <p className="text-warn">{bloqueio}</p>}
      <ErroProjeto erro={recebidas.error} />

      {recebidas.isPending ? <p className="text-muted">{t("sheet.loading")}</p>
        : !recebidas.data?.length ? !recebidas.error && <ComoChegam nome={nome} />
        : !grupos.length ? <p className="text-muted">{t("sheet.savedNone")}</p>
        : <div className="flex flex-col gap-5" data-testid="formulas-recebidas">{grupos.map(([assunto, lista]) => <section key={assunto} aria-label={assunto}>
          <Titulo>{assunto}</Titulo>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">{lista.map((f) => <li key={f.id}>
            <button type="button" disabled={!!bloqueio || abrindo} title={bloqueio ?? t("received.open")} onClick={() => void abrir((cliente) => abrirRecebida(cliente, f, area))}
              className="group flex h-full w-full flex-col overflow-hidden rounded-[9px] border border-line bg-panel text-left hover:border-(--cor) focus-visible:border-(--cor) disabled:cursor-not-allowed disabled:opacity-60">
              <span className="flex min-h-32 w-full flex-1 flex-col items-center justify-center gap-2.5 overflow-hidden border-b border-line bg-surface px-4 py-4 text-[16px]">
                {f.formulas.slice(0, 3).map((x, i) => <span key={i} className="max-w-full overflow-hidden"><Tex latex={x.latex} bloco={false} /></span>)}
                {f.formulas.length > 3 && <span className="text-[12px] text-muted">{t("received.more", { count: f.formulas.length - 3 })}</span>}</span>
              <span className="flex w-full items-center gap-2 px-3.5 py-2.5"><span className="min-w-0 flex-1"><span className="block text-[13.5px] leading-snug font-semibold">{f.subtitulo}</span>
                <span className="block truncate text-[12px] text-muted">{[t(`newAssembly.kind.${f.parte}`), f.fonte || t("sheet.noSource"), t("sheet.version", { versao: f.versao })].join(" · ")}</span>
                {f.limites && <span className="block truncate text-[12px] text-muted">{t("received.limits", { limites: f.limites })}</span>}</span>
                <ArrowRight size={15} aria-hidden className="shrink-0 text-(--cor) opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" /></span>
            </button></li>)}</ul>
        </section>)}</div>}
    </div>
  </div>
}

/** Sem nenhuma fórmula: como elas chegam até aqui. */
function ComoChegam({ nome }: { nome?: string }) {
  const { t } = useTranslation()
  const passos = [["write", <Tex key="t" latex={"\\sigma=\\dfrac{M\\,c}{I}"} bloco={false} />],
    ["send", <span key="s" className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-1.5 text-[13px]"><span aria-hidden className="grid size-3.5 place-items-center rounded-[3px] bg-(--cor) text-[10px] leading-none font-bold text-bg">✓</span>{nome ?? t("received.thisArea")}</span>],
    ["use", <span key="u" className="flex items-center gap-2 text-[15px]"><Tex latex={"\\sigma"} bloco={false} /><span className="tabular-nums">= 125 MPa</span></span>]] as const
  return <section data-testid="sem-recebidas" className="mt-2">
    <h2 className="text-[15px] font-semibold">{t("received.emptyTitle")}</h2>
    <p className="mt-0.5 text-muted">{t("received.emptyHelp")}</p>
    <ol className="mt-4 grid max-w-5xl gap-3 md:grid-cols-3">{passos.map(([passo, figura], i) => <li key={passo} className="flex flex-col rounded-[9px] border border-line bg-panel">
      <span aria-hidden className="grid h-28 place-items-center rounded-t-[9px] border-b border-line bg-surface text-[18px]">{figura}</span>
      <span className="px-4 py-3"><span className="font-semibold">{i + 1}. {t(`received.step.${passo}`)}</span><span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{t(`received.step.${passo}Help`)}</span></span>
    </li>)}</ol>
  </section>
}
