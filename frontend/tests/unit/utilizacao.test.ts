import { describe, expect, it } from "vitest"

import type { Portico, ResultadoDoCaso } from "@/modules/conjuntos/lib/portico"
import { faixaDaUtilizacao, flechaVerificada, utilizacaoDasPecas, utilizacaoDosNos } from "@/modules/conjuntos/lib/utilizacao"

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

  it("nós: o maior uso de apoio ou ligação entre os casos", () => {
    const uso = (u: number) => [{ alvo: "A1", tipo: "apoio" as const, no: "N1", forca_N: 1, momento_Nmm: 0, capacidade_forca_N: 1, capacidade_momento_Nmm: null, uso: u }]
    const r = utilizacaoDosNos([caso("C1", null, () => 0, uso(0.4)), caso("C2", null, () => 0, uso(1.3))])
    expect(r.N1).toMatchObject({ u: 1.3, caso: "C2", alvo: "A1" })
  })
})
