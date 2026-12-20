/**
 * A leitura do número digitado, portada de `components/editor_numerico.js` do original
 * (fologyia/engenering@7d2e5b2): aceita conta (300/2), unidade (1,5 m), valor relativo (+10, *1,2)
 * e vírgula decimal. Sem `eval`: o texto vem do usuário.
 *
 * `tests/unit/numero.test.ts` repete os casos de `tests/test_editor_numerico_js.py` do original.
 */

const FAMILIAS: Record<string, number>[] = [
  { mm: 1, cm: 10, dm: 100, m: 1000, pol: 25.4, in: 25.4, '"': 25.4, pe: 304.8, ft: 304.8 },
  { n: 1, kn: 1000, mn: 1e6, kgf: 9.80665, tf: 9806.65, lbf: 4.4482216 },
  {
    "n·m": 1,
    nm: 1,
    "n.m": 1,
    "kn·m": 1000,
    knm: 1000,
    "kn.m": 1000,
    "n·mm": 0.001,
    nmm: 0.001,
    "n.mm": 0.001,
    "kgf·m": 9.80665,
    kgfm: 9.80665,
  },
  { mpa: 1, kpa: 0.001, pa: 1e-6, gpa: 1000, bar: 0.1, psi: 0.00689476, ksi: 6.89476, "n/mm²": 1, "n/mm2": 1 },
  { "mm²": 1, mm2: 1, "cm²": 100, cm2: 100, "m²": 1e6, m2: 1e6 },
  { "mm³": 1, mm3: 1, "cm³": 1e3, cm3: 1e3, "m³": 1e9, m3: 1e9 },
  { "mm⁴": 1, mm4: 1, "cm⁴": 1e4, cm4: 1e4, "m⁴": 1e12, m4: 1e12 },
  { "n/mm": 1, "kn/m": 1, "n/m": 0.001, "kn/mm": 1000, "kgf/m": 0.00980665, "tf/m": 9.80665 },
  { w: 0.001, kw: 1, cv: 0.73549875, hp: 0.7457 },
  { g: 0.001, kg: 1, t: 1000 },
]

/** `enTexto`: o número com vírgula, sem ruído de ponto flutuante. */
export const textoDoNumero = (v: number): string => String(Math.round(v * 1e6) / 1e6).replace(".", ",")

/** `enFator`: quanto vale a unidade digitada na unidade do campo (null: não combinam). */
export function fatorDaUnidade(digitada: string, doCampo: string): number | null {
  const [a, b] = [digitada.toLowerCase(), doCampo.toLowerCase()]
  if (a === b) return 1
  for (const familia of FAMILIAS) {
    const fa = familia[a]
    const fb = familia[b]
    if (fa !== undefined && fb !== undefined) return fa / fb
  }
  return null
}

/** `enCalcular`: soma, produto e parênteses. */
export function calcular(s: string): number {
  let i = 0
  const pular = () => {
    while (s[i] === " ") i += 1
  }
  const fator = (): number => {
    pular()
    if (s[i] === "-") {
      i += 1
      return -fator()
    }
    if (s[i] === "+") {
      i += 1
      return fator()
    }
    if (s[i] === "(") {
      i += 1
      const v = soma()
      pular()
      if (s[i] !== ")") throw new Error("parêntese")
      i += 1
      return v
    }
    const achado = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i))
    if (!achado) throw new Error("número")
    i += achado[0].length
    return Number(achado[0])
  }
  const termo = (): number => {
    let v = fator()
    for (;;) {
      pular()
      if (s[i] === "*") {
        i += 1
        v *= fator()
      } else if (s[i] === "/") {
        i += 1
        const d = fator()
        if (d === 0) throw new Error("divisão")
        v /= d
      } else {
        return v
      }
    }
  }
  function soma(): number {
    let v = termo()
    for (;;) {
      pular()
      if (s[i] === "+") {
        i += 1
        v += termo()
      } else if (s[i] === "-") {
        i += 1
        v -= termo()
      } else {
        return v
      }
    }
  }
  const v = soma()
  pular()
  if (i !== s.length) throw new Error("sobrou texto")
  return v
}

export type Leitura = { valor: number; erro?: undefined } | { erro: string; valor?: undefined }

/** `lerValorDigitado`: `atual` é a base de +10, *2 e /2; `unidade` é a do campo. */
export function lerValorDigitado(texto: string | null | undefined, atual: number, unidade: string): Leitura {
  let s = String(texto ?? "").trim()
  if (!s) return { erro: "Digite um número." }
  s = s.includes(",") ? s.replace(/\./g, "").replace(/,/g, ".") : s
  s = s.replace(/[×xX](?=\s*[\d(.])/g, "*").replace(/÷/g, "/")
  let fator = 1
  const achada = /([a-zA-Zµ"²°][a-zA-Zµ"²³⁴°·./0-9]*)$/.exec(s)
  if (achada) {
    const digitada = achada[1] as string
    const f = unidade ? fatorDaUnidade(digitada, unidade) : null
    if (f === null) {
      return { erro: unidade ? `${digitada} não combina com ${unidade}.` : "Este campo não tem unidade." }
    }
    fator = f
    s = s.slice(0, achada.index).trim()
  }
  const relativo = s[0] === "+" || s[0] === "*" || s[0] === "/" ? s[0] : ""
  try {
    const v = calcular(relativo ? s.slice(1) : s)
    if (!Number.isFinite(v)) return { erro: "Digite um número." }
    let valor = v * fator
    if (relativo === "+") valor = atual + valor
    if (relativo === "*") valor = atual * v
    if (relativo === "/") {
      if (v === 0) return { erro: "Não dá para dividir por zero." }
      valor = atual / v
    }
    return { valor: Math.round(valor * 1e9) / 1e9 }
  } catch {
    return { erro: "Não entendi. Exemplos: 150, 300/2, 1,5 m, +10." }
  }
}

/** `passoDoValor`: o passo das setas do teclado. */
export function passoDoValor(valor: number, passo?: number | null): number {
  if (passo) return passo
  return 10 ** (Math.floor(Math.log10(Math.abs(valor) || 1)) - 1)
}

/** `enVizinhos`: os valores da série em volta do número. */
export function vizinhos(serie: number[], valor: number, n = 2): number[] {
  const abaixo = serie.filter((v) => v < valor - 1e-9).slice(-n)
  const iguais = serie.filter((v) => Math.abs(v - valor) <= 1e-9)
  const acima = serie.filter((v) => v > valor + 1e-9).slice(0, n)
  return [...abaixo, ...iguais, ...acima]
}

/** O número como a tela original mostra (`_numero` do Python): 200.000 e 32,84. */
export function numeroNaTela(valor: number): string {
  if (valor === 0 || !Number.isFinite(valor)) return "0"
  if (Math.abs(valor) >= 1e4 && Math.abs(valor) < 1e12) {
    return Math.round(valor).toLocaleString("pt-BR").replace(/\s/g, ".")
  }
  return Number(valor.toPrecision(4)).toString().replace(".", ",")
}
