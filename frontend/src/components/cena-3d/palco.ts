/** O palco das cenas 3D: câmera paralela, órbita, vistas, redimensionamento e clique. Cada cena põe o conteúdo. */
import { MOUSE, OrthographicCamera, Raycaster, Vector2, Vector3, type Box3, type Scene } from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"

import { criarRenderizador, type Backend3D } from "./renderizador"

/** Faixas da tela, em pixels, tomadas por controles que pairam sobre a cena. */
export interface Margens { topo: number; direita: number; base: number; esquerda: number }

export interface Palco {
  canvas: HTMLCanvasElement
  camera: OrthographicCamera
  /** Da peça para quem olha, unitária; atualizada antes de cada quadro. */
  direcao: Vector3
  centro: Vector3
  raio: number
  medir: () => { chamadas: number; triangulos: number }
  redesenhar: () => void
  /** Olha na direção dada; com `alvo` e `alcance`, aproxima daquele ponto. */
  olhar: (direcao: Vector3, alvo?: Vector3, alcance?: number) => void
  /** A cena mudou de tamanho: o que está na tela fica como está, sem saltar. */
  limitar: (limites: Box3) => void
  /** Os controles sobre a cena mudaram de tamanho: a vista se ajusta ao que sobrou. */
  margear: (margens: Margens) => void
  /** Cursor em coordenadas da câmera, já posto no raio. */
  apontar: (event: PointerEvent) => Raycaster
  liberar: () => void
}

type Opcoes = {
  painel: HTMLElement
  cena: Scene
  limites: Box3
  /** Eixo vertical da tela: Z nas estruturas, Y nas peças do SolidWorks. */
  acima: Vector3
  descricao: string
  backend?: Backend3D
  raioMinimo?: number
  /** A cena vista inteira ocupa o que sobra entre as margens, pelo tamanho que estes pontos (x, y, z…) têm de cada lado. */
  justa?: { margens: Margens; pontos: Float32Array }
  antes?: (palco: Palco) => void
  depois?: (palco: Palco, largura: number, altura: number) => void
  aoClicar?: (event: PointerEvent) => void
  aoPerder: () => void
  aoRecuperar: () => void
}

/** Monta o palco; devolve `null` se a tela já saiu enquanto o renderizador carregava. */
export async function montarPalco(o: Opcoes, cancelado: () => boolean): Promise<Palco | null> {
  const renderer = await criarRenderizador(o.backend ?? "webgl")
  if (cancelado()) {
    renderer.liberar()
    return null
  }
  const { canvas } = renderer
  const { painel } = o
  const centro = o.limites.getCenter(new Vector3())
  const raioDe = (limites: Box3) => Math.max(limites.getSize(new Vector3()).length() / 2, o.raioMinimo ?? 0.4)
  let raio = raioDe(o.limites)
  const camera = new OrthographicCamera(-raio, raio, raio, -raio, raio * 0.001, raio * 30)
  camera.up.copy(o.acima)
  canvas.className = "absolute inset-0 block h-full w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
  canvas.tabIndex = 0
  canvas.setAttribute("aria-labelledby", o.descricao)
  painel.append(canvas)
  const controles = new OrbitControls(camera, canvas)
  controles.listenToKeyEvents(canvas)
  controles.minZoom = 0.18
  controles.maxZoom = 80
  controles.mouseButtons.MIDDLE = MOUSE.PAN
  controles.target.copy(centro)
  const raioDoClique = new Raycaster()
  let largura = 0
  let altura = 0
  let pedido = 0
  let perdido = false
  let inicioDoClique: Vector2 | null = null
  /** De onde se pediu para olhar a cena inteira: é essa vista que se ajusta à tela. */
  const pedida = new Vector3(1, 0.75, 1)
  let inteira = true
  /** Metade do lado menor da vista inteira, em unidades da cena. */
  let meia = raio

  /** Do menor ao maior ponto da cena nessa direção, a partir do centro. */
  const extensao = (eixo: Vector3, pontos: Float32Array): [number, number] => {
    const meio = centro.dot(eixo)
    let menor = Infinity, maior = -Infinity
    for (let i = 0; i + 2 < pontos.length; i += 3) {
      const v = pontos[i]! * eixo.x + pontos[i + 1]! * eixo.y + pontos[i + 2]! * eixo.z - meio
      if (v < menor) menor = v
      if (v > maior) maior = v
    }
    return menor <= maior ? [menor, maior] : [-raio, raio]
  }

  const enquadrar = () => {
    if (!largura || !altura) return
    const aspecto = largura / altura
    let meiaAltura = raio * 1.08 / Math.min(aspecto, 1)
    if (o.justa) {
      const { topo, direita, base, esquerda } = o.justa.margens
      const livreNaLargura = Math.max(largura - esquerda - direita, largura / 3), livreNaAltura = Math.max(altura - topo - base, altura / 3)
      const lado = new Vector3().crossVectors(o.acima, pedida).normalize(), alto = new Vector3().crossVectors(pedida, lado).normalize()
      const [x1, x2] = extensao(lado, o.justa.pontos), [y1, y2] = extensao(alto, o.justa.pontos)
      const porPixel = 1.04 * Math.max((x2 - x1) / livreNaLargura, (y2 - y1) / livreNaAltura, 0.02 * raio / livreNaAltura)
      meiaAltura = porPixel * altura / 2
      meia = porPixel * Math.min(livreNaLargura, livreNaAltura) / 2
      // Em pixels: ao aproximar de um ponto, ele fica no meio do que sobra; a cena inteira se centra pelo contorno dela.
      const [x, y] = inteira ? [(x1 + x2) / 2 / porPixel, (y1 + y2) / 2 / porPixel] : [0, 0]
      camera.setViewOffset(largura, altura, (direita - esquerda) / 2 + x, (base - topo) / 2 - y, largura, altura)
    }
    camera.top = meiaAltura
    camera.bottom = -meiaAltura
    camera.left = -meiaAltura * aspecto
    camera.right = meiaAltura * aspecto
    camera.updateProjectionMatrix()
  }

  const palco: Palco = {
    canvas, camera, centro, raio, direcao: new Vector3(), medir: renderer.medir,
    redesenhar: () => {
      if (pedido || perdido) return
      pedido = requestAnimationFrame(() => {
        pedido = 0
        if (!largura || !altura || perdido) return
        camera.updateMatrixWorld()
        palco.direcao.copy(camera.position).sub(controles.target).normalize()
        o.antes?.(palco)
        renderer.desenhar(o.cena, camera)
        o.depois?.(palco, largura, altura)
      })
    },
    olhar: (direcao, alvo, alcance) => {
      inteira = !alvo
      if (inteira) pedida.copy(direcao).normalize()
      enquadrar()
      controles.target.copy(alvo ?? centro)
      camera.position.copy(direcao).normalize().multiplyScalar(raio * 4).add(controles.target)
      camera.zoom = alcance ? Math.min(controles.maxZoom, meia / alcance) : 1
      camera.updateProjectionMatrix()
      controles.update()
      palco.redesenhar()
    },
    limitar: (limites) => {
      const antes = camera.top
      limites.getCenter(centro)
      palco.raio = raio = raioDe(limites)
      camera.near = raio * 0.001
      camera.far = raio * 30
      enquadrar()
      if (antes) camera.zoom *= camera.top / antes
      // Longe o bastante para a peça nova caber entre a câmera e o fundo; na vista paralela isso não muda o desenho.
      const direcao = camera.position.clone().sub(controles.target).normalize()
      camera.position.copy(controles.target).addScaledVector(direcao, raio * 4 + controles.target.distanceTo(centro))
      controles.minZoom = Math.min(0.18, camera.zoom)
      controles.maxZoom = Math.max(80, camera.zoom)
      camera.updateProjectionMatrix()
      controles.update()
      palco.redesenhar()
    },
    margear: (margens) => {
      if (!o.justa) return
      o.justa.margens = margens
      enquadrar()
      palco.redesenhar()
    },
    apontar: (event) => {
      const caixa = canvas.getBoundingClientRect()
      const cursor = new Vector2(
        2 * (event.clientX - caixa.left) / caixa.width - 1, 1 - 2 * (event.clientY - caixa.top) / caixa.height,
      )
      raioDoClique.params.Line = { threshold: 7 * (camera.top - camera.bottom) / (Math.max(altura, 1) * camera.zoom) }
      raioDoClique.setFromCamera(cursor, camera)
      return raioDoClique
    },
    liberar: () => {
      cancelAnimationFrame(pedido)
      observador.disconnect()
      controles.dispose()
      canvas.removeEventListener("webglcontextlost", perderContexto)
      canvas.removeEventListener("webglcontextrestored", recuperarContexto)
      renderer.liberar()
      canvas.remove()
    },
  }
  const redimensionar = () => {
    largura = painel.clientWidth
    altura = painel.clientHeight
    if (!largura || !altura) return
    enquadrar()
    renderer.tamanho(largura, altura)
    palco.redesenhar()
  }
  const pressionar = (event: PointerEvent) => {
    inicioDoClique = event.button === 0 && event.isPrimary ? new Vector2(event.clientX, event.clientY) : null
  }
  const soltar = (event: PointerEvent) => {
    const origem = inicioDoClique
    inicioDoClique = null
    // Arrastar gira a peça; só o toque parado seleciona.
    if (origem && origem.distanceTo(new Vector2(event.clientX, event.clientY)) <= 5) o.aoClicar?.(event)
  }
  const perderContexto = (event: Event) => {
    event.preventDefault()
    perdido = true
    o.aoPerder()
  }
  const recuperarContexto = () => {
    perdido = false
    o.aoRecuperar()
    palco.redesenhar()
  }
  controles.addEventListener("change", palco.redesenhar)
  canvas.addEventListener("pointerdown", pressionar)
  canvas.addEventListener("pointerup", soltar)
  canvas.addEventListener("webglcontextlost", perderContexto)
  canvas.addEventListener("webglcontextrestored", recuperarContexto)
  const observador = new ResizeObserver(redimensionar)
  observador.observe(painel)
  redimensionar()
  return palco
}
