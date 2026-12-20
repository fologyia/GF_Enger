import { CentroDaAnalise } from "@/modules/analise-desenho/CentroDaAnalise"
import { CentroDoMontador } from "@/modules/formula-studio/CentroDoMontador"
import { ExploradorDoMontador } from "@/modules/formula-studio/Explorador"
import { InspetorDoMontador } from "@/modules/formula-studio/Inspetor"
import { PainelInferiorDoMontador } from "@/modules/formula-studio/PainelInferior"
import { useArquivosDoMontador } from "@/modules/formula-studio/useArquivos"
import { PortaDasFormulas } from "./formulas-de-artigos/Porta"
import type { TelaDaFerramenta } from "@/modules/registro"

function ComandosDoMontador() {
  useArquivosDoMontador()
  return null
}

export const telas = {
  montador_formulas: {
    vista: "formula",
    centro: CentroDoMontador,
    explorador: ExploradorDoMontador,
    inspetor: InspetorDoMontador,
    inferior: PainelInferiorDoMontador,
    comandos: ComandosDoMontador,
  },
  formulas_de_artigos: { centro: PortaDasFormulas },
  analise_sobre_desenho: { vista: "drawing", centro: CentroDaAnalise },
} satisfies Record<string, TelaDaFerramenta>
