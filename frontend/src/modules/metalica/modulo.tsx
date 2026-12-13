import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaFlambagemDeColunas } from "./CentroDaFlambagemDeColunas"
import { CentroDaVigaDePiso } from "./CentroDaVigaDePiso"

export const telas = {
  viga_de_piso: { centro: CentroDaVigaDePiso },
  flambagem_colunas: { centro: CentroDaFlambagemDeColunas },
} satisfies Record<string, TelaDaFerramenta>
