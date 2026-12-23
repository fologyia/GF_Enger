/**
 * Os desenhos do núcleo vêm com cores de papel branco, as mesmas do memorial. Na tela, cada uma vira a cor
 * do tema com o mesmo sentido: preto é o texto, cinza é aço, azul, vermelho e verde continuam os seus.
 */
import { ACO, FINO, fundo, PAPEL } from "./tracos"

export type UsoDaCor = "traco" | "cheio" | "texto"

function lerHex(cor: string): [r: number, g: number, b: number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(cor.trim())
  if (!m) return null
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]
}

/** Matiz em graus, saturação e claridade de 0 a 1. */
function matiz([r, g, b]: [number, number, number]) {
  const maior = Math.max(r, g, b), menor = Math.min(r, g, b), d = maior - menor, l = (maior + menor) / 2
  const h = d === 0 ? 0 : maior === r ? ((g - b) / d + 6) % 6 : maior === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l, d }
}

const FAMILIAS: readonly [ate: number, cor: string][] = [
  [16, "var(--carga)"], [46, "var(--warn)"], [72, "var(--yellow)"], [165, "var(--ok)"], [199, "var(--teal)"], [255, "var(--blue)"], [330, "var(--purple)"], [361, "var(--carga)"],
]
const guardadas = new Map<string, string>()

export function corNoTema(cor: string, uso: UsoDaCor): string {
  if (!cor || cor === "none" || cor.startsWith("var(")) return cor
  const chave = uso + cor, pronta = guardadas.get(chave)
  if (pronta) return pronta
  const rgb = lerHex(cor)
  if (!rgb) return cor
  const { h, l, d } = matiz(rgb)
  let nova: string
  // Pouca diferença entre os canais é cinza, mesmo puxando para o azul como #334155.
  if (d < 0.16 || l > 0.97) {
    nova = uso === "texto" ? (l < 0.36 ? "var(--text)" : "var(--muted)") : uso === "traco" ? (l < 0.62 ? ACO : FINO) : l > 0.955 ? PAPEL : fundo(ACO, Math.round(8 + (1 - l) * 46))
  } else {
    const familia = FAMILIAS.find(([ate]) => h < ate)![1]
    nova = uso === "cheio" ? fundo(familia, Math.round(10 + (1 - l) * 62)) : familia
  }
  guardadas.set(chave, nova)
  return nova
}
