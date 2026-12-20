/** Salvar, reabrir, atualizar, excluir e registrar o estudo no projeto, e emitir o memorial. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { campo, ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { aEstudo, rota, type Estudo, type Gravado } from "./modelo"

export function BarraDoDocumento({ estudo, pronto, abrir }: { estudo: Estudo; pronto: boolean; abrir: (e: Estudo | null) => void }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  /** `como`: o estudo da tela no momento da gravação, para saber se algo mudou depois. */
  const [selecao, selecionar] = useState<{ projeto: string | null; doc: Gravado; como: string } | null>(null)
  const aberto = selecao?.projeto === projetoId ? selecao : undefined
  const doc = aberto?.doc
  const [nome, nomear] = useState("")
  const cache = useQueryClient()
  const caminho = `${rota}/projects/${projetoId}`
  const chave = ["documentos-fea", projetoId]
  const lista = useQuery({ queryKey: chave, queryFn: () => pedido<Gravado[]>(caminho, "GET"), enabled: !!projetoId })
  const invalidar = () => [chave, ["projetos"], ["projeto", projetoId]].forEach((queryKey) => void cache.invalidateQueries({ queryKey }))
  const titulo = nome.trim() || estudo.nome || t("fea.defaultName")
  const salvar = useMutation({
    mutationFn: async (atualizar: boolean) => {
      const atual = atualizar ? doc?.documento : undefined
      const como = JSON.stringify(estudo)
      const gravado = await pedido<Gravado>(atual ? `${caminho}/${atual.id}` : caminho, atual ? "PUT" : "POST",
        { estudo, nome: titulo, versao: atual?.versao ?? 0 })
      return { gravado, como }
    },
    onSuccess: ({ gravado, como }) => { selecionar({ projeto: projetoId, doc: gravado, como }); nomear(gravado.documento.nome); invalidar() },
  })
  const apagar = useMutation({
    mutationFn: () => pedido<void>(`${caminho}/${doc!.documento.id}?versao=${doc!.documento.versao}`, "DELETE"),
    onSuccess: () => { selecionar(null); nomear(""); invalidar() },
  })
  const emitir = useMutation({
    mutationFn: async (formato: "docx" | "csv") => {
      const arquivo = await baixarEmissao(`${rota}/report/${formato}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ estudo: { ...estudo, nome: titulo } }),
      })
      baixarArquivo(arquivo, `${titulo.replace(/[\\/:*?"<>|]/g, "-")}.${formato}`)
    },
  })
  const alterado = !!aberto && (aberto.como !== JSON.stringify(estudo) || titulo !== doc!.documento.nome)
  return <section aria-label={t("fea.documents")} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {projetoId && <select aria-label={t("fea.openDocument")} className={campo + " !w-56"} value={doc?.documento.id ?? ""} onChange={(e) => {
      const escolhido = lista.data?.find((d) => d.documento.id === e.currentTarget.value)
      const novo = escolhido ? aEstudo(escolhido.estudo) : null
      selecionar(escolhido ? { projeto: projetoId, doc: escolhido, como: JSON.stringify(novo) } : null)
      nomear(escolhido?.documento.nome ?? "")
      abrir(novo)
    }}>
      <option value="">{t("fea.newStudy")}</option>
      {lista.data?.map((d) => <option key={d.documento.id} value={d.documento.id}>{d.documento.nome}{d.desatualizado ? " ⚠" : ""}</option>)}
    </select>}
    <input aria-label={t("fea.studyName")} className={campo + " !w-52"} placeholder={t("fea.studyName")} maxLength={180} value={nome}
      onChange={(e) => nomear(e.currentTarget.value)} />
    {projetoId ? <Botao disabled={!pronto || salvar.isPending} onClick={() => salvar.mutate(false)}>{t("fea.saveNew")}</Botao>
      : <span className="text-muted">{t("fea.openProject")}</span>}
    {projetoId && doc && <>
      <Botao disabled={!pronto || salvar.isPending || (!alterado && !doc.desatualizado)} onClick={() => salvar.mutate(true)}>{t("fea.update")}</Botao>
      <Botao disabled={apagar.isPending} onClick={() => { if (window.confirm(t("fea.confirmDelete", { nome: doc.documento.nome }))) apagar.mutate() }}>{t("fea.delete")}</Botao>
      <RegistrarNoProjeto projetoId={projetoId} documentoId={doc.documento.id} versao={doc.documento.versao} motivo={alterado ? t("fea.saveForRecord") : undefined} />
      {doc.desatualizado && <span className="text-warn" role="status">{t("fea.outdated")}</span>}
    </>}
    <span className="ml-auto flex gap-2">
      <Botao variante="primario" disabled={!pronto || emitir.isPending} onClick={() => emitir.mutate("docx")}>
        <Download size={13} />{t(emitir.isPending ? "fea.issuing" : "fea.word")}</Botao>
      <Botao disabled={!pronto || emitir.isPending} onClick={() => emitir.mutate("csv")}>CSV</Botao>
    </span>
    <ErroProjeto erro={lista.error ?? salvar.error ?? apagar.error ?? emitir.error} />
  </section>
}
