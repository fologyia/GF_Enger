/**
 * Correção do defeito 7 (parte 1): ao trocar o fundo, as marcas não podem ficar com números de
 * outro sistema. Na imagem a marca está em pixels daquela imagem; no DXF e no esboço, em mm. O
 * original guardava os números como estavam, e as marcas caíam longe do desenho novo.
 *
 * Regra: entre dois fundos em mm (DXF ou esboço) as marcas ficam onde estão. Em qualquer outra
 * troca (pixel ↔ mm, ou outra imagem), cada marca vai para o mesmo lugar relativo na caixa do
 * desenho novo, com a mesma proporção (sem esticar), centrada.
 */
import type { components } from "@/types/api"

type Fundo = components["schemas"]["PedidoDeAnalise"]["fundo"]
type Caixa = [number, number, number, number]

const emMm = (f: Fundo) => f?.tipo === "dxf" || f?.tipo === "esboco"

/** A mesma caixa que ``caixaDoFundo`` do ``analise.js`` (coordenadas do mundo, y para baixo). */
export function caixaDoFundo(f: Fundo): Caixa | null {
  if (!f) return null
  if (f.tipo === "imagem") return f.largura && f.altura ? [0, 0, f.largura, f.altura] : null
  const xs: number[] = []
  const ys: number[] = []
  for (const c of (f.curvas ?? []) as { tipo: string; a?: [number, number]; b?: [number, number]; c?: [number, number]; r?: number | null }[]) {
    if (c.tipo === "linha" && c.a && c.b) {
      xs.push(c.a[0], c.b[0])
      ys.push(0 - c.a[1], 0 - c.b[1])
    } else if (c.c) {
      const r = c.r ?? Math.hypot((c.a?.[0] ?? 0) - c.c[0], (c.a?.[1] ?? 0) - c.c[1])
      xs.push(c.c[0] - r, c.c[0] + r)
      ys.push(0 - c.c[1] - r, 0 - c.c[1] + r)
    }
  }
  if (!xs.length) return null
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

export function marcasNoFundoNovo<M extends { x: number; y: number }>(marcas: M[], antigo: Fundo, novo: Fundo): M[] {
  if (!marcas.length || !antigo || !novo) return marcas
  if (emMm(antigo) && emMm(novo)) return marcas
  const de = caixaDoFundo(antigo)
  const para = caixaDoFundo(novo)
  if (!de || !para) return marcas
  const [ax0, ay0, ax1, ay1] = de
  const [bx0, by0, bx1, by1] = para
  const la = Math.max(ax1 - ax0, 1e-9)
  const ha = Math.max(ay1 - ay0, 1e-9)
  const fator = Math.min((bx1 - bx0) / la, (by1 - by0) / ha)
  const dx = bx0 + ((bx1 - bx0) - la * fator) / 2
  const dy = by0 + ((by1 - by0) - ha * fator) / 2
  return marcas.map((m) => ({ ...m, x: dx + (m.x - ax0) * fator, y: dy + (m.y - ay0) * fator }))
}
