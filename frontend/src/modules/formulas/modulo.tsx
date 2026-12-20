import { PortaDasFormulas } from "./formulas-de-artigos/Porta"
import { FormulasRecebidas } from "./formulas-de-artigos/Recebidas"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  formulas_de_artigos: { centro: PortaDasFormulas },
  formulas_recebidas: { centro: () => <FormulasRecebidas /> },
} satisfies Record<string, TelaDaFerramenta>
