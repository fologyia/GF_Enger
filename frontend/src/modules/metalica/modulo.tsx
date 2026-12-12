import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaVigaDePiso } from "./CentroDaVigaDePiso"

export const telas = {
  viga_de_piso: { centro: CentroDaVigaDePiso },
} satisfies Record<string, TelaDaFerramenta>
