import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { escolherIdioma } from "@/idioma"
import type { Portico, ResultadoDoCaso } from "@/modules/conjuntos/lib/portico"
import {
  dicaDoUso, faixaDaPeca, faixaDaUtilizacao, flechaVerificada, nomeDaFaixa, textoDaVerificacao, textoDoUsoDaPeca, utilizacaoDasPecas, utilizacaoDosNos,
} from "@/modules/conjuntos/lib/utilizacao"

const secao = { nome: "R", area_mm2: 20000, inercia_mm4: 6.67e7 } as unknown as NonNullable<Portico["pecas"][number]["secao"]>

function viga(balanco = false): Portico {
  return {
    formato: 2, nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 4000, y: 0 }],
    pecas: [{ id: "P1", nome: "P1", no_i: "N1", no_j: "N2", secao }],
    apoios: balanco ? [{ id: "A1", no: "N1", tipo: "engaste" }] : [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
    cargas: [], limite_flecha: 250,
  } as unknown as Portico
}

const pontos = (f: (s: number) => number) => Array.from({ length: 11 }, (_, i) => ({ s: i * 400, flecha: f(i * 400) }))

function caso(nome: string, sigma: number | null, flecha: (s: number) => number, usos: ResultadoDoCaso["usos"] = []): ResultadoDoCaso {
  return {
    caso: nome, reacoes: [], deslocamentos: {}, usos,
    pecas: [{ peca: "P1", comprimento: 4000, pontos: pontos(flecha), forcas_nas_ligacoes: [], residuo_forca: 0, residuo_momento: 0,
      N_max: 0, V_max: 0, M_max: 0, flecha_max: 0, sigma_max_MPa: sigma, secao_padrao: false }],
  } as unknown as ResultadoDoCaso
}

const props = [{ peca: "P1", secao: null, material: { nome: "aço", E_GPa: 200, G_GPa: 80, Sy_MPa: 250, densidade_kg_m3: 7850, fonte: "" } }]

beforeEach(() => escolherIdioma("pt-BR"))
afterEach(() => escolherIdioma("pt-BR"))

describe("utilização", () => {
  it("faixas: até 0,8 ok, até 1 atenção, acima falha", () => {
    expect(faixaDaUtilizacao(0.8)).toBe("ok")
    expect(faixaDaUtilizacao(0.95)).toBe("atencao")
    expect(faixaDaUtilizacao(1)).toBe("atencao")
    expect(faixaDaUtilizacao(1.01)).toBe("falha")
    expect(faixaDaUtilizacao(undefined)).toBe("sem")
  })

  it("a flecha é relativa à corda: o deslocamento de corpo rígido não conta", () => {
    // as duas pontas descem 5 mm e o meio mais 8: só os 8 contam
    const { delta, vao } = flechaVerificada(pontos((s) => -5 - 8 * Math.sin((Math.PI * s) / 4000)), 4000, { i: false, j: false })
    expect(delta).toBeCloseTo(8, 6)
    expect(vao).toBe(4000)
  })

  it("no balanço vale a ponta solta contra a presa, com vão 2L", () => {
    const { delta, vao } = flechaVerificada(pontos((s) => -12 * (s / 4000) ** 2), 4000, { i: false, j: true })
    expect(delta).toBeCloseTo(12, 6)
    expect(vao).toBe(8000)
  })

  it("governa o maior entre tensão e flecha, e na lista fica o pior caso", () => {
    const p = viga()
    // L/250 = 16 mm; flecha 8 mm → 0,5; σ 200/250 → 0,8
    const c1 = caso("C1", 200, (s) => -8 * Math.sin((Math.PI * s) / 4000))
    const c2 = caso("C2", 100, (s) => -20 * Math.sin((Math.PI * s) / 4000))
    const u1 = utilizacaoDasPecas(p, [c1], props).P1!
    expect(u1.governa).toBe("tensao")
    expect(u1.u).toBeCloseTo(0.8, 6)
    expect(u1.flecha!.u).toBeCloseTo(0.5, 6)
    const u = utilizacaoDasPecas(p, [c1, c2], props).P1!
    expect(u.caso).toBe("C2")
    expect(u.governa).toBe("flecha")
    expect(u.u).toBeCloseTo(1.25, 6)
  })

  it("o balanço é reconhecido pela ponta sem apoio nem outra peça", () => {
    const u = utilizacaoDasPecas(viga(true), [caso("C1", null, (s) => -16 * (s / 4000) ** 2)], props).P1!
    // 16 mm contra 2·4000/250 = 32 mm
    expect(u.u).toBeCloseTo(0.5, 6)
  })

  it("sem seção a peça fica sem verificação; sem Sy só a flecha", () => {
    const semSecao = caso("C1", 200, () => 0)
    semSecao.pecas[0]!.secao_padrao = true
    expect(utilizacaoDasPecas(viga(), [semSecao], props)).toEqual({})
    const u = utilizacaoDasPecas(viga(), [caso("C1", 200, (s) => -8 * Math.sin((Math.PI * s) / 4000))], []).P1!
    expect(u.tensao).toBeNull()
    expect(u.governa).toBe("flecha")
  })

  it("as verificações do servidor entram no U: flambagem e normal com momento podem governar", () => {
    const c1 = caso("C1", 100, (s) => -4 * Math.sin((Math.PI * s) / 4000))  // tensão 0,4; flecha 0,25
    c1.pecas[0]!.verificacoes = [
      { tipo: "cisalhamento", u: 0.31, s: 0, solicitante: 44.7, resistente: 144.3 },
      { tipo: "flambagem", u: 0.62, s: 2000, solicitante: 120_000, resistente: 193_548, plano: "no_plano", comprimento_efetivo_mm: 7904, fator_do_conjunto: 2.63 },
      { tipo: "normal_e_momento", u: 1.12, s: 0, solicitante: 3.6e6, resistente: 2.1e7, parcela_normal: 0.62, parcela_momento: 0.5, amplificacao: 1.23 },
    ]
    const u = utilizacaoDasPecas(viga(), [c1], props).P1!
    expect(u.governa).toBe("normal_e_momento")
    expect(u.u).toBeCloseTo(1.12, 9)
    expect(u.outras).toHaveLength(3)
    expect(faixaDaUtilizacao(u.u)).toBe("falha")
    const dica = dicaDoUso(u).split("\n")
    expect(dica[0]).toBe("U = 1,12, governa normal com momento (caso C1)")
    expect(dica).toContain("Cisalhamento: τ 44,7 / Sy/√3 144,3 MPa = 0,31")
    expect(dica).toContain("Flambagem (no plano, KL = 7,90 m): N 120 / N_R 193,5 kN = 0,62; o conjunto flamba com 2,63 × as normais")
    expect(dica).toContain("Normal com momento: N/N_R 0,62 + M/M_R 0,50 = 1,12 (M de 2ª ordem, ×1,23)")
  })

  it("a flambagem fora do plano traz o comprimento sem travamento", () => {
    expect(textoDaVerificacao({ tipo: "flambagem", u: 0.22, s: 0, solicitante: 50_000, resistente: 228_463, plano: "fora_do_plano", comprimento_efetivo_mm: 3000, fator_do_conjunto: 18.3 }))
      .toBe("Flambagem (fora do plano, KL = 3,00 m): N 50 / N_R 228,5 kN = 0,22")
    // sem amplificação que se veja, o "2ª ordem" não aparece
    expect(textoDaVerificacao({ tipo: "normal_e_momento", u: 0.5, s: 0, parcela_normal: 0.1, parcela_momento: 0.4, amplificacao: 1.001 }))
      .toBe("Normal com momento: N/N_R 0,10 + M/M_R 0,40 = 0,50")
  })

  it("a flambagem lateral pode governar e diz o trecho e o C_b", () => {
    const c1 = caso("C1", 100, (s) => -4 * Math.sin((Math.PI * s) / 4000))
    c1.pecas[0]!.verificacoes = [
      { tipo: "flambagem_lateral", u: 1.2, s: 2000, solicitante: 80e6, resistente: 66.4e6, comprimento_efetivo_mm: 8000, cb: 1.136, regime: "elastico" },
    ]
    const u = utilizacaoDasPecas(viga(), [c1], props).P1!
    expect(u.governa).toBe("flambagem_lateral")
    expect(dicaDoUso(u)).toContain("Flambagem lateral (L_b = 8,00 m, C_b = 1,14): M 80 / M_R 66,4 kN·m = 1,20")
  })

  it("o que ficou sem conferir vale por todos os casos: o U vira um piso e a peça não fica verde", () => {
    const c1 = caso("C1", 200, (s) => -8 * Math.sin((Math.PI * s) / 4000)), c2 = caso("C2", 50, () => 0)
    c2.pecas[0]!.nao_conferidas = [{ tipo: "flambagem_fora_do_plano", faltam: ["inercia_fora"] }]
    const so = utilizacaoDasPecas(viga(), [c1], props).P1!
    expect(faixaDaPeca(so)).toBe("ok")
    expect(textoDoUsoDaPeca(so)).toBe("0,80")
    const u = utilizacaoDasPecas(viga(), [c1, c2], props).P1!  // governa C1; o que falta é do C2
    expect(u.caso).toBe("C1")
    expect(faixaDaPeca(u)).toBe("parcial")
    expect(textoDoUsoDaPeca(u)).toBe("≥ 0,80")
    expect(dicaDoUso(u).split("\n").slice(0, 2)).toEqual([
      "U ≥ 0,80, governa tensão (caso C1)", "Sem conferir: flambagem fora do plano (falta a inércia do outro eixo)",
    ])
    // quem já não passa continua em vermelho, com o U dele
    const falha = { ...u, u: 1.3 }
    expect(faixaDaPeca(falha)).toBe("falha")
    expect(textoDoUsoDaPeca(falha)).toBe("1,30")
    escolherIdioma("en")
    expect(dicaDoUso(u)).toContain("Not checked: out-of-plane buckling (missing: the inertia about the other axis)")
    expect(nomeDaFaixa("parcial")).toBe("check missing")
  })

  it("nós: o maior uso de apoio ou ligação entre os casos", () => {
    const uso = (u: number) => [{ alvo: "A1", tipo: "apoio" as const, no: "N1", forca_N: 1, momento_Nmm: 0, capacidade_forca_N: 1, capacidade_momento_Nmm: null, uso: u }]
    const r = utilizacaoDosNos([caso("C1", null, () => 0, uso(0.4)), caso("C2", null, () => 0, uso(1.3))])
    expect(r.N1).toMatchObject({ u: 1.3, caso: "C2", alvo: "A1" })
  })
})
