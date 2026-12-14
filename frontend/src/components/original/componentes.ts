/** Os componentes do original já com o HTML e o CSS de cada um. */
import * as animacao from "./animacao.js"
import animacaoCss from "./animacao.css?raw"
import animacaoHtml from "./animacao.html?raw"
import * as circuito from "./circuito.js"
import circuitoCss from "./circuito.css?raw"
import circuitoHtml from "./circuito.html?raw"
import type { ComponenteDoOriginal } from "./contrato"
import * as rede from "./rede.js"
import redeCss from "./rede.css?raw"
import redeHtml from "./rede.html?raw"

export interface PecaDoOriginal {
  modulo: ComponenteDoOriginal
  html: string
  css: string
}

export const PRANCHETA_DA_REDE: PecaDoOriginal = { modulo: rede, html: redeHtml, css: redeCss }
export const PRANCHETA_DO_CIRCUITO: PecaDoOriginal = { modulo: circuito, html: circuitoHtml, css: circuitoCss }
export const TOCADOR: PecaDoOriginal = { modulo: animacao, html: animacaoHtml, css: animacaoCss }
