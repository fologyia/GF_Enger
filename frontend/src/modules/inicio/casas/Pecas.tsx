/**
 * A tela da área de peças: solta os arquivos do SolidWorks e a bancada já abre com a peça. Embaixo, os estudos guardados
 * de todos os projetos, com a figura da peça, o parecer e o uso.
 */
import { useQuery } from "@tanstack/react-query"
import { ArrowRight, BadgeCheck, Box, History, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { quando } from "@/lib/quando"
import { podeTrocar, useEnvio, useEstudoDaTela, VISTA_DA_BANCADA } from "@/modules/pecas/aberto"
import { COR_DA_CONCLUSAO } from "@/modules/pecas/Barra"
import { Comeco, useSoltar } from "@/modules/pecas/Comeco"
import { rota, uso, type EstudoNaLista } from "@/modules/pecas/modelo"
import { abrirDocumentoDoProjeto, pedido } from "@/modules/plataforma/projeto-consultas"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { motivoDeBloqueio } from "@/services/liberacao"
import { useEstacao } from "@/stores/workspace"

import { combina } from "../areas"
import { Titulo } from "../pecas"
import type { Casa } from "./tipos"

/** O estudo que ficou aberto: um clique volta para ele. */
function NaBancada() {
  const { t } = useTranslation()
  const { estudo, titulo, porGuardar } = useEstudoDaTela()
  const irPara = useEstacao((s) => s.irPara)
  if (!estudo.rodadas.length) return null
  return <section aria-label={t("fea.onBench")} className="flex items-center gap-4 rounded-[9px] border bg-panel py-2.5 pr-3 pl-4"
    style={{ borderColor: "color-mix(in srgb, var(--cor) 55%, var(--line))" }}>
    <p className="min-w-0 flex-1 truncate text-[13px]"><span className="text-muted">{t("fea.onBench")}: </span><b className="font-semibold">{titulo}</b>
      {porGuardar && <span className="ml-2.5 text-[12px] text-warn">● {t("fea.doc.unsaved")}</span>}</p>
    <Botao variante="primario" className="h-8 px-3 text-[13px]" onClick={() => irPara(VISTA_DA_BANCADA)}>{t("fea.backToBench")}<ArrowRight size={15} aria-hidden /></Botao>
  </section>
}

function Estudo({ e }: { e: EstudoNaLista }) {
  const { t } = useTranslation()
  const d = e.documento
  return <li>
    <button type="button" onClick={() => abrirDocumentoDoProjeto(d)} title={[d.nome, e.resumo].filter(Boolean).join("\n")}
      className={cx("flex h-full w-full flex-col overflow-hidden rounded-[9px] border border-line bg-panel text-left hover:border-(--cor) focus-visible:border-(--cor)", e.substituido && "opacity-70")}>
      <span className="relative grid aspect-[4/3] w-full place-items-center border-b border-line bg-surface">
        {e.figura ? <img src={`${rota}/projects/${d.projeto_id}/${d.id}/picture?v=${d.versao}`} alt="" loading="lazy" className="absolute inset-0 size-full bg-white object-cover" />
          : <Box size={40} strokeWidth={1.2} aria-hidden className="text-muted" />}
        {e.conclusao && <span className={cx("absolute top-2 right-2 rounded-full border px-2 py-0.5 text-[11.5px] font-semibold", COR_DA_CONCLUSAO[e.conclusao])}
          style={{ backgroundColor: "var(--panel)" }}>
          {t(`fea.conclusion.${e.conclusao}`)}{e.utilizacao != null && <span className="tabular-nums"> {uso(e.utilizacao)}</span>}</span>}
      </span>
      <span className="flex w-full flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-2.5">
        <span className="truncate text-[13.5px] font-semibold">{d.nome}</span>
        <span className="truncate text-[12px] text-muted">{[e.projeto, e.material].filter(Boolean).join(" · ")}</span>
        <span className="mt-auto flex items-center gap-2 pt-1 text-[12px] text-muted">
          {e.aceito ? <span className="flex items-center gap-1 text-ok"><BadgeCheck size={13} aria-hidden />{t("fea.doc.accepted", { revisao: e.revisao })}</span>
            : e.desatualizado ? <span className="flex items-center gap-1 text-warn"><TriangleAlert size={13} aria-hidden />{t("fea.doc.outdated")}</span>
            : e.revisao > 0 && <span>Rev. {e.revisao}</span>}
          {e.substituido && <span>{t("fea.doc.superseded")}</span>}
          <span className="ml-auto shrink-0">{quando(d.atualizado_em)}</span>
        </span>
      </span>
    </button>
  </li>
}

export const Pecas: Casa = ({ modulos, filtro }) => {
  const { t } = useTranslation()
  const modulo = modulos.find((m) => m.id === "pecas"), motivo = modulo ? motivoDeBloqueio(modulo) : null
  const irPara = useEstacao((s) => s.irPara)
  const lista = useQuery({ queryKey: ["estudos-de-pecas"], queryFn: () => pedido<EstudoNaLista[]>(`${rota}/studies`, "GET"), enabled: !motivo })
  const envio = useEnvio()
  const enviar = (arquivos: File[]) => {
    if (arquivos.length && podeTrocar()) envio.mutate({ arquivos, novo: true }, { onSuccess: (r) => { if (r.estudo.rodadas?.length) irPara(VISTA_DA_BANCADA) } })
  }
  const { sobre, lugar } = useSoltar(enviar)
  if (motivo) return <p className="text-muted">{motivo}</p>
  const vistos = (lista.data ?? []).filter((e) => combina([e.documento.nome, e.projeto, e.modelo, e.material, e.conclusao && t(`fea.conclusion.${e.conclusao}`)].filter(Boolean).join(" "), filtro))
  return <div className="flex min-h-[60vh] flex-col gap-4" {...lugar}>
    {!filtro && <NaBancada />}
    {!filtro && !lista.isPending && <Comeco envio={envio} enviar={enviar} sobre={sobre} curto={!!lista.data?.length} />}
    <ErroProjeto erro={lista.error} />
    {lista.isPending ? <p role="status" className="text-muted">{t("fea.loadingStudies")}</p>
      : (vistos.length > 0 || !!filtro) && <section aria-label={t("fea.savedStudies")}>
        <Titulo Icone={History}>{t("fea.savedStudies")}</Titulo>
        {vistos.length ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))] gap-3" data-testid="estudos-de-pecas">{vistos.map((e) => <Estudo key={e.documento.id} e={e} />)}</ul>
          : <p className="text-[13px] text-muted">{t("fea.noneFound", { busca: filtro })}</p>}
      </section>}
  </div>
}
