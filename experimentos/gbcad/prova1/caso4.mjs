/** Caso obrigatório 4: STEP importado, com furo novo, e depois trocado por uma revisão do arquivo. */
import { mkdirSync, writeFileSync } from "node:fs"
import { OcctKernel } from "occt-wasm"
import { chave, propor, referenciar, resolver } from "./nomes.mjs"
import { aparencia, circulo, montar, ret } from "./peca.mjs"

const k = await OcctKernel.init()
const suporte = ({ L, aba, x, furos = [] }) => k.exportStep(montar(k, [
  { id: "E1", tipo: "extrusao", esboco: [ret(0, 0, L, 60)], ate: 12 }, { id: "E2", tipo: "extrusao", esboco: [ret(0, 0, 12, 60)], de: 12, ate: aba },
  ...[[x, 15], [x, 45], ...furos].map(([a, b], i) => ({ id: `F${i}`, tipo: "extrusao", corta: true, esboco: [circulo("c", a, b, 6)], de: -5, ate: 20 })),
]).forma)
const noFuro = (x, y) => [x + 6 * Math.SQRT1_2, y + 6 * Math.SQRT1_2, 6]
const alvos = {
  apoio: () => [5, 5, 0], "face da carga": (p) => [12, 30, p.aba * 0.6], "ponta da chapa": (p) => [p.L, 30, 6], "topo da aba": (p) => [6, 30, p.aba], costas: (p) => [0, 30, 30],
  "topo da chapa": (p) => [p.L - 1, 1, 12], "furo 1": (p) => noFuro(p.x, 15), "furo 2": (p) => noFuro(p.x, 45), "lado de baixo": () => [6, 0, 6], "lado de cima": () => [6, 60, 6],
}
const naFace = (peca, [x, y, z]) => { const v = k.makeVertex(x, y, z); return peca.faces.flatMap((f, i) => (k.distanceBetween(v, f) < 1e-5 ? [i] : [])) }
const so = (l) => { if (l.length !== 1) throw new Error(`ponto em ${l.length} faces`); return l[0] }

const p0 = { L: 120, aba: 80, x: 70 }, dados = suporte(p0), furo = { id: "N1", tipo: "extrusao", corta: true, esboco: [circulo("c", 100, 30, 5)], de: -5, ate: 20 }
const importar = (d) => ({ id: "I1", tipo: "step", dados: d })
const a = montar(k, [importar(dados)]), b = montar(k, [importar(dados)]), comFuro = montar(k, [importar(dados), furo])
const refs = Object.entries(alvos).map(([nome, f]) => ({ nome, f, face: so(naFace(a, f(p0))) })).map((r) => ({ ...r, ref: referenciar(a, r.face) }))
const saida = { mesmaOrdemAoReabrir: JSON.stringify(a.nomes) === JSON.stringify(b.nomes) && a.centros.every((c, i) => Math.hypot(...c.map((x, j) => x - b.centros[i][j])) < 1e-9) }

const conferir = (peca, p) => refs.map(({ nome, f, ref }) => { const r = resolver(peca, ref); return { nome, estado: r.estado, certo: r.estado === "ok" ? r.face === so(naFace(peca, f(p))) : null, motivo: r.motivo } })
const novo = conferir(comFuro, p0)
saida.comFuroNovo = { certas: novo.filter((r) => r.certo).length, erradas: novo.filter((r) => r.certo === false).length, perguntas: novo.filter((r) => r.estado !== "ok").length }
saida.furoNovoTemNome = comFuro.nomes.map(chave).filter((n) => n.startsWith("N1/"))

saida.revisoes = [
  ["só mais comprida", { ...p0, L: 150 }], ["furos deslocados", { ...p0, x: 85 }], ["furo a mais", { ...p0, furos: [[40, 30]] }], ["aba bem mais alta e chapa curta", { L: 95, aba: 140, x: 60 }],
  ["furo a mais entre os dois", { ...p0, x: 75, furos: [[55, 15]] }], ["só regravada", { ...p0 }],
].map(([nome, p]) => {
  const texto = nome === "só regravada" ? dados.replace(/FILE_NAME\([^;]*;/, "FILE_NAME('revisao','2027-01-01T00:00:00',(''),(''),'','','');") : suporte(p)
  const nova = montar(k, [importar(texto), furo]), calado = conferir(nova, p), pares = propor(aparencia(k, a), aparencia(k, nova))
  const placar = { nome, resolvidasSemPerguntar: calado.filter((r) => r.estado === "ok").length, propostasCertas: 0, propostasErradas: [], semProposta: [] }
  for (const r of refs) {
    const { para } = pares[r.face], certa = so(naFace(nova, r.f(p)))
    if (para === null) placar.semProposta.push(r.nome); else if (para === certa) placar.propostasCertas++; else placar.propostasErradas.push(r.nome)
  }
  return placar
})
console.log(JSON.stringify(saida, null, 1))
mkdirSync("resultados", { recursive: true }); writeFileSync("resultados/step.json", `${JSON.stringify(saida, null, 1)}\n`)
process.exitCode = !saida.mesmaOrdemAoReabrir || saida.comFuroNovo.erradas || saida.comFuroNovo.perguntas || saida.revisoes.some((r) => r.resolvidasSemPerguntar) ? 1 : 0
