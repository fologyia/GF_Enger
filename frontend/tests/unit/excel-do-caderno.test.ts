/**
 * O caderno e o Excel, nos dois sentidos. As 439 fórmulas deste caderno de prova foram recalculadas pelo Excel de
 * verdade e deram os mesmos números; para repetir depois de mexer no escritor de fórmulas:
 * `python scripts/conferir_no_excel.py` (precisa do Excel instalado).
 */
import { writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { calcular, numeroDe, type ColunaDeTabela, type TabelaDoCaderno } from "@/lib/calculo/caderno"
import { estudoSugerido } from "@/lib/calculo/estudo"
import { importar, type CelulaLida, type PlanilhaLida } from "@/lib/calculo/excel/importar"
import { planilhaDoCaderno, type Planilha } from "@/lib/calculo/excel/planilha"
import { guardarLinha } from "@/lib/calculo/linha"

import financiamento from "./dados/financiamento-do-excel.json"
import financiamentoLido from "./dados/financiamento-lido.json"
import orcamento from "./dados/orcamento-do-excel.json"
import orcamentoLido from "./dados/orcamento-lido.json"

const coluna = (id: string, nome: string, extra: Partial<ColunaDeTabela> = {}): ColunaDeTabela => ({ id, nome, ...extra })
function tabela(nome: string, colunas: ColunaDeTabela[], valores: Record<string, readonly (string | number | null)[]>): TabelaDoCaderno {
  const n = Math.max(...Object.values(valores).map((v) => v.length))
  return { id: nome, tipo: "tabela", nome, colunas, linhas: Array.from({ length: n }, (_, i) => ({ id: `${nome}${i}`, v: Object.fromEntries(Object.entries(valores).map(([c, v]) => [c, v[i] ?? null])) })) }
}
const o = orcamento.colunas, fi = financiamento.colunas as Record<string, number[]>
const TABELAS = [
  tabela("Peças do galpão", [coluna("item", "Item"), coluna("perfil", "Perfil"), coluna("comp", "Comprimento", { unidade: "m" }), coluna("qtd", "Qtd"), coluna("massa", "Massa", { unidade: "kg/m", formula: "procurar(Perfis; Perfil; Massa)" }), coluna("peso", "Peso", { unidade: "t", formula: "Comprimento * Qtd * Massa" }), coluna("custo", "Custo", { formula: "Peso * (Preço_do_aço * (1 + Perda) + Pintura)" }), coluna("ac", "Até aqui", { formula: "acumulado(Custo)" }), coluna("parte", "Parte", { unidade: "%", formula: "Custo / soma(Custo)" }), coluna("ok", "Grande", { formula: "se(Peso > 3 t; \"sim\"; \"não\")" }), coluna("n", "N", { formula: "linha()" })], { item: o["Peças.Item"], perfil: o["Peças.Perfil"], comp: o["Peças.Comprimento"], qtd: o["Peças.Qtd"], massa: [null, null, 50] }),
  tabela("Perfis", [coluna("p", "Perfil"), coluna("m", "Massa", { unidade: "kg/m" })], { p: o["Perfis.Perfil"], m: o["Perfis.Massa"] }),
  tabela("Conta", [coluna("mes", "Mês"), coluna("ano", "Ano", { formula: "arredondar.para.cima(Mês / 12; 0)" }), coluna("juros", "Juros", { formula: "anterior(Saldo; Financiado) * Taxa" }), coluna("amort", "Amortização", { formula: "Parcela - Juros" }), coluna("saldo", "Saldo", { formula: "anterior(Saldo; Financiado) - Amortização" })], { mes: fi["Financiamento.Mês"]! }),
  tabela("Bomba", [coluna("x", "Vazão", { unidade: "m³/h" }), coluna("y", "Altura", { unidade: "m" })], { x: [0, 10, 20, 35], y: [30, 26, 16, 3] }),
  tabela("Notas", [coluna("dia", "Dia", { tipo: "data" }), coluna("tipo", "Tipo"), coluna("valor", "Valor", { unidade: "R$" }), coluna("venc", "Vence", { formula: "Dia + 30" }), coluna("mes", "Mês", { formula: "mês(Dia)" })], { dia: ["2026-01-10", "2026-01-22", "2026-02-03", "2026-02-20"], tipo: ["obra", "casa", "obra", "Casa"], valor: [1200, 350, 800, 90.5] }),
]
const CONTAS = ["# Dados", "L = 4 m", "b = 8 cm", "h = 20 cm", "q = 2,5 kN/m", "E = 12 GPa", "Preço do aço = R$ 9,80/kg", "Perda = 5%", "Pintura = R$ 1,35/kg", "Valor da máquina = R$ 180000", "Entrada = 20%", "Taxa = 1,45%", "Prazo = 48", "Financiado = Valor_da_máquina*(1-Entrada)", "Parcela = -pgto(Taxa; Prazo; Financiado)", "// contas",
  "I = b*h^3/12 em cm⁴", "Flecha = 5*q*L^4/(384*E*I) em mm", "M = q*L^2/8 em kN·m", "sigma = M*(h/2)/I em MPa", "resp*2", "2^3^2", "-2^2", "(-3)^2", "2*-3", "10-(3-2)", "2/(3/4)", "2/3/4", "1-12%-9%-20%", "R$ 350-15%", "(R$ 100-10%)-5%", "100+10%+50-5%", "Perda*2", "Perda+3%", "200*Perda", "3 m+50 cm", "50 cm+3 m", "2 t*Preço_do_aço", "15 kW/1750 rpm em N·m", "25 °C em °F", "(20 °C) em K", "100 km/h em m/s", "850 km/(11 km/L)*R$ 6,19/L", "1,1 kW*8 h*30 em kWh", "raiz(L*b) em cm", "raiz(3^2+4^2)", "abs(-3 m)", "arred(L/3; 2)", "arredondar.para.cima(L/3; 1)", "arredondar.para.baixo(L/3; 1)", "truncar(-2,7)", "int(-2,7)", "teto(2,3 m; 50 cm)", "arredmultb(17; 5)", "marred(17; 5)", "mod(17; 5)", "mod(-3; 2)", "sinal(-4)", "potência(2; 10)", "sen(30°)", "cos(pi/3)", "tan(45°)", "asen(0,5)", "graus(asen(0,5))", "radianos(180)", "atan2(3 m; 400 cm)", "exp(1)", "ln(10)", "log(8; 2)", "log10(1000)", "pi*b^2/4 em cm²",
  "22/12/2026+45 dias", "22/12/2026+6 semanas", "01/03/2028-01/02/2028", "ano(22/12/2026)", "mês(22/12/2026)", "dia(22/12/2026)", "dia.da.semana(22/12/2026)", "dia.da.semana(22/12/2026; 2)", "fimmês(31/01/2026; 1)", "datam(31/01/2026; 1)", "data(2026; 2; 10)", "dias(\"15/3/2021\"; \"1/2/2021\")", "datadif(01/06/2001; 15/08/2002; \"m\")", "diatrabalho(01/10/2008; 151)", "diatrabalhototal(01/10/2012; 01/03/2013)",
  "soma(Peças_do_galpão.Peso)", "soma(Peças_do_galpão.Peso) em kg", "soma(Peças_do_galpão.Custo)", "média(Notas.Valor)", "máximo(Notas.Valor; R$ 5000)", "mínimo(Notas.Valor)", "med(Notas.Valor)", "desvpad(Notas.Valor)", "maior(Notas.Valor; 2)", "menor(Notas.Valor; 2)", "cont.núm(Notas.Valor)", "cont.valores(Notas.Tipo)", "soma(Notas.Valor*2)", "somarproduto(Bomba.Vazão; Bomba.Altura)", "mult(2; 3; 4)", "máximo(Notas.Dia)",
  "somase(Notas.Tipo; \"casa\"; Notas.Valor)", "somase(Notas.Valor; \">300\")", "cont.se(Notas.Valor; \">300\")", "médiase(Notas.Tipo; \"obra\"; Notas.Valor)", "somases(Notas.Valor; Notas.Tipo; \"obra\"; Notas.Valor; \"<1000\")", "cont.ses(Notas.Tipo; \"obra\"; Notas.Mês; 2)", "máximoses(Notas.Valor; Notas.Tipo; \"obra\")", "somase(Conta.Ano; 1; Conta.Juros)",
  "procurar(Perfis; \"W200x26,6\"; Massa)", "procurar(Perfis; \"nada\"; Massa; 0)", "procv(\"W200x26,6\"; Perfis; 2)", "procv(12 m³/h; Bomba; 2; verdadeiro)", "procx(\"obra\"; Notas.Tipo; Notas.Valor)", "interpolar(Bomba; 15 m³/h; Altura)", "interpolar(Bomba; 35 m³/h; Altura)", "interpolar(Bomba; 250 L/min; Altura)", "índice(Bomba.Altura; 3)", "corresp(\"casa\"; Notas.Tipo)", "corresp(12; Bomba.Vazão; 1)",
  "vp(1%; 12; -500)", "vf(1%; 12; -500; 1000; 1)", "nper(1%; -500; 5000)", "taxa(48; -Parcela; Financiado)", "ipgto(1%; 3; 12; 1000)", "ppgto(1%; 3; 12; 1000)", "vpl(10%; Conta.Juros)", "se(L > 300 cm; 1 m; 50 cm)", "se(L > 5 m; 1 m; 50 cm)", "ses(L > 5 m; 1; L > 3 m; 2; 1=1; 3)", "seerro(1/0; 7)", "e(L > 1 m; b < 1 m)", "ou(1 > 2; 2 > 3)", "não(1 > 2)", "3 > 2", "\"b\" = \"B\"", "énúm(L)", "écél.vazia(\"\")",
  "\"Lote \" & 7", "concatenar(\"a\"; \"b\"; 3)", "esquerda(\"abacate\"; 3)", "direita(\"abacate\"; 2)", "ext.texto(\"abacate\"; 2; 3)", "núm.caract(\"abacate\")", "maiúscula(\"ção\")", "arrumar(\"  a   b \")", "localizar(\"ca\"; \"abacate\")", "substituir(\"a-b-c\"; \"-\"; \"/\")", "texto(1234,5; \"0,00\")", "Junto = Parcela*Prazo-Financiado", "Junto/Financiado em %", "0,25 em %", "x = 3", "X = 4", "x*X", "R1 = 7", "R1+1", "F_t = 2 kN", "F_t/2 em N"]
const ROTULOS = { contas: "Contas", nome: "Nome", valor: "Valor", unidade: "Unidade", conta: "Conta", estudo: "Estudo", total: "Total" }
function exportar(textos: readonly string[], tabelas: TabelaDoCaderno[] = [], estudar?: string): Planilha {
  const contas = textos.map((t, i) => ({ id: `c${i}`, texto: guardarLinha(t, "pt-BR", ["Peças do galpão"]) })), base = calcular(contas, tabelas), alvo = estudar && [...base.contas.values()].find((c) => c.nome === estudar), e = alvo && estudoSugerido("e", alvo.id, { contas, tabelas, base })
  expect([...base.contas.values()].filter((c) => c.erro).map((c) => c.id)).toEqual([])
  return planilhaDoCaderno("Prova", { contas, blocos: [...tabelas, ...(e ? [{ ...e, limite: { sentido: "max" as const, valor: "L / 300" } }] : [])] }, base, "pt-BR", ROTULOS)
}
/** A fórmula da última conta. */
const da = (...textos: string[]) => exportar(textos).folhas[0]!.celulas.filter((c) => c.c === 1).at(-1)!.f

describe("baixar em Excel", () => {
  it("todas as funções do caderno têm fórmula no Excel", () => {
    const p = exportar(CONTAS, TABELAS, "Flecha")
    expect(p.semFormula).toEqual([])
    expect(p.folhas.map((f) => f.nome)).toEqual(["Contas", "Peças do galpão", "Perfis", "Conta", "Bomba", "Notas", "Estudo Flecha"])
    expect(p.folhas.flatMap((f) => f.celulas).filter((c) => c.f)).toHaveLength(439)
    if (process.env.PLANILHA_DE_PROVA) writeFileSync(process.env.PLANILHA_DE_PROVA, JSON.stringify(p))
  })
  it("a unidade que o caderno converte vira fator na fórmula", () => {
    expect(da("Massa = 2 t", "Massa*R$ 9,80/kg")).toBe("Massa*9.8*1000")
    expect(da("3 m+50 cm")).toBe("3+50/100")
    expect(da("25 °C em °F")).toBe("25*1.8+32")
  })
  it("porcentagem é fração, e as seguidas são do mesmo valor", () => {
    expect(da("Custo = R$ 48", "Custo/(1-12%-9%-20%)")).toBe("Custo/(1*(1-12%-9%-20%))")
    expect(exportar(["Perda = 5%"]).folhas[0]!.celulas.find((c) => c.c === 1 && c.l > 3)).toMatchObject({ v: 0.05, n: "0%" })
  })
  it("o que o Excel lê diferente ganha parênteses", () => {
    expect(da("x = 2", "-x^2")).toBe("-(_x^2)")
    expect(da("2^3^2")).toBe("2^(3^2)")
  })
  it("letra sozinha e nome com cara de endereço ganham um traço: L e L1C1 estragam o arquivo", () => {
    expect(exportar(["L = 4", "C = 2", "R1 = 3", "h1 = 1", "LC = 5", "Vão = 6", "l = 7"]).nomes.map((n) => n.nome)).toEqual(["_L", "_C", "_R1", "_h1", "_LC", "Vão"])
  })
  it("dado em azul, conta com fórmula, e o que não tem fórmula igual vai como valor, com aviso", () => {
    const t = tabela("Solta", [coluna("a", "A"), coluna("b", "B")], { a: [3, 1, 2], b: [30, 10, 20] }), p = exportar(["procv(2,5; Solta; 2; verdadeiro)"], [t])
    expect(p.semFormula).toEqual(["procv(2,5; Solta; 2; verdadeiro)"])
    expect(p.folhas[0]!.celulas.find((c) => c.c === 1 && c.l > 3)).toMatchObject({ v: 20, e: "conta" })
  })
})

let n = 0
const abrir = (p: unknown) => importar(p as PlanilhaLida, () => `i${n++}`)
const formulas = (r: ReturnType<typeof importar>, t: string) => Object.fromEntries(r.tabelas.find((x) => x.nome === t)!.colunas.flatMap((c) => (c.formula ? [[c.nome, c.formula]] : [])))

describe("abrir uma planilha do Excel", () => {
  it("o financiamento vira contas com nome, e as 293 fórmulas batem", () => {
    const r = abrir(financiamentoLido)
    expect([r.iguais, r.conferidas, r.problemas, r.comoValor]).toEqual([293, 293, [], []])
    expect(r.contas.map((c) => c.texto)).toContain("Parcela = -pgto(Taxa_ao_mês; Prazo; Valor_financiado)")
    expect(formulas(r, "Financiamento")).toMatchObject({ Juros: "anterior(Saldo; Valor_financiado) * Taxa_ao_mês", Saldo: "anterior(Saldo; Valor_financiado) - Amortização" })
  })
  it("no orçamento, acha os três erros que a planilha tinha", () => {
    const r = abrir(orcamentoLido)
    expect(r.problemas.map((p) => [p.tipo, p.onde, p.linhas])).toEqual([["digitado", "Orçamento.Peso", [7]], ["soma", "Peso total", [12]], ["soma", "Custo total", [12]], ["constante", "Orçamento.Custo", []]])
    expect(r.problemas.at(-1)!.dados).toEqual({ valor: 1.05, nome: "Perda de corte" })
    // Só ficam diferentes os que dependem da soma incompleta.
    expect(r.diferentes.map((d) => d.onde)).toEqual(["Peso total, F24", "Custo total, G25", "Preço de venda, G26"])
    expect(formulas(r, "Orçamento")).toMatchObject({ Massa: "procx(Perfil; Perfis.Perfil; Perfis.Massa)", Peso: "Comprimento * Qtd * Massa" })
  })
  /** Uma aba escrita à mão: "A1": valor ou "=fórmula" com o valor do Excel. */
  const aba = (nome: string, celulas: Record<string, string | number | [formula: string, valor: number]>) => ({ nome, celulas: Object.entries(celulas).map(([onde, x]): CelulaLida => { const [, c, l] = /^([A-Z])(\d+)$/.exec(onde)!; return { l: Number(l), c: c!.charCodeAt(0) - 65, v: Array.isArray(x) ? x[1] : x, ...(Array.isArray(x) ? { f: x[0] } : {}) } }) })
  it("acumulado, linha de cima, total embaixo e outra aba", () => {
    const r = abrir({ nome: "x", nomes: [{ nome: "taxa", onde: "Dados!$B$1" }], abas: [aba("Dados", { A1: "Taxa", B1: 2 }), aba("Caixa", { A1: "Dia", B1: "Entrada", C1: "Saldo", D1: "Dobro", A2: "seg", B2: 10, C2: ["SUM(B$2:B2)", 10], D2: ["B2*taxa", 20], A3: "ter", B3: 5, C3: ["SUM(B$2:B3)", 15], D3: ["B3*Dados!$B$1", 10], A4: "qua", B4: 7, C4: ["SUM(B$2:B4)", 22], D4: ["B4*taxa", 14], A5: "Total", B5: ["SUM(B2:B4)", 22], D5: ["SUM(D2:D4)", 44] })] })
    expect(r.tabelas[0]!.linhas).toHaveLength(3)
    expect(formulas(r, "Caixa")).toEqual({ Saldo: "acumulado(Entrada)", Dobro: "Entrada * Taxa" })
    expect(r.contas.map((c) => c.texto)).toEqual(["# Dados", "Taxa = 2", "# Caixa", "Total Entrada = soma(Caixa.Entrada)", "Total Dobro = soma(Caixa.Dobro)"])
    expect([r.iguais, r.conferidas]).toEqual([8, 8])
  })
  it("a planilha que já converte à mão perde a unidade do título, e continua certa", () => {
    const r = abrir({ nome: "x", nomes: [], abas: [aba("Barras", { A1: "Comprimento (m)", B1: "Massa (kg/m)", C1: "Peso (t)", A2: 6, B2: 100, C2: ["A2*B2/1000", 0.6], A3: 4, B3: 50, C3: ["A3*B3/1000", 0.2] })] })
    expect([r.iguais, r.conferidas]).toEqual([2, 2])
    expect(r.tabelas[0]!.colunas.map((c) => c.nome)).toEqual(["Comprimento (m)", "Massa (kg/m)", "Peso (t)"])
  })
  it("rótulo e valor lado a lado são contas, e não uma tabela; o que não se traduz fica como valor", () => {
    const r = abrir({ nome: "x", nomes: [], abas: [aba("Folha", { A1: "Item", B1: "Valor", A2: "Base", B2: 100, A3: "Imposto", B3: ["B2*0.1", 10], A4: "Lucro", B4: ["(B2+B3)*2", 220], A5: "Frete", B5: ["B2/4+1", 26], A6: "Estranho", B6: ["CUBEVALUE(1)", 9] })] })
    expect(r.tabelas).toEqual([])
    const feito = calcular(r.contas, [])
    expect([...feito.contas.values()].map((c) => [c.nome, numeroDe(c)])).toEqual([["Base", 100], ["Imposto", 10], ["Lucro", 220], ["Frete", 26], ["Estranho", 9]])
    expect(r.comoValor).toEqual([{ onde: "Estranho, B6", formula: "=CUBEVALUE(1)" }])
  })
  it("a planilha pequena que saiu do caderno volta como contas, com o nome de cada uma", () => {
    const p = exportar(["L = 4 m", "q = 2 kN/m", "M = q*L^2/8 em kN·m"]), lida = { nome: "x", nomes: p.nomes, abas: p.folhas.map((f) => ({ nome: f.nome, celulas: f.celulas.map((c): CelulaLida => ({ l: c.l, c: c.c, v: c.v ?? null, ...(c.f ? { f: c.f } : {}) })) })) }, r = abrir(lida)
    expect(r.tabelas).toEqual([])
    expect(r.contas.map((c) => c.texto)).toEqual(["# Prova", "L = 4 m", "q = 2 kN/m", "M = q * L ^ 2 / 8"])
    expect([r.iguais, r.conferidas]).toEqual([1, 1])
  })
})
