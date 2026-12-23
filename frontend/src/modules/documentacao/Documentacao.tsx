/**
 * Documentação do projeto: os documentos reunidos por ferramenta, com o que o memorial de cada um
 * entrega. "Abrir o memorial" leva ao modo Memorial do documento (Montador e Desenhar seção) ou
 * à Análise sobre desenho, onde fica o Word dela. O memorial consolidado junta todos num ZIP e não
 * sai enquanto uma montagem ou peça de conjunto usar uma seção que mudou ou sumiu do projeto, ou um
 * campo usar variável do projeto que mudou depois de ir para ele.
 */
import { useTranslation } from "react-i18next"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowUpRight, Check } from "lucide-react"
import type { ReactNode } from "react"

import { Botao } from "@/components/ui"
import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"
import { MolduraDoProjeto, Quadro } from "@/modules/plataforma/MolduraDoProjeto"
import { abrirDocumentoDoProjeto, vistasProjeto } from "@/modules/plataforma/projeto-consultas"
import { EsperaProjeto } from "@/modules/plataforma/ProjetoUI"
import { ehTrabalho } from "@/modules/plataforma/projetos"
import { baixarMemorialConsolidado, listarRegistros, obterDocumento, registrarDocumento, usosDasVariaveis, mensagemDoErro, type ResumoDeDocumento } from "@/services/api"
import { useModulos, useProjeto } from "@/services/consultas"
import { motivoDoDocumento } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"
import { type Aba, useEstacao } from "@/stores/workspace"
import type { ConteudoDeFormula } from "@/types/montador"

import { MemoriaisRegistrados } from "./MemoriaisRegistrados"

/** Cada ferramenta e os tipos de documento dela (Estruturas também abre as vigas antigas). */
const FERRAMENTAS: { tipo: Aba["tipo"]; tipos: string[] }[] = [
  { tipo: "variables", tipos: ["variables"] },
  { tipo: "formula", tipos: ["formula"] },
  { tipo: "drawing", tipos: ["drawing"] },
  { tipo: "section", tipos: ["section"] },
  { tipo: "assembly", tipos: ["assembly", "beam"] },
]

type Vinculo = { documento: string; nome: string; versao: number }

/** As seções do projeto de que o documento depende: blocos do Montador e peças do conjunto desenhado. */
function vinculos(tipo: string, conteudo: unknown): Vinculo[] {
  if (tipo === "formula") return Object.values((conteudo as Partial<ConteudoDeFormula> | undefined)?.referencias ?? {})
  const pecas = (conteudo as { portico?: { pecas?: { secao?: { documento?: string | null; nome: string; versao?: number | null } | null }[] } } | undefined)
    ?.portico?.pecas ?? []
  return pecas.flatMap((p) => (p.secao?.documento ? [{ documento: p.secao.documento, nome: p.secao.nome, versao: p.secao.versao ?? 0 }] : []))
}

/** Desenho, tabela de variáveis e modelo entram no memorial pelos cálculos que os usam: não há o que registrar neles. */
const SEM_REGISTRO = new Set<string>(["drawing", "variables", "structural_model"])
const registravel = (d: ResumoDeDocumento) => ehTrabalho(d) && !SEM_REGISTRO.has(d.tipo)

export function DocumentacaoDoProjeto() {
  return <MolduraDoProjeto titulo="projectPage.report" ajuda="projectPage.reportHelp">{(id) => <Conteudo key={id} projetoId={id} />}</MolduraDoProjeto>
}

function Conteudo({ projetoId }: { projetoId: string }) {
  const { t } = useTranslation()
  const { abrirAba, definirModo, definirModoDaSecao } = useEstacao()
  const avisar = useMensagens((s) => s.avisar)
  const consultas = useQueryClient()
  const projeto = useProjeto(projetoId)
  const catalogo = useModulos()
  const montagens = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula" || d.tipo === "assembly")
  const conteudos = useQueries({
    queries: montagens.map((d) => ({
      queryKey: ["documentacao", d.id, d.versao],
      queryFn: () => obterDocumento(d.id),
    })),
  })
  const desatualizadas = new Set(montagens.filter((d, i) =>
    vinculos(d.tipo, conteudos[i]?.data?.conteudo).some((r) => situacaoDaReferencia(r, projeto.data!.documentos) !== "em dia"),
  ).map((d) => d.id))
  // Campos com variável do projeto que mudou ou sumiu (o servidor confere com o valor gravado).
  const assinatura = (projeto.data?.documentos ?? []).map((d) => `${d.id}:${d.versao}`).join(",")
  const usos = useQuery({
    queryKey: ["usos-das-variaveis", projetoId, assinatura],
    queryFn: () => usosDasVariaveis(projetoId), enabled: !!projeto.data,
  })
  const comVariavelAtrasada = new Set((usos.data ?? []).filter((u) => u.situacao !== "em dia").map((u) => u.documento))
  const bloqueado = desatualizadas.size > 0 || comVariavelAtrasada.size > 0
  const emitir = useMutation({
    mutationFn: () => baixarMemorialConsolidado(projetoId),
    onSuccess: (zip) => {
      const link = document.createElement("a")
      link.href = URL.createObjectURL(zip)
      link.download = "memorial-consolidado.zip"
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
  })
  const registros = useQuery({ queryKey: ["registros", projetoId], queryFn: () => listarRegistros(projetoId) })
  const registrar = useMutation({
    // Um que não registra (sem cálculo gravado ainda) não impede os outros.
    mutationFn: async (docs: ResumoDeDocumento[]) => {
      const falhas: string[] = []
      let feitos = 0
      for (const d of docs) {
        try { feitos += (await registrarDocumento(d.id, d.versao)).length } catch (e) { falhas.push(`${d.nome}: ${mensagemDoErro(e)}`) }
      }
      return { feitos, falhas }
    },
    onSuccess: async ({ feitos, falhas }) => {
      await Promise.all([["registros", projetoId], ["opcoes-do-memorial", projetoId], ["projeto", projetoId, "sequencia"], ["painel-projeto", projetoId]]
        .map((queryKey) => consultas.invalidateQueries({ queryKey })))
      if (feitos) avisar("ok", t("docs.registered", { count: feitos }))
      if (falhas.length) avisar("alerta", falhas.join(" "))
    },
  })
  if (!projeto.data) return <EsperaProjeto erro={projeto.error} />

  const { id, documentos } = projeto.data
  const conhecidos = documentos.filter((d) => FERRAMENTAS.some((f) => f.tipos.includes(d.tipo)))
  const outros = documentos.filter((d) => vistasProjeto[d.tipo] && ehTrabalho(d))
  const bloqueios = new Map(conhecidos.map((doc) => [doc.id, motivoDoDocumento(catalogo.data ?? [], doc.tipo)]))
  const motivos = [...new Set([...bloqueios.values()].filter(Boolean))]
  const registrado = (d: ResumoDeDocumento) => !!registros.data?.some((r) => r.documento_id === d.id && r.versao_documento === d.versao && r.situacao === "atual")
  const faltam = documentos.filter((d) => registravel(d) && !registrado(d) && !motivoDoDocumento(catalogo.data ?? [], d.tipo))
  const linha = (doc: ResumoDeDocumento, detalhe: string, avisos: ReactNode, abrir: ReactNode) => <li key={doc.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
    <div className="min-w-56 flex-1"><button type="button" data-testid={`documento-${doc.id}`} className="text-left font-semibold hover:text-accent" onClick={() => abrirDocumentoDoProjeto(doc)}>{doc.nome}</button><p className="text-[12px] text-muted">{t("docs.version", { versao: doc.versao })} · {detalhe}</p>{avisos}</div>
    {registravel(doc) && registros.data && (registrado(doc) ? <span className="flex items-center gap-1 text-ok"><Check size={14} aria-hidden />{t("projectPage.recorded")}</span>
      : <Botao disabled={registrar.isPending || !faltam.includes(doc)} aria-label={t("docs.registerNamed", { nome: doc.nome })} onClick={() => registrar.mutate([doc])}>{t("docs.registerShort")}</Botao>)}
    {abrir}
  </li>
  const grupo = (titulo: string, conteudo: ReactNode) => <div key={titulo}><h3 className="border-b border-line pb-1 text-[12px] font-semibold text-muted">{titulo}</h3>
    <ul className="divide-y divide-line" aria-label={titulo}>{conteudo}</ul></div>

  const calculos = <Quadro titulo={t("docs.works")} ajuda={t("docs.worksHelp")} acoes={faltam.length > 1 && <Botao variante="primario" disabled={registrar.isPending} onClick={() => registrar.mutate(faltam)}>
    {registrar.isPending ? t("docs.registering") : t("docs.registerAll", { count: faltam.length })}</Botao>}>
    {!conhecidos.length && !outros.length ? <p className="text-muted">{t("projects.noDocuments")}</p> : <div className="flex flex-col gap-4">
      {conhecidos.length > 0 && <p className="text-muted" data-testid="resumo-da-documentacao">
        {FERRAMENTAS.filter((f) => f.tipo !== "variables" || conhecidos.some((d) => d.tipo === "variables"))
          .map((f) => `${t(`docs.group.${f.tipo}`)}: ${conhecidos.filter((d) => f.tipos.includes(d.tipo)).length}`).join(" · ")}
      </p>}
      {FERRAMENTAS.map((ferramenta) => {
        const docs = conhecidos.filter((d) => ferramenta.tipos.includes(d.tipo))
        return docs.length > 0 && grupo(t(`docs.group.${ferramenta.tipo}`), docs.map((doc) => linha(doc, t(`docs.output.${ferramenta.tipo}`), <>
          {bloqueios.get(doc.id) && <p className="text-warn">{t("shell.notAllowed")}</p>}
          {desatualizadas.has(doc.id) && <p className="text-warn" data-testid={`desatualizada-${doc.id}`}>{t("docs.sectionReview")}</p>}
          {comVariavelAtrasada.has(doc.id) && <p className="text-warn" data-testid={`variavel-atrasada-${doc.id}`}>{t("docs.variableReview")}</p>}
        </>, <Botao aria-label={t("docs.openNamed", { nome: doc.nome })} onClick={() => {
          if (doc.tipo === "variables") return abrirAba({ documentoId: doc.id, projetoId: id, nome: doc.nome, tipo: "variables" })
          if (doc.tipo === "formula") definirModo(doc.id, "Memorial")
          if (doc.tipo === "section") definirModoDaSecao(doc.id, "Memorial")
          abrirAba({ documentoId: doc.id, projetoId: id, nome: doc.nome, tipo: doc.tipo as Aba["tipo"] })
        }}>{bloqueios.get(doc.id) ? t("docs.openDocument") : t("docs.openReport")}</Botao>)))
      })}
      {outros.length > 0 && grupo(t("docs.group.tools"), outros.map((d) => linha(d, t(`type.${d.tipo}`), null,
        <Botao aria-label={t("docs.openNamed", { nome: d.nome })} onClick={() => abrirDocumentoDoProjeto(d)}>{t("shell.open")}<ArrowUpRight size={13} aria-hidden /></Botao>)))}
    </div>}
  </Quadro>

  const consolidado = conhecidos.length > 0 && <Quadro titulo={t("docs.consolidated")} ajuda={t("docs.zipHint")}>
    <Botao data-testid="emitir-memorial" disabled={emitir.isPending || bloqueado || !catalogo.data || motivos.length > 0} title={motivos[0] ?? t("docs.zipHint")} onClick={() => emitir.mutate()}>
      {emitir.isPending ? t("docs.generating") : t("docs.zip")}</Botao>
    {motivos.length > 0 && <p className="mt-2 text-warn" data-testid="memorial-bloqueado-por-modulo">{motivos.join(". ")}</p>}
    {desatualizadas.size > 0 && <p className="mt-2 text-warn" data-testid="memorial-bloqueado">{t("docs.sectionPending")}</p>}
    {comVariavelAtrasada.size > 0 && <p className="mt-2 text-warn" data-testid="memorial-bloqueado-por-variavel">{t("docs.variablePending")}</p>}
    {emitir.error && <p className="mt-2 text-err">{mensagemDoErro(emitir.error)}</p>}
  </Quadro>

  return <div data-testid="documentacao"><MemoriaisRegistrados projetoId={id} versoes={assinatura} calculos={calculos} consolidado={consolidado} /></div>
}
