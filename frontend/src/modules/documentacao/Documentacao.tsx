import { abrirDocumentoDoProjeto, vistasProjeto } from "@/modules/plataforma/projeto-consultas"
/**
 * Documentação do projeto: os documentos reunidos por ferramenta, com o que o memorial de cada um
 * entrega. "Abrir o memorial" leva ao modo Memorial do documento (Montador e Desenhar seção) ou
 * à Análise sobre desenho, onde fica o Word dela. O memorial consolidado junta todos num ZIP e não
 * sai enquanto uma montagem ou peça de conjunto usar uma seção que mudou ou sumiu do projeto, ou um
 * campo usar variável do projeto que mudou depois de ir para ele.
 */
import { useTranslation } from "react-i18next"
import { useMutation, useQueries, useQuery } from "@tanstack/react-query"

import { Botao, Secao, Vazio } from "@/components/ui"
import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"
import { baixarMemorialConsolidado, obterDocumento, usosDasVariaveis, mensagemDoErro } from "@/services/api"
import { useModulos, useProjeto } from "@/services/consultas"
import { motivoDoDocumento } from "@/services/liberacao"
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

export function DocumentacaoDoProjeto() {
  const { t } = useTranslation()
  const { projetoId, irPara, abrirAba, definirModo, definirModoDaSecao } = useEstacao()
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
    queryFn: () => usosDasVariaveis(projetoId!), enabled: !!projetoId && !!projeto.data,
  })
  const comVariavelAtrasada = new Set((usos.data ?? []).filter((u) => u.situacao !== "em dia").map((u) => u.documento))
  const bloqueado = desatualizadas.size > 0 || comVariavelAtrasada.size > 0
  const emitir = useMutation({
    mutationFn: () => baixarMemorialConsolidado(projetoId!),
    onSuccess: (zip) => {
      const link = document.createElement("a")
      link.href = URL.createObjectURL(zip)
      link.download = "memorial-consolidado.zip"
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
  })
  if (!projetoId) return <Vazio titulo={t("docs.noProject")}>
    <Botao onClick={() => irPara("overview")}>{t("docs.openProject")}</Botao>
  </Vazio>
  if (!projeto.data) return <Vazio titulo={projeto.isError ? t("docs.projectFailed") : t("docs.projectLoading")}>
    {projeto.error && mensagemDoErro(projeto.error)}
  </Vazio>

  const { id, nome, documentos } = projeto.data
  const conhecidos = documentos.filter((d) => FERRAMENTAS.some((f) => f.tipos.includes(d.tipo)))
  const bloqueios = new Map(conhecidos.map((doc) => [doc.id, motivoDoDocumento(catalogo.data ?? [], doc.tipo)]))
  const motivos = [...new Set([...bloqueios.values()].filter(Boolean))]
  return <div className="h-full overflow-y-auto p-3" data-testid="documentacao">
    <Secao titulo={nome}>
      {conhecidos.length === 0
        ? !documentos.length && <p className="text-[12px] text-muted">{t("projects.noDocuments")}</p>
        : <p className="text-[12px] text-muted" data-testid="resumo-da-documentacao">
          {FERRAMENTAS.filter((f) => f.tipo !== "variables" || conhecidos.some((d) => d.tipo === "variables"))
            .map((f) => `${t(`docs.group.${f.tipo}`)}: ${conhecidos.filter((d) => f.tipos.includes(d.tipo)).length}`).join(" · ")}
        </p>}
      {conhecidos.length > 0 && <div className="mt-2">
        <Botao variante="primario" data-testid="emitir-memorial"
          disabled={emitir.isPending || bloqueado || !catalogo.data || motivos.length > 0}
          title={motivos[0] ?? t("docs.zipHint")}
          onClick={() => emitir.mutate()}>
          {emitir.isPending ? t("docs.generating") : t("docs.zip")}
        </Botao>
        {motivos.length > 0 && <p className="mt-1 text-[12px] text-warn" data-testid="memorial-bloqueado-por-modulo">
          {motivos.join(". ")}
        </p>}
        {desatualizadas.size > 0 && <p className="mt-1 text-[12px] text-warn" data-testid="memorial-bloqueado">
          {t("docs.sectionPending")}
        </p>}
        {comVariavelAtrasada.size > 0 && <p className="mt-1 text-[12px] text-warn" data-testid="memorial-bloqueado-por-variavel">
          {t("docs.variablePending")}
        </p>}
        {emitir.error && <p className="mt-1 text-[12px] text-err">{mensagemDoErro(emitir.error)}</p>}
      </div>}
    </Secao>
    <MemoriaisRegistrados projetoId={id} versoes={assinatura} />
    {FERRAMENTAS.map((ferramenta) => {
      const docs = conhecidos.filter((d) => ferramenta.tipos.includes(d.tipo))
      if (!docs.length) return null
      return <Secao key={ferramenta.tipo} titulo={t(`docs.group.${ferramenta.tipo}`)}>
        <ul className="divide-y divide-line" aria-label={t(`docs.group.${ferramenta.tipo}`)}>
          {docs.map((doc) => <li key={doc.id} className="flex items-center justify-between gap-3 py-2">
            <div className="text-[12px]">
              <p className="font-medium">{doc.nome}</p>
              <p className="text-muted">{t("docs.version", { versao: doc.versao })} · {t(`docs.output.${ferramenta.tipo}`)}</p>
              {bloqueios.get(doc.id) && <p className="text-warn">{t("shell.notAllowed")}</p>}
              {desatualizadas.has(doc.id) && <p className="text-warn" data-testid={`desatualizada-${doc.id}`}>
                {t("docs.sectionReview")}
              </p>}
              {comVariavelAtrasada.has(doc.id) && <p className="text-warn" data-testid={`variavel-atrasada-${doc.id}`}>
                {t("docs.variableReview")}
              </p>}
            </div>
            <Botao aria-label={t("docs.openNamed", { nome: doc.nome })} onClick={() => {
              if (doc.tipo === "variables") return abrirAba({ documentoId: doc.id, projetoId: id, nome: doc.nome, tipo: "variables" })
              if (doc.tipo === "formula") definirModo(doc.id, "Memorial")
              if (doc.tipo === "section") definirModoDaSecao(doc.id, "Memorial")
              abrirAba({ documentoId: doc.id, projetoId: id, nome: doc.nome, tipo: doc.tipo as Aba["tipo"] })
            }}>{bloqueios.get(doc.id) ? t("docs.openDocument") : t("docs.openReport")}</Botao>
          </li>)}
        </ul>
      </Secao>
    })}
    {documentos.some((d) => vistasProjeto[d.tipo]) && <Secao titulo={t("project.documents")}>
      <ul className="divide-y divide-line">
        {documentos.filter((d) => vistasProjeto[d.tipo]).map((d) => <li key={d.id} className="flex justify-between gap-2 py-2">
          <span>{d.nome} · {t("docs.version", { versao: d.versao })}</span>
          <Botao onClick={() => abrirDocumentoDoProjeto(d)}>{t("docs.openDocument")}</Botao>
        </li>)}
      </ul>
    </Secao>}
  </div>
}
