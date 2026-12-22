/** Tabelas do caderno: ler como se digita, colar do Excel, crescer, ordenar, resumir e renomear sem quebrar. */
import { describe, expect, it } from "vitest"

import { calcular, numeroDe, type LinhaDeConta, type TabelaDoCaderno } from "@/lib/calculo/caderno"
import { colar, copiar, filtrar, lerCelula, nomeEUnidade, nomeLivre, ordenar, paraEditar, porCelula, renomearColuna, renomearConta, renomearTabela, resumirPor, tabelaDeCelulas } from "@/lib/calculo/tabela"
import { lerPlanilha } from "@/modules/formula-studio/lib/planilha"

let n = 0
const novoId = () => `x${n++}`
const nova = (k: number) => `Coluna ${k}`
const doExcel = (texto: string, nome = "T") => tabelaDeCelulas(lerPlanilha(texto), nome, "pt-BR", novoId, nova)
const colunas = (t: TabelaDoCaderno) => t.colunas.map((c) => [c.nome, c.unidade ?? "", c.tipo ?? ""].join("|").replace(/\|+$/, ""))
const valores = (t: TabelaDoCaderno, nome: string) => { const id = t.colunas.find((c) => c.nome === nome)!.id; return t.linhas.map((l) => l.v[id] ?? null) }

it.each<[string, unknown]>([
  ["12,5", 12.5], ["1.250,50", 1250.5], ["-3", -3], ["R$ 1.200,00", 1200], ["-R$ 5,00", -5], ["R$ -5,00", -5], ["12%", 12], ["6 m", 6], ["38,7 kg/m", 38.7], ["22/12/2026", "2026-12-22"], ["2026-12-22", "2026-12-22"],
  ["", null], ["-", null], ["W310x38,7", "W310x38,7"], ["1.2.10", "1.2.10"], ["3/4", "3/4"], ["12 abacates", "12 abacates"], ["'001", "001"], ["VERDADEIRO", true], ["sim", "sim"], ["(11) 99999-0000", "(11) 99999-0000"],
])("a célula %j vira %j", (texto, valor) => expect(lerCelula(texto, "pt-BR").valor).toEqual(valor))

describe("colar do Excel", () => {
  it("acha os títulos, a unidade no título e os tipos", () => {
    const t = doExcel("Item\tComprimento (m)\tPreço (R$/kg)\tEntrega\tCódigo\nColuna\t6\t9,8\t10/01/2026\t12A\nViga\t10,2\t9,8\t22/01/2026\t15\nTerça\t6\t\t03/02/2026\tB2")
    expect(colunas(t)).toEqual(["Item", "Comprimento|m", "Preço|R$/kg", "Entrega||data", "Código||texto"])
    expect(valores(t, "Comprimento")).toEqual([6, 10.2, 6])
    expect(valores(t, "Preço")).toEqual([9.8, 9.8, null])
    expect(valores(t, "Código")).toEqual(["12A", "15", "B2"])
  })
  it("sem títulos, dá nome às colunas, e a unidade vem dos valores", () => {
    const t = doExcel("Luz\tR$ 210,50\nÁgua\tR$ 98,00")
    expect(colunas(t)).toEqual(["Coluna 1", "Coluna 2|R$"])
    expect(valores(t, "Coluna 2")).toEqual([210.5, 98])
  })
  it("títulos repetidos e vazios continuam diferentes", () => expect(doExcel("A\tA\t\n1\t2\t3").colunas.map((c) => c.nome)).toEqual(["A", "A 2", "Coluna 3"]))
  it("entra a partir da célula, faz crescer a tabela e converte a unidade", () => {
    const t = doExcel("Peça\tL (cm)\nA\t10\nB\t20"), maior = colar(t, [1], 1, "1,5 m\t7\n2 m\t8\n30\t9", "pt-BR", novoId, nova)
    expect(valores(maior, "L")).toEqual([10, 150, 200, 30])
    expect(maior.colunas.map((c) => c.nome)).toEqual(["Peça", "L", "Coluna 3"])
    expect(t.linhas).toHaveLength(2)
  })
  it("uma célula só vai para todas as escolhidas", () => expect(valores(colar(doExcel("A\tB\n1\tx\n2\ty\n3\tz"), [0, 1, 2], 0, "7", "pt-BR", novoId, nova), "A")).toEqual([7, 7, 7]))
  it("o que sai volta igual", () => {
    const texto = "Item\tValor (R$)\tDia\nCom \"aspas\"\t1234,5\t22/12/2026\nTexto\t0,333\t01/01/2027", t = doExcel(texto), c = calcular([], [t]).tabelas.get(t.id)!.colunas
    const saiu = copiar(t, c, [0, 1], t.colunas, "pt-BR", true)
    expect(doExcel(saiu).linhas.map((l) => Object.values(l.v))).toEqual(t.linhas.map((l) => Object.values(l.v)))
    expect(saiu).toContain("1234,5")
  })
})

describe("mexer na tabela", () => {
  it("a última linha cria outra, e a coluna toma a unidade do primeiro número", () => {
    let t = doExcel("A\tB\nx\t\ny\t")
    t = porCelula(t, 0, t.colunas[1]!.id, "R$ 12,50", "pt-BR", novoId)
    t = porCelula(t, 2, t.colunas[1]!.id, "30", "pt-BR", novoId)
    expect(t.colunas[1]!.unidade).toBe("R$")
    expect(valores(t, "B")).toEqual([12.5, null, 30])
    expect(porCelula(t, 3, t.colunas[1]!.id, "", "pt-BR", novoId)).toBe(t)
    expect(paraEditar(12.5, "pt-BR")).toBe("12,5")
    expect(paraEditar("2026-12-22", "pt-BR")).toBe("22/12/2026")
  })
  it("ordena pelo valor calculado, com os vazios no fim, e filtra por qualquer coluna", () => {
    const t = doExcel("Nome\tN\nb\t2\na\t10\nc\t\nd\t1"), c = calcular([], [t]).tabelas.get(t.id)!.colunas, ns = c.get(t.colunas[1]!.id)!.valores
    expect(valores(ordenar(t, ns, false), "Nome")).toEqual(["d", "b", "a", "c"])
    expect(valores(ordenar(t, ns, true), "Nome")).toEqual(["a", "b", "d", "c"])
    expect(filtrar(t, c, "a 10", "pt-BR")).toEqual([1])
  })
  it("resume por uma coluna, e o resumo acompanha a tabela", () => {
    const t = doExcel("Tipo\tValor (R$)\tTaxa (%)\ncasa\t10\t1\nobra\t5\t2\nCasa\t7\t3"), c = calcular([], [t]).tabelas.get(t.id)!.colunas, r = resumirPor(t, c, t.colunas[0]!, "Por Tipo", "Quantos", novoId)
    expect(r.colunas.map((x) => x.nome)).toEqual(["Tipo", "Quantos", "Valor"])
    const mudada = porCelula(t, 1, t.colunas[1]!.id, "50", "pt-BR", novoId), feito = calcular([], [mudada, r]).tabelas.get(r.id)!.colunas
    expect(r.colunas.slice(1).map((x) => feito.get(x.id)!.valores)).toEqual([[2, 1], [17, 50]])
  })
  it("nomes", () => {
    expect(nomeEUnidade("Peso (kg)")).toEqual({ nome: "Peso", unidade: "kg" })
    expect(nomeEUnidade("Perfil (tipo)")).toEqual({ nome: "Perfil (tipo)" })
    expect(nomeLivre("Tabela", ["tabela", "Tabela 2"])).toBe("Tabela 3")
  })
})

describe("trocar um nome não quebra quem o usa", () => {
  const contas = (textos: string[]): LinhaDeConta[] => textos.map((texto, i) => ({ id: `c${i}`, texto }))
  const base = () => { const t = doExcel("Item\tQtd\tValor\na\t2\t10\nb\t3\t20", "Lista"); return { contas: contas(["Fator = 2", "Total = soma(Lista.Custo) * Fator", "Média = média(Custo)"]), blocos: [{ ...t, colunas: [...t.colunas, { id: "custo", nome: "Custo", formula: "Qtd * Valor * Fator" }] }] as TabelaDoCaderno[] } }
  const total = (c: { contas: LinhaDeConta[]; blocos: TabelaDoCaderno[] }) => { const r = calcular(c.contas, c.blocos); return [numeroDe(r.contas.get("c1")), numeroDe(r.contas.get("c2"))] }
  it("dado, coluna e tabela", () => {
    const c = base()
    expect(total(c)).toEqual([320, 80])
    const outro = { ...c, contas: c.contas.map((l) => (l.id === "c0" ? { ...l, texto: "Fator de perda = 2" } : l)) }
    expect(total(renomearConta(outro, "Fator", "Fator de perda"))).toEqual([320, 80])
    const coluna = renomearColuna(c, c.blocos[0]!.id, "custo", "Custo final")
    expect(coluna.contas.map((l) => l.texto)).toEqual(["Fator = 2", "Total = soma(Lista.Custo_final) * Fator", "Média = média(Custo_final)"])
    expect(total(coluna)).toEqual([320, 80])
    expect(total(renomearColuna(c, c.blocos[0]!.id, c.blocos[0]!.colunas[1]!.id, "Quantidade"))).toEqual([320, 80])
    expect(total(renomearTabela(c, c.blocos[0]!.id, "Peças do mês"))).toEqual([320, 80])
  })
})
