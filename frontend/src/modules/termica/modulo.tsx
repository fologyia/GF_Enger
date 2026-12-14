import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDoCalorNoTempo } from "./CentroDoCalorNoTempo"
import { CentroDoCircuitoFechado } from "./CentroDoCircuitoFechado"

export const telas = {
  montador_termico: { centro: () => <PortaDoMontador parte="termico" /> },
  montador_processos: { centro: () => <PortaDoMontador parte="processos" /> },
  circuito_fechado: { centro: CentroDoCircuitoFechado },
  calor_no_tempo: { centro: CentroDoCalorNoTempo },
} satisfies Record<string, TelaDaFerramenta>
