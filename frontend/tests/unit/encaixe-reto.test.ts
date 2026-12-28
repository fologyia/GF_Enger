import { describe, expect, it } from "vitest"

import { encaixarPonto, type OpcoesDeEncaixe } from "@/modules/conjuntos/lib/encaixe"
import { adicionarApoioDistribuido, adicionarCarga, adicionarPeca, arrastarTrecho, nosEmT, porticoVazio, semONo, type Portico } from "@/modules/conjuntos/lib/portico"

/** Como na tela do usuário: a barra de cima na horizontal e a de baixo saindo dela a 25,35°. */
function exemplo(): Portico {
  let p = porticoVazio()
  ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 365, y: 0 }, 1)
  ;[p] = adicionarPeca(p, { x: 180, y: 0 }, { x: 180 + 210 * Math.cos(0.44244), y: -210 * Math.sin(0.44244) }, 1)
  return p
}
const base: OpcoesDeEncaixe = { tol: 3, grade: true, passoNaPeca: 10, passoDaGrade: 50 }
const inicio = { x: 300, y: 0 }
const naBarra = (x: number) => -(x - 180) * Math.tan(0.44244)

describe("peça reta até uma barra inclinada", () => {
  it("com o ortogonal, encaixa onde a vertical cruza a barra, e fica ligada nela", () => {
    const p = exemplo()
    for (const [x, y] of [[300.4, naBarra(300) + 1], [306, naBarra(306)], [294, naBarra(294)]] as const) {
      const e = encaixarPonto(p, x, y, { ...base, ortogonalDe: inicio })
      expect(e.tipo).toBe("peca")
      expect(e.peca?.id).toBe("P2")
      expect(e.x).toBe(300)
      expect(e.y).toBeCloseTo(naBarra(300), 9)
    }
    const e = encaixarPonto(p, 301, naBarra(300), { ...base, ortogonalDe: inicio })
    const [q, id] = adicionarPeca(p, inicio, e, 1)
    const nova = q.pecas!.find((x) => x.id === id)!
    expect(nosEmT(q)).toEqual(new Set([nova.no_i, nova.no_j, "N3"]))
  })

  it("um nó torto ao lado não puxa a peça; um nó na mesma vertical, sim", () => {
    const [p] = adicionarPeca(exemplo(), { x: 298, y: naBarra(298) }, { x: 298, y: -300 }, 0.5)
    expect(encaixarPonto(p, 299.5, naBarra(300), { ...base, ortogonalDe: inicio })).toMatchObject({ tipo: "peca", x: 300 })
    const [r] = adicionarPeca(exemplo(), { x: 300, y: naBarra(300) }, { x: 300, y: -300 }, 0.5)
    expect(encaixarPonto(r, 299.5, naBarra(300), { ...base, ortogonalDe: inicio }).tipo).toBe("no")
  })

  it("sem o ortogonal, perto da vertical do início ela vale mais que o passo de 10 mm", () => {
    const e = encaixarPonto(exemplo(), 301.5, naBarra(301.5), { ...base, referencias: [{ ...inicio, nome: "o início" }] })
    expect(e).toMatchObject({ tipo: "peca", x: 300, guias: [{ eixo: "x", valor: 300 }] })
    const longe = encaixarPonto(exemplo(), 320, naBarra(320), { ...base, referencias: [{ ...inicio, nome: "o início" }] })
    expect(longe.s! % 10).toBe(0)
  })

  it("com o ângulo polar, também cruza a barra", () => {
    const e = encaixarPonto(exemplo(), 332, naBarra(332), { ...base, polarDe: inicio })
    const ang = (Math.atan2(e.y, e.x - 300) * 180) / Math.PI
    expect(e.tipo).toBe("peca")
    expect(ang / 15).toBeCloseTo(Math.round(ang / 15), 9)
  })

  it("longe de qualquer peça, o ortogonal continua na grade", () => {
    expect(encaixarPonto(exemplo(), 302, -212, { ...base, ortogonalDe: inicio })).toMatchObject({ tipo: "grade", x: 300, y: -200 })
  })

  it("o nó arrastado não encaixa nele mesmo nem nas peças dele", () => {
    const [p, id] = adicionarPeca(exemplo(), inicio, { x: 297.46, y: naBarra(297.46) }, 1)
    const peca = p.pecas!.find((x) => x.id === id)!
    const [resto, vizinhos] = semONo(p, peca.no_j)
    expect(vizinhos.map((n) => n.id)).toEqual([peca.no_i])
    expect(resto.pecas!.map((x) => x.id)).toEqual(["P1", "P2"])
    expect(encaixarPonto(resto, 298, naBarra(298), { ...base, ortogonalDe: vizinhos[0] })).toMatchObject({ tipo: "peca", x: 300 })
  })
})

describe("arrastar o trecho do apoio distribuído", () => {
  let [p] = adicionarApoioDistribuido(exemplo(), "P1", 0, 140)
  ;[p] = adicionarCarga(p, { tipo: "forca", no: null, peca: "P1", s: 333, fx: 0, fy: -1, direcao: "global", caso: "C1" })
  const ad = p.apoios_distribuidos![0]!
  it("a ponta anda de 10 em 10 mm e encaixa em nó, carga e fim da peça", () => {
    expect(arrastarTrecho(p, ad, "b", 158, 140, 3)).toEqual({ a: 0, b: 160 })
    expect(arrastarTrecho(p, ad, "b", 178.5, 140, 3)).toEqual({ a: 0, b: 180 })
    expect(arrastarTrecho(p, ad, "b", 331, 140, 3)).toEqual({ a: 0, b: 333 })
    expect(arrastarTrecho(p, ad, "b", 364, 140, 3)).toEqual({ a: 0, b: null })
    expect(arrastarTrecho(p, ad, "a", 200, 0, 3)).toEqual({ a: 130, b: 140 })  // não passa da outra ponta
  })
  it("o trecho inteiro anda sem mudar de tamanho nem sair da peça", () => {
    expect(arrastarTrecho(p, ad, "meio", 121, 70, 3)).toEqual({ a: 50, b: 190 })
    expect(arrastarTrecho(p, ad, "meio", 360, 70, 3)).toEqual({ a: 225, b: null })
    expect(arrastarTrecho(p, ad, "meio", 0, 70, 3)).toEqual({ a: 0, b: 140 })
  })
})
