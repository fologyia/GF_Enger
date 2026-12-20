import { PortaDasFormulas } from "./formulas-de-artigos/Porta"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  formulas_de_artigos: { centro: PortaDasFormulas },
} satisfies Record<string, TelaDaFerramenta>
