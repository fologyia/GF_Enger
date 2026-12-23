/** O motor dos Cálculos: contas de qualquer assunto, com unidade, moeda, data e tabela, conferidas com o Excel. */
import { describe, expect, it } from "vitest"

import { calcular, numeroDe, type ColunaDeTabela, type LinhaDeConta, type Resultado, type TabelaDoCaderno } from "@/lib/calculo/caderno"
import { emTexto } from "@/lib/calculo/escrever"
import { curvasDe, estudoSugerido, faixaEmVolta, matrizDe, oQueMaisPesa, quantoPrecisaSer, valoresDe, type Estudo } from "@/lib/calculo/estudo"
import { guardarLinha, lerLinha, mostrarLinha, trocarNumero } from "@/lib/calculo/linha"
import { Falha } from "@/lib/calculo/valores"

import financiamento from "./dados/financiamento-do-excel.json"
import orcamento from "./dados/orcamento-do-excel.json"

const linhas = (textos: readonly string[], escrita: "pt-BR" | "en" = "pt-BR"): LinhaDeConta[] => textos.map((t, i) => ({ id: `l${i}`, texto: guardarLinha(t, escrita) }))
const escrito = (r: Resultado, id: string, escrita: "pt-BR" | "en" = "pt-BR") => { const c = r.contas.get(id)!; return c.erro ? `erro ${c.erro.chave}` : c.valor instanceof Falha ? `falha ${c.valor.chave}` : emTexto(c.valor, c.u, c.tipo, escrita) }
/** O resultado da última linha, como aparece na tela. */
const da = (...textos: string[]) => { const l = linhas(textos); return escrito(calcular(l, []), l.at(-1)!.id) }

describe("contas do dia a dia", () => {
  it.each([
    ["2+3*4", "14"], ["2^3^2", "512"], ["-2^2", "−4"], ["(1+2)*3", "9"], ["7/2", "3,5"], ["10%*200", "20"], ["raiz(3^2+4^2)", "5"], ["L²"[0]! + "^2", "erro unknown"],
    ["R$ 350-15%", "R$ 297,50"], ["350+10%", "385"], ["1-12%-9%-20%", "0,59"], ["R$ 100-10%-5%", "R$ 85,00"], ["(R$ 100-10%)-5%", "R$ 85,50"], ["12%+9%", "21%"],
    ["15 kW/1750 rpm em N·m", "81,85 N·m"], ["25 °C em °F", "77 °F"], ["1 pol em mm", "25,4 mm"], ["100 km/h em m/s", "27,78 m/s"], ["2 h 30 min", "2,5 h"], ["3 GB/(20 Mbit/s) em min", "20 min"],
    ["500 kg*R$ 9,80/kg", "R$ 4.900,00"], ["2 t*R$ 9,80/kg", "R$ 19.600,00"], ["850 km/(11 km/L)*R$ 6,19/L", "R$ 478,32"], ["1,1 kW*8 h*30 em kWh", "264 kWh"],
    ["22/12/2026+45 dias", "05/02/2027"], ["22/12/2026+6 semanas", "02/02/2027"], ["01/03/2028-01/02/2028", "29 dias"], ["2 m+50 cm", "2,5 m"], ["3 m*200 kN", "600 kN·m"], ["10 kN/(20 mm*50 mm)", "10 MPa"],
    ["se(3>2; 10; 20)", "10"], ["3>2", "sim"], ["arred(2,675; 2)", "2,68"], ["teto(7,2; 5)", "10"], ["mod(-3; 2)", "1"], ["sen(30°)", "0,5"], ["pi*2", "6,283"], ["\"Lote \" & 7", "Lote 7"],
  ])("%s = %s", (conta, esperado) => expect(da(conta)).toBe(esperado))

  it("os nomes valem em qualquer ordem, sem ligar para acento e espaço", () => {
    expect(da("Total = Preço_do_aço * massa", "Massa = 3 t", "preco do aco = R$ 9,80/kg", "Total")).toBe("R$ 29.400,00")
    // Letra de fórmula é diferente: d e D são duas coisas.
    expect(da("d = 10 mm", "D = 30 mm", "D/d")).toBe("3")
  })
  it("um nome com espaços que já existe vale escrito com os espaços", () => {
    const nomes = ["Preço do aço", "Preço", "Peças.Custo total", "Custo total"]
    expect(guardarLinha("Total = 2*preco do aço + Preço", "pt-BR", nomes)).toBe("Total = 2 * Preço_do_aço + Preço")
    expect(guardarLinha("soma(Peças.Custo total)", "pt-BR", nomes)).toBe("soma(Peças.Custo_total)")
    expect(guardarLinha("Preço do aço = R$ 9,80/kg", "pt-BR", nomes)).toBe("Preço do aço = R$ 9.8/kg")
  })
  it("resp é a linha de cima", () => expect(da("20*3", "resp+5")).toBe("65"))
  it("o resultado sai na unidade pedida, e o dado fica na que foi escrita", () => {
    expect(da("F = 80 kN", "A = 40 cm²", "F/A")).toBe("20 MPa")
    expect(da("F = 80 kN", "A = 40 cm²", "F/A em kgf/cm²")).toBe("203,94 kgf/cm²")
    expect(da("Dose = 15 mg/kg")).toBe("15 mg/kg")
    // Tensão sai em MPa mesmo quando as unidades da conta dariam kN/m²; carga por área, não.
    expect(da("M = 5 kN·m", "h = 20 cm", "I = 5333,333 cm⁴", "M*(h/2)/I")).toBe("9,375 MPa")
    expect(da("30 kN/(6 m²)")).toBe("5 kN/m²")
  })
  it("diz o que está errado, sem parar o resto", () => {
    expect(da("3 m + 2 kg")).toBe("erro units.add")
    expect(da("(3+2")).toBe("erro parenthesis")
    expect(da("3+")).toBe("erro unfinished")
    expect(da("1/0")).toBe("falha div0")
    expect(da("a = b", "b = a")).toBe("erro circular")
    expect(da("a = 1", "a = 2")).toBe("erro repeated")
    expect(da("x = y*2", "3+4")).toBe("7")
    expect(da("5 m em kg")).toBe("erro units.asked")
  })
  it("cada linha se guarda numa escrita só, e volta na língua da tela", () => {
    const guardada = guardarLinha("Parcela = -pgto(1,2%; 48; R$ 90.000)", "pt-BR")
    expect(guardada).toBe("Parcela = -pgto(1.2%; 48; R$ 90000)")
    expect(mostrarLinha(guardada, "en")).toBe("Parcela = -pmt(1.2%; 48; R$ 90000)")
    expect(guardarLinha(mostrarLinha(guardada, "en"), "en")).toBe(guardada)
    expect(lerLinha(guardarLinha("medidas do João", "pt-BR"))).toEqual({ tipo: "texto", texto: "medidas do João" })
    expect(lerLinha(guardarLinha("# Viga", "pt-BR"))).toEqual({ tipo: "titulo", texto: "Viga" })
    expect(trocarNumero("Aço = R$ 9.8/kg", 10.5, "R$/kg")).toBe("Aço = R$ 10.5/kg")
  })
})

// Os exemplos da ajuda da Microsoft para cada função, com o resultado que ela publica.
describe("funções iguais às do Excel", () => {
  const numero = (conta: string, ...antes: string[]) => { const l = linhas([...antes, conta]); return numeroDe(calcular(l, []).contas.get(l.at(-1)!.id)) }
  it.each([
    ["pgto(8%/12; 10; 10000)", -1037.03], ["pgto(6%/12; 18*12; 0; 50000)", -129.08], ["vf(6%/12; 10; -200; -500; 1)", 2581.4], ["vp(8%/12; 12*20; 500)", -59777.15], ["nper(12%/12; -100; -1000; 10000; 1)", 59.6738655],
    ["ipgto(10%/12; 1; 3*12; 8000)", -66.67], ["ppgto(10%/12; 1; 2*12; 2000)", -75.62], ["taxa(4*12; -200; 8000)*100", 77.01472488 / 100],
    ["dias(\"15/3/2021\"; \"1/2/2021\")", 42], ["diatrabalhototal(01/10/2012; 01/03/2013)", 110], ["datadif(01/06/2001; 15/08/2002; \"d\")", 440], ["datadif(01/01/2001; 01/01/2003; \"y\")", 2],
    ["arredmultb(2,5; 1)", 2], ["marred(10; 3)", 9], ["log(86; 2,7182818)", 4.4543473], ["atan2(-1; -1)", -2.35619449],
  ])("%s", (conta, esperado) => expect(numero(conta)).toBeCloseTo(esperado, Math.abs(esperado) > 100 ? 1 : 2))
  it("datas", () => {
    expect(da("diatrabalho(01/10/2008; 151)")).toBe("30/04/2009")
    expect(da("fimmês(01/01/2011; 1)")).toBe("28/02/2011")
    expect(da("datam(31/01/2011; 1)")).toBe("28/02/2011")
    expect(da("dia.da.semana(14/2/2008)")).toBe("5")
  })
})

// ------------------------------------------------------------------------------------------ tabelas

const coluna = (id: string, nome: string, extra: Partial<ColunaDeTabela> = {}): ColunaDeTabela => ({ id, nome, ...extra })
function tabela(nome: string, colunas: ColunaDeTabela[], valores: Record<string, readonly (string | number | null)[]>): TabelaDoCaderno {
  const n = Math.max(...Object.values(valores).map((v) => v.length))
  return { id: nome, tipo: "tabela", nome, colunas, linhas: Array.from({ length: n }, (_, i) => ({ id: `${nome}${i}`, v: Object.fromEntries(Object.entries(valores).map(([c, v]) => [c, v[i] ?? null])) })) }
}
const valoresDaColuna = (r: Resultado, t: string, c: string) => r.tabelas.get(t)!.colunas.get(c)!.valores

describe("as duas planilhas calculadas pelo Excel dão os mesmos números", () => {
  it("orçamento: procura o perfil, multiplica e soma", () => {
    const c = orcamento.colunas, d = orcamento.depois
    const pecas = tabela("Peças", [coluna("item", "Item"), coluna("perfil", "Perfil"), coluna("comp", "Comprimento", { unidade: "m" }), coluna("qtd", "Qtd"), coluna("massa", "Massa", { unidade: "kg/m", formula: "procurar(Perfis; Perfil; Massa)" }),
      coluna("peso", "Peso", { unidade: "kg", formula: "Comprimento * Qtd * Massa" }), coluna("custo", "Custo", { formula: "Peso * (Preço_do_aço * (1 + Perda) + Pintura + Montagem)" })],
    { item: c["Peças.Item"], perfil: c["Peças.Perfil"], comp: c["Peças.Comprimento"], qtd: c["Peças.Qtd"] })
    const perfis = tabela("Perfis", [coluna("p", "Perfil"), coluna("m", "Massa", { unidade: "kg/m" })], { p: c["Perfis.Perfil"], m: c["Perfis.Massa"] })
    const l = linhas(["Preço do aço = R$ 9,80/kg", "Perda = 5%", "Pintura = R$ 1,35/kg", "Montagem = R$ 3,20/kg", "Margem = 25%", "Peso total = soma(Peças.Peso)", "Custo total = soma(Peças.Custo)", "Preço de venda = Custo_total*(1+Margem)", "Por kg = arred(Preço_de_venda/Peso_total; 2)"])
    const r = calcular(l, [pecas, perfis]), n = (i: number) => numeroDe(r.contas.get(`l${i}`))!
    expect([...r.contas.values()].filter((x) => x.erro)).toEqual([])
    expect(valoresDaColuna(r, "Peças", "massa")).toEqual(c["Peças.Massa"])
    c["Peças.Custo"].forEach((v, i) => expect(valoresDaColuna(r, "Peças", "custo")[i]).toBeCloseTo(v, 6))
    expect(n(5)).toBeCloseTo(d.Peso_total, 6)
    expect(n(6)).toBeCloseTo(d.Custo_total, 6)
    expect(n(7)).toBeCloseTo(d.Preço_de_venda, 6)
    expect(n(8)).toBe(d.Preço_por_kg)
    expect(escrito(r, "l7")).toBe("R$ 593.486,47")
  })
  it("financiamento: 48 linhas em que cada saldo depende do de cima", () => {
    const c = financiamento.colunas as Record<string, number[]>, d = financiamento.depois
    const t = tabela("Conta", [coluna("mes", "Mês"), coluna("ano", "Ano", { formula: "arredondar.para.cima(Mês / 12; 0)" }), coluna("juros", "Juros", { formula: "anterior(Saldo; Financiado) * Taxa" }), coluna("amort", "Amortização", { formula: "Parcela - Juros" }),
      coluna("saldo", "Saldo", { formula: "anterior(Saldo; Financiado) - Amortização" }), coluna("sobra", "Sobra", { formula: "se(Mês > 3; Ganho - Parcela; -Parcela)" }), coluna("parte", "Parte", { formula: "Juros / soma(Juros)" })], { mes: c["Financiamento.Mês"]! })
    const l = linhas(["Valor = 180000", "Entrada = 20%", "Taxa = 1,45%", "Prazo = 48", "Ganho = 6500", "Financiado = Valor*(1-Entrada)", "Parcela = -pgto(Taxa; Prazo; Financiado)", "Total de juros = soma(Conta.Juros)", "Juros do ano 1 = somase(Conta.Ano; 1; Conta.Juros)", "Sobra no fim = soma(Conta.Sobra)-Valor*Entrada"])
    const r = calcular(l, [t]), n = (i: number) => numeroDe(r.contas.get(`l${i}`))!
    const pares: [string, string][] = [["ano", "Ano"], ["juros", "Juros"], ["amort", "Amortização"], ["saldo", "Saldo"], ["sobra", "Sobra"], ["parte", "Parte"]]
    for (const [id, nome] of pares) c[`Financiamento.${nome}`]!.forEach((v, i) => expect(valoresDaColuna(r, "Conta", id)[i], `${nome} ${i + 1}`).toBeCloseTo(v, 5))
    expect(n(6)).toBeCloseTo(d.Parcela, 8)
    expect(n(7)).toBeCloseTo(d.Total_de_juros, 6)
    expect(n(8)).toBeCloseTo(d.Juros_do_ano_1, 6)
    expect(n(9)).toBeCloseTo(d.Sobra_no_fim, 6)
  })
})

describe("tabelas", () => {
  const notas = tabela("Notas", [coluna("dia", "Dia", { tipo: "data" }), coluna("tipo", "Tipo"), coluna("valor", "Valor", { unidade: "R$" })],
    { dia: ["2026-01-10", "2026-01-22", "2026-02-03", "2026-02-20"], tipo: ["obra", "casa", "obra", "Casa"], valor: [1200, 350, 800, 90.5] })
  const com = (...textos: string[]) => { const l = linhas(textos); return escrito(calcular(l, [notas]), l.at(-1)!.id) }
  it.each([
    ["soma(Notas.Valor)", "R$ 2.440,50"], ["média(Notas.Valor)", "R$ 610,13"], ["máximo(Notas.Valor)", "R$ 1.200,00"], ["somase(Notas.Tipo; \"casa\"; Notas.Valor)", "R$ 440,50"], ["cont.se(Notas.Valor; \">300\")", "3"],
    ["somases(Notas.Valor; Notas.Tipo; \"obra\"; Notas.Valor; \"<1000\")", "R$ 800,00"], ["procx(\"obra\"; Notas.Tipo; Notas.Valor)", "R$ 1.200,00"], ["procurar(Notas; \"nada\"; Valor; 0)", "R$ 0,00"], ["maior(Notas.Valor; 2)", "R$ 800,00"],
    ["máximo(Notas.Dia)", "20/02/2026"], ["soma(Valor)", "R$ 2.440,50"], ["Notas.Valor", "erro wholeColumn"], ["Notas", "erro tableAlone"], ["soma(Notas.Preço)", "erro column"], ["procurar(Notas; \"nada\"; Valor)", "falha notFound"],
  ])("%s", (conta, esperado) => expect(com(conta)).toBe(esperado))

  it("o valor digitado por cima da fórmula vale, e fica marcado", () => {
    const t = tabela("T", [coluna("a", "A"), coluna("b", "B", { formula: "A * 2" }), coluna("c", "C", { formula: "acumulado(B)" })], { a: [1, 2, 3], b: [null, 100, null] })
    const r = calcular([], [t]), b = r.tabelas.get("T")!.colunas.get("b")!
    expect(b.valores).toEqual([2, 100, 6])
    expect(b.porCima).toEqual([1])
    expect(valoresDaColuna(r, "T", "c")).toEqual([2, 102, 108])
  })
  it("a linha vazia não calcula, e o erro de uma célula não some na soma", () => {
    const t = tabela("T", [coluna("a", "A"), coluna("b", "B", { formula: "10 / A" })], { a: [2, null, 0] })
    const r = calcular(linhas(["soma(T.B)"]), [t])
    expect(valoresDaColuna(r, "T", "b").slice(0, 2)).toEqual([5, null])
    expect(escrito(r, "l0")).toBe("falha div0")
  })
  it("interpola entre duas linhas e procura por faixa", () => {
    const t = tabela("Curva", [coluna("x", "Vazão", { unidade: "m³/h" }), coluna("y", "Altura", { unidade: "m" })], { x: [0, 10, 20], y: [30, 26, 16] }), l = linhas(["interpolar(Curva; 15 m³/h; Altura)", "procv(12 m³/h; Curva; 2; verdadeiro)", "interpolar(Curva; 25 m³/h; Altura)"])
    const r = calcular(l, [t])
    expect([0, 1, 2].map((i) => escrito(r, `l${i}`))).toEqual(["21 m", "26 m", "falha outsideTable"])
  })
  it("10 mil linhas calculam rápido", () => {
    const n = 10_000, t = tabela("Grande", [coluna("a", "A"), coluna("b", "B"), coluna("c", "C", { formula: "A * B + 1" }), coluna("d", "D", { formula: "se(C > 50; C * 1.1; C)" }), coluna("e", "E", { formula: "somase(A; A; D)" })],
      { a: Array.from({ length: n }, (_, i) => i % 97), b: Array.from({ length: n }, (_, i) => (i * 7) % 31) })
    calcular([], [t])
    const antes = performance.now(), r = calcular(linhas(["soma(Grande.E)"]), [t])
    expect(performance.now() - antes).toBeLessThan(400)
    expect(numeroDe(r.contas.get("l0"))).toBeGreaterThan(0)
  })
})

// ------------------------------------------------------------------------------------------ estudos

describe("estudos", () => {
  const viga = linhas(["L = 4 m", "b = 8 cm", "h = 20 cm", "q = 2,5 kN/m", "E = 12 GPa", "I = b*h^3/12 em cm⁴", "Flecha = 5*q*L^4/(384*E*I) em mm"])
  const fonteDe = (contas: LinhaDeConta[], tabelas: TabelaDoCaderno[] = []) => ({ contas, tabelas, base: calcular(contas, tabelas) })
  const fonte = fonteDe(viga)
  /** Cada célula refeita sozinha, com o caderno inteiro calculado de novo. */
  const conferir = (e: Estudo, f: ReturnType<typeof fonteDe>) => {
    const m = matrizDe(e, f)!
    m.linhas.forEach((l, i) => m.colunas.forEach((c, j) => {
      const trocas = new Map([[e.linhas.conta, l], ...(e.colunas && c !== null ? [[e.colunas.conta, c] as const] : [])]), sozinha = calcular(f.contas, f.tabelas, { trocas }).contas.get(e.resultado)!
      if (emTexto(1, sozinha.u, "numero", "pt-BR") === emTexto(1, m.u, "numero", "pt-BR")) expect(m.valores[i]![j]).toBeCloseTo(numeroDe(sozinha)!, 8)
    }))
    return m
  }

  it("um clique varia os dois dados que mais pesam, e a matriz é a conta de verdade em cada célula", () => {
    expect(oQueMaisPesa("l6", fonte).map((p) => p.nome)).toEqual(["L", "h", "E", "b", "q"])
    const e = estudoSugerido("e", "l6", fonte)!, m = conferir(e, fonte)
    expect([e.linhas.conta, e.colunas!.conta]).toEqual(["l0", "l2"])
    expect(m.valores[m.agora![0]]![m.agora![1]]).toBeCloseTo(13.0208, 3)
  })
  it("o limite pode depender do dado que varia, e sem unidade vale na do resultado", () => {
    const e = { ...estudoSugerido("e", "l6", fonte)!, limite: { sentido: "max" as const, valor: "L / 300" } }, m = matrizDe(e, fonte)!
    expect(m.linhas.map((_, i) => m.limites[i]![0]!)).toEqual(m.linhas.map((l) => expect.closeTo((l * 1000) / 300, 8)))
    expect(m.passa[m.agora![0]]![m.agora![1]]).toBe(true)
    expect(matrizDe({ ...e, limite: { sentido: "max", valor: "10" } }, fonte)!.passa[m.agora![0]]![m.agora![1]]).toBe(false)
    expect(matrizDe({ ...e, limite: { sentido: "max", valor: "3 kg" } }, fonte)!.erroDoLimite).toBe("units.compare")
  })
  it("somas, buscas e linhas que dependem da de cima também se refazem em cada célula", () => {
    const t = tabela("P", [coluna("q", "Qtd"), coluna("c", "Custo", { formula: "Qtd * Preço" }), coluna("s", "Saldo", { formula: "anterior(Saldo; 0) + Custo" }), coluna("k", "Parte", { formula: "Custo / soma(Custo)" })], { q: [3, 5, 8] })
    const f = fonteDe(linhas(["Preço = 10", "Desconto = 5%", "Total = soma(P.Custo)-Desconto", "Fim = máximo(P.Saldo)+somase(P.Qtd; \">4\"; P.Custo)", "Junto = Total+Fim"]), [t])
    for (const alvo of ["l2", "l3", "l4"]) { const e = estudoSugerido("e", alvo, f)!, m = conferir(e, f); expect(m.menor).not.toBe(m.maior) }
  })
  it("a curva passa pelos valores da matriz", () => {
    const e = estudoSugerido("e", "l6", fonte)!, m = matrizDe(e, fonte)!, c = curvasDe(e, m.colunas, fonte)!
    m.linhas.forEach((l, i) => { const k = c.x.findIndex((x) => Math.abs(x - l) < 1e-9); m.colunas.forEach((_, j) => expect(c.curvas[j]!.valores[k]).toBeCloseTo(m.valores[i]![j]!, 8)) })
  })
  it("acha quanto um dado precisa ser", () => {
    const h = quantoPrecisaSer("l6", "l2", 10, fonte)!
    expect(numeroDe(calcular(viga, [], { trocas: new Map([["l2", h]]) }).contas.get("l6"))).toBeCloseTo(10, 5)
    expect(quantoPrecisaSer("l6", "l2", -5, fonte)).toBeNull()
  })
  it("a faixa anda em passos redondos e sempre passa pelo valor de agora", () => {
    expect(faixaEmVolta(20, 7)).toEqual({ de: 12.5, ate: 27.5, passos: 7 })
    expect(faixaEmVolta(48, 7, true)).toEqual({ de: 12, ate: 84, passos: 7 })
    for (const v of [0.013, 1.2, 7, 48, 90_000, -35]) { const f = faixaEmVolta(v, 9); expect(valoresDe({ conta: "x", un: "", ...f }, { contas: new Map(), tabelas: new Map() }).some((x) => Math.abs(x - v) < 1e-9 * Math.abs(v))).toBe(true) }
  })
  it("um estudo é rápido o bastante para acompanhar o arrasto de um valor", () => {
    const e = estudoSugerido("e", "l6", fonte)!
    matrizDe(e, fonte)
    const antes = performance.now()
    for (let k = 0; k < 20; k++) { matrizDe(e, fonte); curvasDe(e, valoresDe(e.colunas!, fonte.base).slice(0, 6), fonte) }
    expect((performance.now() - antes) / 20).toBeLessThan(40)
  })
})
