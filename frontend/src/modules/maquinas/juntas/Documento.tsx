/** Salvar, reabrir, atualizar e excluir a junta no projeto; a análise de cada gravação segue o motor atual. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { campo, ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, useAtenderPedido } from "@/modules/plataforma/projeto-consultas"
import { useEstacao } from "@/stores/workspace"

import { aJunta, rota, type Gravada, type Junta } from "./modelo"

export function BarraDoDocumento({ junta, pronto, abrir }: {
  junta: Junta; pronto: boolean; abrir: (j: Junta) => void
}) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const [selecao, selecionar] = useState<{ projeto: string | null; doc: Gravada } | null>(null)
  const doc = selecao?.projeto === projetoId ? selecao?.doc : undefined
  const [nome, nomear] = useState("")
  const cache = useQueryClient()
  const caminho = `${rota}/projects/${projetoId}`
  const chave = ["documentos-juntas", projetoId]
  const lista = useQuery({ queryKey: chave, queryFn: () => pedido<Gravada[]>(caminho, "GET"), enabled: !!projetoId })
  const invalidar = () => [chave, ["projetos"], ["projeto", projetoId], ["ligacoes-fea"]].forEach((queryKey) => void cache.invalidateQueries({ queryKey }))
  const salvar = useMutation({
    mutationFn: (atualizar: boolean) => {
      const atual = atualizar ? doc?.documento : undefined
      return pedido<Gravada>(atual ? `${caminho}/${atual.id}` : caminho, atual ? "PUT" : "POST",
        { junta, nome: nome.trim() || junta.nome || t("joints.defaultName"), versao: atual?.versao ?? 0 })
    },
    onSuccess: (d) => { selecionar({ projeto: projetoId, doc: d }); nomear(d.documento.nome); invalidar() },
  })
  const apagar = useMutation({
    mutationFn: () => pedido<void>(`${caminho}/${doc!.documento.id}?versao=${doc!.documento.versao}`, "DELETE"),
    onSuccess: () => { selecionar(null); nomear(""); invalidar() },
  })
  const alterado = !!doc && (JSON.stringify(doc.junta) !== JSON.stringify({ ...junta, nome: nome.trim() || junta.nome }) || (!!nome.trim() && nome.trim() !== doc.documento.nome))
  const escolher = (escolhido: Gravada | undefined) => {
    selecionar(escolhido ? { projeto: projetoId, doc: escolhido } : null)
    nomear(escolhido?.documento.nome ?? "")
    if (escolhido) abrir(aJunta(escolhido.junta))
  }
  useAtenderPedido(lista.data, (d) => { if (d.documento.id !== doc?.documento.id) escolher(d) })
  if (!projetoId) return <p className="text-muted">{t("joints.openProject")}</p>
  return <section aria-label={t("joints.projectDocuments")} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <label htmlFor="junta-aberta" className="sr-only">{t("joints.openDocument")}</label>
    <select id="junta-aberta" className={campo + " !w-56"} value={doc?.documento.id ?? ""}
      onChange={(e) => escolher(lista.data?.find((d) => d.documento.id === e.currentTarget.value))}>
      <option value="">{t("joints.newJoint")}</option>
      {lista.data?.map((d) => <option key={d.documento.id} value={d.documento.id}>{d.documento.nome}{d.desatualizada ? " ⚠" : ""}</option>)}
    </select>
    <label htmlFor="junta-nome" className="sr-only">{t("joints.jointName")}</label>
    <input id="junta-nome" className={campo + " !w-44"} placeholder={t("joints.jointName")} value={nome} onChange={(e) => nomear(e.currentTarget.value)} />
    <Botao disabled={!pronto || salvar.isPending} onClick={() => salvar.mutate(false)}>{t("joints.saveNew")}</Botao>
    {doc && <>
      <Botao disabled={!pronto || salvar.isPending || !alterado} onClick={() => salvar.mutate(true)}>{t("joints.update")}</Botao>
      <Botao disabled={apagar.isPending} onClick={() => { if (window.confirm(t("joints.confirmDelete", { nome: doc.documento.nome }))) apagar.mutate() }}>{t("joints.delete")}</Botao>
      <RegistrarNoProjeto projetoId={projetoId} documentoId={doc.documento.id} versao={doc.documento.versao}
        motivo={alterado ? t("joints.saveForRecord") : undefined} />
      {doc.desatualizada && <span className="text-warn" role="status">{t("joints.outdated")}</span>}
      {doc.conclusao && <span className="text-muted">{t("joints.savedConclusion", { c: t(`joints.conclusion_${doc.conclusao}`) })}</span>}
    </>}
    <ErroProjeto erro={lista.error ?? salvar.error ?? apagar.error} />
  </section>
}
