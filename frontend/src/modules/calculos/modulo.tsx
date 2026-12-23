import type { TelaDaFerramenta } from "@/modules/registro"

import { PaginaDoCaderno } from "./Caderno"

export const telas = {
  cadernos: { centro: PaginaDoCaderno, inteira: true },
} satisfies Record<string, TelaDaFerramenta>
