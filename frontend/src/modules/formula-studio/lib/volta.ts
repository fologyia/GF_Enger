/**
 * Volta do Montador para a marca da Análise sobre desenho: o inverso de ``_abrir_no_montador``.
 * Os valores ficam na base do núcleo dos dois lados. Só voltam as letras que a marca conhece; uma
 * letra que mudou deixa de estar ligada ao esboço. Com valor adotado, a marca passa a conferir.
 */
export interface MarcaComValores {
  alvo: string
  conferir: boolean
  valores: Record<string, number>
  ligacoes?: Record<string, unknown>
}

export function marcaComOsNumeros<M extends MarcaComValores>(
  marca: M,
  estado: { valores: Record<string, number>; alvo: string | null; adotado: number | null },
): M {
  const valores = { ...marca.valores }
  const ligacoes = { ...(marca.ligacoes ?? {}) }
  const conhecidas = new Set([...Object.keys(marca.valores), marca.alvo])
  for (const [chave, valor] of Object.entries(estado.valores)) {
    if (!conhecidas.has(chave) || chave === estado.alvo) continue
    if (valores[chave] !== valor) delete ligacoes[chave]
    valores[chave] = valor
  }
  const alvo = estado.alvo && conhecidas.has(estado.alvo) ? estado.alvo : marca.alvo
  if (estado.adotado == null) delete valores[alvo]
  else valores[alvo] = estado.adotado
  return { ...marca, alvo, valores, ligacoes, conferir: estado.adotado != null }
}
