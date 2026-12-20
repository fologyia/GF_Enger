import { WebGLRenderer, type Camera, type Scene } from "three"

export type Backend3D = "webgl" | "webgpu"

interface Renderizador {
  canvas: HTMLCanvasElement
  desenhar: (cena: Scene, camera: Camera) => void
  tamanho: (largura: number, altura: number) => void
  medir: () => { chamadas: number; triangulos: number }
  liberar: () => void
}

export async function criarRenderizador(backend: Backend3D): Promise<Renderizador> {
  const opcoes = { antialias: true, alpha: true }
  const densidade = Math.min(window.devicePixelRatio || 1, 2)
  if (backend === "webgpu" && "gpu" in navigator) {
    // A dependência e sua inicialização ficam fora do caminho WebGL padrão.
    try {
      const { WebGPURenderer } = await import("three/webgpu")
      const renderer = new WebGPURenderer(opcoes)
      try {
        await renderer.init()
        renderer.setPixelRatio(densidade)
        return {
          canvas: renderer.domElement,
          desenhar: (cena, camera) => { renderer.render(cena, camera) },
          tamanho: (largura, altura) => renderer.setSize(largura, altura, false),
          medir: () => ({ chamadas: renderer.info.render.drawCalls, triangulos: renderer.info.render.triangles }),
          liberar: () => renderer.dispose(),
        }
      } catch {
        renderer.dispose()
      }
    } catch {
      // O carregamento do backend opcional também pode falhar.
    }
  }
  const renderer = new WebGLRenderer(opcoes)
  renderer.localClippingEnabled = true
  renderer.setPixelRatio(densidade)
  return {
    canvas: renderer.domElement,
    desenhar: (cena, camera) => renderer.render(cena, camera),
    tamanho: (largura, altura) => renderer.setSize(largura, altura, false),
    medir: () => ({ chamadas: renderer.info.render.calls, triangulos: renderer.info.render.triangles }),
    liberar: () => { renderer.dispose(); renderer.forceContextLoss() },
  }
}
