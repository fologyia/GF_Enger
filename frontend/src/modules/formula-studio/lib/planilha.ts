/** Colagem do Excel: tabulações, quebra de linha e aspas nas células. */
export function lerPlanilha(texto: string): string[][] {
  const linhas: string[][] = []
  let linha: string[] = []
  let celula = ""
  let entreAspas = false
  let noInicio = true
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (c === '"') {
      if (entreAspas && texto[i + 1] === '"') {
        celula += '"'
        i++
      } else if (entreAspas || noInicio) {
        entreAspas = !entreAspas
      } else {
        celula += c
      }
    } else if (!entreAspas && (c === "\t" || c === "\n" || c === "\r")) {
      linha.push(celula)
      celula = ""
      noInicio = true
      if (c === "\t") continue
      linhas.push(linha)
      linha = []
      if (c === "\r" && texto[i + 1] === "\n") i++
      continue
    } else {
      celula += c
    }
    noInicio = false
  }
  if (entreAspas) throw new Error("A colagem tem uma célula com aspas sem fechar.")
  if (!noInicio || linha.length || !linhas.length) linhas.push([...linha, celula])
  return linhas
}

export function numeroDaCelula(texto: string): number | null {
  const limpo = texto.trim()
  if (!limpo) return null
  const agrupado = /^[+-]?\d{1,3}(?:\.\d{3})+,\d+(?:e[+-]?\d+)?$/i.test(limpo)
  const decimal = (agrupado ? limpo.replaceAll(".", "") : limpo).replace(",", ".")
  const numero = Number(decimal)
  if (!/^[+\-]?(?:\d+\.?\d*|\.\d+)(?:e[+\-]?\d+)?$/i.test(decimal) || !Number.isFinite(numero)) {
    throw new Error("Digite um número, ou deixe a célula vazia para herdar do caso principal.")
  }
  return numero
}
