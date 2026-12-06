/** Situação do vínculo de um bloco Seção desenhada com o documento de seção do projeto. */
import type { ReferenciaDeSecao } from "@/types/montador"

export type SituacaoDaReferencia = "em dia" | "desatualizada" | "quebrada"

export function situacaoDaReferencia(
  referencia: ReferenciaDeSecao,
  documentos: readonly { id: string; versao: number }[],
): SituacaoDaReferencia {
  const fonte = documentos.find((d) => d.id === referencia.documento)
  if (!fonte) return "quebrada"
  return fonte.versao > referencia.versao ? "desatualizada" : "em dia"
}

/** A seção de que uma opção de bloco depende: a seção desenhada ou a seção de uma medida com nome. */
export function secaoDaOpcao(chave: string, valor: string): string | null {
  if (chave === "desenho") return valor
  if (chave === "medida") return /^\S+ \((.*)\)$/.exec(valor)?.[1] ?? null
  return null
}
