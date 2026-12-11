import {
  ArrowHelper, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide,
  ExtrudeGeometry, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Shape, ShapeUtils, Vector2, Vector3, type Intersection, type Material, type Object3D,
} from "three"

import type { components } from "@/types/api"

export type DadosDaCena = components["schemas"]["CenaParaVisualizar"]
type Cena = DadosDaCena["cena"]

export type Rotulo = { ponto: Vector3; texto: string; cor?: string }
export type ElementoDaCena = { nome: string; grupo: string; perfil?: string; destacar: (ativo: boolean) => void }
type Identificar = (hit: Intersection) => ElementoDaCena | undefined

const COR_DA_SELECAO = new Color("#ffbe43")
const COR_APOIO = new Color("#7a8a9a")
const EPS = 1e-6

function colocarRotulo(rotulos: Rotulo[], ponto: Vector3, texto: string, cor?: string) {
  if (texto) rotulos.push({ ponto, texto, cor })
}

function adicionarBarras(dados: DadosDaCena, grupo: Group, selecao: Map<Object3D, Identificar>, rotulos: Rotulo[]) {
  const lotes = dados.perfis.map(() => new Array<{ barra: Cena["barras"][number]; pose: Matrix4 }>())
  const pontas: Vector3[] = []
  const cores: number[] = []
  const barrasLineares: ElementoDaCena[] = []
  for (const [i, barra] of dados.cena.barras.entries()) {
    const [nome, inicio, fim, , , corDaBarra, rotulo, destaque, categoria] = barra
    const a = new Vector3(...inicio)
    const b = new Vector3(...fim)
    const eixo = b.clone().sub(a)
    if (eixo.lengthSq() <= EPS * EPS) continue
    colocarRotulo(rotulos, a.clone().lerp(b, 0.5), rotulo, corDaBarra)
    const varredura = dados.varreduras[i]
    if (varredura) {
      // O núcleo usa mesa × alma = −eixo. Espelhar a abscissa mantém a base dextrógira.
      const pose = new Matrix4().makeBasis(
        new Vector3(...varredura.mesa).negate(), new Vector3(...varredura.alma), eixo,
      ).setPosition(a)
      lotes[varredura.perfil]?.push({ barra, pose })
    } else {
      const indice = pontas.length
      const original = destaque ? COR_DA_SELECAO : new Color(corDaBarra)
      pontas.push(a, b)
      original.toArray(cores, indice * 3)
      original.toArray(cores, (indice + 1) * 3)
      barrasLineares.push({
        nome, grupo: categoria,
        destacar: (ativo) => {
          const c = ativo ? COR_DA_SELECAO : original
          atributoDasCores.setXYZ(indice, c.r, c.g, c.b)
          atributoDasCores.setXYZ(indice + 1, c.r, c.g, c.b)
          atributoDasCores.needsUpdate = true
        },
      })
    }
  }
  const atributoDasCores = new BufferAttribute(new Float32Array(cores), 3)
  if (pontas.length) {
    const geometria = new BufferGeometry().setFromPoints(pontas).setAttribute("color", atributoDasCores)
    const linhas = new LineSegments(geometria, new LineBasicMaterial({ vertexColors: true }))
    grupo.add(linhas)
    selecao.set(linhas, ({ index }) => index == null ? undefined : barrasLineares[Math.floor(index / 2)])
  }
  const material = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.85 })
  let solidas = 0
  for (const [i, contorno] of dados.perfis.entries()) {
    const lote = lotes[i]
    if (!lote?.length) continue
    const forma = new Shape(contorno.map(([x, y]) => new Vector2(-x, y)))
    const geometria = new ExtrudeGeometry(forma, { depth: 1, bevelEnabled: false })
    // ExtrudeGeometry agrupa capas e laterais. Um material só precisa de uma chamada por perfil.
    geometria.clearGroups()
    const malha = new InstancedMesh(geometria, material, lote.length)
    const membros = lote.map(({ barra, pose }, indice) => {
      malha.setMatrixAt(indice, pose)
      const original = barra[7] ? COR_DA_SELECAO : new Color(barra[5])
      malha.setColorAt(indice, original)
      return {
        nome: barra[0], grupo: barra[8], perfil: barra[3]?.[0],
        destacar: (ativo: boolean) => {
          malha.setColorAt(indice, ativo ? COR_DA_SELECAO : original)
          if (malha.instanceColor) malha.instanceColor.needsUpdate = true
        },
      }
    })
    malha.computeBoundingSphere()
    grupo.add(malha)
    selecao.set(malha, ({ instanceId }) => instanceId == null ? undefined : membros[instanceId])
    solidas += lote.length
  }
  if (!solidas) material.dispose()
  return solidas
}

function adicionarPaineis(dados: DadosDaCena, grupo: Group, selecao: Map<Object3D, Identificar>) {
  for (const [i, [nome, pontos, cor, opacidade, categoria, sombra = true]] of dados.cena.paineis.entries()) {
    const normal = dados.normais_dos_paineis[i]
    if (!normal || pontos.length < 3) continue
    const n = new Vector3(...normal)
    const referencia = Math.abs(n.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0)
    const u = referencia.cross(n).normalize()
    const v = n.clone().cross(u)
    const vertices = pontos.map((q) => new Vector3(...q))
    const faces = ShapeUtils.triangulateShape(vertices.map((q) => new Vector2(q.dot(u), q.dot(v))), [])
    const geometria = new BufferGeometry().setFromPoints(vertices).setIndex(faces.flat())
    geometria.computeVertexNormals()
    const opaco = opacidade >= 1
    const parametros = { color: cor, opacity: Math.max(0.05, opacidade), transparent: !opaco, depthWrite: opaco, side: DoubleSide }
    const material = sombra ? new MeshStandardMaterial(parametros) : new MeshBasicMaterial(parametros)
    const malha = new Mesh(geometria, material)
    const alvo = { nome, grupo: categoria, destacar: (ativo: boolean) => material.color.set(ativo ? COR_DA_SELECAO : cor) }
    grupo.add(malha)
    selecao.set(malha, () => alvo)
  }
}

function adicionarForcas(cena: Cena, tamanho: number, grupo: Group, rotulos: Rotulo[]) {
  const referencia = 0.16 * tamanho
  const maiorForca = cena.setas.reduce((max, seta) => seta[7] == null ? Math.max(max, new Vector3(...seta[1]).length()) : max, 0) || 1
  const maiorCarga = cena.distribuidas.reduce((max, carga) => Math.max(max, new Vector3(...carga[2]).length()), 0) || 1
  const desenhoDaSeta = (direcao: Vector3, inicio: Vector3, comprimento: number, cor: string, larga = false) => {
    if (comprimento <= EPS) return
    const cabeca = Math.min(comprimento * 0.32, tamanho * 0.025)
    grupo.add(new ArrowHelper(direcao, inicio, comprimento, cor, cabeca, cabeca * (larga ? 1.5 : 0.85)))
  }
  for (const [ponto, vetor, rotulo, cor, reacao, , larga, relativo] of cena.setas) {
    const direcao = new Vector3(...vetor)
    const forca = direcao.length()
    if (forca <= EPS) continue
    direcao.normalize()
    const comprimento = relativo == null ? referencia * (0.35 + 0.65 * forca / maiorForca) : relativo * tamanho
    const p = new Vector3(...ponto)
    const afastamento = reacao ? 0.04 * tamanho : 0
    const cauda = p.clone().addScaledVector(direcao, reacao ? afastamento : -comprimento)
    desenhoDaSeta(direcao, cauda, comprimento - afastamento, cor, larga)
    colocarRotulo(rotulos, reacao ? p.addScaledVector(direcao, comprimento) : cauda, rotulo, cor)
  }
  for (const [inicio, fim, vetor, rotulo, cor] of cena.distribuidas) {
    const a = new Vector3(...inicio)
    const b = new Vector3(...fim)
    const direcao = new Vector3(...vetor)
    const carga = direcao.length()
    if (carga <= EPS) continue
    direcao.normalize()
    const comprimento = 0.32 * referencia * (0.4 + 0.6 * carga / maiorCarga)
    const quantidade = a.distanceTo(b) > 0.3 * tamanho ? 5 : 3
    const caudas = Array.from({ length: quantidade }, (_, i) => {
      const ponta = a.clone().lerp(b, (i + 0.5) / quantidade)
      const cauda = ponta.addScaledVector(direcao, -comprimento)
      desenhoDaSeta(direcao, cauda, comprimento, cor)
      return cauda
    })
    const primeira = caudas[0]
    const ultima = caudas.at(-1)
    if (primeira && ultima) {
      grupo.add(new LineSegments(new BufferGeometry().setFromPoints([primeira, ultima]), new LineBasicMaterial({ color: cor })))
      colocarRotulo(rotulos, primeira.clone().lerp(ultima, 0.5), rotulo, cor)
    }
  }
}

export function montarCena(dados: DadosDaCena) {
  const grupo = new Group()
  const selecao = new Map<Object3D, Identificar>()
  const rotulos: Rotulo[] = []
  const solidas = adicionarBarras(dados, grupo, selecao, rotulos)
  adicionarPaineis(dados, grupo, selecao)
  const limites = new Box3().setFromObject(grupo)
  for (const [p] of dados.cena.setas) limites.expandByPoint(new Vector3(...p))
  for (const [a, b] of dados.cena.distribuidas) limites.expandByPoint(new Vector3(...a)).expandByPoint(new Vector3(...b))
  for (const [p] of dados.cena.apoios) limites.expandByPoint(new Vector3(...p))
  for (const [p, texto, cor] of dados.cena.textos) {
    const ponto = new Vector3(...p)
    limites.expandByPoint(ponto)
    colocarRotulo(rotulos, ponto, texto, cor)
  }
  const dimensoes = limites.getSize(new Vector3())
  const tamanho = Math.max(dimensoes.x, dimensoes.y, dimensoes.z, 0.5)
  const unidade = 0.035 * tamanho
  for (const [ponto, tipo, rotulo] of dados.cena.apoios) {
    const articulado = tipo === "articulado"
    const engastado = tipo === "engastado"
    const altura = unidade * (articulado ? 1.4 : engastado ? 0.35 : 1)
    const largura = unidade * (engastado ? 2.8 : 1.6)
    const geometria = articulado ? new ConeGeometry(unidade * Math.SQRT2, altura, 4) : new BoxGeometry(largura, largura, altura)
    const apoio = new Mesh(geometria, new MeshStandardMaterial({ color: COR_APOIO }))
    if (articulado) {
      apoio.rotateX(Math.PI / 2)
      apoio.rotateY(Math.PI / 4)
    }
    apoio.position.set(ponto[0], ponto[1], ponto[2] - altura / 2)
    grupo.add(apoio)
    colocarRotulo(rotulos, new Vector3(...ponto), rotulo)
  }
  adicionarForcas(dados.cena, tamanho, grupo, rotulos)
  limites.union(new Box3().setFromObject(grupo))
  return { grupo, limites, rotulos, selecao, solidas, tamanho }
}

export function liberarCena(raiz: Object3D) {
  const geometrias = new Set<BufferGeometry>()
  const materiais = new Set<Material>()
  raiz.traverse((obj) => {
    if (obj instanceof Mesh || obj instanceof LineSegments || obj.type === "Line") {
      const desenhavel = obj as Mesh | LineSegments
      // ArrowHelper compartilha a geometria de suas setas entre todas as cenas.
      if (obj.parent?.type !== "ArrowHelper") geometrias.add(desenhavel.geometry)
      for (const material of Array.isArray(desenhavel.material) ? desenhavel.material : [desenhavel.material]) {
        materiais.add(material)
      }
    }
    if (obj instanceof InstancedMesh) obj.dispose()
  })
  geometrias.forEach((geometria) => geometria.dispose())
  materiais.forEach((material) => material.dispose())
}
