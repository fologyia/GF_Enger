import { CentroDoConjunto } from "@/modules/conjuntos/CentroDoConjunto"
import { CentroDaSecao } from "@/modules/secao/CentroDaSecao"
import { FormulasRecebidas } from "@/modules/formulas/formulas-de-artigos/Recebidas"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  vigas_eixos: { vista: "assembly", centro: CentroDoConjunto },
  estudo_secao: { vista: "section", centro: CentroDaSecao },
  formulas_recebidas_estruturas: { centro: () => <FormulasRecebidas area="estruturas" /> },
} satisfies Record<string, TelaDaFerramenta>
