import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDaRedeDeTubos } from "./CentroDaRedeDeTubos"
import { CentroDosTanquesELinhas } from "./CentroDosTanquesELinhas"

export const telas = {
  montador_fluidos: { centro: () => <PortaDoMontador parte="fluidos" /> },
  rede_de_tubos: { centro: CentroDaRedeDeTubos, inspetor: LugarDoInspetor, inferior: LugarInferior },
  tanques_e_linhas: { centro: CentroDosTanquesELinhas, inspetor: LugarDoInspetor, inferior: LugarInferior },
} satisfies Record<string, TelaDaFerramenta>
