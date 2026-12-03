/**
 * Portas e ligações do Montador, com as mesmas regras do editor original
 * (`components/prancheta_blocos/blocos.js`: `portas`, `liga`, `ligar`, `alcanca`) e do núcleo
 * (`core/montador_conjuntos.py::_liga`, `core/montador.py::_fio_valido`).
 *
 * Aqui a regra serve para recusar na hora uma ligação errada; quem decide é o servidor, que
 * descarta um fio inválido ao montar a conta. `tests/unit/portas.test.ts` confere a regra contra
 * a do núcleo em todos os pares de portas do catálogo.
 */
import type { BlocoDoCatalogo, Fio, Grafo, No, Porta } from "@/types/montador"

export const CONJUNTO = "conjunto"
export const REFERENCIA = "referencia"

export interface PortasDoNo {
  entradas: Porta[]
  saidas: Porta[]
}

/** `portas(no)` do blocos.js: conjunto e fórmula própria trazem as portas no próprio nó. */
export function portasDoNo(no: No, porChave: Map<string, BlocoDoCatalogo>): PortasDoNo {
  if (no.portas || no.tipo === CONJUNTO) {
    return { entradas: no.portas?.entradas ?? [], saidas: no.portas?.saidas ?? [] }
  }
  const bloco = porChave.get(no.tipo)
  if (!bloco) return { entradas: [], saidas: [] }
  if (no.tipo === REFERENCIA) {
    const dimensao = (no.opcoes?.dimensao as string | undefined) ?? null
    return { entradas: bloco.entradas, saidas: bloco.saidas.map((p) => ({ ...p, dimensao })) }
  }
  return { entradas: bloco.entradas, saidas: bloco.saidas }
}

/** `liga(s, ent)`: mesmo tipo de fio e mesma grandeza (momento só entra onde se pede momento). */
export function liga(saida: Pick<Porta, "tipo" | "dimensao">, entrada: Pick<Porta, "tipo" | "dimensao">): boolean {
  return saida.tipo === entrada.tipo && (saida.dimensao ?? null) === (entrada.dimensao ?? null)
}

/** `alcanca(de, ate)`: existe caminho de `de` até `ate` seguindo os fios. */
export function alcanca(fios: Fio[], de: string, ate: string): boolean {
  const vistos = new Set<string>()
  const pilha = [de]
  while (pilha.length) {
    const atual = pilha.pop() as string
    if (atual === ate) return true
    if (vistos.has(atual)) continue
    vistos.add(atual)
    for (const f of fios) if (f.de === atual) pilha.push(f.para)
  }
  return false
}

export type MotivoDeRecusa =
  | "mesmo bloco"
  | "porta inexistente"
  | "grandezas diferentes"
  | "laço"

export interface Ligacao {
  de: string
  saida: string
  para: string
  entrada: string
}

/** Confere uma ligação como `ligar()` do blocos.js; devolve o motivo da recusa ou null. */
export function motivoDeRecusa(
  grafo: Grafo,
  ligacao: Ligacao,
  porChave: Map<string, BlocoDoCatalogo>,
  lacos: string[] = [],
): MotivoDeRecusa | null {
  if (ligacao.de === ligacao.para) return "mesmo bloco"
  const origem = grafo.nos.find((n) => n.id === ligacao.de)
  const destino = grafo.nos.find((n) => n.id === ligacao.para)
  if (!origem || !destino) return "porta inexistente"
  const s = portasDoNo(origem, porChave).saidas.find((p) => p.chave === ligacao.saida)
  const e = portasDoNo(destino, porChave).entradas.find((p) => p.chave === ligacao.entrada)
  if (!s || !e) return "porta inexistente"
  if (!liga(s, e)) return "grandezas diferentes"
  // Laço só no fio que a parte deixa fechar, como a corrente de um ciclo.
  if (alcanca(grafo.fios, ligacao.para, ligacao.de) && !lacos.includes(String(s.tipo))) return "laço"
  return null
}

/** Acrescenta o fio; uma entrada sem `varias` troca o fio que já estava nela (como no original). */
export function ligar(grafo: Grafo, ligacao: Ligacao, porChave: Map<string, BlocoDoCatalogo>): Grafo {
  const destino = grafo.nos.find((n) => n.id === ligacao.para)
  const entrada = destino && portasDoNo(destino, porChave).entradas.find((p) => p.chave === ligacao.entrada)
  let fios = grafo.fios
  if (entrada && !entrada.varias) {
    fios = fios.filter((f) => !(f.para === ligacao.para && f.entrada === ligacao.entrada))
  }
  const jaExiste = fios.some(
    (f) => f.de === ligacao.de && f.saida === ligacao.saida && f.para === ligacao.para && f.entrada === ligacao.entrada,
  )
  return { ...grafo, fios: jaExiste ? fios : [...fios, { ...ligacao }] }
}

/** Próximo id livre no padrão do original: n1, n2, ... */
export function novoId(grafo: Grafo, prefixo = "n"): string {
  let maior = 0
  for (const no of grafo.nos) {
    const m = new RegExp(`^${prefixo}(\\d+)$`).exec(no.id)
    if (m) maior = Math.max(maior, Number(m[1]))
  }
  return `${prefixo}${maior + 1}`
}

/** Cor funcional de cada tipo de fio (a porta também mostra o rótulo: a cor não é o único sinal). */
export function corDaPorta(porta: Pick<Porta, "tipo" | "dimensao">): string {
  switch (porta.tipo) {
    case "secao":
      return "var(--accent)" // geometria e esforços
    case "material":
      return "var(--yellow)"
    case "condicao":
      return "var(--purple)" // critérios e resolução
    case "linha":
    case "corrente":
      return "var(--teal)"
    default:
      return "var(--gray)" // valores intermediários
  }
}

export function descreverPorta(porta: Porta): string {
  const grandeza = porta.dimensao ? ` · ${porta.dimensao}` : ""
  const tipo = { secao: "seção", valor: "valor", condicao: "condição", material: "material", linha: "linha", corrente: "corrente" }[
    porta.tipo as string
  ]
  return `${porta.rotulo} (${tipo ?? porta.tipo}${grandeza})${porta.varias ? " · aceita vários fios" : ""}`
}
