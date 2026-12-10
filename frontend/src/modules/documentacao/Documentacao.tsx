/**
 * Documentação do projeto: os documentos reunidos por ferramenta, com o que o memorial de cada um
 * entrega. "Abrir o memorial" leva ao modo Memorial do documento (Montador e Desenhar seção) ou
 * à Análise sobre desenho, onde fica o Word dela. O memorial consolidado junta todos num ZIP e não
 * sai enquanto uma montagem ou peça de conjunto usar uma seção que mudou ou sumiu do projeto.
 */
import { useMutation, useQueries } from "@tanstack/react-query"

import { Botao, Secao, Vazio } from "@/components/ui"
import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"
import { baixarMemorialConsolidado, obterDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { type Aba, useEstacao } from "@/stores/workspace"
import type { ConteudoDeFormula } from "@/types/montador"

const FERRAMENTAS: { tipo: Aba["tipo"]; titulo: string; saidas: string }[] = [
  { tipo: "formula", titulo: "Montador de fórmulas", saidas: "Word e Excel da montagem" },
  { tipo: "drawing", titulo: "Análise sobre desenho", saidas: "Word da análise" },
  { tipo: "section", titulo: "Desenhar seção", saidas: "Word e PNG da seção" },
  { tipo: "assembly", titulo: "Conjuntos mecânicos", saidas: "Word do conjunto (esquema e resultados)" },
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
  const { projetoId, irPara, abrirAba, definirModo, definirModoDaSecao } = useEstacao()
  const projeto = useProjeto(projetoId)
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
  if (!projetoId) return <Vazio titulo="Nenhum projeto aberto">
    <Botao onClick={() => irPara("overview")}>Abrir projeto</Botao>
  </Vazio>
  if (!projeto.data) return <Vazio titulo={projeto.isError ? "O projeto não abriu" : "Abrindo o projeto…"}>
    {projeto.error?.message}
  </Vazio>

  const { id, nome, documentos } = projeto.data
  const conhecidos = documentos.filter((d) => FERRAMENTAS.some((f) => f.tipo === d.tipo))
  return <div className="h-full overflow-y-auto p-3" data-testid="documentacao">
    <Secao titulo={nome}>
      {conhecidos.length === 0
        ? <p className="text-[12px] text-muted">O projeto ainda não tem documentos.</p>
        : <p className="text-[12px] text-muted" data-testid="resumo-da-documentacao">
          {FERRAMENTAS.map((f) => `${f.titulo}: ${conhecidos.filter((d) => d.tipo === f.tipo).length}`).join(" · ")}
        </p>}
      {conhecidos.length > 0 && <div className="mt-2">
        <Botao variante="primario" data-testid="emitir-memorial" disabled={emitir.isPending || desatualizadas.size > 0}
          title="ZIP com um índice (versão, data e motor de cada documento) e o memorial de cada um."
          onClick={() => emitir.mutate()}>
          {emitir.isPending ? "Emitindo…" : "Emitir memorial consolidado"}
        </Botao>
        {desatualizadas.size > 0 && <p className="mt-1 text-[12px] text-warn" data-testid="memorial-bloqueado">
          Há montagem ou conjunto com seção que mudou ou sumiu: atualize ou mantenha fixada antes de emitir.
        </p>}
        {emitir.error && <p className="mt-1 text-[12px] text-err">{emitir.error.message}</p>}
      </div>}
    </Secao>
    {FERRAMENTAS.map((ferramenta) => {
      const docs = conhecidos.filter((d) => d.tipo === ferramenta.tipo)
      if (!docs.length) return null
      return <Secao key={ferramenta.tipo} titulo={ferramenta.titulo}>
        <ul className="divide-y divide-line" aria-label={ferramenta.titulo}>
          {docs.map((doc) => <li key={doc.id} className="flex items-center justify-between gap-3 py-2">
            <div className="text-[12px]">
              <p className="font-medium">{doc.nome}</p>
              <p className="text-muted">Versão {doc.versao} · {ferramenta.saidas}</p>
              {desatualizadas.has(doc.id) && <p className="text-warn" data-testid={`desatualizada-${doc.id}`}>
                Usa uma seção que mudou ou sumiu do projeto: confira antes de emitir.
              </p>}
            </div>
            <Botao aria-label={`Abrir ${doc.nome}`} onClick={() => {
              if (doc.tipo === "formula") definirModo(doc.id, "Memorial")
              if (doc.tipo === "section") definirModoDaSecao(doc.id, "Memorial")
              abrirAba({ documentoId: doc.id, projetoId: id, nome: doc.nome, tipo: doc.tipo as Aba["tipo"] })
            }}>Abrir o memorial</Botao>
          </li>)}
        </ul>
      </Secao>
    })}
  </div>
}
