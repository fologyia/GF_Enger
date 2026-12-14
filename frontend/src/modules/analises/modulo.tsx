import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDeAnalise } from "./CentroDeAnalise"

export const telas = {
  analise_estatica: { centro: () => <CentroDeAnalise key="estatica" ferramenta="analise_estatica" /> },
  circulo_mohr: { centro: () => <CentroDeAnalise key="mohr" ferramenta="circulo_mohr" /> },
  analise_fadiga: { centro: () => <CentroDeAnalise key="fadiga" ferramenta="analise_fadiga" /> },
  analise_sensibilidade: { centro: () => <CentroDeAnalise key="sensibilidade" ferramenta="analise_sensibilidade" /> },
} satisfies Record<string, TelaDaFerramenta>
