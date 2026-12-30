/** Monta a peça a partir da lista de operações, no occt-wasm, e pede os nomes a `nomes.mjs`. */
import { createHash } from "node:crypto"
import { BooleanOp } from "occt-wasm"
import { chave, nomear } from "./nomes.mjs"

const L = 2147483647
const v = ([x, y, z]) => ({ x, y, z })
const soma = (a, b, k = 1) => a.map((x, i) => x + k * b[i])
const vezes = (a, k) => a.map((x) => x * k)
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const escalar = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const distancia = (a, b) => Math.hypot(...soma(a, b, -1))

/** Retângulo com os quatro lados nomeados: a (embaixo), b (direita), c (em cima), d (esquerda). */
export const ret = (x0, y0, x1, y1) => ({ linhas: [["a", x0, y0], ["b", x1, y0], ["c", x1, y1], ["d", x0, y1]] })
export const poligono = (...linhas) => ({ linhas })
export const circulo = (nome, x, y, r) => ({ circulo: nome, x, y, r })

function perfil(k, plano, contornos) {
  const no3d = (x, y) => soma(soma(plano.o, plano.x, x), plano.y, y)
  const meios = []
  const fios = contornos.map((c) => {
    if (c.circulo) {
      meios.push([c.circulo, no3d(c.x, c.y), c.r])
      return k.makeWire([k.makeCircleEdge(v(no3d(c.x, c.y)), v(plano.n), c.r)])
    }
    const pontos = c.linhas.map(([, x, y]) => no3d(x, y))
    return k.makeWire(c.linhas.map(([nome], i) => {
      const a = pontos[i], b = pontos[(i + 1) % pontos.length]
      meios.push([nome, vezes(soma(a, b), 0.5), 0])
      return k.makeLineEdge(v(a), v(b))
    }))
  })
  let face = k.makeFace(fios[0])
  if (fios.length > 1) face = k.addHolesInFace(face, fios.slice(1))
  const nomes = k.getSubShapes(face, "edge").map((e) => {
    const { first, last } = k.curveParameters(e), m = k.curvePointAtParam(e, (first + last) / 2), p = [m.x, m.y, m.z]
    return meios.reduce((melhor, [nome, meio, r]) => {
      const d = Math.abs(distancia(p, meio) - r)
      return d < melhor[1] ? [nome, d] : melhor
    }, [null, 1e-6])[0]
  })
  return { face, nomes }
}

const grupos = (lista) => {
  const saida = []
  for (let i = 0; i < lista.length;) {
    const [e, s, n] = lista.slice(i, i + 3), ps = []
    for (let j = 0; j < n; j++) if (lista[i + 3 + 2 * j] === 4) ps.push(lista[i + 4 + 2 * j])
    saida.push([e, s, ps]); i += 3 + 2 * n
  }
  return saida
}

/** Lista que só calcula cada item quando alguém o lê: o centro da face custa caro e quase nunca decide o nome. */
const sobDemanda = (n, conta) => new Proxy(new Array(n).fill(null), {
  get: (l, i) => (typeof i === "string" && /^\d+$/.test(i) && i < n ? (l[i] ??= conta(Number(i))) : Reflect.get(l, i)),
})

function medir(k, forma) {
  const faces = k.getSubShapes(forma, "face"), n = faces.length, { offsets, values } = k.ancestorsIndexed(forma, "edge", "face")
  const vizinhos = Array.from({ length: n }, () => new Set()), arestas = []
  for (let i = 0; i + 1 < offsets.length; i++) {
    const fs = [...values.slice(offsets[i], offsets[i + 1])]
    arestas.push(fs)
    for (const a of fs) for (const b of fs) if (a !== b) vizinhos[a].add(b)
  }
  const centros = sobDemanda(n, (i) => { const c = k.getSurfaceCenterOfMass(faces[i]); return [c.x, c.y, c.z] })
  return { faces, vizinhos: vizinhos.map((s) => [...s]), arestas, centros }
}

const historico = (k, ev, entradas) => ({
  iguais: entradas.map((s) => k.subShapesIndexed(ev.result, s, "face")), modificadas: grupos(ev.modifiedIndexed), deFace: grupos(ev.generatedIndexed),
  deAresta: grupos(ev.edgeGeneratedIndexed), fundo: ev.firstShapeIndexed, topo: ev.lastShapeIndexed,
})
const hashes = (k, s) => k.subShapeHashes(s, "face", L)

function fechar(k, op, ev, formas, entradas, eixos) {
  const m = medir(k, ev.result)
  const nomes = nomear({ op, entradas, h: historico(k, ev, formas), total: m.faces.length, vizinhos: m.vizinhos })
  return { forma: ev.result, nomes, eixos, ...m }
}

function extrudar(k, o, plano) {
  const { face, nomes } = perfil(k, plano, o.esboco), de = o.de ?? 0
  const base = de ? k.translate(face, ...vezes(plano.n, de)) : face
  const ev = k.extrudeWithHistory(base, ...vezes(plano.n, o.ate - de), hashes(k, base), L)
  return fechar(k, o.id, ev, [base], [{ faces: [[]], aresta: (i) => (nomes[i] ? `lado(${nomes[i]})` : null) }], { [o.id]: [plano.n, plano.x, plano.y] })
}

/** As arestas entre duas origens. Se a quantidade não é a esperada, a operação para e pergunta. */
function acharArestas(peca, refs) {
  return refs.flatMap(({ entre: [a, b], n = 1 }, i) => {
    const achadas = peca.arestas.flatMap((fs, e) => {
      const ns = fs.map((f) => chave(peca.nomes[f]))
      return fs.length === 2 && ((ns[0] === a && ns[1] === b) || (ns[0] === b && ns[1] === a)) ? [e] : []
    })
    if (achadas.length !== n) throw new Error(`pergunta: esperava ${n} aresta(s) entre ${a} e ${b} e achei ${achadas.length}`)
    return achadas.map((e) => [e, `a${i}`])
  })
}

function planoDe(peca, k, p) {
  if (!p.sobre) return { ...p, y: cruz(p.n, p.x) }
  const i = peca.nomes.flatMap((n, j) => (chave(n) === p.sobre ? [j] : []))
  if (i.length !== 1 || k.surfaceType(peca.faces[i[0]]) !== "plane") throw new Error(`pergunta: o plano do esboço (${p.sobre}) tem ${i.length} face(s)`)
  const { uMin, vMin } = k.uvBounds(peca.faces[i[0]]), n = k.surfaceNormal(peca.faces[i[0]], uMin, vMin), normal = [n.x, n.y, n.z]
  return { o: vezes(normal, escalar(peca.centros[i[0]], normal)), x: p.x, n: normal, y: cruz(normal, p.x) }
}

export const XY = { o: [0, 0, 0], x: [1, 0, 0], n: [0, 0, 1] }
export const XZ = { o: [0, 0, 0], x: [1, 0, 0], n: [0, -1, 0] }

/** A aparência de cada face, usada só para propor pares entre duas revisões de um arquivo importado. */
export const aparencia = (k, peca) => peca.faces.map((f, i) => {
  const { uMin, uMax, vMin, vMax } = k.uvBounds(f), n = k.surfaceNormal(f, (uMin + uMax) / 2, (vMin + vMax) / 2)
  return { tipo: k.surfaceType(f), area: k.getSurfaceArea(f), centro: peca.centros[i], normal: [n.x, n.y, n.z] }
})

/**
 * Refaz a peça. Operação que falha fica com o motivo, e as seguintes partem do último estado bom.
 * A validade é conferida no fim. Só se a peça sair inválida ela é refeita conferindo cada operação, para achar a culpada.
 */
export function montar(k, operacoes, inicio = null) {
  const peca = refazer(k, operacoes, inicio, false)
  return k.isValid(peca.forma) ? peca : refazer(k, operacoes, inicio, true)
}

function refazer(k, operacoes, inicio, conferir) {
  let peca = inicio
  const falhas = []
  for (const o of operacoes) {
    try {
      if (o.tipo === "step") {
        // Peça importada não tem esboço de origem: o nome é o arquivo (pelo conteúdo) e o número da face nele.
        const forma = k.importStep(o.dados), m = medir(k, forma), arquivo = createHash("sha256").update(o.dados).digest("hex").slice(0, 12)
        peca = { forma, nomes: m.faces.map((_, i) => [`${o.id}@${arquivo}/f${i}`]), eixos: {}, ...m }
      } else if (o.tipo === "filete" || o.tipo === "chanfro") {
        const escolhidas = acharArestas(peca, o.arestas), alcas = k.getSubShapes(peca.forma, "edge"), nome = new Map(escolhidas)
        const entrada = { faces: peca.nomes, aresta: (i) => nome.get(i) ?? `prolongado(${peca.arestas[i].map((f) => chave(peca.nomes[f])).sort().join(" & ")})` }
        const conta = o.tipo === "filete" ? "filletWithHistory" : "chamferWithHistory"
        const ev = k[conta](peca.forma, escolhidas.map(([e]) => alcas[e]), o.raio, hashes(k, peca.forma), L)
        if (conferir && !k.isValid(ev.result)) throw new Error("a operação gerou uma peça inválida")
        peca = fechar(k, o.id, ev, [peca.forma], [entrada], peca.eixos)
      } else {
        const ferramenta = extrudar(k, o, planoDe(peca, k, o.plano ?? XY))
        if (!peca) { peca = ferramenta; continue }
        const ev = k.booleanOp(o.corta ? BooleanOp.Cut : BooleanOp.Fuse, [peca.forma], [ferramenta.forma], {
          inputFaceHashes: [...hashes(k, peca.forma), ...hashes(k, ferramenta.forma)], hashUpperBound: L, simplifyAngularTolerance: 1e-9,
        })
        if (conferir && !k.isValid(ev.result)) throw new Error("a operação gerou uma peça inválida")
        peca = fechar(k, o.id, ev, [peca.forma, ferramenta.forma], [{ faces: peca.nomes }, { faces: ferramenta.nomes }],
          { ...peca.eixos, ...ferramenta.eixos })
      }
    } catch (e) {
      falhas.push({ op: o.id, motivo: String(e?.message ?? e) })
      if (!peca) throw e
    }
  }
  return { ...peca, falhas }
}
