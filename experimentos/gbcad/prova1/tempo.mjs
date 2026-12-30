/** Tempo de refazer uma peça de 50 operações: occt-wasm (o motor do brepjs), com e sem os nossos nomes, e replicad (o do Whittle). */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { cpus } from "node:os"
import { OcctKernel } from "occt-wasm"
import { circulo, montar, ret } from "./peca.mjs"

const quina = (op, a, b) => ({ entre: [`${op}/lado(${a})`, `${op}/lado(${b})`] })
/** 50 operações: base, 4 quinas, 8 ressaltos com filete na raiz, 24 furos, 6 rasgos e 2 chanfros. Todas dependem da altura H. */
const peca50 = (H) => {
  const ops = [{ id: "E1", tipo: "extrusao", esboco: [ret(0, 0, 400, 200)], ate: H }, { id: "A1", tipo: "filete", raio: 15, arestas: [["a", "b"], ["b", "c"], ["c", "d"], ["d", "a"]].map(([x, y]) => quina("E1", x, y)) }]
  for (let i = 0; i < 8; i++) {
    ops.push({ id: `R${i}`, tipo: "extrusao", esboco: [circulo("c", 40 + 45 * i, 100, 12)], de: H, ate: H + 25 })
    ops.push({ id: `Z${i}`, tipo: "filete", raio: 3, arestas: [{ entre: [`R${i}/lado(c)`, "E1/topo"] }] })
  }
  for (let i = 0; i < 24; i++) ops.push({ id: `F${i}`, tipo: "extrusao", corta: true, esboco: [circulo("c", 40 + 28 * (i % 12), i < 12 ? 25 : 175, 5)], de: -5, ate: H + 5 })
  for (let i = 0; i < 6; i++) ops.push({ id: `C${i}`, tipo: "extrusao", corta: true, esboco: [ret(40 + 55 * i, 50, 70 + 55 * i, 62)], de: H - 6, ate: H + 5 })
  for (let i = 0; i < 2; i++) ops.push({ id: `Q${i}`, tipo: "chanfro", raio: 1, arestas: [{ entre: [`R${i}/lado(c)`, `R${i}/topo`] }] })
  return ops
}
const mediana = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]
const medir = (f, n = 7) => { const t = []; for (let i = 0; i < n; i++) { const t0 = performance.now(); f(i); t.push(performance.now() - t0) } return { mediana: Math.round(mediana(t)), pior: Math.round(Math.max(...t)) } }

const k = await OcctKernel.init(), n = peca50(20).length, saida = { operacoes: n, node: process.version, processador: cpus()[0].model.trim() }
const inteira = montar(k, peca50(20))
if (inteira.falhas.length) throw new Error(JSON.stringify(inteira.falhas))
saida.faces = inteira.faces.length; saida.valida = k.isValid(inteira.forma); saida.volume = k.getVolume(inteira.forma)
saida["refazer tudo, com nomes (ms)"] = medir((i) => { const m = k.checkpoint(), p = montar(k, peca50(20 + i)); if (p.falhas.length) throw new Error("falhou"); k.releaseSince(m) })
const meio = montar(k, peca50(20).slice(0, 25))
saida["refazer da 26ª em diante (ms)"] = medir(() => { const m = k.checkpoint(); montar(k, peca50(20).slice(25), meio); k.releaseSince(m) })
saida["malha da tela (ms)"] = medir(() => { const c = k.fromBREP(k.toBREP(inteira.forma)); k.tessellate(c, { linearDeflection: 0.2, angularDeflection: 0.3 }) }, 3)

const require = createRequire(import.meta.url), abrir = require("replicad-opencascadejs"), r = require("replicad")
const oc = await (abrir.default ?? abrir)({ wasmBinary: readFileSync(require.resolve("replicad-opencascadejs/package.json").replace("package.json", "dist/replicad_single.wasm")) })
r.setOC(oc)
/** A mesma peça no replicad. Os filetes escolhem a aresta por altura e raio, porque lá não há nome de origem. */
const noReplicad = (H) => {
  const cil = (x, y, raio, de, ate) => r.makeCylinder(raio, ate - de, [x, y, de])
  let p = r.makeBaseBox(400, 200, H).translate(200, 100, 0).fillet(15, (e) => e.inDirection("Z"))
  for (let i = 0; i < 8; i++) p = p.fuse(cil(40 + 45 * i, 100, 12, H, H + 25)).fillet(3, (e) => e.ofCurveType("CIRCLE").inPlane("XY", H).inBox([27 + 45 * i, 87, H - 1], [53 + 45 * i, 113, H + 1]))
  for (let i = 0; i < 24; i++) p = p.cut(cil(40 + 28 * (i % 12), i < 12 ? 25 : 175, 5, -5, H + 5))
  for (let i = 0; i < 6; i++) p = p.cut(r.makeBaseBox(30, 12, 11).translate(55 + 55 * i, 56, H - 6))
  for (let i = 0; i < 2; i++) p = p.chamfer(1, (e) => e.ofCurveType("CIRCLE").inPlane("XY", H + 25).inBox([27 + 45 * i, 87, H + 24], [53 + 45 * i, 113, H + 26]))
  return p
}
try {
  const q = noReplicad(20)
  saida.replicad = { volume: r.measureVolume(q), faces: q.faces.length, "refazer tudo, sem nomes (ms)": medir((i) => noReplicad(20 + i)) }
} catch (e) { saida.replicad = { erro: String(e?.message ?? e) } }
console.log(JSON.stringify(saida, null, 1))
mkdirSync("resultados", { recursive: true }); writeFileSync("resultados/tempo.json", `${JSON.stringify(saida, null, 1)}\n`)
process.exit(0)
