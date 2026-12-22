import { BARRAS } from "./barras"
import { EIXOS } from "./eixos"
import { MOLAS_E_MAIS } from "./molas"
import { PARAFUSOS } from "./parafusos"
import type { Croqui } from "./tipos"
import { TRANSMISSAO } from "./transmissao"

/** O croqui de cada caso de Cálculo de peças. */
export const CROQUIS: Record<string, Croqui> = { ...PARAFUSOS, ...BARRAS, ...TRANSMISSAO, ...EIXOS, ...MOLAS_E_MAIS }
