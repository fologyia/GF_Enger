import { describe, expect, it } from "vitest"

import { cotasDasPecas } from "@/modules/conjuntos/lib/cotas"
import { caixaDe, contar, duplicarSelecao, espelharSelecao, estruturaLigada, selecionarNaJanela, tudo } from "@/modules/conjuntos/lib/edicao"
import { esticarPeca, esticarTrecho } from "@/modules/conjuntos/lib/esticar"
import { repetirSelecao } from "@/modules/conjuntos/lib/parametrico"
import {
  adicionarApoioDistribuido, adicionarPeca, comRigidez, K_DA_BASE, ladoDaBase, porticoVazio, remover, trechoDoApoio,
  type ApoioDistribuido, type Portico,
} from "@/modules/conjuntos/lib/portico"
import { utilizacaoDasPecas } from "@/modules/conjuntos/lib/utilizacao"
import { campoDaChave, gravarNaChave } from "@/modules/conjuntos/lib/variaveis"
import type { ResultadoDoCaso } from "@/modules/conjuntos/lib/portico"

/** Uma peça de 1.000 mm (P1) apoiada de 200 a 600 mm. */
function exemplo(b: number | null = 600): Portico {
  let p = porticoVazio()
  ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 1000, y: 0 }, 1)
  ;[p] = adicionarApoioDistribuido(p, "P1", 200, b)
  return p
}
const base = (p: Portico): ApoioDistribuido => p.apoios_distribuidos[0]!
const esticado = (r: Portico | { erro: string }): Portico => {
  if ("erro" in r) throw new Error(r.erro)
  return r
}

describe("apoio distribuído", () => {
  it("nasce com a mesma rigidez nas duas direções, e a de ao longo vai junto enquanto são iguais", () => {
    const d = base(exemplo())
    expect(d).toMatchObject({ id: "D1", peca: "P1", a: 200, b: 600, k_N_mm2: K_DA_BASE, kt_N_mm2: K_DA_BASE })
    expect(comRigidez(d, 50)).toEqual({ k_N_mm2: 50, kt_N_mm2: 50 })
    expect(comRigidez({ ...d, kt_N_mm2: 0 }, 50)).toEqual({ k_N_mm2: 50 })  // desliza livre: continua
  })

  it("a base fica embaixo da peça e, na coluna, à direita (como no memorial)", () => {
    expect(ladoDaBase(1, 0)).toEqual({ x: 0, y: 1 })
    expect(ladoDaBase(-1, 0).y).toBe(1)
    expect(ladoDaBase(0, 1)).toEqual({ x: 1, y: 0 })
    expect(ladoDaBase(0, -1).x).toBe(1)
  })

  it("o fim vazio é o fim da peça", () => {
    const p = exemplo(null)
    expect(trechoDoApoio(p, base(p))).toMatchObject({ a: 200, b: 1000 })
    expect(campoDaChave(p, "D1:base_b")).toEqual({ valor: 1000, unidade: "mm" })
  })

  it("sai com a peça e sozinho", () => {
    expect(remover(exemplo(), "P1").apoios_distribuidos).toEqual([])
    const so = remover(exemplo(), "D1")
    expect(so.apoios_distribuidos).toEqual([])
    expect(so.pecas).toHaveLength(1)
  })

  it("entra na seleção, na estrutura ligada e na cópia com a peça", () => {
    const p = exemplo()
    expect(tudo(p)).toContain("D1")
    expect(selecionarNaJanela(p, caixaDe({ x: 390, y: -10 }, { x: 410, y: 10 }), false)).toEqual(["D1"])
    expect(estruturaLigada(p, "P1")).toContain("D1")
    expect(contar(p, tudo(p))).toMatchObject({ pecas: 1, apoios: 0, bases: 1 })
    const [q, novos] = duplicarSelecao(p, tudo(p), 0, 500)
    expect(q.apoios_distribuidos).toHaveLength(2)
    expect(q.apoios_distribuidos[1]).toMatchObject({ id: "D2", peca: "P2", a: 200, b: 600 })
    expect(novos).toContain("D2")
    // só a base, sem a peça: não há onde pôr a cópia
    expect(duplicarSelecao(p, ["D1"], 0, 500)[1]).toEqual([])
    expect(repetirSelecao(p, ["P1"], 2, 500, "cima").portico.apoios_distribuidos.map((d) => d.peca)).toEqual(["P1", "P2", "P3"])
    expect(base(espelharSelecao(p, tudo(p), "vertical"))).toEqual(base(p))
  })

  it("parte a cota da peça, e mudar um trecho leva as pontas junto", () => {
    const p = exemplo()
    expect(cotasDasPecas(p).map((c) => c.texto)).toEqual(["200 mm", "400 mm", "400 mm", "1.000 mm"])
    expect(base(esticado(esticarTrecho(p, "P1", 200, 600, 500)))).toMatchObject({ a: 200, b: 700 })
    expect(base(esticado(esticarTrecho(p, "P1", 0, 200, 300)))).toMatchObject({ a: 300, b: 700 })
    expect(base(esticado(esticarPeca(p, "P1", 1500)))).toMatchObject({ a: 200, b: 600 })
    expect(base(esticado(esticarPeca(exemplo(null), "P1", 1500)))).toMatchObject({ a: 200, b: null })
  })

  it("a ponta em cima da base não é balanço", () => {
    const caso = { caso: "C1", pecas: [{ peca: "P1", comprimento: 1000, pontos: [{ s: 0, flecha: 0 }, { s: 1000, flecha: -2 }] }] } as unknown as ResultadoDoCaso
    const vao = (a: number, b: number | null) => {
      const p = exemplo(b)
      p.apoios_distribuidos[0]!.a = a
      return utilizacaoDasPecas({ ...p, limite_flecha: 100 }, [caso]).P1!.flecha!.r
    }
    expect(vao(0, 600)).toBe(20)  // preso no início, solto no fim: 2L/100
    expect(vao(0, null)).toBe(10)  // apoiado nas duas pontas: L/100
  })

  it("os campos recebem variável do projeto", () => {
    let p = exemplo()
    p = gravarNaChave(p, "D1:base_k", 80)
    expect(base(p)).toMatchObject({ k_N_mm2: 80, kt_N_mm2: 80 })
    p = gravarNaChave(gravarNaChave(p, "D1:base_kt", 0), "D1:base_largura", 60)
    expect(base(p)).toMatchObject({ k_N_mm2: 80, kt_N_mm2: 0, largura_mm: 60 })
    expect(campoDaChave(p, "D1:base_k")).toEqual({ valor: 80, unidade: "N/mm²" })
  })

  it("o documento gravado antes não tem a lista, e continua abrindo", () => {
    const { apoios_distribuidos: _, ...antigo } = exemplo()
    const p = antigo as Portico
    expect(tudo(p)).toContain("P1")
    expect(remover(p, "P1").pecas).toEqual([])
    expect(esticado(esticarPeca(p, "P1", 1200)).nos[1]!.x).toBe(1200)
    expect(adicionarApoioDistribuido(p, "P1", 0, null)[0].apoios_distribuidos).toHaveLength(1)
  })
})
