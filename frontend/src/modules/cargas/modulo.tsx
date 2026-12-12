import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDeCargas } from "./CentroDeCargas"

export const telas = {
  cargas_esqueleto: { centro: () => <CentroDeCargas ferramenta="cargas_esqueleto" /> },
  vento_estrutura_aberta: { centro: () => <CentroDeCargas ferramenta="vento_estrutura_aberta" /> },
  vento_nbr6123: { centro: () => <CentroDeCargas ferramenta="vento_nbr6123" /> },
  plano_cargas: { centro: () => <CentroDeCargas ferramenta="plano_cargas" /> },
  casos_carga: { centro: () => <CentroDeCargas ferramenta="casos_carga" /> },
} satisfies Record<string, TelaDaFerramenta>
