/**
 * Paridade da regra de ligação do editor com a do núcleo (`montador_conjuntos._liga`), em todos os
 * pares de portas do catálogo (`fixtures/referencias/ligacoes.json`, gerado pelo backend).
 */
import { describe, expect, it } from "vitest"

import regras from "../../../fixtures/referencias/ligacoes.json"
import encaixes from "../../../fixtures/referencias/ligacoes_automaticas.json"
import { encaixarBloco } from "@/modules/formula-studio/lib/ligacaoAutomatica"
import { alcanca, liga, ligar, motivoDeRecusa, novoId } from "@/modules/formula-studio/lib/portas"
import type { BlocoDoCatalogo, Grafo } from "@/types/montador"

describe("regra de ligação igual à do núcleo", () => {
  it.each(regras.pares.map(([i, j, esperado]) => [i, j, esperado] as [number, number, boolean]))(
    "saída %i → entrada %i",
    (i, j, esperado) => {
      const saida = regras.portas[i]
      const entrada = regras.portas[j]
      expect(saida && entrada && liga(saida, entrada)).toBe(esperado)
    },
  )
})

const bloco = (chave: string, entradas: string[], saidas: string[], varias = false): BlocoDoCatalogo => ({
  chave,
  nome: chave,
  grupo: "g",
  classe: "g-secao",
  categoria: "",
  dica: "",
  formula: "",
  entradas: entradas.map((d) => ({ chave: d, rotulo: d, tipo: "valor", dimensao: d, varias })),
  saidas: saidas.map((d) => ({ chave: d, rotulo: d, tipo: "valor", dimensao: d, varias: false })),
})

const porChave = new Map([
  ["a", bloco("a", ["momento"], ["momento"])],
  ["b", bloco("b", ["momento"], ["momento"])],
  ["t", bloco("t", ["tensão"], ["tensão"])],
])

describe("encaixe automático ao clicar na biblioteca", () => {
  const catalogo = new Map(encaixes.blocos.map((b): [string, BlocoDoCatalogo] => [
    b.chave, { grupo: "", classe: "", categoria: "", dica: "", formula: "", ...b },
  ]))

  it.each(encaixes.cenarios)("$nome", ({ passos }) => {
    let montagem: Grafo = { nos: [], fios: [] }
    for (const { no, fios } of passos) {
      montagem = encaixarBloco(montagem, no, catalogo, [])
      expect(montagem.fios).toEqual(fios)
    }
  })
})

describe("ligar como no editor original", () => {
  const grafo: Grafo = {
    nos: [
      { id: "n1", tipo: "a" },
      { id: "n2", tipo: "b" },
      { id: "n3", tipo: "t" },
    ],
    fios: [],
  }

  it("recusa grandezas diferentes, o mesmo bloco e laço", () => {
    expect(motivoDeRecusa(grafo, { de: "n1", saida: "momento", para: "n3", entrada: "tensão" }, porChave)).toBe(
      "grandezas diferentes",
    )
    expect(motivoDeRecusa(grafo, { de: "n1", saida: "x", para: "n2", entrada: "momento" }, porChave)).toBe(
      "porta inexistente",
    )
    expect(motivoDeRecusa(grafo, { de: "n1", saida: "momento", para: "n1", entrada: "momento" }, porChave)).toBe(
      "mesmo bloco",
    )
    const ligado = ligar(grafo, { de: "n1", saida: "momento", para: "n2", entrada: "momento" }, porChave)
    expect(alcanca(ligado.fios, "n1", "n2")).toBe(true)
    expect(motivoDeRecusa(ligado, { de: "n2", saida: "momento", para: "n1", entrada: "momento" }, porChave)).toBe(
      "laço",
    )
  })

  it("entrada de um fio só troca o fio que já estava nela", () => {
    const g: Grafo = { ...grafo, nos: [...grafo.nos, { id: "n4", tipo: "a" }] }
    const um = ligar(g, { de: "n1", saida: "momento", para: "n2", entrada: "momento" }, porChave)
    const dois = ligar(um, { de: "n4", saida: "momento", para: "n2", entrada: "momento" }, porChave)
    expect(dois.fios).toEqual([{ de: "n4", saida: "momento", para: "n2", entrada: "momento" }])
  })

  it("id novo segue o padrão n1, n2...", () => {
    expect(novoId(grafo)).toBe("n4")
  })
})
