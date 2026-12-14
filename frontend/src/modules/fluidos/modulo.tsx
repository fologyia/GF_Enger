import { PortaDoMontador } from "@/modules/formula-studio/PortaDoMontador"
import type { TelaDaFerramenta } from "@/modules/registro"

export const telas = {
  montador_fluidos: { centro: () => <PortaDoMontador parte="fluidos" /> },
} satisfies Record<string, TelaDaFerramenta>
