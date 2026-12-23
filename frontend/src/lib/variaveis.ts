/**
 * Variáveis do projeto: valores com nome (F = 10 kN, F_pino = 25% * F) que qualquer documento usa
 * digitando "=F_pino" num campo. A conta confere a grandeza: somar força com comprimento é erro, e o
 * valor chega ao campo já na unidade dele (kN, kN·m, N/mm…).
 *
 * Sem `eval`: o texto vem do usuário. A base é N, mm e s (a do Montador e do conjunto); ângulo e
 * porcentagem não têm grandeza, mas o ângulo é marcado para seno e cosseno não lerem 30 como radiano.
 */

/** Expoentes de força, comprimento e tempo. */
export type Dim = readonly [number, number, number]
export interface Grandeza { v: number; d: Dim; angulo?: boolean }

const F: Dim = [1, 0, 0], L: Dim = [0, 1, 0], T: Dim = [0, 0, 1], PURO: Dim = [0, 0, 0]
const MOMENTO: Dim = [1, 1, 0], TENSAO: Dim = [1, -2, 0], POTENCIA: Dim = [1, 1, -1], MASSA: Dim = [1, -1, 2]

/** Unidade → [quanto vale na base, grandeza, é ângulo]. */
export const UNIDADES: Record<string, [number, Dim, boolean?]> = {
  N: [1, F], kN: [1e3, F], MN: [1e6, F], kgf: [9.80665, F], tf: [9806.65, F], lbf: [4.4482216, F],
  µm: [1e-3, L], um: [1e-3, L], mm: [1, L], cm: [10, L], dm: [100, L], m: [1000, L], km: [1e6, L], pol: [25.4, L], in: [25.4, L],
  ft: [304.8, L], pe: [304.8, L],
  Pa: [1e-6, TENSAO], kPa: [1e-3, TENSAO], MPa: [1, TENSAO], GPa: [1e3, TENSAO], bar: [0.1, TENSAO], psi: [0.00689476, TENSAO],
  s: [1, T], min: [60, T], h: [3600, T],
  W: [1e3, POTENCIA], kW: [1e6, POTENCIA], MW: [1e9, POTENCIA], cv: [735498.75, POTENCIA], hp: [745699.87, POTENCIA],
  J: [1e3, MOMENTO], kJ: [1e6, MOMENTO],
  g: [1e-6, MASSA], kg: [1e-3, MASSA], t: [1, MASSA],
  L: [1e6, [0, 3, 0]],
  rpm: [(2 * Math.PI) / 60, [0, 0, -1]],
  rad: [1, PURO, true], "°": [Math.PI / 180, PURO, true], grau: [Math.PI / 180, PURO, true], graus: [Math.PI / 180, PURO, true],
  "%": [0.01, PURO],
}
const ATOMOS = Object.keys(UNIDADES).sort((a, b) => b.length - a.length)
const SOBRESCRITO: Record<string, number> = { "²": 2, "³": 3, "⁴": 4 }

/** A unidade mais natural para mostrar cada grandeza. */
const PARA_MOSTRAR: [Dim, string][] = [
  [F, "kN"], [L, "mm"], [MOMENTO, "kN·m"], [TENSAO, "MPa"], [[1, -1, 0], "kN/m"], [[0, 2, 0], "mm²"], [[0, 3, 0], "mm³"],
  [[0, 4, 0], "mm⁴"], [T, "s"], [[0, 0, -1], "rpm"], [POTENCIA, "kW"], [MASSA, "kg"],
]
const NOME_DA_GRANDEZA: [Dim, string][] = [
  [F, "força"], [L, "comprimento"], [MOMENTO, "momento"], [TENSAO, "tensão"], [[1, -1, 0], "força por comprimento"],
  [[0, 2, 0], "área"], [[0, 3, 0], "volume"], [[0, 4, 0], "inércia"], [T, "tempo"], [[0, 0, -1], "rotação"],
  [POTENCIA, "potência"], [MASSA, "massa"], [PURO, "número"],
]

const FUNCOES = ["raiz", "sqrt", "abs", "sen", "sin", "cos", "tan", "tg", "asen", "asin", "acos", "atan", "arctg", "atan2", "min", "max", "exp", "ln", "log"]
const CONSTANTES: Record<string, number> = { pi: Math.PI, "π": Math.PI }
export const RESERVADOS = new Set([...FUNCOES, ...Object.keys(CONSTANTES)])
export const NOME_VALIDO = /^[\p{L}_][\p{L}\p{Nd}_]*$/u

export class ErroDeConta extends Error {}

const igual = (a: Dim, b: Dim) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const soma = (a: Dim, b: Dim, k = 1): Dim => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const vezes = (a: Dim, k: number): Dim => [a[0] * k, a[1] * k, a[2] * k]
const inteira = (d: Dim) => d.every((x) => Math.abs(x - Math.round(x)) < 1e-9)

export function nomeDaGrandeza(g: Pick<Grandeza, "d" | "angulo">): string {
  if (g.angulo && igual(g.d, PURO)) return "ângulo"
  return NOME_DA_GRANDEZA.find(([d]) => igual(d, g.d))?.[1] ?? textoDaBase(g.d)
}

function textoDaBase(d: Dim): string {
  const partes = (["N", "mm", "s"] as const).flatMap((u, i) => (d[i] ? [d[i] === 1 ? u : `${u}^${d[i]}`] : []))
  return partes.join("·") || "número"
}

// ---------------------------------------------------------------- unidades

/** O átomo de unidade que começa em `j` ("kN", "mm", "°"), sem engolir o começo de um nome ("mF"). */
function atomoEm(s: string, j: number): string | undefined {
  return ATOMOS.find((a) => s.startsWith(a, j) && (a === "%" || a === "°" || !/\p{L}/u.test(s[j + a.length] ?? "")))
}

/** Lê uma unidade a partir de `i`: "kN·m", "N/mm²", "m³/s". Devolve null se não começa uma ali. */
function lerUnidade(s: string, i: number): { fator: number; d: Dim; angulo: boolean; fim: number } | null {
  let fator = 1, d: Dim = PURO, angulo = false, j = i, divide = false
  for (;;) {
    const atomo = atomoEm(s, j)
    if (!atomo) return j === i ? null : { fator, d, angulo, fim: j - 1 }
    let k = j + atomo.length
    let expoente = 1
    if (SOBRESCRITO[s[k] ?? ""]) expoente = SOBRESCRITO[s[k++]!]!
    else if (s[k] === "^" && /^\^-?\d+/.test(s.slice(k))) {
      const m = /^\^(-?\d+)/.exec(s.slice(k))!
      expoente = Number(m[1])
      k += m[0].length
    } else if (/\d/.test(s[k] ?? "") && /[a-zA-Z]$/.test(atomo) && !/\d/.test(s[k + 1] ?? "")) {
      expoente = Number(s[k++]) // mm2, cm4
    }
    const [f, dd, ang] = UNIDADES[atomo]!
    const sinal = divide ? -1 : 1
    fator *= f ** (sinal * expoente)
    d = soma(d, dd, sinal * expoente)
    angulo ||= !!ang
    j = k
    // A unidade continua só colada: "kN·m", "N/mm". Com espaço, "/" e "·" voltam a ser conta.
    const sep = s[j]
    if ((sep === "·" || sep === "/" || sep === ".") && atomoEm(s, j + 1)) {
      if (sep === "/") divide = true
      j += 1
      continue
    }
    return { fator, d, angulo, fim: j }
  }
}

/** A unidade de um campo ("kN·m", "MPa", "" sem unidade) em fator e grandeza. */
export function unidadeDoCampo(rotulo: string): { fator: number; d: Dim; angulo: boolean } | null {
  const s = rotulo.trim()
  if (!s || s === "—" || s === "-") return { fator: 1, d: PURO, angulo: false }
  const lida = lerUnidade(s, 0)
  return lida && lida.fim === s.length ? lida : null
}

// ---------------------------------------------------------------- conta

type No =
  | { t: "num"; g: Grandeza; literal: true }
  | { t: "nome"; nome: string }
  | { t: "fn"; nome: string; args: No[] }
  | { t: "op"; op: string; a: No; b: No }
  | { t: "neg"; a: No }

/** A conta em árvore. Erro de escrita sai como `ErroDeConta` com o que faltou. */
export function lerConta(texto: string): No {
  const s = texto.replace(/\s+$/, "")
  let i = 0
  const pular = () => { while (s[i] === " " || s[i] === "\t") i++ }
  const erro = (msg: string): never => { throw new ErroDeConta(msg) }

  const primario = (): No => {
    pular()
    const c = s[i]
    if (c === undefined) erro("A conta terminou no meio.")
    if (c === "(") {
      i++
      const v = expressao()
      pular()
      if (s[i] !== ")") erro("Falta fechar um parêntese.")
      i++
      return v
    }
    const num = /^(\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i))
    if (num) {
      i += num[0].length
      let g: Grandeza = { v: Number(num[0].replace(",", ".")), d: PURO }
      const antes = i
      pular()
      const u = lerUnidade(s, i)
      if (u) {
        g = { v: g.v * u.fator, d: u.d, angulo: u.angulo }
        i = u.fim
      } else i = antes
      return { t: "num", g, literal: true }
    }
    const nome = /^[\p{L}_][\p{L}\p{Nd}_]*/u.exec(s.slice(i))
    if (nome) {
      i += nome[0].length
      pular()
      if (s[i] === "(" && FUNCOES.includes(nome[0])) {
        i++
        const args: No[] = []
        pular()
        if (s[i] !== ")") {
          for (;;) {
            args.push(expressao())
            pular()
            if (s[i] === ";" || s[i] === ",") { i++; continue }
            break
          }
        }
        if (s[i] !== ")") erro(`Falta fechar o parêntese de ${nome[0]}(…).`)
        i++
        return { t: "fn", nome: nome[0], args }
      }
      if (FUNCOES.includes(nome[0])) erro(`${nome[0]} é função: escreva ${nome[0]}(…).`)
      return { t: "nome", nome: nome[0] }
    }
    return erro(`Não entendi "${s.slice(i, i + 8)}".`)
  }
  const potencia = (): No => {
    const base = primario()
    pular()
    if (s[i] === "^") {
      i++
      return { t: "op", op: "^", a: base, b: unario() }
    }
    return base
  }
  const unario = (): No => {
    pular()
    if (s[i] === "-") { i++; return { t: "neg", a: unario() } }
    if (s[i] === "+") { i++; return unario() }
    return potencia()
  }
  const termo = (): No => {
    let v = unario()
    for (;;) {
      pular()
      const c = s[i]
      if (c === "*" || c === "×" || c === "·" || c === "/" || c === "÷") {
        i++
        v = { t: "op", op: c === "/" || c === "÷" ? "/" : "*", a: v, b: unario() }
      } else return v
    }
  }
  function expressao(): No {
    let v = termo()
    for (;;) {
      pular()
      const c = s[i]
      if (c === "+" || c === "-") {
        i++
        v = { t: "op", op: c, a: v, b: termo() }
      } else return v
    }
  }
  if (!s.trim()) erro("Escreva um valor ou uma conta.")
  const arvore = expressao()
  pular()
  if (i < s.length) {
    const resto = s.slice(i)
    erro(/^[\p{L}_(]/u.test(resto) ? `Falta um operador antes de "${resto.slice(0, 8)}" (use *).` : `Sobrou "${resto.slice(0, 8)}" no fim.`)
  }
  return arvore
}

/** Os nomes de variável que a conta usa. */
export function nomesDaConta(no: No, saida = new Set<string>()): Set<string> {
  if (no.t === "nome") { if (!(no.nome in CONSTANTES)) saida.add(no.nome) }
  else if (no.t === "fn") no.args.forEach((a) => nomesDaConta(a, saida))
  else if (no.t === "op") { nomesDaConta(no.a, saida); nomesDaConta(no.b, saida) }
  else if (no.t === "neg") nomesDaConta(no.a, saida)
  return saida
}

const so = (g: Grandeza, quem: string) => {
  if (!igual(g.d, PURO)) throw new ErroDeConta(`${quem} pede um número sem unidade, e recebeu ${nomeDaGrandeza(g)}.`)
}

function calcularNo(no: No, valores: ReadonlyMap<string, Grandeza>): Grandeza {
  switch (no.t) {
    case "num": return no.g
    case "nome": {
      if (no.nome in CONSTANTES) return { v: CONSTANTES[no.nome]!, d: PURO }
      const g = valores.get(no.nome)
      if (!g) throw new ErroDeConta(`Não há variável ${no.nome}.`)
      return g
    }
    case "neg": {
      const a = calcularNo(no.a, valores)
      return { ...a, v: -a.v }
    }
    case "op": {
      const a = calcularNo(no.a, valores), b = calcularNo(no.b, valores)
      if (no.op === "+" || no.op === "-") {
        if (!igual(a.d, b.d)) {
          throw new ErroDeConta(`Não dá para ${no.op === "+" ? "somar" : "subtrair"} ${nomeDaGrandeza(a)} com ${nomeDaGrandeza(b)}` +
            (igual(b.d, PURO) || igual(a.d, PURO) ? " (escreva a unidade no número: 2 kN)." : "."))
        }
        return { v: no.op === "+" ? a.v + b.v : a.v - b.v, d: a.d, angulo: a.angulo || b.angulo }
      }
      if (no.op === "*") return { v: a.v * b.v, d: soma(a.d, b.d), angulo: !!a.angulo !== !!b.angulo }
      if (no.op === "/") {
        if (b.v === 0) throw new ErroDeConta("Divisão por zero.")
        return { v: a.v / b.v, d: soma(a.d, b.d, -1), angulo: !!a.angulo && !b.angulo }
      }
      so(b, "O expoente")
      const d = vezes(a.d, b.v)
      if (!inteira(d)) throw new ErroDeConta(`${nomeDaGrandeza(a)} elevado a ${b.v} não dá uma unidade inteira.`)
      return { v: a.v ** b.v, d }
    }
    case "fn": {
      const args = no.args.map((x) => calcularNo(x, valores))
      const n = no.nome
      const um = () => {
        if (args.length !== 1) throw new ErroDeConta(`${n}(…) leva um valor.`)
        return args[0]!
      }
      if (n === "raiz" || n === "sqrt") {
        const a = um()
        if (a.v < 0) throw new ErroDeConta("Raiz de número negativo.")
        const d = vezes(a.d, 0.5)
        if (!inteira(d)) throw new ErroDeConta(`A raiz de ${nomeDaGrandeza(a)} não dá uma unidade inteira.`)
        return { v: Math.sqrt(a.v), d }
      }
      if (n === "abs") { const a = um(); return { ...a, v: Math.abs(a.v) } }
      if (["sen", "sin", "cos", "tan", "tg"].includes(n)) {
        const a = um()
        so(a, `${n}(…)`)
        if (!a.angulo) throw new ErroDeConta(`${n}(…): diga a unidade do ângulo, 30° ou 0,52 rad.`)
        const f = n === "cos" ? Math.cos : n === "tan" || n === "tg" ? Math.tan : Math.sin
        return { v: f(a.v), d: PURO }
      }
      if (["asen", "asin", "acos", "atan", "arctg"].includes(n)) {
        const a = um()
        so(a, `${n}(…)`)
        if ((n === "asen" || n === "asin" || n === "acos") && Math.abs(a.v) > 1) throw new ErroDeConta(`${n}(…) pede um valor entre −1 e 1.`)
        const f = n === "acos" ? Math.acos : n === "atan" || n === "arctg" ? Math.atan : Math.asin
        return { v: f(a.v), d: PURO, angulo: true }
      }
      if (n === "atan2") {
        if (args.length !== 2) throw new ErroDeConta("atan2(y; x) leva dois valores.")
        if (!igual(args[0]!.d, args[1]!.d)) throw new ErroDeConta("atan2(y; x): y e x precisam da mesma grandeza.")
        return { v: Math.atan2(args[0]!.v, args[1]!.v), d: PURO, angulo: true }
      }
      if (n === "min" || n === "max") {
        if (!args.length) throw new ErroDeConta(`${n}(…) leva ao menos um valor.`)
        if (args.some((x) => !igual(x.d, args[0]!.d))) throw new ErroDeConta(`${n}(…): todos os valores precisam da mesma grandeza.`)
        return args.reduce((a, b) => ((n === "min" ? b.v < a.v : b.v > a.v) ? b : a))
      }
      const a = um()
      so(a, `${n}(…)`)
      if ((n === "ln" || n === "log") && a.v <= 0) throw new ErroDeConta(`${n}(…) pede um valor positivo.`)
      return { v: n === "exp" ? Math.exp(a.v) : n === "ln" ? Math.log(a.v) : Math.log10(a.v), d: PURO }
    }
  }
}

/** A conta só tem números (nenhuma variável): então um número puro vale na unidade escolhida. */
const soNumeros = (no: No): boolean =>
  no.t === "num" || (no.t === "neg" && soNumeros(no.a)) || (no.t === "op" && soNumeros(no.a) && soNumeros(no.b)) ||
  (no.t === "fn" && no.args.every(soNumeros)) || (no.t === "nome" && no.nome in CONSTANTES)

export function calcular(texto: string, valores: ReadonlyMap<string, Grandeza> = new Map()): Grandeza {
  const g = calcularNo(lerConta(texto), valores)
  if (!Number.isFinite(g.v)) throw new ErroDeConta("O resultado não é um número finito.")
  return g
}

// ---------------------------------------------------------------- tabela de variáveis

export interface LinhaDeVariavel { nome: string; expressao: string; unidade: string; descricao?: string }
export interface VariavelAvaliada extends LinhaDeVariavel {
  valor: Grandeza | null
  erro: string | null
  /** As variáveis que esta usa, na ordem em que aparecem. */
  usa: string[]
}

/**
 * Avalia a tabela em ordem de dependência. Ciclo, nome repetido e erro de quem é usado aparecem na
 * linha; as outras linhas seguem valendo.
 */
export function avaliarTabela(linhas: readonly LinhaDeVariavel[]): { linhas: VariavelAvaliada[]; valores: Map<string, Grandeza> } {
  const valores = new Map<string, Grandeza>()
  const contagem = new Map<string, number>()
  for (const l of linhas) contagem.set(l.nome.trim(), (contagem.get(l.nome.trim()) ?? 0) + 1)
  const arvores = linhas.map((l) => {
    try { return { no: lerConta(l.expressao), erro: null } } catch (e) { return { no: null, erro: (e as Error).message } }
  })
  const saida: VariavelAvaliada[] = linhas.map((l, k) => ({
    ...l, valor: null, erro: arvores[k]!.erro, usa: arvores[k]!.no ? [...nomesDaConta(arvores[k]!.no!)] : [],
  }))
  const indice = new Map<string, number>()
  saida.forEach((l, k) => {
    const nome = l.nome.trim()
    if (!nome) l.erro ??= "Dê um nome à variável."
    else if (!NOME_VALIDO.test(nome)) l.erro = `"${nome}" não serve de nome: comece com letra e use letras, números e _.`
    else if (RESERVADOS.has(nome)) l.erro = `"${nome}" é nome de função ou constante.`
    else if ((contagem.get(nome) ?? 0) > 1) l.erro = `Há mais de uma variável ${nome}.`
    else indice.set(nome, k)
  })
  const estado = new Map<number, "visitando" | "pronto">()
  const visitar = (k: number, caminho: string[]): void => {
    const l = saida[k]!
    if (estado.get(k) === "pronto") return
    if (estado.get(k) === "visitando") {
      const ciclo = [...caminho.slice(caminho.indexOf(l.nome.trim())), l.nome.trim()]
      for (const nome of ciclo) {
        const j = indice.get(nome)
        if (j !== undefined) saida[j]!.erro = `Ciclo: ${ciclo.join(" → ")}.`
      }
      return
    }
    estado.set(k, "visitando")
    for (const dep of l.usa) {
      const j = indice.get(dep)
      if (j !== undefined) visitar(j, [...caminho, l.nome.trim()])
    }
    estado.set(k, "pronto")
    if (l.erro || !arvores[k]!.no) return
    const ruim = l.usa.find((dep) => {
      const j = indice.get(dep)
      return j === undefined || saida[j]!.erro
    })
    if (ruim) {
      l.erro = indice.has(ruim) ? `Usa ${ruim}, que tem erro.` : `Não há variável ${ruim}.`
      return
    }
    try {
      let g = calcularNo(arvores[k]!.no!, valores)
      if (!Number.isFinite(g.v)) throw new ErroDeConta("O resultado não é um número finito.")
      if (l.unidade.trim()) {
        const u = unidadeDoCampo(l.unidade)
        if (!u) throw new ErroDeConta(`Não conheço a unidade ${l.unidade}.`)
        if (igual(g.d, PURO) && !g.angulo && soNumeros(arvores[k]!.no!)) g = { v: g.v * u.fator, d: u.d, angulo: u.angulo }
        else if (!igual(g.d, u.d)) {
          throw new ErroDeConta(`Dá ${nomeDaGrandeza(g)}, mas a unidade ${l.unidade} é de ${nomeDaGrandeza(u)}.`)
        } else if (u.angulo) g = { ...g, angulo: true }
      }
      l.valor = g
      valores.set(l.nome.trim(), g)
    } catch (e) {
      l.erro = (e as Error).message
    }
  }
  saida.forEach((_, k) => { if (indice.has(saida[k]!.nome.trim())) visitar(k, []) })
  return { linhas: saida, valores }
}

// ---------------------------------------------------------------- mostrar e levar ao campo

export const textoDoValor = (v: number): string => {
  if (v === 0) return "0"
  return String(Number(v.toPrecision(6))).replace(".", ",")
}

/** "2,5 kN": na unidade pedida, ou na mais natural para a grandeza. */
export function textoDaGrandeza(g: Grandeza, unidade?: string): string {
  const pedida = unidade?.trim() ? unidadeDoCampo(unidade) : null
  if (pedida && igual(pedida.d, g.d)) return `${textoDoValor(g.v / pedida.fator)} ${unidade!.trim()}`
  if (g.angulo && igual(g.d, PURO)) return `${textoDoValor((g.v * 180) / Math.PI)}°`
  const natural = PARA_MOSTRAR.find(([d]) => igual(d, g.d))
  if (natural) return `${textoDoValor(g.v / unidadeDoCampo(natural[1])!.fator)} ${natural[1]}`
  return igual(g.d, PURO) ? textoDoValor(g.v) : `${textoDoValor(g.v)} ${textoDaBase(g.d)}`
}

/** O vínculo de um campo com as variáveis: a conta, o valor de cada variável usada e o resultado. */
export interface VinculoDeVariavel {
  expressao: string
  /** Valor (na base) de cada variável quando o campo recebeu o resultado. */
  usa: Record<string, number>
  /** O resultado na base (N, mm, s), para conferir mesmo se a unidade da tela mudar. */
  valor_base: number
  /** O número que foi para o campo, na unidade dele. */
  valor: number
  unidade: string
  /** O nome do campo, para a lista "Usada em". */
  rotulo: string
}

export type Leitura = { valor: number; vinculo: VinculoDeVariavel | null; erro?: undefined } | { erro: string; valor?: undefined; vinculo?: undefined }

/** "=F_pino" (ou "=F/4") num campo com esta unidade: o número na unidade do campo e o vínculo. */
export function lerComVariaveis(texto: string, valores: ReadonlyMap<string, Grandeza>, unidade: string, rotulo: string): Leitura {
  const expressao = texto.trim().replace(/^=\s*/, "")
  const campo = unidadeDoCampo(unidade)
  if (!campo) return { erro: `Este campo (${unidade}) não recebe variável.` }
  try {
    const no = lerConta(expressao)
    const nomes = [...nomesDaConta(no)]
    const faltando = nomes.find((n) => !valores.has(n))
    if (faltando) return { erro: valores.size ? `Não há variável ${faltando} (ou ela tem erro).` : "O projeto ainda não tem variáveis." }
    let g = calcularNo(no, valores)
    if (!Number.isFinite(g.v)) return { erro: "O resultado não é um número finito." }
    if (igual(g.d, PURO) && !g.angulo && soNumeros(no)) g = { v: g.v * campo.fator, d: campo.d }
    if (!igual(g.d, campo.d)) {
      return { erro: `Dá ${nomeDaGrandeza(g)} (${textoDaGrandeza(g)}), e o campo pede ${nomeDaGrandeza(campo)}${unidade ? ` (${unidade})` : ""}.` }
    }
    if (campo.angulo && igual(g.d, PURO) && !g.angulo) return { erro: "O campo pede um ângulo: use uma variável em ° ou escreva 30°." }
    const valor = Number((g.v / campo.fator).toPrecision(12))
    if (!nomes.length) return { valor, vinculo: null }
    return {
      valor,
      vinculo: { expressao, usa: Object.fromEntries(nomes.map((n) => [n, valores.get(n)!.v])), valor_base: g.v, valor, unidade, rotulo },
    }
  } catch (e) {
    return { erro: (e as Error).message }
  }
}

export type SituacaoDoVinculo = "em dia" | "desatualizado" | "quebrado"

const mesmo = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-12)

/** Em dia, desatualizado (uma variável usada mudou) ou quebrado (sumiu, tem erro, ou a grandeza não fecha mais). */
export function situacaoDoVinculo(v: VinculoDeVariavel, valores: ReadonlyMap<string, Grandeza>): { situacao: SituacaoDoVinculo; nova?: Leitura } {
  const nomes = Object.keys(v.usa)
  if (nomes.some((n) => !valores.has(n))) return { situacao: "quebrado" }
  if (nomes.every((n) => mesmo(valores.get(n)!.v, v.usa[n]!))) return { situacao: "em dia" }
  const nova = lerComVariaveis(v.expressao, valores, v.unidade, v.rotulo)
  return { situacao: nova.erro ? "quebrado" : "desatualizado", nova }
}

/** O vínculo ainda vale para o número que está no campo (ninguém mudou o valor por outro caminho)? */
export function vinculoDoCampo(v: VinculoDeVariavel | undefined, atual: number | null, unidade: string): VinculoDeVariavel | null {
  if (!v || atual === null) return null
  const u = unidadeDoCampo(unidade)
  if (!u) return null
  return Math.abs(atual * u.fator - v.valor_base) <= 1e-6 * Math.max(Math.abs(v.valor_base), 1e-9) ? v : null
}

// ---------------------------------------------------------------- criar na hora

/** "aba_longa = 22 mm" (ou "=aba_longa = 22"): a definição de uma variável digitada num campo. */
export function lerDefinicao(texto: string): { nome: string; expressao: string } | null {
  const m = /^\s*=?\s*([\p{L}_][\p{L}\p{Nd}_]*)\s*=(?!=)\s*(.+?)\s*$/u.exec(texto)
  if (!m || RESERVADOS.has(m[1]!)) return null
  return { nome: m[1]!, expressao: m[2]! }
}

/**
 * A tabela com a variável nova (ou trocada, se o nome já existe). Um número sem unidade fica na
 * unidade de quem pediu ("22" num campo em mm vira 22 mm); com unidade, a conta decide, e a linha
 * mostra na unidade do campo quando a grandeza é a mesma.
 */
export function definirVariavel(linhas: readonly LinhaDeVariavel[], nome: string, expressao: string, unidadeDoContexto: string):
  { linhas: LinhaDeVariavel[]; trocada: boolean; valor: Grandeza; erro?: undefined } | { erro: string } {
  if (!NOME_VALIDO.test(nome)) return { erro: `"${nome}" não serve de nome: comece com letra e use letras, números e _.` }
  if (RESERVADOS.has(nome)) return { erro: `"${nome}" é nome de função ou constante.` }
  let no: No
  try { no = lerConta(expressao) } catch (e) { return { erro: (e as Error).message } }
  const contexto = unidadeDoCampo(unidadeDoContexto)
  let unidade = ""
  if (contexto && unidadeDoContexto.trim()) {
    try {
      const g = calcularNo(no, avaliarTabela(linhas.filter((l) => l.nome.trim() !== nome)).valores)
      const numeroSolto = igual(g.d, PURO) && !g.angulo && soNumeros(no)
      if (numeroSolto || igual(g.d, contexto.d)) unidade = unidadeDoContexto.trim()
    } catch { /* o erro aparece na avaliação da tabela */ }
  }
  const k = linhas.findIndex((l) => l.nome.trim() === nome)
  const nova: LinhaDeVariavel = { nome, expressao, unidade, descricao: k >= 0 ? linhas[k]!.descricao ?? "" : "" }
  const novas = k >= 0 ? linhas.map((l, j) => (j === k ? nova : l)) : [...linhas, nova]
  const avaliada = avaliarTabela(novas).linhas.find((l) => l.nome.trim() === nome)!
  if (avaliada.erro || !avaliada.valor) return { erro: avaliada.erro ?? "A conta não deu valor." }
  return { linhas: novas, trocada: k >= 0, valor: avaliada.valor }
}

/** Unidades para a lista do editor. */
export const UNIDADES_SUGERIDAS = ["kN", "N", "kN·m", "N·mm", "N·m", "mm", "m", "MPa", "kN/m", "N/mm", "mm²", "cm⁴", "°", "%", "rpm", "kW", "s"]

/** A tabela gravada: as linhas e, para o servidor conferir vínculos sem refazer a conta, o valor de cada uma. */
export interface ConteudoDasVariaveis {
  formato: "gbenger-studio/variaveis/v1"
  variaveis: (LinhaDeVariavel & { valor_base: number | null; dimensao: number[] | null; erro: string | null })[]
}

export const FORMATO_DAS_VARIAVEIS = "gbenger-studio/variaveis/v1" as const

export function conteudoDasVariaveis(linhas: readonly LinhaDeVariavel[]): ConteudoDasVariaveis {
  const avaliadas = avaliarTabela(linhas).linhas
  return {
    formato: FORMATO_DAS_VARIAVEIS,
    variaveis: avaliadas.map((l) => ({
      nome: l.nome, expressao: l.expressao, unidade: l.unidade, descricao: l.descricao ?? "",
      valor_base: l.valor?.v ?? null, dimensao: l.valor ? [...l.valor.d] : null, erro: l.erro,
    })),
  }
}
