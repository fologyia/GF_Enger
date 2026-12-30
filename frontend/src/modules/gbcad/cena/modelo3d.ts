/** Os objetos da peça na cena: a chapa das faces, os riscos das arestas, o realce e os três planos. */
import {
  AmbientLight, Box3, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer,
} from "three"

import { liberarCena } from "@/components/cena-3d/geometria"

import { PLANOS, type Malha, type PlanoBase, type Vetor } from "../motor/tipos"

export const DIRECOES = { iso: [1, -1.1, 0.85], front: [0, -1, 0], top: [0, -0.0001, 1], right: [1, 0, 0], back: [-1, 1.1, 0.85] } as const satisfies Record<string, Vetor>
export type Vista = keyof typeof DIRECOES

/** Os planos como o motor os define: a normal de cada um e a cor do eixo que ela segue. */
const DOS_PLANOS: Record<PlanoBase, { cor: string; gira: (m: Mesh) => void }> = {
  frente: { cor: "#2fa866", gira: (m) => { m.rotation.x = Math.PI / 2 } },
  topo: { cor: "#3f82e8", gira: () => undefined },
  direita: { cor: "#e0484f", gira: (m) => { m.rotation.y = Math.PI / 2 } },
}

export const limitesDe = (caixa: [Vetor, Vetor] | null) => (caixa ? new Box3(new Vector3(...caixa[0]), new Vector3(...caixa[1])) : new Box3(new Vector3(-50, -50, -50), new Vector3(50, 50, 50)))

function solido(malha: Malha) {
  const g = new BufferGeometry()
  g.setAttribute("position", new BufferAttribute(malha.posicoes, 3))
  g.setAttribute("normal", new BufferAttribute(malha.normais, 3))
  g.setIndex(new BufferAttribute(malha.indices, 1))
  const peca = new Mesh(g, new MeshStandardMaterial({ color: "#a9b9cb", metalness: 0.25, roughness: 0.55, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
  const linhas = new BufferGeometry()
  linhas.setAttribute("position", new BufferAttribute(malha.arestas, 3))
  const riscos = new LineSegments(linhas, new LineBasicMaterial({ color: "#1c2735" }))
  return { peca, riscos }
}

/** Os índices dos triângulos das faces pedidas. */
function daFace(malha: Malha, faces: ReadonlySet<number>): Uint32Array {
  const partes: Uint32Array[] = []
  for (let t = 0; t < malha.trechos.length; t += 3) {
    if (faces.has(malha.trechos[t + 2]!)) partes.push(malha.indices.subarray(3 * malha.trechos[t]!, 3 * (malha.trechos[t]! + malha.trechos[t + 1]!)))
  }
  const saida = new Uint32Array(partes.reduce((n, p) => n + p.length, 0))
  let onde = 0
  for (const p of partes) { saida.set(p, onde); onde += p.length }
  return saida
}

/** A face de um triângulo da malha. */
export function faceDoTriangulo(malha: Malha, triangulo: number): number | null {
  for (let t = 0; t < malha.trechos.length; t += 3) {
    if (triangulo >= malha.trechos[t]! && triangulo < malha.trechos[t]! + malha.trechos[t + 1]!) return malha.trechos[t + 2]!
  }
  return null
}

function luzes() {
  const luz = new DirectionalLight("#ffffff", 2.7)
  return { luz, ambiente: new AmbientLight("#ffffff", 1.3) }
}

/** A luz vem do alto, à esquerda de quem olha: cada lado da peça fica num tom. */
export function iluminar(luz: DirectionalLight, direcao: Vector3) {
  const lado = new Vector3(-direcao.y, direcao.x, 0)
  if (lado.lengthSq() < 1e-6) lado.set(1, 0, 0)
  lado.normalize()
  luz.position.copy(direcao).addScaledVector(lado, -0.75).addScaledVector(new Vector3().crossVectors(direcao, lado), 0.55)
}

/** A cena que fica montada; a peça entra e sai dela a cada mudança. */
export function montarModelo() {
  const cena = new Scene(), { luz, ambiente } = luzes(), planos = new Group()
  cena.add(luz, ambiente, planos)
  const doPlano = new Map<Mesh, PlanoBase>()
  for (const nome of PLANOS) {
    const { cor, gira } = DOS_PLANOS[nome]
    const folha = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: cor, transparent: true, opacity: 0.16, side: DoubleSide, depthWrite: false }))
    gira(folha)
    const m = 0.5
    const contorno = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([-m, -m, 0, m, -m, 0, m, -m, 0, m, m, 0, m, m, 0, -m, m, 0, -m, m, 0, -m, -m, 0]), 3))
    folha.add(new LineSegments(contorno, new LineBasicMaterial({ color: cor })))
    planos.add(folha)
    doPlano.set(folha, nome)
  }
  let atual: { malha: Malha; peca: Mesh; riscos: LineSegments; realces: Mesh[] } | null = null
  const limparRealces = () => {
    for (const r of atual?.realces ?? []) { cena.remove(r); r.geometry.dispose(); (r.material as MeshBasicMaterial).dispose() }
    if (atual) atual.realces = []
  }
  const tirar = () => {
    if (!atual) return
    limparRealces()
    for (const o of [atual.peca, atual.riscos]) { cena.remove(o); o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose() }
    atual = null
  }
  return {
    cena, luz, planos,
    trocar(malha: Malha | null) {
      tirar()
      if (!malha) return
      atual = { malha, ...solido(malha), realces: [] }
      cena.add(atual.peca, atual.riscos)
    },
    /** `forte`: a face escolhida; `leve`: as faces que a operação selecionada criou. */
    realcar(forte: ReadonlySet<number>, leve: ReadonlySet<number>, cor: string) {
      limparRealces()
      if (!atual) return
      for (const [faces, opacidade] of [[leve, 0.18], [forte, 0.75]] as const) {
        if (!faces.size) continue
        const g = new BufferGeometry()
        g.setAttribute("position", atual.peca.geometry.getAttribute("position"))
        g.setIndex(new BufferAttribute(daFace(atual.malha, faces), 1))
        const r = new Mesh(g, new MeshBasicMaterial({ color: new Color(cor), transparent: true, opacity: opacidade, side: DoubleSide, depthWrite: false }))
        r.renderOrder = 1
        atual.realces.push(r)
        cena.add(r)
      }
    },
    /** Os planos um pouco maiores do que a peça, em volta da origem dela. */
    medirPlanos(limites: Box3) {
      const lado = 2.3 * Math.max(...limites.min.toArray().map(Math.abs), ...limites.max.toArray().map(Math.abs), 1e-3)
      for (const folha of planos.children) folha.scale.setScalar(lado)
      return lado
    },
    peca: () => atual?.peca ?? null,
    planoDe: (m: Mesh) => doPlano.get(m) ?? null,
    folhas: () => [...doPlano.keys()],
    liberar: () => { tirar(); liberarCena(cena) },
  }
}

/** O centro e a meia altura que enquadram os pontos olhados de uma direção. */
export function enquadrar(pontos: Float32Array, direcao: Vetor, aspecto: number): { alvo: Vector3; alcance: number } {
  const d = new Vector3(...direcao).normalize(), lado = new Vector3().crossVectors(new Vector3(0, 0, 1), d).normalize(), alto = new Vector3().crossVectors(d, lado)
  const faixa = [lado, alto, d].map((eixo) => {
    let menor = Infinity, maior = -Infinity
    for (let i = 0; i + 2 < pontos.length; i += 3) {
      const v = pontos[i]! * eixo.x + pontos[i + 1]! * eixo.y + pontos[i + 2]! * eixo.z
      if (v < menor) menor = v
      if (v > maior) maior = v
    }
    return [menor, maior] as const
  }) as unknown as [readonly [number, number], readonly [number, number], readonly [number, number]]
  const alvo = new Vector3()
  ;[lado, alto, d].forEach((eixo, i) => alvo.addScaledVector(eixo, (faixa[i]![0] + faixa[i]![1]) / 2))
  return { alvo, alcance: Math.max((faixa[1][1] - faixa[1][0]) / 2, (faixa[0][1] - faixa[0][0]) / 2 / aspecto, 1e-3) }
}

/** A foto da lista: a peça sozinha, em perspectiva isométrica, com fundo branco. Vem em base64, sem o cabeçalho. */
export function fotografar(malha: Malha): string {
  const [largura, altura] = [560, 420]
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  const cena = new Scene(), { luz, ambiente } = luzes(), { peca, riscos } = solido(malha)
  try {
    const direcao = new Vector3(...DIRECOES.iso).normalize(), { alvo, alcance } = enquadrar(malha.posicoes, DIRECOES.iso, largura / altura)
    peca.geometry.computeBoundingSphere()
    const raio = peca.geometry.boundingSphere!.radius, meia = 1.14 * alcance
    const camera = new OrthographicCamera(-meia * largura / altura, meia * largura / altura, meia, -meia, raio * 0.01, raio * 10)
    camera.up.set(0, 0, 1)
    camera.position.copy(alvo).addScaledVector(direcao, raio * 4)
    camera.lookAt(alvo)
    iluminar(luz, direcao)
    cena.background = new Color("#ffffff")
    cena.add(luz, ambiente, peca, riscos)
    renderer.setSize(largura, altura, false)
    renderer.render(cena, camera)
    return renderer.domElement.toDataURL("image/webp", 0.86).split(",")[1] ?? ""
  } finally {
    for (const o of [peca, riscos]) { o.geometry.dispose(); (o.material as MeshStandardMaterial).dispose() }
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
