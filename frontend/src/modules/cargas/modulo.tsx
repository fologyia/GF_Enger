import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDeCargas } from "./CentroDeCargas"

export const telas = {
  cargas_esqueleto: { centro: () => <CentroDeCargas ferramenta="cargas_esqueleto" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  vento_estrutura_aberta: { centro: () => <CentroDeCargas ferramenta="vento_estrutura_aberta" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  vento_nbr6123: { centro: () => <CentroDeCargas ferramenta="vento_nbr6123" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  plano_cargas: { centro: () => <CentroDeCargas ferramenta="plano_cargas" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  casos_carga: { centro: () => <CentroDeCargas ferramenta="casos_carga" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
} satisfies Record<string, TelaDaFerramenta>
