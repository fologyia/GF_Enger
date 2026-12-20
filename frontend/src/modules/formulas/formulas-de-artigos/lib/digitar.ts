/** Os botões que ajudam a digitar, e a equação que vem na área de transferência do Word. */

export const PEDACOS = [
  { chave: "fraction", rotulo: "a⁄b", antes: "(", depois: ")/()" },
  { chave: "root", rotulo: "√", antes: "sqrt(", depois: ")" },
  { chave: "power", rotulo: "xⁿ", antes: "^", depois: "" },
  { chave: "index", rotulo: "xₙ", antes: "_", depois: "" },
  { chave: "min", rotulo: "min", antes: "min(", depois: "; )" },
  { chave: "max", rotulo: "max", antes: "max(", depois: "; )" },
  { chave: "range", rotulo: "{ se", antes: "se(", depois: " <= ; ; )" },
  { chave: "le", rotulo: "≤", antes: " <= ", depois: "" },
  { chave: "ge", rotulo: "≥", antes: " >= ", depois: "" },
] as const

export const GREGAS = [..."αβγδεζηθκλμνξπρστφχψωΔΣΦΨΩ"]

/** O texto com o pedaço posto em volta do que estava selecionado, e a seleção depois disso. */
export function inserirNoTexto(texto: string, de: number, ate: number, antes: string, depois: string) {
  const dentro = texto.slice(de, ate)
  const inicio = de + antes.length
  return { texto: texto.slice(0, de) + antes + dentro + depois + texto.slice(ate), de: inicio, ate: inicio + dentro.length }
}

/** O Word e as páginas da web põem a equação no HTML; o texto puro que vem junto perde frações e
 *  expoentes. Sem equação, devolve nulo e o campo cola o texto como sempre. */
export function equacaoDaAreaDeTransferencia(dados: Pick<DataTransfer, "getData">): string | null {
  const html = dados.getData("text/html")
  return /<(m:oMath|(mml:)?math)\b/i.test(html) ? html : null
}

/** Um número do campo, com vírgula ou ponto; vazio ou inválido vira nulo. */
export function lerNumero(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, "")
  if (!limpo) return null
  const valor = Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo)
  return Number.isFinite(valor) ? valor : null
}

/** ``quantos`` valores igualmente espaçados, com as duas pontas. */
export function passos(de: number, ate: number, quantos: number): number[] {
  return Array.from({ length: quantos }, (_, i) => Number((de + ((ate - de) * i) / (quantos - 1)).toPrecision(12)))
}

const normal = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ")

/** A salva que tem o mesmo assunto e subtítulo: gravar de novo é versão nova dela. */
export function mesmaIdentificacao<T extends { assunto: string; subtitulo: string }>(
  salvas: readonly T[], assunto: string, subtitulo: string,
): T | undefined {
  return salvas.find((f) => normal(f.assunto) === normal(assunto) && normal(f.subtitulo) === normal(subtitulo))
}

/** Busca e agrupamento da biblioteca: por assunto, na ordem do alfabeto. */
export function porAssunto<T extends { assunto: string; subtitulo: string }>(
  itens: readonly T[], busca: string, texto: (item: T) => string,
): [string, T[]][] {
  const termo = normal(busca)
  const grupos = new Map<string, T[]>()
  for (const item of itens) {
    if (termo && !normal(texto(item)).includes(termo)) continue
    grupos.set(item.assunto, [...(grupos.get(item.assunto) ?? []), item])
  }
  return [...grupos].sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([assunto, lista]) => [assunto, lista.sort((a, b) => a.subtitulo.localeCompare(b.subtitulo, "pt-BR"))])
}
