import type { TelaDaFerramenta } from "@/modules/registro"

import { Bancada } from "./Bancada"

export const telas = {
  resultados_solidworks: { centro: Bancada, inteira: true, semTrilho: true },
} satisfies Record<string, TelaDaFerramenta>
