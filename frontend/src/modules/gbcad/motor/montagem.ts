/**
 * Monta a peça a partir da lista de operações, no OpenCASCADE do navegador (occt-wasm), e pede os nomes das faces a
 * `nomes.ts`. Guarda o estado depois de cada operação: mudar uma medida refaz só da operação alterada em diante.
 */
import { BooleanOp, type EvolutionData, type OcctKernel, type ShapeHandle } from "occt-wasm"

import { acompanhar, regioes, type Laco, type Regiao } from "./contornos"
import { chave, nomear, referenciar, resolver, type Entrada, type Historico, type PecaNomeada } from "./nomes"
import {
  Parada, parar, type Contorno, type EsbocoAberto, type EsbocoNaFace, type Extrusao, type FaceEscolhida, type Montada, type Motivo, type Operacao, type Plano, type PlanoBase,
  type Ponto, type Quadro, type Vetor,
} from "./tipos"

const L = 2147483647
/** O maior tamanho que uma peça pode ter, em mm: além disso o corte que atravessa tudo perde precisão. */
const MAIOR = 1e6

const v = ([x, y, z]: Vetor) => ({ x, y, z })
const deV = (p: { x: number; y: number; z: number }): Vetor => [p.x, p.y, p.z]
const soma = (a: Vetor, b: Vetor, k = 1): Vetor => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const vezes = (a: Vetor, k: number): Vetor => [a[0] * k, a[1] * k, a[2] * k]
const cruz = (a: Vetor, b: Vetor): Vetor => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const escalar = (a: Vetor, b: Vetor) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const tamanho = (a: Vetor) => Math.hypot(...a)
const no3d = (q: Quadro, [x, y]: Ponto): Vetor => soma(soma(q.o, q.x, x), q.y, y)
const no2d = (q: Quadro, p: Vetor): Ponto => { const d = soma(p, q.o, -1); return [escalar(d, q.x), escalar(d, q.y)] }

interface Peca extends PecaNomeada {
  forma: ShapeHandle
  faces: ShapeHandle[]
  /** Por aresta, na ordem do motor: as faces que se encontram nela. */
  arestas: number[][]
}

const BASES: Record<PlanoBase, { n: Vetor; x: Vetor }> = {
  frente: { n: [0, -1, 0], x: [1, 0, 0] }, topo: { n: [0, 0, 1], x: [1, 0, 0] }, direita: { n: [1, 0, 0], x: [0, 1, 0] },
}
const quadro = (o: Vetor, n: Vetor, x: Vetor): Quadro => ({ o, n, x, y: cruz(n, x) })
/** O eixo horizontal do esboço numa face: deitado, para o desenho ficar em pé como na tela. */
const deitado = (n: Vetor): Vetor => {
  const lado = cruz([0, 0, 1], n), t = tamanho(lado)
  return t < 1e-6 ? [1, 0, 0] : vezes(lado, 1 / t)
}

/** Lista que só calcula cada item quando alguém o lê: o centro da face custa caro e quase nunca decide o nome. */
const sobDemanda = <T>(n: number, conta: (i: number) => T): readonly T[] => new Proxy<T[]>(new Array<T>(n), {
  get: (l, i) => (typeof i === "string" && /^\d+$/.test(i) && Number(i) < n ? (l[Number(i)] ??= conta(Number(i))) : Reflect.get(l, i) as unknown),
})

function medir(k: OcctKernel, forma: ShapeHandle) {
  const faces = k.getSubShapes(forma, "face"), n = faces.length, { offsets, values } = k.ancestorsIndexed(forma, "edge", "face")
  const vizinhos = Array.from({ length: n }, () => new Set<number>()), arestas: number[][] = []
  for (let i = 0; i + 1 < offsets.length; i++) {
    const fs = [...values.slice(offsets[i], offsets[i + 1])]
    arestas.push(fs)
    for (const a of fs) for (const b of fs) if (a !== b) vizinhos[a]!.add(b)
  }
  return { faces, vizinhos: vizinhos.map((s) => [...s]), arestas, centros: sobDemanda(n, (i) => deV(k.getSurfaceCenterOfMass(faces[i]!))) }
}

function grupos(lista: number[]): [number, number, number[]][] {
  const saida: [number, number, number[]][] = []
  for (let i = 0; i < lista.length;) {
    const [e, s, n] = lista.slice(i, i + 3) as [number, number, number], ps: number[] = []
    for (let j = 0; j < n; j++) if (lista[i + 3 + 2 * j] === 4) ps.push(lista[i + 4 + 2 * j]!)
    saida.push([e, s, ps])
    i += 3 + 2 * n
  }
  return saida
}

const historico = (k: OcctKernel, ev: EvolutionData, formas: ShapeHandle[]): Historico => ({
  iguais: formas.map((s) => k.subShapesIndexed(ev.result, s, "face")), modificadas: grupos(ev.modifiedIndexed),
  deAresta: grupos(ev.edgeGeneratedIndexed), fundo: ev.firstShapeIndexed, topo: ev.lastShapeIndexed,
})
const hashes = (k: OcctKernel, s: ShapeHandle) => k.subShapeHashes(s, "face", L)

function fechar(k: OcctKernel, op: string, ev: EvolutionData, formas: ShapeHandle[], entradas: Entrada[], eixos: Peca["eixos"]): { peca: Peca; h: Historico } {
  const m = medir(k, ev.result), h = historico(k, ev, formas)
  return { peca: { forma: ev.result, nomes: nomear({ op, entradas, h, total: m.faces.length, vizinhos: m.vizinhos }), eixos, ...m }, h }
}

/** A face plana de uma região e, por aresta dela, a curva do esboço de onde veio. */
function perfil(k: OcctKernel, q: Quadro, r: Regiao): { face: ShapeHandle; curvas: (string | null)[] } {
  const p3 = (p: Ponto) => v(no3d(q, p))
  const fio = (l: Laco) => k.makeWire(l.trechos.map((t) => (
    t.tipo === "linha" ? k.makeLineEdge(p3(t.a), p3(t.b)) : t.tipo === "arco" ? k.makeArcEdge(p3(t.a), p3(t.meio), p3(t.b)) : k.makeCircleEdge(p3(t.c), v(q.n), t.r))))
  let face = k.makeFace(fio(r.fora))
  if (r.furos.length) face = k.addHolesInFace(face, r.furos.map(fio))
  // O meio de cada aresta diz de que curva ela veio: num círculo, a distância do centro.
  const alvos = [r.fora, ...r.furos].flatMap((l) => l.trechos).map((t) => ({
    curva: t.curva, reta: t.tipo === "linha", raio: t.tipo === "circulo" ? t.r : 0,
    p: no3d(q, t.tipo === "linha" ? [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2] : t.tipo === "arco" ? t.meio : t.c),
  }))
  const curvas = k.getSubShapes(face, "edge").map((e) => {
    const { first, last } = k.curveParameters(e), p = deV(k.curvePointAtParam(e, (first + last) / 2)), reta = k.curveType(e) === "line"
    let melhor: string | null = null, menor = 1e-5
    for (const a of alvos) {
      const d = Math.abs(tamanho(soma(p, a.p, -1)) - a.raio)
      if (a.reta === reta && d < menor) { melhor = a.curva; menor = d }
    }
    return melhor
  })
  return { face, curvas }
}

const caixaDe = (k: OcctKernel, forma: ShapeHandle): [Vetor, Vetor] => {
  const c = k.getBoundingBox(forma)
  return [[c.xmin, c.ymin, c.zmin], [c.xmax, c.ymax, c.zmax]]
}

/** De onde até onde a extrusão vai, ao longo da normal do esboço. O corte entra na peça; o resto sai dela. */
function alcance(k: OcctKernel, o: Extrusao, q: Quadro, peca: Peca | null): [number, number] {
  const sentido = (o.corta ? -1 : 1) * (o.inverter ? -1 : 1)
  if (o.fim === "tudo") {
    if (!o.corta || !peca) return parar("tudoSoNoCorte")
    const [a, b] = caixaDe(k, peca.forma)
    let longe = 0
    for (let i = 0; i < 8; i++) longe = Math.max(longe, sentido * escalar(soma([(i & 1 ? b : a)[0], (i & 2 ? b : a)[1], (i & 4 ? b : a)[2]], q.o, -1), q.n))
    if (longe <= 1e-6) parar("corteForaDaPeca")
    return [0, sentido * (longe + Math.max(1, 0.01 * longe))]
  }
  if (!(o.distancia > 0) || o.distancia > MAIOR) parar("distanciaInvalida")
  return o.fim === "meio" ? [-o.distancia / 2, o.distancia / 2] : [0, sentido * o.distancia]
}

export function planoNaPeca(k: OcctKernel, peca: Peca, face: number, xPedido: Vetor | null): Quadro | null {
  const f = peca.faces[face]!
  if (k.surfaceType(f) !== "plane") return null
  const { uMin, uMax, vMin, vMax } = k.uvBounds(f), n = deV(k.surfaceNormal(f, (uMin + uMax) / 2, (vMin + vMax) / 2))
  let x = xPedido ? soma(xPedido, n, -escalar(xPedido, n)) : deitado(n)
  // A face girou tanto que o eixo guardado ficou em pé sobre ela: volta ao deitado.
  if (tamanho(x) < 0.1) x = deitado(n)
  return quadro(vezes(n, escalar(peca.centros[face]!, n)), n, vezes(x, 1 / tamanho(x)))
}

/** As arestas retas e em arco de uma face, no plano dela. As de outra forma não servem de referência no esboço. */
function contornoDaFace(k: OcctKernel, peca: Peca, face: number, q: Quadro): Contorno[] {
  const alcas = k.getSubShapes(peca.forma, "edge"), porVizinha = new Map<string, { meio: Ponto; c: { tipo: "linha"; a: Ponto; b: Ponto } | { tipo: "circulo"; c: Ponto; r: number } | { tipo: "arco"; c: Ponto; a: Ponto; b: Ponto } | null }[]>()
  peca.arestas.forEach((fs, e) => {
    if (!fs.includes(face)) return
    const outra = fs.find((f) => f !== face)
    if (outra === undefined) return
    const { first, last } = k.curveParameters(alcas[e]!), ponto = (t: number) => no2d(q, deV(k.curvePointAtParam(alcas[e]!, first + (last - first) * t)))
    const tipo = k.curveType(alcas[e]!), a = ponto(0), meio = ponto(0.5), b = ponto(1)
    let c: { tipo: "linha"; a: Ponto; b: Ponto } | { tipo: "circulo"; c: Ponto; r: number } | { tipo: "arco"; c: Ponto; a: Ponto; b: Ponto } | null = null
    if (tipo === "line") c = { tipo: "linha", a, b }
    else if (tipo === "circle") {
      const p = ponto(1 / 3), s = ponto(2 / 3), volta = last - first > 2 * Math.PI - 1e-6
      const centro = volta ? centroDe(a, p, s) : centroDe(a, meio, b), r = Math.hypot(a[0] - centro[0], a[1] - centro[1])
      const antiHorario = (meio[0] - a[0]) * (b[1] - a[1]) - (meio[1] - a[1]) * (b[0] - a[0]) > 0
      c = volta ? { tipo: "circulo", c: centro, r } : { tipo: "arco", c: centro, a: antiHorario ? a : b, b: antiHorario ? b : a }
    }
    const nome = chave(peca.nomes[outra]!)
    porVizinha.set(nome, [...(porVizinha.get(nome) ?? []), { meio, c }])
  })
  return [...porVizinha].flatMap(([outra, lista]) => lista
    .sort((p, s) => (Math.abs(p.meio[0] - s.meio[0]) > 1e-3 ? p.meio[0] - s.meio[0] : p.meio[1] - s.meio[1]))
    .flatMap(({ c }, i) => (c ? [{ outra, i, n: lista.length, ...c }] : [])))
}

function centroDe(a: Ponto, b: Ponto, c: Ponto): Ponto {
  const [bx, by, cx, cy] = [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]], d = 2 * (bx * cy - by * cx), p = bx * bx + by * by, s = cx * cx + cy * cy
  return [a[0] + (cy * p - by * s) / d, a[1] + (bx * s - cx * p) / d]
}

interface Passo { chave: string; peca: Peca | null; quadro: Quadro | null; face: number | null; esboco: EsbocoAberto | null; falha: Motivo | null; aviso: Motivo | null; marca: number }

/** O nome da operação não muda a forma: renomear não refaz nada. */
const chaveDa = (o: Operacao) => JSON.stringify({ ...o, nome: "" })
const motivoDe = (e: unknown): Motivo => (e instanceof Parada ? e.motivo : { codigo: "motorFalhou", dados: { detalhe: String((e as Error)?.message ?? e).slice(0, 200) } })

export class Montagem {
  private readonly base: number
  private passos: Passo[] = []
  /** O estado que está na tela: é nele que se escolhem as faces. */
  private naTela: Peca | null = null

  constructor(private readonly k: OcctKernel, private readonly arquivo: (sha: string) => string | ArrayBuffer | undefined) {
    this.base = k.checkpoint()
  }

  /** Refaz o que mudou. `ate`: quantas operações aparecem na tela (as outras continuam prontas). */
  montar(operacoes: Operacao[], ate = operacoes.length): Montada {
    const recusadas = new Set<string>()
    let iguais = 0
    while (iguais < this.passos.length && iguais < operacoes.length && this.passos[iguais]!.chave === chaveDa(operacoes[iguais]!)) iguais++
    for (let de = iguais; ;) {
      this.voltar(de)
      for (const o of operacoes.slice(de)) this.passos.push(this.passo(o, this.passos.at(-1)?.peca ?? null, recusadas))
      // A validade é conferida no fim. Se a peça saiu inválida, a primeira operação que a estragou para e as outras seguem sem ela.
      const ultima = this.passos.at(-1)?.peca
      if (!ultima || this.k.isValid(ultima.forma)) break
      de = this.passos.findIndex((p) => p.peca && !this.k.isValid(p.peca.forma))
      if (recusadas.has(this.passos[de]!.chave)) break
      recusadas.add(this.passos[de]!.chave)
    }
    this.naTela = (ate > 0 && this.passos[Math.min(ate, this.passos.length) - 1]?.peca) || null
    return { operacoes: this.passos.map((p, i) => ({ id: operacoes[i]!.id, falha: p.falha, aviso: p.aviso })), peca: this.naTela && this.mostrar(this.naTela) }
  }

  private voltar(n: number) {
    this.passos.length = n
    this.k.releaseSince(n ? this.passos[n - 1]!.marca : this.base)
  }

  private passo(o: Operacao, antes: Peca | null, recusadas: Set<string>): Passo {
    const passo: Passo = { chave: chaveDa(o), peca: antes, quadro: null, face: null, esboco: null, falha: null, aviso: null, marca: 0 }
    try {
      if (o.suprimida) { /* fica na árvore, sem efeito */ }
      else if (o.tipo === "step") passo.peca = this.importar(o.id, o.arquivo, antes)
      else this.extrudar(o, antes, passo)
      if (recusadas.has(passo.chave)) { passo.peca = antes; passo.falha = { codigo: "pecaInvalida" }; passo.aviso = null }
    } catch (e) {
      // O motor inteiro caiu: não há estado bom para continuar, quem chamou começa outro.
      if (e instanceof WebAssembly.RuntimeError) throw e
      passo.peca = antes
      passo.falha = motivoDe(e)
      passo.aviso = null
    }
    passo.marca = this.k.checkpoint()
    return passo
  }

  private importar(id: string, sha: string, antes: Peca | null): Peca {
    if (antes) parar("stepSoNoComeco")
    const dados = this.arquivo(sha) ?? parar("arquivoAusente")
    let forma: ShapeHandle
    try { forma = this.k.importStep(dados) } catch { return parar("stepIlegivel") }
    const m = medir(this.k, forma)
    if (!m.faces.length || !this.k.getSubShapes(forma, "solid").length) parar("stepSemSolido")
    // Peça importada não tem esboço de origem: o nome é o arquivo, pelo conteúdo, e o número da face nele.
    return { forma, nomes: m.faces.map((_, i) => [`${id}@${sha.slice(0, 12)}/f${i}`]), eixos: {}, ...m }
  }

  private quadroDo(plano: Plano, antes: Peca | null): { quadro: Quadro; face: number | null; aviso: Motivo | null } {
    const afastar = (q: Quadro): Quadro => ({ ...q, o: soma(q.o, q.n, plano.afastamento) })
    if (plano.tipo === "base") {
      const { n, x } = BASES[plano.base]
      return { quadro: afastar(quadro([0, 0, 0], n, x)), face: null, aviso: null }
    }
    if (!antes) return parar("faceSumiu")
    const achado = resolver(antes, plano.face)
    if (achado.estado === "pergunta") throw new Parada(achado.motivo)
    const q = planoNaPeca(this.k, antes, achado.face, plano.x)
    return q ? { quadro: afastar(q), face: achado.face, aviso: achado.aviso } : parar("faceNaoPlana")
  }

  private extrudar(o: Extrusao, antes: Peca | null, passo: Passo) {
    const { k } = this, { quadro: q, face, aviso } = this.quadroDo(o.plano, antes)
    passo.quadro = q
    passo.face = face
    passo.aviso = aviso
    passo.esboco = { esboco: o.esboco, perdidas: [] }
    if (antes && face !== null && o.referencias.length) {
      passo.esboco = acompanhar(o.esboco, o.referencias, contornoDaFace(k, antes, face, q))
      if (passo.esboco.perdidas.length) passo.aviso = { codigo: "referenciasPerdidas", dados: { count: passo.esboco.perdidas.length } }
    }
    const partes = regioes(passo.esboco.esboco)
    if (o.corta && !antes) parar("corteSemPeca")
    const [de, ate] = alcance(k, o, q, antes), eixos = { [o.id]: [q.n, q.x, q.y] }
    const solidos = partes.map((r) => {
      const { face: plana, curvas } = perfil(k, q, r)
      const base = de ? k.translate(plana, ...vezes(q.n, de)) : plana
      const ev = k.extrudeWithHistory(base, ...vezes(q.n, ate - de), hashes(k, base), L)
      return fechar(k, o.id, ev, [base], [{ faces: [[]], aresta: (i) => (curvas[i] ? `lado(${curvas[i]})` : null) }], eixos).peca
    })
    const alvo = antes ?? solidos.shift()!
    if (!solidos.length) { passo.peca = alvo; return }
    const formas = [alvo, ...solidos].map((s) => s.forma)
    const ev = k.booleanOp(o.corta ? BooleanOp.Cut : BooleanOp.Fuse, [formas[0]!], formas.slice(1), {
      inputFaceHashes: formas.flatMap((s) => [...hashes(k, s)]), hashUpperBound: L, simplifyAngularTolerance: 1e-9,
    })
    const { peca, h } = fechar(k, o.id, ev, formas, [alvo, ...solidos].map((s) => ({ faces: s.nomes })), { ...alvo.eixos, ...eixos })
    if (!peca.faces.length) parar("corteTiraTudo")
    if (o.corta && !h.modificadas.some(([e]) => e === 0) && peca.faces.length === alvo.faces.length && h.iguais[0]!.every((p) => p >= 0)) passo.aviso = { codigo: "corteNaoToca" }
    passo.peca = peca
  }

  private mostrar(peca: Peca): NonNullable<Montada["peca"]> {
    const { k } = this, caixa = caixaDe(k, peca.forma), diagonal = tamanho(soma(caixa[1], caixa[0], -1)), corda = Math.min(1, Math.max(0.005, diagonal * 5e-4))
    const marca = k.checkpoint()
    const m = k.meshShape(peca.forma, { linearDeflection: corda, angularDeflection: 0.3 }), riscos = k.wireframe(peca.forma, { deflection: corda })
    const trechos = new Int32Array(m.faceGroupsIndexed!.length * 3)
    // Os grupos vêm em índices, três por triângulo, e não em triângulos como diz a documentação da biblioteca.
    m.faceGroupsIndexed!.forEach((face, i) => trechos.set([m.faceGroups![3 * i]! / 3, m.faceGroups![3 * i + 1]! / 3, face], 3 * i))
    const arestas: number[] = []
    for (let g = 0; g < riscos.edgeGroups.length; g += 3) {
      const de = riscos.edgeGroups[g]! / 3, n = riscos.edgeGroups[g + 1]! / 3
      for (let i = de; i + 1 < de + n; i++) for (let c = 0; c < 6; c++) arestas.push(riscos.points[3 * i + c]!)
    }
    const saida = {
      malha: { posicoes: m.positions.slice(), normais: m.normals.slice(), indices: m.indices.slice(), trechos, arestas: Float32Array.from(arestas) },
      faces: peca.faces.map((f, i) => ({ nome: chave(peca.nomes[i]!), tipo: k.surfaceType(f) })),
      caixa, volume: k.getVolume(peca.forma), corpos: k.getSubShapes(peca.forma, "solid").length,
    }
    k.releaseSince(marca)
    return saida
  }

  /** A face clicada na tela: a referência dela e, se for plana, o plano e o contorno para desenhar em cima. */
  face(i: number): FaceEscolhida | null {
    const peca = this.naTela
    if (!peca?.faces[i]) return null
    const q = planoNaPeca(this.k, peca, i, null)
    return { ref: referenciar(peca, i), tipo: this.k.surfaceType(peca.faces[i]), area: this.k.getSurfaceArea(peca.faces[i]), quadro: q, contorno: q ? contornoDaFace(this.k, peca, i, q) : [] }
  }

  /** O esboço de uma operação com as referências no lugar de agora, a face dele e as arestas dela. `null`: ela parou antes de ele valer. */
  esboco(i: number): EsbocoNaFace | null {
    const p = this.passos[i], antes = this.passos[i - 1]?.peca
    if (!p?.esboco) return null
    if (!antes || !p.quadro || p.face === null) return { ...p.esboco, contorno: [], face: null }
    return { ...p.esboco, contorno: contornoDaFace(this.k, antes, p.face, p.quadro), face: referenciar(antes, p.face) }
  }

  step(): string | null {
    const forma = this.passos.at(-1)?.peca?.forma
    return forma === undefined ? null : this.k.exportStep(forma)
  }
}
