/** A entrada de Fórmulas de artigos: as folhas do projeto, uma nova, e a biblioteca comum. */
import { useQueries, useQueryClient } from "@tanstack/react-query"
import { Plus, Sigma } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { PARTES } from "@/modules/formula-studio/NovaMontagem"
import { ehFolha } from "@/modules/formula-studio/lib/folha"
import { ErroProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { criarDocumento, obterDocumento, obterFormulaSalva } from "@/services/api"
import { useModulos, useProjeto } from "@/services/consultas"
import { motivoDoModulo } from "@/services/liberacao"
import { useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"
import type { Grafo } from "@/types/montador"

import { FormulasSalvas } from "./Salvas"

export function PortaDasFormulas() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const abrirAba = useEstacao((s) => s.abrirAba)
  const cliente = useQueryClient()
  const projeto = useProjeto(projetoId)
  const modulos = useModulos()
  const [parte, definirParte] = useState("solidos")
  const [erro, setErro] = useState<unknown>(null)
  const [criando, setCriando] = useState(false)
  const documentos = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula")
  const conteudos = useQueries({
    queries: documentos.map((d) => ({
      queryKey: ["parte-da-montagem", d.id, d.versao], queryFn: () => obterDocumento(d.id), staleTime: Infinity,
    })),
  })
  const folhas = documentos.filter((_, i) => ehFolha(conteudos[i]?.data?.conteudo))

  const nova = async (salva?: string) => {
    if (!projetoId) return
    setCriando(true)
    setErro(null)
    try {
      const grafo = salva ? (await obterFormulaSalva(salva)).grafo as unknown as Grafo : null
      const nome = t("sheet.newName", { numero: folhas.length + 1 })
      const doc = await criarDocumento(projetoId, "formula", nome, { parte, modo: "artigos" })
      await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
      if (grafo) {
        await useFormulas.getState().carregar(doc.id)
        await useFormulas.getState().executar(doc.id, [{ acao: "folha", operacao: "juntar", grafo }])
      }
      abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
    } catch (falha) {
      setErro(falha)
    } finally {
      setCriando(false)
    }
  }

  return <PaginaProjeto titulo="sheet.group">
    <p className="max-w-4xl text-muted">{t("sheet.about")}</p>
    <label className="block max-w-xs text-[12px]">{t("sheet.area")}
      <select value={parte} onChange={(e) => definirParte(e.target.value)}
        className="mt-0.5 block h-7 w-full rounded border border-line bg-surface px-1.5">
        {[...PARTES, { parte: "geral", modulo: "formulas" } as const].map((p) => <option key={p.parte} value={p.parte} disabled={!!motivoDoModulo(modulos.data, p.modulo)}>
          {t(`newAssembly.kind.${p.parte}`)}</option>)}
      </select>
    </label>
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <section aria-label={t("sheet.sheets")} className="space-y-2 rounded border border-line p-3">
        <h2 className="text-[13px] font-semibold">{t("sheet.sheets")}</h2>
        {!projetoId ? <p className="text-muted">{t("formulaParts.noProject")}</p> : <>
          {conteudos.some((c) => c.isLoading) ? <p className="text-muted">{t("sheet.loading")}</p>
            : folhas.length === 0 ? <p className="text-muted">{t("sheet.noSheets")}</p>
              : <ul className="space-y-1">{folhas.map((d) => <li key={d.id}>
                <button type="button" className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-accent hover:bg-accent-soft"
                  onClick={() => abrirAba({ documentoId: d.id, projetoId, tipo: "formula", nome: d.nome })}>
                  <Sigma size={13} aria-hidden />{d.nome}
                </button>
                <span className="ml-2 text-muted">{t("formulaParts.version", { versao: d.versao })}</span>
              </li>)}</ul>}
          <Botao variante="primario" disabled={criando} onClick={() => void nova()}><Plus size={13} />{t("sheet.newSheet")}</Botao>
        </>}
        <ErroProjeto erro={erro ?? projeto.error} />
      </section>
      <section aria-label={t("sheet.saved")} className="space-y-2 rounded border border-line p-3">
        <h2 className="text-[13px] font-semibold">{t("sheet.saved")}</h2>
        <FormulasSalvas parte={parte} acao={t(projetoId ? "sheet.openSaved" : "formulaParts.noProject")}
          desabilitada={criando || !projetoId} aoEscolher={(f) => nova(f.id)} />
      </section>
    </div>
  </PaginaProjeto>
}
