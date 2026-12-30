/** Caso obrigatório 3: a referência é gravada na peça feita no OpenCASCADE 7.8.1 e procurada na peça refeita no 8.0.1. */
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { OcctKernel } from "occt-wasm"
import { casos } from "./casos.mjs"
import { chave, referenciar, resolver } from "./nomes.mjs"
import { montar } from "./peca.mjs"

const k = await OcctKernel.init()
const itens = casos.flatMap((caso) => [{}, ...caso.variantes].map((muda, i) => {
  const p = { ...caso.base, ...muda }
  return { caso, muda, base: i === 0, ops: caso.ops(p), pontos: Object.fromEntries(Object.entries(caso.alvos).map(([n, f]) => [n, f(p)])) }
}))
mkdirSync(".tmp", { recursive: true }); mkdirSync("resultados", { recursive: true })
writeFileSync(".tmp/entrada.json", JSON.stringify(itens.map(({ ops, pontos }) => ({ ops, pontos }))))
console.log(execFileSync(".venv/Scripts/python.exe", ["-I", "occt781.py", ".tmp/entrada.json", ".tmp/saida.json"], { encoding: "utf-8" }).trim())
const antigas = JSON.parse(readFileSync(".tmp/saida.json", "utf-8"))

const naFace = (peca, [x, y, z]) => { const p = k.makeVertex(x, y, z); return peca.faces.flatMap((f, i) => (k.distanceBetween(p, f) < 1e-6 ? [i] : [])) }
const lista = (peca) => peca.nomes.map(chave).sort().join("; ")
const conta = { certas: 0, perguntasCertas: 0, perguntas: 0, caladas: 0 }, diferentes = [], detalhes = []
let base = null
itens.forEach((item, i) => {
  const marca = k.checkpoint(), nova = montar(k, item.ops), velha = antigas[i], quem = `${item.caso.nome} ${JSON.stringify(item.muda)}`
  if (item.base) base = velha
  if (lista(nova) !== lista(velha) || JSON.stringify(nova.falhas.map((f) => f.op)) !== JSON.stringify(velha.falhas.map((f) => f.op))) {
    diferentes.push({ quem, "7.8.1": lista(velha), "8.0.1": lista(nova), falhas: [velha.falhas, nova.falhas] })
  }
  for (const [nome, ponto] of Object.entries(item.pontos)) {
    const antes = base.alvos[nome]
    if (antes?.length !== 1) { detalhes.push(`${quem} / ${nome}: sem ponto de partida único no 7.8.1`); continue }
    const onde = ponto ? naFace(nova, ponto) : [], certa = onde.length === 1 ? onde[0] : null, r = resolver(nova, referenciar(base, antes[0]))
    const nota = r.estado === "ok" ? (r.face === certa ? "certas" : "caladas") : certa === null ? "perguntasCertas" : "perguntas"
    conta[nota]++
    if (nota === "caladas" || nota === "perguntas") detalhes.push(`${nota}: ${quem} / ${nome}: ${r.motivo ?? ""}`)
  }
  k.releaseSince(marca)
})
console.log(`${itens.length} peças comparadas; nomes diferentes entre as versões em ${diferentes.length}`)
console.log(conta); detalhes.forEach((d) => console.log(" -", d)); diferentes.forEach((d) => console.log(" *", d))
writeFileSync("resultados/versoes.json", `${JSON.stringify({ pecas: itens.length, conta, diferentes, detalhes }, null, 1)}\n`)
