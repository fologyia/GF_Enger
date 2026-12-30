// @vitest-environment node
import { OcctKernel } from "occt-wasm"
import { afterEach, beforeAll, describe, expect, it } from "vitest"

import { acompanhar, regioes, trazerContorno } from "@/modules/gbcad/motor/contornos"
import { Montagem } from "@/modules/gbcad/motor/montagem"
import { Parada, type Esboco, type Extrusao, type Montada, type Operacao, type Ponto } from "@/modules/gbcad/motor/tipos"

const vazio = (): Esboco => ({ versao: 1, pontos: { O: [0, 0] }, curvas: [], restricoes: [], cotas: [], variaveis: [] })
/** Retângulo com as linhas l1 (embaixo), l2, l3 e l4, no sentido pedido. */
function retangulo(x0: number, y0: number, x1: number, y1: number, e = vazio(), n = 1): Esboco {
  const p = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Ponto[]
  p.forEach((q, i) => { e.pontos[`p${n + i}`] = q })
  for (let i = 0; i < 4; i++) e.curvas.push({ id: `l${n + i}`, tipo: "linha", pontos: [`p${n + i}`, `p${n + ((i + 1) % 4)}`] })
  return e
}
function circulo(id: string, x: number, y: number, raio: number, e = vazio()): Esboco {
  e.pontos[`${id}o`] = [x, y]
  e.curvas.push({ id, tipo: "circulo", pontos: [`${id}o`], raio })
  return e
}
const extrusao = (id: string, esboco: Esboco, distancia: number, mais: Partial<Extrusao> = {}): Extrusao => ({
  tipo: "extrusao", id, nome: id, suprimida: false, corta: false, plano: { tipo: "base", base: "topo", afastamento: 0 }, esboco, referencias: [],
  fim: "distancia", distancia, inverter: false, ...mais,
})
const falhas = (m: Montada) => m.operacoes.map((o) => o.falha?.codigo ?? null)
const nomes = (m: Montada) => m.peca!.faces.map((f) => f.nome).sort()
const codigo = (fazer: () => unknown) => { try { fazer() } catch (e) { return (e as Parada).motivo.codigo } return null }

let k: OcctKernel, arquivos: Map<string, string>, montagem: Montagem
beforeAll(async () => { k = await OcctKernel.init() }, 30_000)
const nova = () => { arquivos = new Map(); montagem = new Montagem(k, (sha) => arquivos.get(sha)); return montagem }
afterEach(() => k.releaseAll())

/** Põe um esboço na face de nome dado da peça que está na tela, com o contorno dela de referência. */
function sobre(m: Montada, nome: string, desenhar: (e: Esboco) => Esboco, mais: Partial<Extrusao>, distancia = 10): Extrusao {
  const face = montagem.face(m.peca!.faces.findIndex((f) => f.nome === nome))!
  const { esboco, referencias } = trazerContorno(vazio(), face.contorno)
  return extrusao("X", desenhar(esboco), distancia, { plano: { tipo: "face", face: face.ref, x: face.quadro!.x, afastamento: 0 }, referencias, ...mais })
}

describe("regiões do esboço", () => {
  it("contorno dentro de contorno é furo, e dentro do furo é outra região", () => {
    const e = circulo("c2", 50, 50, 5, circulo("c1", 50, 50, 20, retangulo(0, 0, 100, 100)))
    const r = regioes(e)
    expect(r.map((x) => [x.fora.trechos.length, x.furos.length])).toEqual([[4, 1], [1, 0]])
  })
  it("desenhado ao contrário dá o mesmo contorno, no sentido anti-horário", () => {
    const e = retangulo(0, 0, 40, 20)
    e.curvas = e.curvas.map((c) => ({ ...c, pontos: [...c.pontos].reverse() })).reverse()
    const [r] = regioes(e)
    expect(r!.fora.area).toBeCloseTo(800, 9)
    const t = r!.fora.trechos
    t.forEach((x, i) => { const s = t[(i + 1) % t.length]!; if (x.tipo === "linha" && s.tipo === "linha") expect(x.b).toEqual(s.a) })
  })
  it("diz o que falta quando o esboço não forma um contorno", () => {
    const aberto = retangulo(0, 0, 10, 10)
    aberto.curvas.pop()
    expect(codigo(() => regioes(aberto))).toBe("esbocoAberto")
    expect(codigo(() => regioes(vazio()))).toBe("esbocoVazio")
    expect(codigo(() => regioes(circulo("c2", 15, 0, 10, circulo("c1", 0, 0, 10))))).toBe("contornosCruzam")
  })
})

describe("montagem da peça", () => {
  it("extrusão com furo: volume, medidas e nome de cada face", () => {
    const m = nova().montar([extrusao("E1", circulo("c1", 50, 30, 10, retangulo(0, 0, 100, 60)), 20)])
    expect(falhas(m)).toEqual([null])
    expect(m.peca!.volume).toBeCloseTo((6000 - Math.PI * 100) * 20, 4)
    expect(m.peca!.caixa.flat().map((x) => Math.round(x * 1e4) / 1e4)).toEqual([0, 0, 0, 100, 60, 20])
    expect(nomes(m)).toEqual(["E1/fundo", "E1/lado(c1)", "E1/lado(l1)", "E1/lado(l2)", "E1/lado(l3)", "E1/lado(l4)", "E1/topo"])
    expect(m.peca!.corpos).toBe(1)
  })
  it("a malha da tela cobre a peça, e cada trecho sabe a face dele", () => {
    const { malha, faces } = nova().montar([extrusao("E1", retangulo(0, 0, 100, 60), 20)]).peca!
    const p = (i: number) => [0, 1, 2].map((c) => malha.posicoes[3 * i + c]!)
    const area = new Array<number>(faces.length).fill(0)
    let ate = 0
    for (let t = 0; t < malha.trechos.length; t += 3) {
      const [de, n, face] = malha.trechos.slice(t, t + 3) as unknown as [number, number, number]
      expect(de).toBe(ate)
      ate += n
      for (let i = de; i < de + n; i++) {
        const [a, b, c] = [0, 1, 2].map((j) => p(malha.indices[3 * i + j]!)) as [number[], number[], number[]]
        const u = b.map((x, j) => x - a[j]!), w = c.map((x, j) => x - a[j]!)
        area[face]! += Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2
      }
    }
    expect(ate).toBe(malha.indices.length / 3)
    expect(Object.fromEntries(faces.map((f, i) => [f.nome, Math.round(area[i]!)]))).toEqual({
      "E1/topo": 6000, "E1/fundo": 6000, "E1/lado(l1)": 2000, "E1/lado(l2)": 1200, "E1/lado(l3)": 2000, "E1/lado(l4)": 1200 })
    let riscos = 0
    for (let i = 0; i < malha.arestas.length; i += 6) riscos += Math.hypot(...[0, 1, 2].map((c) => malha.arestas[i + c]! - malha.arestas[i + 3 + c]!))
    expect(riscos).toBeCloseTo(4 * (100 + 60 + 20), 3)
  })
  it("arco no contorno, e os três jeitos de medir a extrusão", () => {
    const e = vazio()
    Object.assign(e.pontos, { a: [0, -10], b: [30, -10], c: [30, 10], d: [0, 10], o: [30, 0] })
    e.curvas.push({ id: "l1", tipo: "linha", pontos: ["a", "b"] }, { id: "a1", tipo: "arco", pontos: ["o", "b", "c"] }, { id: "l2", tipo: "linha", pontos: ["c", "d"] }, { id: "l3", tipo: "linha", pontos: ["d", "a"] })
    const area = 600 + (Math.PI * 100) / 2
    const z = (mais: Partial<Extrusao>) => { const m = nova().montar([extrusao("E1", e, 8, mais)]); expect(m.peca!.volume).toBeCloseTo(area * 8, 4); return m.peca!.caixa.map((p) => Math.round(p[2] * 1e4) / 1e4) }
    expect(z({})).toEqual([0, 8])
    expect(z({ inverter: true })).toEqual([-8, 0])
    expect(z({ fim: "meio" })).toEqual([-4, 4])
    expect(z({ plano: { tipo: "base", base: "topo", afastamento: 5 } })).toEqual([5, 13])
  })
  it("os planos da frente e da direita ficam em pé", () => {
    const caixa = (base: "frente" | "direita") => nova().montar([extrusao("E1", retangulo(0, 0, 40, 20), 5, { plano: { tipo: "base", base, afastamento: 0 } })]).peca!.caixa.flat().map((x) => Math.round(x * 1e4) / 1e4 + 0)
    expect(caixa("frente")).toEqual([0, -5, 0, 40, 0, 20])
    expect(caixa("direita")).toEqual([0, 0, 0, 5, 40, 20])
  })
  it("quatro furos num esboço só, atravessando a peça, com nome próprio cada um", () => {
    const base = extrusao("E1", retangulo(0, 0, 100, 60), 20)
    const m1 = nova().montar([base])
    const furos = (e: Esboco) => ([[15, 15], [85, 15], [85, 45], [15, 45]] as Ponto[]).reduce((s, [x, y], i) => circulo(`c${i + 1}`, x, y, 5, s), e)
    const corte = { ...sobre(m1, "E1/topo", furos, { corta: true, fim: "tudo" }), id: "C1" }
    const m = montagem.montar([base, corte])
    expect(m.operacoes.map((o) => [o.falha, o.aviso])).toEqual([[null, null], [null, null]])
    expect(m.peca!.volume).toBeCloseTo((6000 - 4 * Math.PI * 25) * 20, 4)
    expect(nomes(m).filter((n) => n.startsWith("C1"))).toEqual(["C1/lado(c1)", "C1/lado(c2)", "C1/lado(c3)", "C1/lado(c4)"])
  })
  it("corte cego entra na peça, e ressalto na face sai dela", () => {
    const base = extrusao("E1", retangulo(0, 0, 100, 60), 20), m1 = nova().montar([base])
    const corte = { ...sobre(m1, "E1/topo", (e) => circulo("c1", 50, 30, 10, e), { corta: true }, 5), id: "C1" }
    expect(montagem.montar([base, corte]).peca!.volume).toBeCloseTo(120000 - Math.PI * 500, 4)
    const m2 = montagem.montar([base]), ressalto = { ...sobre(m2, "E1/lado(l1)", (e) => circulo("c1", 50, 10, 5, e), {}, 7), id: "E2" }
    const m = montagem.montar([base, ressalto])
    expect(m.peca!.volume).toBeCloseTo(120000 + Math.PI * 25 * 7, 4)
    expect(m.peca!.caixa[0][1]).toBeCloseTo(-7, 4)
  })
  it("a operação que não dá certo para com o motivo, e as outras seguem", () => {
    const base = extrusao("E1", retangulo(0, 0, 100, 60), 20)
    const longe = extrusao("C1", circulo("c1", 500, 500, 10), 5, { corta: true, plano: { tipo: "base", base: "topo", afastamento: 20 } })
    const tudo = extrusao("C2", retangulo(-10, -10, 200, 200), 50, { corta: true, plano: { tipo: "base", base: "topo", afastamento: 30 } })
    const depois = extrusao("E2", retangulo(0, 0, 10, 10), 30)
    const m = nova().montar([base, longe, tudo, extrusao("E3", vazio(), 5), extrusao("E4", retangulo(0, 0, 5, 5), 0), depois])
    expect(falhas(m)).toEqual([null, null, "corteTiraTudo", "esbocoVazio", "distanciaInvalida", null])
    expect(m.operacoes[1]!.aviso?.codigo).toBe("corteNaoToca")
    expect(m.peca!.volume).toBeCloseTo(120000 + 1000, 4)
    expect(falhas(nova().montar([{ ...longe, id: "C9" }]))).toEqual(["corteSemPeca"])
  })
  it("suprimida não faz nada, e a peça volta a ser a de antes", () => {
    const base = extrusao("E1", retangulo(0, 0, 100, 60), 20), extra = extrusao("E2", retangulo(0, 0, 10, 10), 30)
    expect(nova().montar([base, { ...extra, suprimida: true }]).peca!.volume).toBeCloseTo(120000, 4)
    expect(montagem.montar([base, extra]).peca!.volume).toBeCloseTo(121000, 4)
  })
})

describe("o que muda quando a cota muda", () => {
  const largura = (l: number) => extrusao("E1", retangulo(0, 0, l, 60), 20)
  it("o esboço acompanha a aresta em que se apoia", () => {
    const m1 = nova().montar([largura(100)])
    // O centro do furo fica a 15 mm da aresta da direita: cota até a curva de referência dela.
    const corte = sobre(m1, "E1/topo", (e) => circulo("c1", 85, 30, 5, e), { corta: true, fim: "tudo" })
    const direita = corte.referencias.find((r) => r.outra === "E1/lado(l2)")!.curva
    corte.esboco.cotas.push({ id: "d1", tipo: "ponto_linha", pontos: ["c1o"], curvas: [direita], expressao: "15" })
    corte.esboco.restricoes.push({ id: "r1", tipo: "horizontal", pontos: ["c1o", "x"] })
    corte.esboco.pontos.x = [0, 30]
    const m = montagem.montar([largura(140), corte])
    expect(falhas(m)).toEqual([null, null])
    const centro = montagem.esboco(1)!.esboco.pontos.c1o!
    expect(centro[0]).toBeCloseTo(125, 5)
  })
  it("referência sem a aresta dela é avisada, e fica onde estava", () => {
    const m1 = nova().montar([largura(100)])
    const corte = sobre(m1, "E1/topo", (e) => circulo("c1", 50, 30, 5, e), { corta: true, fim: "tudo" })
    corte.referencias[0]!.outra = "E1/lado(l99)"
    const m = montagem.montar([largura(100), corte])
    expect(m.operacoes[1]!.aviso).toEqual({ codigo: "referenciasPerdidas", dados: { count: 1 } })
  })
  it("face que sumiu para a operação e pergunta, em vez de trocar de face", () => {
    const m1 = nova().montar([largura(100)])
    const ressalto = { ...sobre(m1, "E1/lado(l2)", (e) => circulo("c1", 30, 10, 5, e), {}, 7), id: "E2" }
    const outra = extrusao("E1", circulo("c9", 0, 0, 40), 20)
    expect(falhas(montagem.montar([outra, ressalto]))).toEqual([null, "faceSumiu"])
    expect(falhas(montagem.montar([largura(80), ressalto]))).toEqual([null, null])
  })
  it("raio da referência redonda acompanha a face", () => {
    const { esboco, referencias } = trazerContorno(vazio(), [{ tipo: "circulo", c: [10, 0], r: 5, outra: "E1/lado(c1)", i: 0, n: 1 }])
    const depois = acompanhar(esboco, referencias, [{ tipo: "circulo", c: [12, 1], r: 8, outra: "E1/lado(c1)", i: 0, n: 1 }])
    expect(depois.perdidas).toEqual([])
    const c = depois.esboco.curvas[0]!
    expect([...depois.esboco.pontos[c.pontos[0]!]!, c.raio!].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([12, 1, 8])
  })
})

describe("memória, voltar no tempo e STEP", () => {
  it("mudar a última operação não refaz as outras nem acumula formas no motor", () => {
    const ops: Operacao[] = Array.from({ length: 12 }, (_, i) => extrusao(`E${i + 1}`, retangulo(i * 8, 0, i * 8 + 10, 10 + i), 10 + i))
    nova().montar(ops)
    const formas = k.shapeCount
    for (let i = 0; i < 5; i++) montagem.montar([...ops.slice(0, -1), { ...(ops[11] as Extrusao), distancia: 40 + i }])
    expect(Math.abs(k.shapeCount - formas)).toBeLessThan(20)
    const renomeada = montagem.montar([{ ...ops[0]!, nome: "Base" }, ...ops.slice(1)])
    expect(falhas(renomeada).every((f) => f === null)).toBe(true)
  })
  it("mostra a peça como era antes de uma operação, sem perder as de depois", () => {
    const base = extrusao("E1", retangulo(0, 0, 100, 60), 20), extra = extrusao("E2", retangulo(0, 0, 10, 10), 30)
    expect(nova().montar([base, extra], 1).peca!.volume).toBeCloseTo(120000, 4)
    expect(montagem.montar([base, extra], 0).peca).toBeNull()
    expect(montagem.montar([base, extra]).peca!.volume).toBeCloseTo(121000, 4)
  })
  it("sai em STEP e volta igual, com corte em cima da peça importada", () => {
    nova().montar([extrusao("E1", circulo("c1", 50, 30, 10, retangulo(0, 0, 100, 60)), 20)])
    const texto = montagem.step()!
    nova()
    arquivos.set("a".repeat(64), texto)
    const step: Operacao = { tipo: "step", id: "I1", nome: "Peça", suprimida: false, arquivo: "a".repeat(64), nome_do_arquivo: "peca.step" }
    const m = montagem.montar([step])
    expect(falhas(m)).toEqual([null])
    expect(m.peca!.volume).toBeCloseTo((6000 - Math.PI * 100) * 20, 3)
    expect(m.peca!.faces).toHaveLength(7)
    const corte = extrusao("C1", retangulo(0, 0, 10, 10), 20, { corta: true, inverter: true })
    expect(montagem.montar([step, corte]).peca!.volume).toBeCloseTo((6000 - Math.PI * 100) * 20 - 2000, 3)
    expect(falhas(montagem.montar([{ ...step, arquivo: "b".repeat(64) }]))).toEqual(["arquivoAusente"])
    arquivos.set("c".repeat(64), "isto não é um STEP")
    expect(falhas(montagem.montar([{ ...step, arquivo: "c".repeat(64) }]))).toEqual(["stepIlegivel"])
  })
})
