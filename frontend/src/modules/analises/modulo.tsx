import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDeAnalise } from "./CentroDeAnalise"
import { Resultados } from "./fea/Resultados"

export const telas = {
  analise_estatica: { centro: () => <CentroDeAnalise key="estatica" ferramenta="analise_estatica" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  circulo_mohr: { centro: () => <CentroDeAnalise key="mohr" ferramenta="circulo_mohr" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  analise_fadiga: { centro: () => <CentroDeAnalise key="fadiga" ferramenta="analise_fadiga" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  analise_sensibilidade: { centro: () => <CentroDeAnalise key="sensibilidade" ferramenta="analise_sensibilidade" />, inspetor: LugarDoInspetor, inferior: LugarInferior },
  resultados_solidworks: { centro: Resultados, inspetor: LugarDoInspetor, inferior: LugarInferior },
} satisfies Record<string, TelaDaFerramenta>
