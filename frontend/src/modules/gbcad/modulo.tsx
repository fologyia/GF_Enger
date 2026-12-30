import type { TelaDaFerramenta } from "@/modules/registro"

import { Desenho } from "./Desenho"

export const telas = {
  desenho_de_pecas: { centro: Desenho, inteira: true, semTrilho: true },
} satisfies Record<string, TelaDaFerramenta>
