import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDoModelo3D } from "./CentroDoModelo3D"

export const telas = {
  modelo_3d: { centro: CentroDoModelo3D },
} satisfies Record<string, TelaDaFerramenta>
