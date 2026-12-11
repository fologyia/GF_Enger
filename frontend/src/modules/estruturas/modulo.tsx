import { CentroDoConjunto } from "@/modules/conjuntos/CentroDoConjunto"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  vigas_eixos: { vista: "assembly", centro: CentroDoConjunto },
} satisfies Record<string, TelaDaFerramenta>
