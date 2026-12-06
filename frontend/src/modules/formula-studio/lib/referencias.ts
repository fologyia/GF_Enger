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
