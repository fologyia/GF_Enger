import { describe, expect, it } from "vitest"

import { cotasDasPecas, cotasDosEixos, textoDoComprimento } from "@/modules/conjuntos/lib/cotas"
import {
  apoiosComTipo, cargasNoCaso, colidiria, contar, duplicarSelecao, espelharSelecao, moverSelecao, nosDaSelecao, pecasComModulo,
  selecionarNaJanela, caixaDe, segmentoToca,
} from "@/modules/conjuntos/lib/edicao"
import { encaixarPonto, type OpcoesDeEncaixe } from "@/modules/conjuntos/lib/encaixe"
import { adicionarApoio, adicionarCarga, adicionarPeca, porticoVazio, type Portico } from "@/modules/conjuntos/lib/portico"

/** Um pórtico de um vão: pilares P1 (N1→N2) e P2 (N3→N4) e viga P3 (N2→N4), com apoio e cargas. */
function exemplo(): Portico {
  let p = porticoVazio()
  let id: string | null
  ;[p, id] = adicionarPeca(p, { x: 0, y: 0 }, { x: 0, y: 3000 }, 1)
  ;[p] = adicionarPeca(p, { x: 0, y: 3000 }, { x: 4000, y: 3000 }, 1)
  ;[p] = adicionarPeca(p, { x: 4000, y: 3000 }, { x: 4000, y: 0 }, 1)
  expect(id).toBe("P1")
  ;[p] = adicionarApoio(p, "N1", "engaste")
  ;[p] = adicionarApoio(p, "N4", "pino")
  ;[p] = adicionarCarga(p, { tipo: "distribuida", peca: "P2", a: 0, b: null, wi: -10, wf: null, direcao: "global", caso: "C1" })
  ;[p] = adicionarCarga(p, { tipo: "forca", no: "N2", peca: null, s: 0, fx: 5000, fy: -2000, direcao: "global", caso: "C1" })
  return p
}

const base: OpcoesDeEncaixe = { tol: 20, grade: true, passoNaPeca: 10, passoDaGrade: 50 }

describe("encaixe do cursor", () => {
  const p = exemplo()

  it("pega o nó antes de tudo", () => {
    const e = encaixarPonto(p, 8, 4, base)
    expect(e).toMatchObject({ tipo: "no", no: "N1", x: 0, y: 0 })
    expect(e.rotulo).toBe("Nó N1")
  })

  it("pega o ponto médio da peça e senão o ponto de 10 em 10 mm", () => {
    const meio = encaixarPonto(p, 2010, 3005, base)
    expect(meio).toMatchObject({ tipo: "meio", x: 2000, y: 3000, s: 2000 })
    const peca = encaixarPonto(p, 1230, 3004, base)
    expect(peca).toMatchObject({ tipo: "peca", s: 1230, y: 3000 })
  })

  it("alinha com um nó e mostra a guia", () => {
    const e = encaixarPonto(p, 1990, 1530, { ...base, tol: 30 })
    // longe das peças: x e y caem na grade; perto de x = 0 alinha com os nós do pilar
    expect(e.tipo === "grade" || e.tipo === "alinhado").toBe(true)
    const a = encaixarPonto(p, 4003, 1230, { ...base, tol: 5 })
    expect(a.tipo).toBe("peca")  // sobre o pilar P3: pega a peça
    const b = encaixarPonto(p, 900, -2000 + 12, { ...base, tol: 30, referencias: [{ x: 900, y: 9000, nome: "o início" }] })
    expect(b).toMatchObject({ tipo: "alinhado", x: 900 })
    expect(b.guias).toEqual([expect.objectContaining({ eixo: "x", valor: 900 })])
  })

  it("com o ortogonal fica preso ao eixo do ponto de partida, sem arredondar a coordenada presa", () => {
    const e = encaixarPonto(porticoVazio(), 1270, 80, { ...base, ortogonalDe: { x: 0, y: 33 } })
    expect(e.y).toBe(33)
    expect(e.x).toBe(1250)
    const v = encaixarPonto(porticoVazio(), 40, 1990, { ...base, ortogonalDe: { x: 7, y: 0 } })
    expect(v.x).toBe(7)
    expect(v.y).toBe(2000)
  })

  it("sem a grade o ponto livre só arredonda para 0,1 mm", () => {
    const e = encaixarPonto(porticoVazio(), 123.456, 78.91, { ...base, grade: false })
    expect(e).toMatchObject({ tipo: "livre", x: 123.5, y: 78.9 })
  })
})

describe("seleção por janela", () => {
  const p = exemplo()
  it("da esquerda para a direita só pega o que está inteiro dentro", () => {
    const ids = selecionarNaJanela(p, caixaDe({ x: -100, y: -100 }, { x: 4100, y: 3100 }), false)
    expect(contar(p, ids)).toEqual({ nos: 4, pecas: 3, apoios: 2, bases: 0, cargas: 2 })
    const meia = selecionarNaJanela(p, caixaDe({ x: -100, y: -100 }, { x: 100, y: 3100 }), false)
    expect(meia).toContain("P1")
    expect(meia).not.toContain("P2")
  })
  it("da direita para a esquerda também pega o que a janela só toca", () => {
    const toca = selecionarNaJanela(p, caixaDe({ x: 1500, y: 2900 }, { x: 2500, y: 3100 }), true)
    // a viga P2 e a distribuída q1 (desenhada no meio dela) estão sob a janela
    expect(toca).toEqual(["P2", "q1"])
    // só a carga está inteira dentro: a viga passa dos dois lados
    expect(selecionarNaJanela(p, caixaDe({ x: 1500, y: 2900 }, { x: 2500, y: 3100 }), false)).toEqual(["q1"])
  })
  it("segmentoToca acha o cruzamento sem ponta dentro", () => {
    expect(segmentoToca(caixaDe({ x: 0, y: 0 }, { x: 10, y: 10 }), -5, 5, 15, 5)).toBe(true)
    expect(segmentoToca(caixaDe({ x: 0, y: 0 }, { x: 10, y: 10 }), -5, 20, 15, 20)).toBe(false)
  })
})

describe("mover, copiar e espelhar", () => {
  it("mover leva os nós das peças e dos apoios escolhidos", () => {
    const p = exemplo()
    const q = moverSelecao(p, ["P2"], 100, -50)
    expect(q.nos.find((n) => n.id === "N2")).toMatchObject({ x: 100, y: 2950 })
    expect(q.nos.find((n) => n.id === "N1")).toMatchObject({ x: 0, y: 0 })
    expect([...nosDaSelecao(p, ["A1"])]).toEqual(["N1"])
  })
  it("recusa mover um nó para cima de outro", () => {
    const p = exemplo()
    expect(colidiria(p, ["N2"], 0, -3000)).toBe(true)
    expect(colidiria(p, ["N2"], 10, 0)).toBe(false)
  })

  it("duplicar copia peças, apoios e cargas com ids novos e deslocamento", () => {
    const p = exemplo()
    const [q, novos] = duplicarSelecao(p, ["P1", "P2", "P3", "A1", "q1", "F1"], 5000, 0)
    expect(q.pecas).toHaveLength(6)
    expect(q.nos).toHaveLength(8)
    expect(q.apoios).toHaveLength(3)
    expect(q.cargas).toHaveLength(4)
    expect(new Set([...q.nos, ...q.pecas, ...q.apoios, ...q.cargas].map((x) => x.id)).size).toBe(8 + 6 + 3 + 4)
    expect(novos).toHaveLength(4 + 3 + 1 + 2)  // nós, peças, apoio A1 e as duas cargas
    // os novos ligam as pontas novas, não as antigas
    const copia = q.pecas.find((x) => x.nome === "Peça 1 (cópia)")!
    const a = q.nos.find((n) => n.id === copia.no_i)!
    expect(a.x).toBe(5000)
    // a carga distribuída copiada aponta para a peça copiada
    const dist = q.cargas.filter((c) => c.tipo === "distribuida")
    expect(dist).toHaveLength(2)
    expect(dist.map((c) => (c as { peca: string }).peca)).not.toContain(undefined)
    expect(new Set(dist.map((c) => (c as { peca: string }).peca)).size).toBe(2)
  })
  it("não copia carga cujo alvo não foi copiado", () => {
    const p = exemplo()
    const [q] = duplicarSelecao(p, ["P1", "q1"], 100, 0)  // q1 é da peça P2, que não vai
    expect(q.cargas).toHaveLength(2)
  })

  it("espelhar em volta de uma linha vertical troca os lados e as cargas acompanham", () => {
    const p = exemplo()
    const q = espelharSelecao(p, ["P1", "P2", "P3"], "vertical")
    expect(q.nos.find((n) => n.id === "N1")).toMatchObject({ x: 4000, y: 0 })
    expect(q.nos.find((n) => n.id === "N4")).toMatchObject({ x: 0, y: 0 })
    const f = q.cargas.find((c) => c.id === "F1") as { fx: number; fy: number }
    expect(f.fx).toBe(-5000)  // a força horizontal inverte
    expect(f.fy).toBe(-2000)  // a vertical não
    // distribuída vertical global: não muda ao espelhar de lado
    expect((q.cargas.find((c) => c.id === "q1") as { wi: number }).wi).toBe(-10)
    // apoio inclinado: o ângulo troca de sinal
    const r = espelharSelecao({ ...p, apoios: p.apoios.map((a) => (a.id === "A1" ? { ...a, angulo_graus: 30 } : a)) }, ["P1", "P2", "P3"], "vertical")
    expect(r.apoios.find((a) => a.id === "A1")!.angulo_graus).toBe(-30)
  })
  it("espelhar em volta de uma linha horizontal inverte o sinal da carga vertical global e do momento", () => {
    let p = exemplo()
    ;[p] = adicionarCarga(p, { tipo: "momento", no: "N3", peca: null, s: 0, mz: 2e6, caso: "C1" })
    const q = espelharSelecao(p, ["P1", "P2", "P3"], "horizontal")
    expect(q.nos.find((n) => n.id === "N1")).toMatchObject({ x: 0, y: 3000 })
    expect((q.cargas.find((c) => c.id === "q1") as { wi: number }).wi).toBe(10)
    expect((q.cargas.find((c) => c.id === "M1") as { mz: number }).mz).toBe(-2e6)
    expect((q.cargas.find((c) => c.id === "F1") as { fy: number }).fy).toBe(2000)
    // 180° − ângulo: o apoio que olhava para baixo passa a olhar para cima
    expect(q.apoios.find((a) => a.id === "A1")!.angulo_graus).toBe(180)
  })
  it("duas reflexões voltam ao desenho de origem", () => {
    const p = exemplo()
    const ids = ["P1", "P2", "P3"]
    const volta = espelharSelecao(espelharSelecao(p, ids, "vertical"), ids, "vertical")
    expect(volta.nos).toEqual(p.nos)
    expect(volta.cargas).toEqual(p.cargas)
  })

  it("troca um campo em todos os escolhidos", () => {
    const p = exemplo()
    expect(apoiosComTipo(p, ["A1", "A2"], "mola").apoios.every((a) => a.tipo === "mola" && a.ky_N_mm === 1000)).toBe(true)
    expect(pecasComModulo(p, ["P1"], 70000).pecas.map((x) => x.modulo_elasticidade_MPa)).toEqual([70000, 200000, 200000])
    expect(cargasNoCaso(p, ["q1"], "C9")).toBe(p)  // caso que não existe: nada muda
  })
})

describe("cotas", () => {
  const p = exemplo()
  it("escreve o comprimento em mm e passa para m acima de 10 m", () => {
    expect(textoDoComprimento(1250)).toBe("1.250 mm")
    expect(textoDoComprimento(12500)).toBe("12,5 m")
  })
  it("uma cota por peça, a distribuída parte a cota da peça com o total por fora", () => {
    const c = cotasDasPecas(p)
    expect(c.filter((x) => x.id.startsWith("P1")).map((x) => x.texto)).toEqual(["3.000 mm"])
    // q1 vai do início ao fim de P2: não há ponto interior, uma cota só
    expect(c.filter((x) => x.id.startsWith("P2"))).toHaveLength(1)
    let q = p
    ;[q] = adicionarCarga(q, { tipo: "forca", no: null, peca: "P2", s: 1000, fx: 0, fy: -1000, direcao: "global", caso: "C1" })
    const d = cotasDasPecas(q).filter((x) => x.id.startsWith("P2"))
    expect(d.map((x) => x.texto)).toEqual(["1.000 mm", "3.000 mm", "4.000 mm"])
    expect(d[2]!.nivel).toBe(d[0]!.nivel + 1)
    expect(d[0]!.nivel).toBeGreaterThan(0)  // com distribuída a cota sobe, longe das setas
  })
  it("cota de peça inclinada leva o ângulo", () => {
    const [q] = adicionarPeca(porticoVazio(), { x: 0, y: 0 }, { x: 3000, y: 4000 }, 1)
    expect(cotasDasPecas(q)[0]!.texto).toBe("5.000 mm · 53,13°")
  })
  it("cotas dos eixos: as distâncias entre os nós em x e em y, com o total", () => {
    const c = cotasDosEixos(p)
    expect(c.filter((x) => x.tipo === "eixo-x").map((x) => x.texto)).toEqual(["4.000 mm"])
    expect(c.filter((x) => x.tipo === "eixo-y").map((x) => x.texto)).toEqual(["3.000 mm"])
    const [q] = adicionarPeca(p, { x: 1000, y: 3000 }, { x: 1000, y: 5000 }, 1)
    const x = cotasDosEixos(q).filter((k) => k.tipo === "eixo-x").map((k) => k.texto)
    expect(x).toEqual(["1.000 mm", "3.000 mm", "4.000 mm"])
  })
})
