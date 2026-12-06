/**
 * Documentação do projeto: os documentos reunidos por ferramenta, com o que o memorial de cada um
 * entrega. "Abrir o memorial" leva ao modo Memorial do documento (Montador e Desenhar seção) ou
 * à Análise sobre desenho, onde fica o Word dela. O memorial consolidado num só arquivo é da E7.
 */
import { useQueries } from "@tanstack/react-query"

import { Botao, Secao, Vazio } from "@/components/ui"
import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"
import { obterDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { type Aba, useEstacao } from "@/stores/workspace"
import type { ConteudoDeFormula } from "@/types/montador"

const FERRAMENTAS: { tipo: Aba["tipo"]; titulo: string; saidas: string }[] = [
  { tipo: "formula", titulo: "Montador de fórmulas", saidas: "Word e Excel da montagem" },
  { tipo: "drawing", titulo: "Análise sobre desenho", saidas: "Word da análise" },
  { tipo: "section", titulo: "Desenhar seção", saidas: "Word e PNG da seção" },
]

export function DocumentacaoDoProjeto() {
  const { projetoId, irPara, abrirAba, definirModo, definirModoDaSecao } = useEstacao()
  const projeto = useProjeto(projetoId)
  const montagens = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula")
  const conteudos = useQueries({
    queries: montagens.map((d) => ({
      queryKey: ["documentacao", d.id, d.versao],
      queryFn: () => obterDocumento(d.id),
    })),
  })
  const desatualizadas = new Set(montagens.filter((_, i) => {
    const referencias = (conteudos[i]?.data?.conteudo as Partial<ConteudoDeFormula> | undefined)?.referencias ?? {}
    return Object.values(referencias).some((r) => situacaoDaReferencia(r, projeto.data!.documentos) !== "em dia")
  }).map((d) => d.id))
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
