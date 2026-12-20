/** A prancheta da folha de fórmulas, com a barra dela. */
import { ReactFlowProvider } from "@xyflow/react"
import { GitCompareArrows, LayoutGrid, Library, Maximize, Redo2, Trash2, Undo2, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone, cx } from "@/components/ui"
import { Prancheta } from "@/modules/formula-studio/Canvas"
import { arrumarFolha, fazerNaFolha, useFolha, usePorChave, usePrancheta } from "@/modules/formula-studio/contexto"
import { letrasQueRecebem } from "@/modules/formula-studio/lib/folha"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"

import { Identificar } from "./Identificar"

const EXEMPLO = ["M = q*L^2/8", "W = b*h^2/6", "σ = M/W"]

export function CentroDaFolha() {
  const { t } = useTranslation()
  const folha = useFolha()
  const porChave = usePorChave()
  const avisar = useMensagens((s) => s.avisar)
  const { api, definirApi, simples, definirSimples, escolherLigacao } = usePrancheta()
  const [identificando, identificar] = useState(false)
  const [pergunta, perguntar] = useState<{ de: string; para: string; letras: string[] } | null>(null)
  if (!folha) return null
  const { id, doc, estado, painel } = folha
  const vazia = painel.passos.length === 0
  const comparaveis = doc.selecao.filter((n) => painel.formulas[n]?.nome || painel.comparacoes[n])
  const vista = doc.vistasDaPrancheta[""]
  const { desfazer, refazer, guardarVista, moverBlocos, selecionar, guardarNaFolha } = useFormulas.getState()
  const nomeDe = (no: string) => painel.formulas[no]?.nome ?? painel.comparacoes[no]?.nome ?? ""

  const mandar = (de: string, para: string, letra: string) =>
    void fazerNaFolha(id, { acao: "folha", operacao: "ligar", de, para, letra })
  const ligar = (de: string, para: string, letra: string) => {
    if (letra || painel.comparacoes[para]) return mandar(de, para, letra)
    const letras = letrasQueRecebem(painel, de, para)
    if (!letras.length) avisar("alerta", t("sheet.nothingToLink"))
    else if (letras.length === 1) mandar(de, para, letras[0]!)
    else perguntar({ de, para, letras })
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1">
        <div className="flex items-center rounded border border-line" role="group" aria-label={t("sheet.view")}>
          {([false, true] as const).map((s) => (
            <button key={String(s)} type="button" aria-pressed={simples === s} onClick={() => definirSimples(s)}
              title={t(s ? "sheet.simpleHelp" : "sheet.detailedHelp")}
              className={cx("h-6 px-2.5 text-[11.5px]", simples === s ? "bg-accent-soft font-semibold text-accent" : "text-muted hover:text-text")}>
              {t(s ? "sheet.simple" : "sheet.detailed")}
            </button>
          ))}
        </div>
        <div className="mx-1 h-5 w-px bg-line" />
        <BotaoIcone rotulo={t("builder.undo")} atalho="Ctrl+Z" disabled={doc.calculando || !doc.passado.length} onClick={() => void desfazer(id)}>
          <Undo2 size={15} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("builder.redo")} atalho="Ctrl+Y" disabled={doc.calculando || !doc.futuro.length} onClick={() => void refazer(id)}>
          <Redo2 size={15} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("builder.arrange")} disabled={vazia} onClick={() => void api?.organizar()}><LayoutGrid size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("builder.fit")} atalho="F" disabled={vazia} onClick={() => api?.ajustar()}><Maximize size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("sheet.delete")} atalho="Delete" disabled={!doc.selecao.length || doc.calculando} onClick={() => api?.excluirSelecao()}>
          <Trash2 size={15} />
        </BotaoIcone>
        <div className="mx-1 h-5 w-px bg-line" />
        <Botao disabled={comparaveis.length < 2 || doc.calculando} title={t("sheet.compareHelp")}
          onClick={() => void fazerNaFolha(id, { acao: "folha", operacao: "comparar", ids: comparaveis, criterio: "Menor valor" })
            .then((feito) => feito && arrumarFolha(id))}>
          <GitCompareArrows size={13} />{t("sheet.compareSelected")}
        </Botao>
        <Botao className="ml-auto" variante="primario" disabled={vazia || doc.calculando} onClick={() => identificar(true)}>
          <Library size={13} />{t("sheet.saveToLibrary")}
        </Botao>
      </div>
      <div className="relative min-h-0 flex-1">
        <ReactFlowProvider key={JSON.stringify([id, doc.restauracoes, simples])}>
          <Prancheta
            grafo={estado.grafo} prefixo="" marcas={doc.avaliacao?.resultado.marcas} porChave={porChave} lacos={[]}
            destaque={doc.destaque} densidade="normal"
            viewportInicial={vista?.restauracao === doc.restauracoes ? vista.viewport : undefined}
            selecaoInicial={doc.selecao}
            aoMudarVista={(viewport) => guardarVista(id, "", doc.restauracoes, viewport)}
            aoMudarGrafo={(grafo, extra) => void fazerNaFolha(id, { acao: "grafo", grafo, colados: extra?.colados })}
            aoMover={(grafo) => moverBlocos(id, grafo)}
            aoSelecionar={(ids) => selecionar(id, ids)}
            aoRecusar={(texto) => avisar("alerta", texto)}
            registrarApi={definirApi}
            folha={{ painel, simples, aoLigar: ligar, aoEscolherLigacao: escolherLigacao,
              aoArrastar: () => doc.folha.posicionada || guardarNaFolha(id, { posicionada: true }) }}
          />
        </ReactFlowProvider>
        {vazia && <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="pointer-events-auto max-w-md space-y-2 rounded-lg border border-line bg-panel p-4 text-center">
            <h2 className="text-[14px] font-semibold">{t("sheet.empty")}</h2>
            <p className="text-[12.5px] text-muted">{t("sheet.emptyHelp")}</p>
            <Botao disabled={doc.calculando} onClick={() => void fazerNaFolha(id, {
              acao: "folha", operacao: "incluir", formulas: EXEMPLO.map((texto) => ({ texto })),
            }).then(() => arrumarFolha(id))}>{t("sheet.example")}</Botao>
          </div>
        </div>}
        {doc.calculando && <div role="status" className="pointer-events-none absolute top-2 right-2 rounded bg-panel/90 px-2 py-1 text-[11px] text-muted shadow">
          {t("builder.calculating")}</div>}
        {pergunta && <div role="dialog" aria-label={t("sheet.whichLetter")}
          className="absolute top-4 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-accent bg-panel p-3 shadow-xl">
          <div className="mb-2 flex items-center gap-3">
            <p className="text-[12.5px] font-semibold">{t("sheet.whichLetterGets", { nome: nomeDe(pergunta.de) })}</p>
            <BotaoIcone rotulo={t("newAssembly.close")} onClick={() => perguntar(null)}><X size={14} /></BotaoIcone>
          </div>
          <div className="flex flex-wrap gap-1.5">{pergunta.letras.map((l) => <Botao key={l} onClick={() => {
            perguntar(null)
            mandar(pergunta.de, pergunta.para, l)
          }}>{l}</Botao>)}</div>
        </div>}
      </div>
      {identificando && <Identificar fechar={() => identificar(false)} />}
    </div>
  )
}
