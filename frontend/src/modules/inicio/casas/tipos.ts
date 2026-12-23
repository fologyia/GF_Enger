import type { ReactNode } from "react"

import type { ModuloDoCatalogo } from "@/services/api"

/** O meio da tela de uma área: os módulos dela, na ordem, e o que está escrito na busca. */
export type Casa = (props: { modulos: readonly ModuloDoCatalogo[]; filtro: string }) => ReactNode
