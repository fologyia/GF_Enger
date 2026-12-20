import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import { FormulasRecebidas } from "@/modules/formulas/formulas-de-artigos/Recebidas"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDaRedeDeTubos } from "./CentroDaRedeDeTubos"
import { CentroDosTanquesELinhas } from "./CentroDosTanquesELinhas"

export const telas = {
  montador_fluidos: { centro: () => <PortaDoMontador parte="fluidos" /> },
  rede_de_tubos: { centro: CentroDaRedeDeTubos, inspetor: LugarDoInspetor, inferior: LugarInferior },
  tanques_e_linhas: { centro: CentroDosTanquesELinhas, inspetor: LugarDoInspetor, inferior: LugarInferior },
  formulas_recebidas_fluidos: { centro: () => <FormulasRecebidas area="fluidos" /> },
} satisfies Record<string, TelaDaFerramenta>
