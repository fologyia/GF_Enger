import type { TelaDaFerramenta } from "@/modules/registro"

import { Ajustes } from "./Ajustes"
import { Pecas } from "./Pecas"

export const telas = {
  assistente_cargas: { centro: Pecas },
  ajustes_e_tolerancias: { centro: Ajustes },
} satisfies Record<string, TelaDaFerramenta>
