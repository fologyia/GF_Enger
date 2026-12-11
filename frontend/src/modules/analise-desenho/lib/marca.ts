import type { components } from "@/types/api"
import type { VinculoDeVariavel } from "@/lib/variaveis"

export type Marca = components["schemas"]["Marca"]
export type OrigemDoValor = components["schemas"]["OrigemDoValor"]

/** O valor digitado (ou medido) de uma letra, na base: sai da medida do esboço e de Estruturas. */
export function comValor(marca: Marca, chave: string, valor: number | null): Marca {
  const valores = { ...marca.valores }
  const ligacoes = { ...marca.ligacoes }
  const origens = { ...marca.origens }
  if (valor == null) delete valores[chave]
  else valores[chave] = valor
  delete ligacoes[chave]
  delete origens[chave]
  return { ...marca, valores, ligacoes, origens }
}

/** O valor veio de uma estrutura do projeto: fica a origem, para atualizar depois. */
export function comValorDeEstruturas(marca: Marca, chave: string, valor: number, origem: OrigemDoValor): Marca {
  const nova = comValor(marca, chave, valor)
  const vinculos = { ...nova.vinculos }
  delete vinculos[chave]
  return { ...nova, vinculos, origens: { ...nova.origens, [chave]: origem } }
}

export function vinculosDaMarca(marca: Marca): Record<string, VinculoDeVariavel> {
  return (marca.vinculos ?? {}) as unknown as Record<string, VinculoDeVariavel>
}

export function comVinculo(marca: Marca, chave: string, vinculo: VinculoDeVariavel | null): Marca {
  const vinculos = { ...marca.vinculos }
  if (vinculo) vinculos[chave] = vinculo as unknown as Record<string, unknown>
  else delete vinculos[chave]
  return { ...marca, vinculos }
}
