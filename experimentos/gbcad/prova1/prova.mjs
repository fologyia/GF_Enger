/** Roda as peças, compara com a verdade geométrica e, se houver uma cópia do Whittle, com o método dele. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { OcctKernel } from "occt-wasm"
import { casos } from "./casos.mjs"
import { chave, referenciar, resolver } from "./nomes.mjs"
import { montar } from "./peca.mjs"

const k = await OcctKernel.init()

/** O método do Whittle é o dele mesmo: o arquivo `refs.ts` da cópia baixada, sem mudança. Não é guardado aqui (MPL-2.0). */
async function metodoDoWhittle() {
  if (!process.env.WHITTLE) return null
  mkdirSync(".tmp", { recursive: true })
  writeFileSync(".tmp/refs.ts", readFileSync(`${process.env.WHITTLE}/packages/kernel/src/refs.ts`))
  return import(pathToFileURL(`${process.cwd()}/.tmp/refs.ts`).href)
}
const whittle = await metodoDoWhittle()

const aparencia = (peca) => peca.faces.map((f, i) => {
  const c = peca.centros[i]; let n = [0, 0, 1]
  try { const { u, v } = k.uvFromPoint(f, { x: c[0], y: c[1], z: c[2] }), s = k.surfaceNormal(f, u, v); n = [s.x, s.y, s.z] } catch { /* como no Whittle */ }
  return { center: c, normal: n, surface: k.surfaceType(f), area: k.getSurfaceArea(f) }
})
const naFace = (peca, [x, y, z]) => {
  const p = k.makeVertex(x, y, z)
  return peca.faces.flatMap((f, i) => (k.distanceBetween(p, f) < 1e-6 ? [i] : []))
}
const topologia = (peca) => peca.nomes.map((n, i) => `${chave(n)}<${peca.vizinhos[i].map((v) => chave(peca.nomes[v])).sort().join(",")}>`).sort().join(";")

const placar = () => ({ certas: 0, perguntasCertas: 0, perguntasPorTopologia: 0, perguntasATroco: 0, caladas: 0 })
const nosso = placar(), dele = placar(), linhas = [], problemas = []
let semExplicacao = 0

const julgar = (quem, r, certa, mudou) => {
  const tipo = r.estado === "ok" ? (certa !== null && r.face === certa ? "certas" : "caladas")
    : certa === null ? "perguntasCertas" : mudou ? "perguntasPorTopologia" : "perguntasATroco"
  quem[tipo]++
  return tipo
}

for (const caso of casos) {
  const marca = k.checkpoint(), inicial = montar(k, caso.ops(caso.base))
  if (inicial.falhas.length) problemas.push(`${caso.nome}: a peça de partida falhou: ${JSON.stringify(inicial.falhas)}`)
  const refs = Object.entries(caso.alvos).map(([nome, ponto]) => {
    const onde = naFace(inicial, ponto(caso.base))
    if (onde.length !== 1) { problemas.push(`${caso.nome} / ${nome}: o ponto de partida cai em ${onde.length} faces`); return null }
    return { nome, ponto, ref: referenciar(inicial, onde[0]), cara: aparencia(inicial)[onde[0]] }
  }).filter(Boolean)
  const assinatura = topologia(inicial)
  for (const muda of caso.variantes) {
    const p = { ...caso.base, ...muda }, peca = montar(k, caso.ops(p)), mudou = topologia(peca) !== assinatura || peca.falhas.length > 0
    semExplicacao += peca.nomes.filter((n) => chave(n).includes("sem-explicacao")).length
    const caras = whittle ? aparencia(peca) : null
    for (const { nome, ponto, ref, cara } of refs) {
      const alvo = ponto(p), onde = alvo ? naFace(peca, alvo) : []
      if (alvo && onde.length !== 1 && !peca.falhas.length) problemas.push(`${caso.nome} ${JSON.stringify(muda)} / ${nome}: o ponto cai em ${onde.length} faces`)
      const certa = onde.length === 1 ? onde[0] : null, r = resolver(peca, ref), nota = julgar(nosso, r, certa, mudou)
      let w = ""
      if (whittle) {
        const res = whittle.resolveFace({ faces: peca.faces.map((_, i) => i) }, cara, caras)
        w = julgar(dele, res && !res.uncertain ? { estado: "ok", face: res.item } : { estado: "pergunta" }, certa, mudou)
      }
      linhas.push({ peca: caso.nome, muda: JSON.stringify(muda), face: nome, nosso: nota, motivo: r.motivo ?? r.aviso ?? "", whittle: w,
        falha: peca.falhas.map((f) => `${f.op}: ${f.motivo}`).join("; ") })
    }
  }
  k.releaseSince(marca)
}

console.log(`${casos.length} peças, ${casos.reduce((s, c) => s + c.variantes.length, 0)} mudanças de cota, ${linhas.length} faces conferidas`)
console.log("nosso  ", nosso); if (whittle) console.log("whittle", dele)
console.log("faces sem explicação:", semExplicacao, "| problemas na prova:", problemas.length); problemas.forEach((p) => console.log("  !", p))
for (const l of linhas) if (["caladas", "perguntasATroco"].includes(l.nosso) || process.argv.includes("--tudo")) console.log(" -", l)
mkdirSync("resultados", { recursive: true })
writeFileSync("resultados/nomes.json", `${JSON.stringify({ nosso, whittle: whittle ? dele : null, semExplicacao, problemas, linhas }, null, 1)}\n`)
process.exitCode = problemas.length || nosso.caladas || nosso.perguntasATroco ? 1 : 0
