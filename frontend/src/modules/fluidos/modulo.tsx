import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDaRedeDeTubos } from "./CentroDaRedeDeTubos"
import { CentroDosTanquesELinhas } from "./CentroDosTanquesELinhas"

export const telas = {
  montador_fluidos: { centro: () => <PortaDoMontador parte="fluidos" /> },
  rede_de_tubos: { centro: CentroDaRedeDeTubos },
  tanques_e_linhas: { centro: CentroDosTanquesELinhas },
} satisfies Record<string, TelaDaFerramenta>
