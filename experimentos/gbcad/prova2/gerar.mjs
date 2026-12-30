/** Desenha as peças da prova 2 no navegador (occt-wasm) e grava, para cada uma, o STEP, o BREP e a ficha das faces com nome. */
import { mkdirSync, writeFileSync } from "node:fs"
import { OcctKernel } from "../prova1/node_modules/occt-wasm/dist/index.js"
import { chave } from "../prova1/nomes.mjs"
import { circulo, montar, ret } from "../prova1/peca.mjs"

const k = await OcctKernel.init()
const caixa = (id, x0, y0, x1, y1, de, ate, corta) => ({ id, tipo: "extrusao", corta, esboco: [ret(x0, y0, x1, y1)], de, ate })
const furo = (id, x, y, r, de, ate) => ({ id, tipo: "extrusao", corta: true, esboco: [circulo("c", x, y, r)], de, ate })
const pecas = {
  viga: [caixa("E1", 0, 0, 200, 20, 0, 20)],
  // Um quarto da placa de 300 x 100 x 10 com furo de 20: os lados que passam no centro são planos de simetria.
  placa: [caixa("E1", 0, 0, 150, 50, 0, 5), furo("F1", 0, 0, 10, -5, 10)],
  // Um quarto do tubo de raios 20 e 40.
  tubo: [{ id: "E1", tipo: "extrusao", ate: 30, esboco: [circulo("fora", 0, 0, 40), circulo("dentro", 0, 0, 20)] },
    caixa("C1", -50, -50, 0, 50, -5, 35, true), caixa("C2", -1, -50, 50, 0, -5, 35, true)],
  suporte: [caixa("E1", 0, 0, 120, 60, 0, 12), caixa("E2", 0, 0, 12, 60, 12, 80), { id: "A1", tipo: "filete", raio: 8, arestas: [{ entre: ["E1/topo", "E2/lado(b)"] }] },
    furo("F1", 80, 15, 6, -5, 20), furo("F2", 80, 45, 6, -5, 20)],
}
mkdirSync(".tmp", { recursive: true })
for (const [nome, ops] of Object.entries(pecas)) {
  const p = montar(k, ops)
  if (p.falhas.length) throw new Error(`${nome}: ${JSON.stringify(p.falhas)}`)
  const nomes = p.nomes.map(chave)
  writeFileSync(`.tmp/${nome}.step`, k.exportStep(p.forma)); writeFileSync(`.tmp/${nome}.brep`, k.toBREP(p.forma))
  writeFileSync(`.tmp/${nome}.json`, JSON.stringify({ volume: k.getVolume(p.forma), faces: p.faces.map((f, i) => ({ nome: nomes[i], area: k.getSurfaceArea(f), centro: p.centros[i], tipo: k.surfaceType(f) })) }, null, 1))
  console.error(`${nome}: ${nomes.length} faces: ${nomes.join(" | ")}`)
}
