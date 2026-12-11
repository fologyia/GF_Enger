import { useEffect, useRef, useState } from "react"
import {
  AmbientLight, DirectionalLight, GridHelper, OrthographicCamera, Raycaster, Scene, Vector2, Vector3,
} from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"

import { Botao } from "@/components/ui"

import { liberarCena, montarCena, type DadosDaCena, type ElementoDaCena, type Rotulo } from "./geometria"
import { criarRenderizador, type Backend3D } from "./renderizador"

export type Orientacao = { azimute: number; elevacao: number }
type Quadro = { chamadas: number; triangulos: number; barrasSolidas: number }

function criarRotulos(painel: HTMLElement, dados: Rotulo[]) {
  const ponto = new Vector3()
  const fragmento = document.createDocumentFragment()
  const etiquetas = dados.map((item) => {
    const elemento = document.createElement("span")
    elemento.className = "absolute whitespace-nowrap rounded border-s-2 bg-panel/95 px-1.5 py-0.5 text-[11px] font-medium text-text shadow-sm"
    elemento.textContent = item.texto
    elemento.style.borderColor = item.cor ?? "var(--accent)"
    fragmento.append(elemento)
    return { elemento, item, largura: item.texto.length * 6.5 + 12 }
  })
  painel.append(fragmento)
  return (camera: OrthographicCamera, largura: number, altura: number) => {
    const ocupados: { x: number; y: number; largura: number }[] = []
    for (const etiqueta of etiquetas) {
      ponto.copy(etiqueta.item.ponto).project(camera)
      const x = (ponto.x + 1) * largura / 2 - etiqueta.largura / 2
      const y = (1 - ponto.y) * altura / 2 - 24
      const cabe = x >= 0 && x + etiqueta.largura <= largura && y >= 0 && y + 20 <= altura && Math.abs(ponto.z) <= 1
      const cruza = ocupados.some((outro) => Math.abs(outro.y - y) < 22 && x < outro.x + outro.largura && x + etiqueta.largura > outro.x)
      etiqueta.elemento.hidden = !cabe || cruza
      if (cabe && !cruza) {
        ocupados.push({ x, y, largura: etiqueta.largura })
        etiqueta.elemento.style.transform = `translate(${x}px, ${y}px)`
      }
    }
  }
}

export function Cena3D({ dados, backend = "webgl", aoOrientar }: {
  dados: DadosDaCena
  backend?: Backend3D
  aoOrientar?: (orientacao: Orientacao) => void
}) {
  const suporte = useRef<HTMLDivElement>(null)
  const rotulos = useRef<HTMLDivElement>(null)
  const mudarVista = useRef<(vista: readonly [string, number, number]) => void>(null)
  const alterarRotulos = useRef<() => void>(null)
  const exibirRotulos = useRef(true)
  const informarOrientacao = useRef(aoOrientar)
  const [mostrarRotulos, definirMostrarRotulos] = useState(true)
  const [erro, definirErro] = useState("")
  const [quadro, definirQuadro] = useState<Quadro | null>(null)
  const [selecionado, definirSelecionado] = useState<ElementoDaCena | null>(null)
  const { cena } = dados
  const temGeometria = cena.barras.length + cena.paineis.length + cena.apoios.length + cena.setas.length + cena.distribuidas.length > 0

  useEffect(() => { informarOrientacao.current = aoOrientar }, [aoOrientar])

  useEffect(() => {
    const painel = suporte.current
    const painelDeRotulos = rotulos.current
    definirErro("")
    definirQuadro(null)
    definirSelecionado(null)
    if (!painel || !painelDeRotulos || !temGeometria) return
    let cancelado = false
    let limpar: (() => void) | undefined

    void criarRenderizador(backend).then((renderer) => {
      if (cancelado) {
        renderer.liberar()
        return
      }
      const { canvas } = renderer
      const cenaThree = new Scene()
      const modelo = montarCena(dados)
      cenaThree.add(modelo.grupo, new AmbientLight("#dceaff", 1.65))
      const luz = new DirectionalLight("#ffffff", 2.1)
      cenaThree.add(luz)
      const centro = modelo.limites.getCenter(new Vector3())
      const raio = Math.max(modelo.limites.getSize(new Vector3()).length() / 2, 0.4)
      const piso = new GridHelper(raio * 2.1, 20, "#71869b", "#71869b")
      piso.rotateX(Math.PI / 2)
      piso.position.set(centro.x, centro.y, modelo.limites.min.z - raio * 0.025)
      piso.material.transparent = true
      piso.material.opacity = 0.26
      cenaThree.add(piso)

      const camera = new OrthographicCamera(-raio, raio, raio, -raio, raio * 0.001, raio * 30)
      camera.up.set(0, 0, 1)
      canvas.className = "absolute inset-0 block h-full w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      canvas.tabIndex = 0
      canvas.setAttribute("aria-label", "Prancheta 3D. Arraste para orbitar, role para aproximar e clique para selecionar uma peça.")
      painel.append(canvas)
      const controles = new OrbitControls(camera, canvas)
      controles.listenToKeyEvents(canvas)
      controles.minZoom = 0.18
      controles.maxZoom = 40
      controles.target.copy(centro)
      const apontarRotulos = criarRotulos(painelDeRotulos, modelo.rotulos)
      const candidatos = [...modelo.selecao.keys()]
      const raioDoClique = new Raycaster()
      let largura = 0
      let altura = 0
      let pedido = 0
      let pronto = false
      let perdido = false
      let ativo: ElementoDaCena | null = null
      let inicioDoClique: Vector2 | null = null
      const direcao = new Vector3()
      const redesenhar = () => {
        if (pedido || perdido) return
        pedido = requestAnimationFrame(() => {
          pedido = 0
          if (!largura || !altura || perdido) return
          camera.updateMatrixWorld()
          direcao.copy(camera.position).sub(controles.target).normalize()
          luz.position.copy(direcao).add(new Vector3(-0.25, 0.25, 0.6))
          renderer.desenhar(cenaThree, camera)
          if (exibirRotulos.current) apontarRotulos(camera, largura, altura)
          const azimute = Math.atan2(direcao.y, direcao.x) * 180 / Math.PI
          const elevacao = Math.asin(Math.max(-1, Math.min(1, direcao.z))) * 180 / Math.PI
          informarOrientacao.current?.({ azimute, elevacao })
          if (!pronto) {
            pronto = true
            definirQuadro({ ...renderer.medir(), barrasSolidas: modelo.solidas })
          }
        })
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
        redesenhar()
      }
      const irParaVista = ([, azimute, elevacao]: readonly [string, number, number]) => {
        const a = azimute * Math.PI / 180
        const e = elevacao * Math.PI / 180
        controles.target.copy(centro)
        camera.position.set(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e))
        camera.position.multiplyScalar(raio * 4).add(centro)
        camera.zoom = 1
        camera.updateProjectionMatrix()
        controles.update()
        redesenhar()
      }
      const selecionar = (elemento: ElementoDaCena | null) => {
        ativo?.destacar(false)
        ativo = elemento
        ativo?.destacar(true)
        definirSelecionado(elemento)
        redesenhar()
      }
      const pressionar = (event: PointerEvent) => {
        inicioDoClique = event.button === 0 && event.isPrimary ? new Vector2(event.clientX, event.clientY) : null
      }
      const soltar = (event: PointerEvent) => {
        const origem = inicioDoClique
        inicioDoClique = null
        if (!origem || origem.distanceTo(new Vector2(event.clientX, event.clientY)) > 5) return
        const caixa = canvas.getBoundingClientRect()
        const cursor = new Vector2(
          2 * (event.clientX - caixa.left) / caixa.width - 1, 1 - 2 * (event.clientY - caixa.top) / caixa.height,
        )
        raioDoClique.params.Line = { threshold: 7 * (camera.top - camera.bottom) / (altura * camera.zoom) }
        raioDoClique.setFromCamera(cursor, camera)
        for (const hit of raioDoClique.intersectObjects(candidatos, false)) {
          const elemento = modelo.selecao.get(hit.object)?.(hit)
          if (elemento) { selecionar(elemento); return }
        }
        selecionar(null)
      }
      const teclas = (event: KeyboardEvent) => { if (event.key === "Escape") selecionar(null) }
      const perderContexto = (event: Event) => {
        event.preventDefault()
        perdido = true
        definirErro("O contexto gráfico foi interrompido.")
      }
      const recuperarContexto = () => {
        perdido = false
        definirErro("")
        redesenhar()
      }

      mudarVista.current = irParaVista
      alterarRotulos.current = redesenhar
      controles.addEventListener("change", redesenhar)
      canvas.addEventListener("pointerdown", pressionar)
      canvas.addEventListener("pointerup", soltar)
      canvas.addEventListener("keydown", teclas)
      canvas.addEventListener("webglcontextlost", perderContexto)
      canvas.addEventListener("webglcontextrestored", recuperarContexto)
      const observador = new ResizeObserver(redimensionar)
      observador.observe(painel)
      const inicial = dados.vistas[0]
      if (inicial) irParaVista(inicial)
      redimensionar()

      limpar = () => {
        cancelAnimationFrame(pedido)
        observador.disconnect()
        controles.dispose()
        canvas.removeEventListener("webglcontextlost", perderContexto)
        canvas.removeEventListener("webglcontextrestored", recuperarContexto)
        liberarCena(cenaThree)
        renderer.liberar()
        canvas.remove()
        painelDeRotulos.replaceChildren()
        mudarVista.current = null
        alterarRotulos.current = null
      }
    }).catch(() => { if (!cancelado) definirErro("Não foi possível iniciar a renderização 3D. Verifique se o navegador tem WebGL 2 habilitado.") })
    return () => { cancelado = true; limpar?.() }
  }, [backend, dados, temGeometria])

  return (
    <div className="flex h-full min-h-[16rem] flex-col overflow-hidden rounded-md border border-line">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-2 py-1.5">
        {dados.vistas.map((vista, i) => <Botao key={vista[0]} disabled={!quadro} onClick={() => mudarVista.current?.(vista)}
          title={i === 0 ? "Retoma o enquadramento inicial" : undefined}>{vista[0]}</Botao>)}
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-muted">
          <input type="checkbox" checked={mostrarRotulos} onChange={(event) => {
            exibirRotulos.current = event.target.checked
            definirMostrarRotulos(event.target.checked)
            alterarRotulos.current?.()
          }} />
          Rótulos
        </label>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-bg" ref={suporte} data-testid="prancheta-3d"
        data-triangulos={quadro?.triangulos} data-chamadas={quadro?.chamadas} data-barras-solidas={quadro?.barrasSolidas}>
        <div ref={rotulos} hidden={!mostrarRotulos} className="pointer-events-none absolute inset-0 z-10" />
        {(!quadro || erro) && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-6 text-center text-[13px] text-muted">
          <p role={erro ? "alert" : "status"} className="rounded bg-panel px-3 py-2">
            {erro || (temGeometria ? "Preparando a cena 3D…" : "A cena não tem geometria para exibir.")}
          </p>
        </div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-2 py-1.5 text-[11px]">
        <output aria-label="Seleção na cena" className="min-w-0 truncate">
          {selecionado ? [selecionado.nome, selecionado.grupo, selecionado.perfil].filter(Boolean).join(" · ") : "Clique numa peça ou painel para selecionar."}
        </output>
        <span className="text-muted">
          {cena.barras.length.toLocaleString("pt-BR")} {cena.barras.length === 1 ? "barra" : "barras"}
          {" · "}{cena.paineis.length.toLocaleString("pt-BR")} {cena.paineis.length === 1 ? "painel" : "painéis"}
        </span>
      </div>
    </div>
  )
}
