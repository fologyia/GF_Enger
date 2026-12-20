/** O palco das cenas 3D: câmera paralela, órbita, vistas, redimensionamento e clique. Cada cena põe o conteúdo. */
import { MOUSE, OrthographicCamera, Raycaster, Vector2, Vector3, type Box3, type Scene } from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"

import { criarRenderizador, type Backend3D } from "./renderizador"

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
  const raio = Math.max(o.limites.getSize(new Vector3()).length() / 2, o.raioMinimo ?? 0.4)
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
      controles.target.copy(alvo ?? centro)
      camera.position.copy(direcao).normalize().multiplyScalar(raio * 4).add(controles.target)
      camera.zoom = alcance ? Math.min(controles.maxZoom, raio / alcance) : 1
      camera.updateProjectionMatrix()
      controles.update()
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
    const aspecto = largura / altura
    const meiaAltura = raio * 1.08 / Math.min(aspecto, 1)
    camera.top = meiaAltura
    camera.bottom = -meiaAltura
    camera.left = -meiaAltura * aspecto
    camera.right = meiaAltura * aspecto
    camera.updateProjectionMatrix()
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
