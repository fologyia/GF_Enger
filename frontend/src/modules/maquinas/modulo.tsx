import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import { FormulasRecebidas } from "@/modules/formulas/formulas-de-artigos/Recebidas"
import type { TelaDaFerramenta } from "@/modules/registro"

import { Ajustes } from "./Ajustes"
import { Juntas } from "./juntas/Juntas"
import { Pecas } from "./Pecas"

export const telas = {
  assistente_cargas: { centro: Pecas, inspetor: LugarDoInspetor, inferior: LugarInferior },
  ajustes_e_tolerancias: { centro: Ajustes, inspetor: LugarDoInspetor, inferior: LugarInferior },
  juntas_aparafusadas: { centro: Juntas, inspetor: LugarDoInspetor, inferior: LugarInferior },
  formulas_recebidas_maquinas: { centro: () => <FormulasRecebidas area="maquinas" /> },
} satisfies Record<string, TelaDaFerramenta>
