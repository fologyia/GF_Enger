import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDaRedeDeTubos } from "./CentroDaRedeDeTubos"

export const telas = {
  montador_fluidos: { centro: () => <PortaDoMontador parte="fluidos" /> },
  rede_de_tubos: { centro: CentroDaRedeDeTubos },
} satisfies Record<string, TelaDaFerramenta>
