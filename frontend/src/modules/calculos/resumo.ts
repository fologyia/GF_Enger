/** O resultado que resume um caderno: o do primeiro estudo ou, sem estudo, a última conta que deu número. */
import { calcular, numeroDe, type ContaCalculada, type LinhaDeConta, type Resultado } from "@/lib/calculo/caderno"
import { emTexto } from "@/lib/calculo/escrever"
import { estudoSugerido, type Estudo } from "@/lib/calculo/estudo"
import { nomeDeFormula, type Escrita } from "@/lib/calculo/ler"
import { guardarLinha, lerLinha, mostrarLinha } from "@/lib/calculo/linha"

import { nomeLido } from "./comum"
import type { Conteudo, Resumo } from "./dados"

export function contaPrincipal(c: Conteudo, r: Resultado): ContaCalculada | undefined {
  const estudo = c.blocos.find((b): b is Estudo => b.tipo === "estudo"), doEstudo = estudo && r.contas.get(estudo.resultado)
  if (doEstudo && !doEstudo.erro) return doEstudo
  return c.contas.map((l) => r.contas.get(l.id)).findLast((x) => !!x && !x.dado && !x.erro && numeroDe(x) !== null)
}
export function resumoDe(c: Conteudo, r: Resultado, escrita: Escrita): Resumo | null {
  const conta = contaPrincipal(c, r), casas = conta && c.contas.find((l) => l.id === conta.id)?.casas
  return conta ? { nome: (conta.nome ? nomeLido(nomeDeFormula(conta.nome)) : "").slice(0, 120), valor: emTexto(conta.valor, conta.u, conta.tipo, escrita, casas).slice(0, 120) } : null
}

/** O nome de um caderno que nasce de uma conta: o que ela calcula ou, sem nome, a própria conta. */
export function nomeDaPrimeira(texto: string, escrita: Escrita): string {
  const lida = lerLinha(guardarLinha(texto, escrita))
  const nome = lida.tipo === "conta" ? lida.nome ?? mostrarLinha(lida.expressao, escrita) : lida.tipo === "vazia" ? "" : lida.texto
  return nome.trim().slice(0, 60)
}

/** O conteúdo de um caderno novo a partir das linhas escritas, já com o estudo pedido. */
export function montarConteudo(linhas: readonly string[], novoId: () => string, estudar?: { resultado: string; limite?: Estudo["limite"] }): Conteudo {
  const contas = linhas.map((texto): LinhaDeConta => ({ id: novoId(), texto }))
  if (!estudar) return { contas, blocos: [] }
  const base = calcular(contas, []), alvo = [...base.contas.values()].find((c) => c.nome && nomeDeFormula(c.nome) === nomeDeFormula(estudar.resultado))
  const estudo = alvo && estudoSugerido(novoId(), alvo.id, { contas, tabelas: [], base })
  return { contas, blocos: estudo ? [{ ...estudo, ...(estudar.limite ? { limite: estudar.limite } : {}) }] : [] }
}
