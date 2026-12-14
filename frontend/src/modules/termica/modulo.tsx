import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  montador_termico: { centro: () => <PortaDoMontador parte="termico" /> },
  montador_processos: { centro: () => <PortaDoMontador parte="processos" /> },
} satisfies Record<string, TelaDaFerramenta>
