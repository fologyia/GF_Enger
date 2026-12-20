import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import { FormulasRecebidas } from "@/modules/formulas/formulas-de-artigos/Recebidas"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDoCalorNoTempo } from "./CentroDoCalorNoTempo"
import { CentroDoCircuitoFechado } from "./CentroDoCircuitoFechado"

export const telas = {
  montador_termico: { centro: () => <PortaDoMontador parte="termico" /> },
  montador_processos: { centro: () => <PortaDoMontador parte="processos" /> },
  circuito_fechado: { centro: CentroDoCircuitoFechado, inspetor: LugarDoInspetor, inferior: LugarInferior },
  calor_no_tempo: { centro: CentroDoCalorNoTempo, inspetor: LugarDoInspetor, inferior: LugarInferior },
  formulas_recebidas_termica: { centro: () => <FormulasRecebidas area="termica" /> },
} satisfies Record<string, TelaDaFerramenta>
