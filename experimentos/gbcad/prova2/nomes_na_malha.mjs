/** Grava em STEP as peças da prova 1, com a ficha das faces, para conferir se o nome chega à malha. */
import { mkdirSync, writeFileSync } from "node:fs"
import { OcctKernel } from "../prova1/node_modules/occt-wasm/dist/index.js"
import { casos } from "../prova1/casos.mjs"
import { chave } from "../prova1/nomes.mjs"
import { montar } from "../prova1/peca.mjs"

const k = await OcctKernel.init(), lista = []
mkdirSync(".tmp/casos", { recursive: true })
casos.forEach((caso, c) => [{}, ...caso.variantes].forEach((muda, v) => {
  const marca = k.checkpoint(), p = montar(k, caso.ops({ ...caso.base, ...muda })), nome = `casos/c${c}_${v}`
  writeFileSync(`.tmp/${nome}.step`, k.exportStep(p.forma))
  writeFileSync(`.tmp/${nome}.json`, JSON.stringify({ volume: k.getVolume(p.forma), faces: p.faces.map((f, i) => ({ nome: chave(p.nomes[i]), area: k.getSurfaceArea(f), centro: p.centros[i] })) }))
  lista.push({ nome, titulo: `${caso.nome} ${JSON.stringify(muda)}` }); k.releaseSince(marca)
}))
writeFileSync(".tmp/casos/lista.json", JSON.stringify(lista))
