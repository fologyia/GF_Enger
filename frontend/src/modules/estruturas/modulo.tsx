import { CentroDoConjunto } from "@/modules/conjuntos/CentroDoConjunto"
import { CentroDaSecao } from "@/modules/secao/CentroDaSecao"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  vigas_eixos: { vista: "assembly", centro: CentroDoConjunto },
  estudo_secao: { vista: "section", centro: CentroDaSecao },
} satisfies Record<string, TelaDaFerramenta>
