/** A tela do GB CAD: começar uma peça vazia ou de um STEP e, embaixo, as peças de todos os projetos, com a foto de cada uma. */
import { useMutation, useQuery } from "@tanstack/react-query"
import { Box, History, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"

import { LugarDeSoltar, useSoltar } from "@/components/soltar"
import { quando } from "@/lib/quando"
import { ACEITOS, criarDoStep, criarPeca, rota, type PecaNaLista } from "@/modules/gbcad/modelo"
import { abrirDocumentoDoProjeto, pedido } from "@/modules/plataforma/projeto-consultas"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { motivoDeBloqueio } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"

import { combina } from "../areas"
import { CartaoComFoto, GRADE_DE_FOTOS, Titulo } from "../pecas"
import type { Casa } from "./tipos"

function Peca({ p }: { p: PecaNaLista }) {
  const { t, i18n } = useTranslation()
  const { documento: d, resumo } = p
  const lados = resumo.lados_mm?.map((v) => v.toLocaleString(i18n.language, { maximumFractionDigits: 1 })).join(" × ")
  return <CartaoComFoto nome={d.nome} dica={d.nome} abrir={() => abrirDocumentoDoProjeto(d)}
    foto={p.tem_foto && lados ? `${rota}/parts/${d.id}/picture?v=${d.versao}` : undefined} semFoto={<Box size={40} strokeWidth={1.2} aria-hidden className="text-muted" />}
    selo={resumo.falhas ? { cor: "border-err text-err", texto: t("gbcad.failed", { count: resumo.falhas }) } : null}
    detalhes={<>
      <span className="truncate text-[12px] text-muted">{p.projeto}</span>
      <span className="mt-auto flex items-center gap-2 pt-1 text-[12px] text-muted">
        <span className="truncate tabular-nums">{lados ? `${lados} mm` : p.operacoes ? t("gbcad.operations", { count: p.operacoes }) : t("gbcad.emptyPart")}</span>
        <span className="ml-auto shrink-0">{quando(d.atualizado_em)}</span>
      </span>
    </>} />
}

export const GbCad: Casa = ({ modulos, filtro }) => {
  const { t } = useTranslation()
  const modulo = modulos.find((m) => m.id === "gbcad"), motivo = modulo ? motivoDeBloqueio(modulo) : null
  const lista = useQuery({ queryKey: ["gbcad-pecas"], queryFn: () => pedido<PecaNaLista[]>(`${rota}/parts`, "GET"), enabled: !motivo, refetchOnMount: "always" })
  const nova = useMutation({ mutationFn: () => criarPeca(t("gbcad.newPartName")) })
  const doStep = useMutation({ mutationFn: criarDoStep })
  const ocupado = nova.isPending || doStep.isPending
  const enviar = (arquivos: File[]) => {
    if (ocupado || !arquivos[0]) return
    if (arquivos.length > 1) useMensagens.getState().avisar("alerta", t("gbcad.oneStep"))
    doStep.mutate(arquivos[0])
  }
  const { sobre, lugar } = useSoltar(enviar, ACEITOS)
  if (motivo) return <p className="text-muted">{motivo}</p>
  const vistas = (lista.data ?? []).filter((p) => combina(`${p.documento.nome} ${p.projeto}`, filtro))
  return <div className="flex min-h-[60vh] flex-col gap-4" {...lugar}>
    {!filtro && <section aria-label={t("area.start")} className="grid gap-3 text-[12.5px] md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <button type="button" disabled={ocupado} onClick={() => nova.mutate()} data-testid="peca-nova"
        className="flex min-h-24 items-center gap-4 rounded-[9px] border border-line bg-panel px-5 py-3 text-left hover:border-(--cor) focus-visible:border-(--cor) focus-visible:outline-none disabled:opacity-60">
        <Plus size={28} strokeWidth={1.6} aria-hidden className="shrink-0 text-(--cor)" />
        <span><b className="block text-[15px] font-semibold">{t("gbcad.newPart")}</b><span className="text-muted">{t("gbcad.newPartHelp")}</span></span>
      </button>
      <LugarDeSoltar titulo={t("gbcad.dropStep")} ajuda={t("gbcad.dropStepHelp")} rotulo={t("gbcad.stepFiles")} aceitos={ACEITOS} enviar={enviar} sobre={sobre} ocupado={doStep.isPending} />
    </section>}
    {doStep.isPending && <p role="status">{t("gbcad.sending")}</p>}
    <ErroProjeto erro={nova.error ?? doStep.error ?? lista.error} />
    {lista.isPending ? <p role="status" className="text-muted">{t("gbcad.loadingParts")}</p>
      : (vistas.length > 0 || !!filtro) && <section aria-label={t("gbcad.savedParts")}>
        <Titulo Icone={History}>{t("gbcad.savedParts")}</Titulo>
        {vistas.length ? <ul className={GRADE_DE_FOTOS} data-testid="pecas-do-gbcad">{vistas.map((p) => <Peca key={p.documento.id} p={p} />)}</ul>
          : <p className="text-[13px] text-muted">{t("gbcad.noneFound", { busca: filtro })}</p>}
      </section>}
    <p className="mt-auto pt-2 text-[11.5px] text-muted">{t("gbcad.engineCredit")}{" "}
      <a className="text-accent underline-offset-2 hover:underline" href="/licencas/occt-wasm/SOURCE.txt" target="_blank" rel="noreferrer">{t("gbcad.licences")}</a></p>
  </div>
}
