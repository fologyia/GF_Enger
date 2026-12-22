/** Salvar, reabrir, atualizar, excluir e registrar o estudo no projeto, e emitir o memorial. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BadgeCheck, Download } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { campo, ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, useAtenderPedido } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { useEstudoAberto } from "./Ligacoes"
import { aEstudo, rota, type Estudo, type Gravado } from "./modelo"

export function BarraDoDocumento({ estudo, pronto, abrir }: { estudo: Estudo; pronto: boolean; abrir: (e: Estudo | null) => void }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  /** `como`: o estudo da tela no momento da gravação, para saber se algo mudou depois. */
  const [selecao, selecionar] = useState<{ projeto: string | null; doc: Gravado; como: string } | null>(() => {
    const salvo = useEstudoAberto.getState()
    return salvo.doc && salvo.projeto === projetoId ? { projeto: salvo.projeto, doc: salvo.doc, como: salvo.como } : null
  })
  const aberto = selecao?.projeto === projetoId ? selecao : undefined
  const doc = aberto?.doc
  const [nome, nomear] = useState(() => selecao?.doc.documento.nome ?? "")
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
  // Aceite: travado depois; o memorial do aceite fica guardado. Revisão nova: outro estudo, que aponta para este.
  const [aceitando, aceitar] = useState<{ nome: string; funcao: string; registro: string; observacao: string } | null>(null)
  const confirmar = useMutation({
    mutationFn: (dados: NonNullable<typeof aceitando>) => pedido<Gravado>(`${caminho}/${doc!.documento.id}/accept`, "POST",
      { ...dados, versao: doc!.documento.versao }),
    onSuccess: (gravado) => { aceitar(null); selecionar({ projeto: projetoId, doc: gravado, como: aberto!.como }); invalidar() },
  })
  const revisar = useMutation({
    mutationFn: () => pedido<Gravado>(`${caminho}/${doc!.documento.id}/revision`, "POST", { versao: doc!.documento.versao }),
    onSuccess: (gravado) => {
      const novo = aEstudo(gravado.estudo)
      selecionar({ projeto: projetoId, doc: gravado, como: JSON.stringify(novo) }); abrir(novo); invalidar()
    },
  })
  const baixarAceito = useMutation({
    mutationFn: async () => baixarArquivo(await baixarEmissao(`${caminho}/${doc!.documento.id}/memorial`),
      doc!.aceite!.memorial_nome || `${titulo}.docx`),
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
  const aceite = doc?.aceite
  // A tela volta como estava ao sair para outra ferramenta e voltar, gravada ou não.
  useEffect(() => {
    const salvo = useEstudoAberto.getState()
    if (salvo.estudo && salvo.projeto === projetoId && salvo.estudo !== estudo) abrir(salvo.estudo)
  }, [])
  useEffect(() => {
    useEstudoAberto.setState({ projeto: projetoId, doc: doc ?? null, alterado, como: aberto?.como ?? "", estudo })
  }, [projetoId, doc, alterado, aberto?.como, estudo])
  const escolher = (escolhido: Gravado | undefined) => {
    const novo = escolhido ? aEstudo(escolhido.estudo) : null
    selecionar(escolhido ? { projeto: projetoId, doc: escolhido, como: JSON.stringify(novo) } : null)
    nomear(escolhido?.documento.nome ?? "")
    abrir(novo)
  }
  useAtenderPedido(lista.data, (d) => { if (d.documento.id !== doc?.documento.id) escolher(d) })
  const fechado = doc?.conclusao === "APROVADO" || doc?.conclusao === "REPROVADO"
  const data = (iso: string) => new Date(iso).toLocaleDateString()
  return <section aria-label={t("fea.documents")} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {projetoId && <select aria-label={t("fea.openDocument")} className={campo + " !w-56"} value={doc?.documento.id ?? ""}
      onChange={(e) => escolher(lista.data?.find((d) => d.documento.id === e.currentTarget.value))}>
      <option value="">{t("fea.newStudy")}</option>
      {lista.data?.map((d) => <option key={d.documento.id} value={d.documento.id}>
        {d.documento.nome}{d.revisao ? ` · Rev. ${d.revisao}` : ""}{d.aceite ? " ✓" : ""}{d.desatualizado && !d.aceite ? " ⚠" : ""}</option>)}
    </select>}
    <input aria-label={t("fea.studyName")} className={campo + " !w-52"} placeholder={t("fea.studyName")} maxLength={180} value={nome}
      onChange={(e) => nomear(e.currentTarget.value)} />
    {projetoId ? <Botao disabled={!pronto || salvar.isPending} onClick={() => salvar.mutate(false)}>{t("fea.saveNew")}</Botao>
      : <span className="text-muted">{t("fea.openProject")}</span>}
    {projetoId && doc && !aceite && <>
      <Botao disabled={!pronto || salvar.isPending || (!alterado && !doc.desatualizado)} onClick={() => salvar.mutate(true)}>{t("fea.update")}</Botao>
      <Botao disabled={apagar.isPending} onClick={() => { if (window.confirm(t("fea.confirmDelete", { nome: doc.documento.nome }))) apagar.mutate() }}>{t("fea.delete")}</Botao>
      <RegistrarNoProjeto projetoId={projetoId} documentoId={doc.documento.id} versao={doc.documento.versao} motivo={alterado ? t("fea.saveForRecord") : undefined} />
      <Botao disabled={alterado || doc.desatualizado || !fechado || !!aceitando} title={fechado ? (alterado ? t("fea.accept.saveFirst") : undefined) : t("fea.accept.open")}
        onClick={() => aceitar({ nome: estudo.escopo?.responsavel ?? "", funcao: "", registro: "", observacao: "" })}>{t("fea.accept.button")}</Botao>
      {doc.desatualizado && <span className="text-warn" role="status">{t("fea.outdated")}</span>}
    </>}
    {projetoId && doc && aceite && <>
      <span role="status" className="flex items-center gap-1 text-ok"><BadgeCheck size={14} aria-hidden />
        {t("fea.accept.done", { nome: aceite.nome, data: data(aceite.em), revisao: doc.revisao ?? 0, conclusao: t(`fea.conclusion.${aceite.conclusao}`) })}</span>
      <Botao disabled={baixarAceito.isPending} onClick={() => baixarAceito.mutate()}><Download size={13} />{t("fea.accept.memorial")}</Botao>
      {!doc.substituido && <Botao disabled={revisar.isPending} onClick={() => revisar.mutate()}>{t("fea.accept.revision")}</Botao>}
      {doc.substituido && <span className="text-muted">{t("fea.accept.superseded")}</span>}
      {alterado && <span className="text-warn" role="status">{t("fea.accept.locked")}</span>}
    </>}
    {aceitando && <div role="group" aria-label={t("fea.accept.title")} className="flex basis-full flex-wrap items-end gap-2 rounded border border-line p-2">
      <p className="basis-full text-muted">{t("fea.accept.help", { conclusao: t(`fea.conclusion.${doc?.conclusao ?? "INCOMPLETO"}`) })}</p>
      {(["nome", "funcao", "registro"] as const).map((k) => <label key={k} className="grid gap-1 text-muted">{t(`fea.accept.${k}`)}
        <input className={campo + " !w-48"} maxLength={k === "registro" ? 60 : 120} value={aceitando[k]}
          onChange={(e) => aceitar({ ...aceitando, [k]: e.currentTarget.value })} /></label>)}
      <label className="grid min-w-64 flex-1 gap-1 text-muted">{t("fea.accept.observacao")}
        <input className={campo} maxLength={600} value={aceitando.observacao} onChange={(e) => aceitar({ ...aceitando, observacao: e.currentTarget.value })} /></label>
      <Botao variante="primario" disabled={!aceitando.nome.trim() || confirmar.isPending} onClick={() => confirmar.mutate(aceitando)}>{t("fea.accept.confirm")}</Botao>
      <Botao onClick={() => aceitar(null)}>{t("fea.cancel")}</Botao>
    </div>}
    <span className="ml-auto flex gap-2">
      <Botao variante="primario" disabled={!pronto || emitir.isPending} onClick={() => emitir.mutate("docx")}>
        <Download size={13} />{t(emitir.isPending ? "fea.issuing" : "fea.word")}</Botao>
      <Botao disabled={!pronto || emitir.isPending} onClick={() => emitir.mutate("csv")}>CSV</Botao>
    </span>
    <ErroProjeto erro={lista.error ?? salvar.error ?? apagar.error ?? emitir.error ?? confirmar.error ?? revisar.error ?? baixarAceito.error} />
  </section>
}
