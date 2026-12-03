// node migration/gerar_ligacoes_automaticas.mjs <clone original>
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const origem = process.argv[2]
if (!origem) throw new Error("Informe o caminho do clone original.")
const codigo = readFileSync(join(origem, "components/prancheta_blocos/blocos.js"), "utf8")
function trecho(inicio, fim) {
  const de = codigo.indexOf(inicio)
  const ate = codigo.indexOf(fim, de)
  if (de < 0 || ate < 0) throw new Error(`O original mudou entre ${inicio} e ${fim}.`)
  return codigo.slice(de, ate)
}

// Executa as funções da prancheta original sobre o estado que seu SVG usaria.
const encaixar = new Function("e", "no", [
  trecho('const CONJUNTO = ', 'const DICA = '),
  trecho('  const nivel = ', '  const nomeDe = '),
  trecho('  const liga = ', '  function pedidoDeEdicao'),
  trecho('  function alcanca(', '  // ---- blocos'),
  'nivel().nos.push(no); ligarGrupo([no]); return nivel().fios',
].join("\n"))

const porta = (chave, tipo, rotulo = chave, dimensao = null, varias = false) => ({ chave, tipo, rotulo, dimensao, varias })
const secao = porta("secao", "secao")
const condicao = porta("condicao", "condicao")
const material = porta("material", "material")
const requisitos = porta("requisitos", "condicao", "Condições", null, true)
const momento = porta("momento", "valor", "M", "momento")
const torque = porta("torque", "valor", "T", "momento")
const bloco = (chave, entradas, saidas) => ({ chave, nome: chave, entradas, saidas })
const blocos = [
  bloco("resultado", [requisitos], []), bloco("critério", [secao, material], [condicao]),
  bloco("esforço", [secao], [secao]), bloco("seção", [], [secao]), bloco("material", [], [material]),
  bloco("medidor", [momento], []), bloco("momento", [], [momento]), bloco("torque", [], [torque]),
]
const catalogo = Object.fromEntries(blocos.map((b) => [b.chave, b]))
const sequencias = [
  ["seção", "critério", "esforço", "material", "resultado", "critério"],
  ["resultado", "critério", "material", "seção", "esforço"],
  ["torque", "medidor", "momento", "medidor"],
]
const cenarios = sequencias.map((tipos) => {
  const e = { raiz: { nos: [], fios: [] }, catalogo, caminho: [], lacos: [] }
  const passos = tipos.map((tipo, i) => {
    const no = { id: `n${i + 1}`, tipo }
    return { no, fios: structuredClone(encaixar(e, no)) }
  })
  return { nome: tipos.join(" → "), passos }
})
const commit = execFileSync("git", ["-C", origem, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()
writeFileSync(new URL("../fixtures/referencias/ligacoes_automaticas.json", import.meta.url),
  JSON.stringify({ commit, blocos, cenarios }, null, 2) + "\n")
