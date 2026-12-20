import { describe, expect, it } from "vitest"

import {
  equacaoDaAreaDeTransferencia, inserirNoTexto, lerNumero, mesmaIdentificacao, passos, porAssunto,
} from "@/modules/formulas/formulas-de-artigos/lib/digitar"
import { areaEscrita, areasPadrao, tituloDaArea } from "@/modules/formulas/formulas-de-artigos/lib/areas"
import { limitesDoPedido, regioesDoPar } from "@/modules/formulas/formulas-de-artigos/lib/faixa"
import {
  ehFolha, fecharia, fiosDaLigacao, latexDaComparacao, letrasQueRecebem, naFolha, semFim, temConta,
} from "@/modules/formula-studio/lib/folha"
import type { Grafo, PainelDaFolha } from "@/types/montador"

const grafo = {
  nos: ["n1", "n2", "fim"].map((id) => ({ id, tipo: "formula_artigo", opcoes: {}, x: 0, y: 0 })),
  fios: [
    { de: "n1", saida: "saida", para: "n2", entrada: "M" },
    { de: "n1", saida: "saida", para: "n2", entrada: "M_f" },
    { de: "n2", saida: "condicao", para: "fim", entrada: "condicoes" },
  ],
} as unknown as Grafo

const letra = (nome: string, vem_de: string | null = null) => ({ nome, vem_de })
const painel = {
  formulas: {
    n1: { nome: "M", valor: "45 kN·m", letras: [letra("q"), letra("M")] },
    n2: { nome: "σ", valor: "", letras: [letra("M_f"), letra("W"), letra("M_2", "n9"), letra("σ")] },
  },
  comparacoes: {},
  variaveis: [["M", "momento"], ["M_f", "momento"], ["W", "volume"], ["σ", "tensao"]].map(([nome, dimensao]) => ({ nome, dimensao })),
} as unknown as PainelDaFolha

describe("a folha sobre o grafo do Montador", () => {
  it("separa a folha da montagem comum, gravada ou recém-criada", () => {
    expect(ehFolha({ modo: "artigos" })).toBe(true)
    expect(ehFolha({ estado: { modo: "artigos" } })).toBe(true)
    expect(ehFolha({ estado: { modo: null } })).toBe(false)
    expect(ehFolha(null)).toBe(false)
  })

  it("esconde o bloco que o servidor mantém no fim", () => {
    expect(semFim(grafo).nos.map((n) => n.id)).toEqual(["n1", "n2"])
    expect(semFim(grafo).fios).toHaveLength(2)
  })

  it("no simples, junta os fios de um par numa linha, e apagar a linha apaga os dois", () => {
    const base = { nos: [], arestas: [1, 2].map((i) => ({ id: `${i}`, source: "n1", target: "n2" })) }
    const { arestas } = naFolha(base, painel, true)
    expect(arestas).toHaveLength(1)
    expect(fiosDaLigacao(grafo, arestas[0]!.id)).toHaveLength(2)
    expect(naFolha(base, painel, false).arestas).toHaveLength(2)
    expect(fiosDaLigacao(grafo, "um-fio")).toEqual(["um-fio"])
  })

  it("não deixa a fórmula depender dela mesma", () => {
    expect(fecharia(grafo, "n2", "n1")).toBe(true)
    expect(fecharia(grafo, "n1", "n1")).toBe(true)
    expect(fecharia(grafo, "n1", "n2")).toBe(false)
  })

  it("propõe só a letra livre de mesma grandeza, e todas as livres quando nenhuma combina", () => {
    expect(letrasQueRecebem(painel, "n1", "n2")).toEqual(["M_f"])
    expect(letrasQueRecebem(painel, "n2", "n1")).toEqual(["q"])
  })

  it("escreve a comparação como conta", () => {
    const linhas = [{ latex: "a", escolhida: false }, { latex: "b", escolhida: true }]
    const c = (criterio: string) => latexDaComparacao({ latex: "x", criterio, linhas } as never)
    expect(c("Menor valor")).toContain("\\min")
    expect(c("Média")).toBe("x = \\frac{a + b}{2}")
    expect(c("Escolhido")).toBe("x = b")
  })

  it("libera o memorial com uma fórmula que deu valor ou uma verificação que se fecha", () => {
    expect(temConta(painel)).toBe(true)
    expect(temConta({ ...painel, formulas: { n2: { ...painel.formulas.n2!, uso: 0 } } })).toBe(true)
    expect(temConta({ ...painel, formulas: { n2: painel.formulas.n2! } })).toBe(false)
  })
})

describe("digitar e colar", () => {
  it("põe o pedaço em volta da seleção e deixa a seleção no mesmo texto", () => {
    expect(inserirNoTexto("a+b", 2, 3, "sqrt(", ")")).toEqual({ texto: "a+sqrt(b)", de: 7, ate: 8 })
  })

  it("reconhece a equação do Word e da web, e deixa o resto colar como texto", () => {
    const area = (html: string) => ({ getData: () => html })
    expect(equacaoDaAreaDeTransferencia(area("<m:oMath><m:r/></m:oMath>"))).not.toBeNull()
    expect(equacaoDaAreaDeTransferencia(area("<math><mi>x</mi></math>"))).not.toBeNull()
    expect(equacaoDaAreaDeTransferencia(area("<p>mathematics</p>"))).toBeNull()
  })

  it("lê número com vírgula, ponto e milhar", () => {
    expect(lerNumero("1.500,5")).toBe(1500.5)
    expect(lerNumero("0.3")).toBe(0.3)
    expect(lerNumero("")).toBeNull()
    expect(lerNumero("abc")).toBeNull()
  })

  it("divide a faixa com as duas pontas", () => {
    expect(passos(0, 1, 5)).toEqual([0, 0.25, 0.5, 0.75, 1])
  })

  it("acha a fórmula já salva sem ligar para acento, maiúscula e espaço, e agrupa por assunto", () => {
    const salvas = [{ assunto: "Solda", subtitulo: "Filete" }, { assunto: "Pino", subtitulo: "Flexão  do pino" }]
    expect(mesmaIdentificacao(salvas, " pino", "flexao do PINO")).toBe(salvas[1])
    expect(porAssunto(salvas, "", (f) => f.assunto).map(([a]) => a)).toEqual(["Pino", "Solda"])
    expect(porAssunto(salvas, "filete", (f) => f.subtitulo)).toHaveLength(1)
  })
})

describe("testar faixa", () => {
  const trecho = (de: number, ate: number, aberto_de = false, aberto_ate = false) => ({ de, ate, aberto_de, aberto_ate })

  it("só pede a conta com os limites que o tipo precisa", () => {
    const v = { valor: 5, unidade: "MPa" }
    expect(limitesDoPedido({ tipo: "igual", de: v })).toEqual({ minimo: v, maximo: v })
    expect(limitesDoPedido({ tipo: "max", de: v })).toBeNull()
    expect(limitesDoPedido({ tipo: "max", ate: v })).toEqual({ minimo: null, maximo: v })
    expect(limitesDoPedido({ tipo: "entre", de: v })).toBeNull()
  })

  it("separa os ramos e para no quadro o que não tem fim", () => {
    const { regioes, y } = regioesDoPar([
      { x: 0, trechos: [trecho(1, 2), trecho(8, 9)] },
      { x: 1, trechos: [trecho(1, 2), trecho(8, 9)] },
      { x: 2, trechos: [trecho(3, 1e15, false, true)] },
    ])
    expect(regioes).toHaveLength(3)
    expect(regioes[0]).toEqual([[0, 1], [1, 1], [1, 2], [0, 2]])
    expect(regioes[2]![1]).toEqual([2, y[1]])
    expect(y[1]).toBeLessThan(20)
  })
})

describe("áreas que recebem a fórmula", () => {
  const lista = [
    { id: "fluidos", titulo_pt_br: "Fluidos", titulo_en: "Fluids", modulo: "fluidos", quantas: 0 },
    { id: "Contabilidade", titulo_pt_br: "Contabilidade", titulo_en: "Contabilidade", modulo: null, quantas: 2 },
  ]
  it("acha a área que já existe pelo nome, em qualquer idioma ou caixa", () => {
    expect(areaEscrita("  fluids ", lista)).toBe("fluidos")
    expect(areaEscrita("CONTABILIDADE", lista)).toBe("Contabilidade")
    expect(areaEscrita(" Custos  de obra ", lista)).toBe("Custos de obra")
  })
  it("dá o nome no idioma e as áreas de cada parte", () => {
    expect(tituloDaArea("fluidos", lista, true)).toBe("Fluids")
    expect(tituloDaArea("Obra", lista)).toBe("Obra")
    expect(areasPadrao("geral")).toEqual(["geral"])
    expect(areasPadrao("solidos")).toEqual(["montador", "maquinas"])
  })
})
