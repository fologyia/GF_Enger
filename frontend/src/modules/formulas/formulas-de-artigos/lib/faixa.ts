/** O pedido e o desenho da aba Testar faixa. */
import type { components } from "@/types/api"
import type { FaixaDaFolha, PainelDaFolha } from "@/types/montador"

export type Trecho = components["schemas"]["TrechoDaFaixa"]
type Coluna = components["schemas"]["ColunaDoPar"]

/** Os resultados da folha que dá para mirar; numa verificação, é quanto ela usa do limite. */
export function resultadosDaFolha(painel: PainelDaFolha) {
  const unidades = new Map(painel.variaveis.map((v) => [v.nome, v.unidade]))
  return painel.passos.flatMap(({ no }) => {
    const f = painel.formulas[no]
    const nome = f ? f.nome : painel.comparacoes[no]?.nome
    if (nome === undefined) return []
    return [{ no, nome, verificacao: nome ? "" : f?.texto ?? "", unidade: nome ? unidades.get(nome) ?? "" : "%" }]
  })
}

/** O menor e o maior resultado do pedido; nulo enquanto falta digitar. */
export function limitesDoPedido({ tipo, de, ate }: Pick<FaixaDaFolha, "tipo" | "de" | "ate">) {
  if (tipo === "igual") return de ? { minimo: de, maximo: de } : null
  if (tipo === "min") return de ? { minimo: de, maximo: null } : null
  if (tipo === "max") return ate ? { minimo: null, maximo: ate } : null
  return de && ate ? { minimo: de, maximo: ate } : null
}

/** Para desenhar: cada ramo de soluções vira um contorno, e o que não tem fim para na altura do quadro. */
export function regioesDoPar(colunas: readonly Coluna[]): { regioes: [number, number][][]; y: [number, number] } {
  const firmes = colunas.flatMap((c) => c.trechos.flatMap((t) => [
    ...(t.aberto_de ? [] : [t.de]), ...(t.aberto_ate ? [] : [t.ate]),
  ])).sort((a, b) => a - b)
  // Perto de uma assíntota poucos pontos vão longe; o quadro fica no que a maioria ocupa.
  const meio = Math.abs(firmes[Math.floor(firmes.length / 2)] ?? 0)
  const perto = firmes.filter((v) => Math.abs(v) <= 8 * meio)
  const alto = Math.max(...perto, 0)
  const baixo = Math.min(...perto, 0)
  const y: [number, number] = [baixo * 1.15, alto || baixo ? alto * 1.15 : 1]
  const noQuadro = (v: number) => Math.min(Math.max(v, y[0]), y[1])

  const regioes: [number, number][][] = []
  let abertas: { baixo: [number, number][]; cima: [number, number][] }[] = []
  const fechar = () => {
    for (const r of abertas) regioes.push([...r.baixo, ...r.cima.reverse()])
    abertas = []
  }
  for (const c of colunas) {
    if (c.trechos.length !== abertas.length) {
      fechar()
      abertas = c.trechos.map(() => ({ baixo: [], cima: [] }))
    }
    c.trechos.forEach((t, i) => {
      abertas[i]!.baixo.push([c.x, noQuadro(t.de)])
      abertas[i]!.cima.push([c.x, noQuadro(t.ate)])
    })
  }
  fechar()
  return { regioes, y }
}
