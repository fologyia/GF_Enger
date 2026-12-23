/** A peça do SolidWorks em WebGL, colorida pelo campo lido, com os pontos exportados, as zonas e o corte. */
import { useTranslation } from "react-i18next"
import { useEffect, useId, useRef, useState } from "react"
import {
  AmbientLight, ArrowHelper, Box3, Box3Helper, BufferAttribute, BufferGeometry, CanvasTexture, DirectionalLight, DoubleSide, LineBasicMaterial,
  LineSegments, Mesh, MeshLambertMaterial, Plane, Points, PointsMaterial, Scene, Vector3,
} from "three"

import { corDe, deslocar, faceDoPonto, pontoPerto, texturaDaRampa, type CampoAberto, type Escala } from "./campo"
import { liberarCena } from "./geometria"
import { montarPalco, type Margens, type Palco } from "./palco"

/** `atual`: a peça inteira de novo, de onde já se olha. */
export type Vista = "iso" | "front" | "top" | "side" | "back" | "atual"
export interface Corte { eixo: 0 | 1 | 2; posicao: number; inverter: boolean }
export interface PontoLido { id: number; valor: number; x: number; y: number; z: number; face: string; faceId: string }
export interface Foco { ponto: readonly [number, number, number]; alcance: number; chave: number }

const DIRECOES: Record<Exclude<Vista, "atual">, [number, number, number]> = {
  iso: [1, 0.75, 1], front: [0, 0, 1], top: [0, 1, 0.0001], side: [1, 0, 0], back: [-1, 0.75, -1],
}

function bolinha(): CanvasTexture {
  const tela = document.createElement("canvas")
  tela.width = tela.height = 32
  const ctx = tela.getContext("2d")!
  ctx.fillStyle = "#fff"
  ctx.beginPath()
  ctx.arc(16, 16, 15, 0, 2 * Math.PI)
  ctx.fill()
  return new CanvasTexture(tela)
}

function geometria(posicoes: Float32Array): BufferGeometry {
  const g = new BufferGeometry()
  // Cópia: a deformada mexe nas posições e o campo lido continua o original.
  g.setAttribute("position", new BufferAttribute(new Float32Array(posicoes), 3))
  return g
}

/** Seta com a ponta no apoio, vinda do lado de onde a reação empurra. */
function seta(a: CampoAberto["bruto"]["apoios"][number], maior: number, tamanho: number): ArrowHelper {
  const direcao = new Vector3(...a.forca_N).normalize()
  const comprimento = tamanho * (0.06 + 0.16 * a.forca_total_N / maior)
  const s = new ArrowHelper(direcao, new Vector3(...a.centro).addScaledVector(direcao, -comprimento), comprimento, "#14b8a6", 0.3 * comprimento, 0.16 * comprimento)
  for (const m of [s.line.material, s.cone.material]) Object.assign(m, { depthTest: false, transparent: true })
  s.line.renderOrder = s.cone.renderOrder = 4
  return s
}

/** Os objetos da cena. Escala, corte e camadas só mexem nos materiais: a malha é montada uma vez por campo. */
function montarPeca(c: CampoAberto) {
  const cena = new Scene()
  const limites = new Box3(new Vector3(...c.bruto.caixa_min), new Vector3(...c.bruto.caixa_max))
  cena.add(new AmbientLight("#ffffff", 2.1))
  const luz = new DirectionalLight("#ffffff", 1.5)
  cena.add(luz)

  const temPeca = c.triangulos.length > 0
  const comDado = new MeshLambertMaterial({ side: DoubleSide, flatShading: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const semDado = new MeshLambertMaterial({ side: DoubleSide, flatShading: true, alphaTest: 0.1, transparent: true, opacity: 0.2, depthWrite: false })
  let peca: Mesh | null = null
  let contorno: LineSegments | null = null
  if (temPeca) {
    const g = geometria(c.vertices)
    g.setIndex(new BufferAttribute(c.triangulos, 1))
    // u é o valor do campo (a escala entra pela transformação da textura); v escolhe a rampa ou o cinza.
    const uv = new Float32Array(c.valores.length * 2)
    for (let i = 0; i < c.valores.length; i++) {
      uv[2 * i] = c.valoresCheios[i]!
      uv[2 * i + 1] = Number.isFinite(c.valores[i]) ? 0.25 : 0.75
    }
    g.setAttribute("uv", new BufferAttribute(uv, 2))
    peca = new Mesh(g, comDado)
    const vidro = new Mesh(g, semDado)
    vidro.renderOrder = 1
    cena.add(peca, vidro)
    if (c.contorno.length) {
      contorno = new LineSegments(geometria(c.contorno), new LineBasicMaterial({ color: "#5b6878", transparent: true, opacity: 0.75 }))
      cena.add(contorno)
    }
  }

  const gPontos = geometria(c.pontos)
  const cores = new BufferAttribute(new Uint8Array(c.pontos.length), 3, true)
  gPontos.setAttribute("color", cores)
  const mPontos = new PointsMaterial({ map: bolinha(), vertexColors: true, sizeAttenuation: false, alphaTest: 0.5, size: 6 })
  const pontos = new Points(gPontos, mPontos)
  pontos.renderOrder = 2
  cena.add(pontos)

  const caixas = c.bruto.zonas.map((z) => {
    const folga = Math.max(0.6 * c.bruto.espacamento_mm, 0.2)
    const meia = new Vector3(...z.caixa_mm).multiplyScalar(0.5).addScalar(folga)
    const centro = new Vector3(...z.centro)
    const caixa = new Box3Helper(new Box3(centro.clone().sub(meia), centro.clone().add(meia)), "#d6336c")
    caixa.renderOrder = 3
    const material = caixa.material as LineBasicMaterial
    material.depthTest = false
    material.transparent = true
    cena.add(caixa)
    return caixa
  })
  const maior = Math.max(...c.bruto.apoios.map((a) => a.forca_total_N), 1e-9)
  const setas = c.bruto.apoios.map((a) => seta(a, maior, limites.getSize(new Vector3()).length()))
  for (const s of setas) cena.add(s)
  const posicoes = gPontos.getAttribute("position") as BufferAttribute
  const materiais = () => cena.children.flatMap((o) => ("material" in o ? [o.material as LineBasicMaterial] : []))

  return {
    cena, limites, luz, peca, pontos,
    /** Onde os nós estão desenhados agora: a peça original ou a deformada. */
    pontosAtuais: posicoes.array as Float32Array,
    deformar(vezes: number) {
      const partes = [[peca?.geometry, c.vertices, c.deslocamento], [contorno?.geometry, c.contorno, c.contornoDeslocamento], [gPontos, c.pontos, c.pontosDeslocamento]] as const
      for (const [g, original, d] of partes) {
        if (!g) continue
        const p = g.getAttribute("position") as BufferAttribute
        deslocar(original, d, vezes, p.array as Float32Array<ArrayBuffer>)
        p.needsUpdate = true
        g.computeBoundingSphere()
      }
    },
    pintar(e: Escala, translucida: boolean) {
      comDado.map?.dispose()
      semDado.map?.dispose()
      comDado.map = texturaDaRampa(e, true, !translucida)
      semDado.map = texturaDaRampa(e, false, translucida)
      for (const mapa of [comDado.map, semDado.map]) {
        const vao = Math.max(e.maximo - e.minimo, 1e-12)
        mapa.repeat.set(1 / vao, 1)
        mapa.offset.set(-e.minimo / vao, 0)
      }
      comDado.needsUpdate = semDado.needsUpdate = true
      semDado.visible = translucida
      // A mesma conversão de cor que a textura recebe.
      for (let i = 0; i < c.pontosValor.length; i++) {
        const [r, g, b] = corDe(c.pontosValor[i]!, e).map((x) => 255 * ((x / 255) <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4))
        cores.setXYZ(i, r! / 255, g! / 255, b! / 255)
      }
      cores.needsUpdate = true
    },
    camadas(mostrarPontos: boolean, mostrarZonas: boolean, mostrarApoios: boolean) {
      for (const s of setas) s.visible = mostrarApoios
      pontos.visible = mostrarPontos || !temPeca
      mPontos.size = (temPeca ? 4 : c.pontosValor.length > 4000 ? 4 : 7) * Math.min(window.devicePixelRatio || 1, 2)
      for (const caixa of caixas) caixa.visible = mostrarZonas
    },
    cortar(corte: Corte | null) {
      const planos = []
      if (corte) {
        const n = new Vector3().setComponent(corte.eixo, corte.inverter ? 1 : -1)
        planos.push(new Plane(n, corte.inverter ? -corte.posicao : corte.posicao))
      }
      for (const m of materiais()) { m.clippingPlanes = planos; m.needsUpdate = true }
    },
  }
}

export function CampoNaPeca({
  campo, escala, translucida, mostrarPontos, mostrarZonas, mostrarApoios, rotuloDaForca, deformar, animar, corte, vista, foco, margens, texto, apelido, aoEscolher,
}: {
  campo: CampoAberto; escala: Escala; translucida: boolean; mostrarPontos: boolean; mostrarZonas: boolean; mostrarApoios: boolean
  rotuloDaForca: (newtons: number) => string
  /** Quantas vezes o deslocamento aparece ampliado; 0 mostra a peça sem deformar. */
  deformar: number
  /** Vai e volta da peça sem deformar até a deformada. */
  animar: boolean
  corte: Corte | null
  vista: { nome: Vista; chave: number }
  foco: Foco | null
  /** O que os controles da tela tomam nas bordas. */
  margens: Margens
  /** Valor com a unidade, do jeito que a tela escreve. */
  texto: (valor: number) => string
  /** Nome da face do ponto, com o que o usuário escreveu. */
  apelido: (p: PontoLido) => string
  aoEscolher?: (p: PontoLido | null) => void
}) {
  const { t } = useTranslation()
  const idDaDescricao = useId()
  const suporte = useRef<HTMLDivElement>(null)
  const sobre = useRef<HTMLDivElement>(null)
  const pico = useRef<HTMLDivElement>(null)
  const escolhido = useRef<HTMLDivElement>(null)
  const dica = useRef<HTMLDivElement>(null)
  const triade = useRef<SVGSVGElement>(null)
  const numeros = useRef<HTMLDivElement>(null)
  const forcas = useRef<HTMLDivElement>(null)
  const peca = useRef<ReturnType<typeof montarPeca> | null>(null)
  const palco = useRef<Palco | null>(null)
  const ajustes = useRef({ corte, texto, apelido, aoEscolher, mostrarZonas, mostrarApoios, margens })
  const ultimaVista = useRef(new Vector3(...DIRECOES.iso))
  const tamanhoAnterior = useRef("")
  /** O palco montado: muda a cada montagem, e é o que refaz cores, camadas e corte na cena nova. */
  const [pronto, definirPronto] = useState<Palco | null>(null)
  const [erro, definirErro] = useState("")
  const { bruto } = campo

  useEffect(() => { ajustes.current = { corte, texto, apelido, aoEscolher, mostrarZonas, mostrarApoios, margens } })

  useEffect(() => {
    const painel = suporte.current
    if (!painel) return
    definirErro("")
    let cancelado = false
    let montado: Palco | null = null
    let primeiro = true
    const modelo = montarPeca(campo)
    const lugar = new Vector3()

    const por = (el: HTMLElement | null, p: readonly number[] | null, largura: number, altura: number) => {
      if (!el) return
      if (!p) { el.hidden = true; return }
      lugar.set(p[0]!, p[1]!, p[2]!).project(montado!.camera)
      const x = (lugar.x + 1) * largura / 2, y = (1 - lugar.y) * altura / 2
      el.hidden = x < 0 || y < 0 || x > largura || y > altura
      el.style.transform = `translate(${x}px, ${y}px)`
      // Perto da borda direita o texto vira para a esquerda.
      el.dataset.lado = x > largura - 190 - ajustes.current.margens.direita ? "esquerda" : "direita"
    }

    const doPico = campo.pontosId.indexOf(bruto.pico.id)
    let doEscolhido = -1
    /** Posição do nó como está desenhado: na deformada, o marcador anda junto. */
    const desenhado = (i: number) => [0, 1, 2].map((k) => modelo.pontosAtuais[3 * i + k]!)
    const ler = (i: number): PontoLido => ({
      id: campo.pontosId[i]!, valor: campo.pontosValor[i]!, x: campo.pontos[3 * i]!, y: campo.pontos[3 * i + 1]!, z: campo.pontos[3 * i + 2]!,
      ...faceDoPonto(campo, i),
    })
    const visivel = (p: readonly number[]) => {
      const c = ajustes.current.corte
      return !c || (c.inverter ? p[c.eixo]! >= c.posicao : p[c.eixo]! <= c.posicao)
    }
    /** O nó exportado sob o cursor: pela peça, o mais perto de onde o raio bate; sem peça, o mais perto na tela. */
    const sob = (event: PointerEvent): number => {
      if (!montado) return -1
      const raio = montado.apontar(event)
      if (modelo.peca) {
        const bate = raio.intersectObject(modelo.peca, false).find((h) => visivel(h.point.toArray()))
        if (!bate) return -1
        return pontoPerto({ pontos: modelo.pontosAtuais }, bate.point.x, bate.point.y, bate.point.z, 1.5 * bruto.espacamento_mm + 0.5)
      }
      const { camera, canvas } = montado
      const caixa = canvas.getBoundingClientRect()
      const px = event.clientX - caixa.left, py = event.clientY - caixa.top
      let melhor = -1, menor = 12, fundo = Infinity
      for (let i = 0; i < campo.pontosId.length; i++) {
        const p = desenhado(i)
        if (!visivel(p)) continue
        lugar.set(p[0]!, p[1]!, p[2]!).project(camera)
        const d = Math.hypot((lugar.x + 1) * caixa.width / 2 - px, (1 - lugar.y) * caixa.height / 2 - py)
        // Empate na tela: vale o que está na frente.
        if (d < menor - 2 || (d < menor + 2 && lugar.z < fundo)) { melhor = i; menor = Math.min(menor, d); fundo = lugar.z }
      }
      return melhor
    }

    let espera = 0
    const passar = (event: PointerEvent) => {
      const el = dica.current
      if (!el || event.buttons) { if (el) el.hidden = true; return }
      window.clearTimeout(espera)
      espera = window.setTimeout(() => {
        const i = sob(event)
        el.hidden = i < 0
        if (i < 0) return
        const p = ler(i)
        const caixa = painel.getBoundingClientRect()
        el.textContent = `${ajustes.current.texto(p.valor)} · ${ajustes.current.apelido(p) || p.id}`
        el.style.transform = `translate(${event.clientX - caixa.left + 14}px, ${event.clientY - caixa.top + 14}px)`
      }, 25)
    }
    const sair = () => { window.clearTimeout(espera); if (dica.current) dica.current.hidden = true }

    void montarPalco({
      painel, cena: modelo.cena, limites: modelo.limites, acima: new Vector3(0, 1, 0), descricao: idDaDescricao, raioMinimo: 0.01,
      justa: { margens: ajustes.current.margens, pontos: campo.vertices.length ? campo.vertices : campo.pontos },
      antes: ({ direcao, camera }) => {
        modelo.luz.position.copy(direcao).add(camera.up.clone().multiplyScalar(0.5))
        ultimaVista.current.copy(direcao)
      },
      depois: ({ camera }, largura, altura) => {
        por(pico.current, doPico < 0 ? bruto.pico.ponto : desenhado(doPico), largura, altura)
        por(escolhido.current, doEscolhido < 0 ? null : desenhado(doEscolhido), largura, altura)
        Array.from(forcas.current?.children ?? []).forEach((el, i) =>
          por(el as HTMLElement, ajustes.current.mostrarApoios ? bruto.apoios[i]!.centro : null, largura, altura))
        const rotulos = numeros.current?.children ?? []
        for (let i = 0; i < rotulos.length; i++) {
          por(rotulos[i] as HTMLElement, ajustes.current.mostrarZonas ? bruto.zonas[i]!.centro : null, largura, altura)
        }
        triade.current?.querySelectorAll("g").forEach((g, k) => {
          const e = new Vector3().setComponent(k, 1).transformDirection(camera.matrixWorldInverse)
          const x = 34 + 24 * e.x, y = 34 - 24 * e.y
          g.querySelector("line")!.setAttribute("x2", String(x))
          g.querySelector("line")!.setAttribute("y2", String(y))
          g.querySelector("text")!.setAttribute("x", String(34 + 31 * e.x))
          g.querySelector("text")!.setAttribute("y", String(38 - 31 * e.y))
        })
        if (primeiro) {
          primeiro = false
          painel.dataset.triangulos = String(montado?.medir().triangulos ?? 0)
        }
      },
      aoClicar: (event) => {
        doEscolhido = sob(event)
        const p = doEscolhido < 0 ? null : ler(doEscolhido)
        if (escolhido.current) escolhido.current.lastElementChild!.textContent = p ? `${ajustes.current.texto(p.valor)} (${p.id})` : ""
        ajustes.current.aoEscolher?.(p)
        montado?.redesenhar()
      },
      aoPerder: () => definirErro("scene.interrupted"),
      aoRecuperar: () => definirErro(""),
    }, () => cancelado).then((novo) => {
      if (!novo) return
      montado = novo
      peca.current = modelo
      palco.current = novo
      novo.canvas.addEventListener("pointermove", passar)
      novo.canvas.addEventListener("pointerleave", sair)
      // Trocar de campo na mesma peça mantém de onde se olha.
      novo.olhar(ultimaVista.current)
      definirPronto(novo)
    }).catch(() => { if (!cancelado) definirErro("scene.noWebGL") })
    return () => {
      cancelado = true
      sair()
      montado?.liberar()
      liberarCena(modelo.cena)
      peca.current = null
      palco.current = null
      definirPronto(null)
    }
  }, [campo, bruto, idDaDescricao])

  useEffect(() => { peca.current?.pintar(escala, translucida); palco.current?.redesenhar() }, [escala, translucida, pronto])
  useEffect(() => { peca.current?.camadas(mostrarPontos, mostrarZonas, mostrarApoios); palco.current?.redesenhar() }, [mostrarPontos, mostrarZonas, mostrarApoios, pronto])
  useEffect(() => {
    if (!pronto) return
    const aplicar = (vezes: number) => { peca.current?.deformar(vezes); palco.current?.redesenhar() }
    if (!animar || !deformar) { aplicar(deformar); return }
    const inicio = performance.now()
    let quadro = requestAnimationFrame(function passo(agora) {
      aplicar(deformar * (0.5 - 0.5 * Math.cos(Math.PI * (agora - inicio) / 1200)))
      quadro = requestAnimationFrame(passo)
    })
    return () => cancelAnimationFrame(quadro)
  }, [deformar, animar, pronto])
  useEffect(() => { palco.current?.margear(margens) }, [margens, pronto])
  useEffect(() => { peca.current?.cortar(corte); palco.current?.redesenhar() }, [corte, pronto])
  // A peça mudou de tamanho (outra rodada): volta para a vista inteira.
  useEffect(() => {
    const tamanho = [...bruto.caixa_min, ...bruto.caixa_max].join()
    if (pronto && tamanhoAnterior.current !== tamanho) {
      tamanhoAnterior.current = tamanho
      palco.current?.olhar(new Vector3(...DIRECOES.iso))
    }
  }, [pronto, bruto])
  useEffect(() => {
    if (vista.chave) palco.current?.olhar(vista.nome === "atual" ? ultimaVista.current.clone() : new Vector3(...DIRECOES[vista.nome]))
  }, [vista])
  useEffect(() => {
    if (foco) palco.current?.olhar(ultimaVista.current.clone(), new Vector3(...foco.ponto), foco.alcance)
  }, [foco])

  const marca = "pointer-events-none absolute top-0 left-0 [&[data-lado=esquerda]>span]:right-3 [&[data-lado=esquerda]>span]:left-auto"
  const rotulo = "absolute bottom-2 left-3 rounded border border-line bg-panel px-1.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap shadow-sm"
  return <div ref={suporte} data-testid="campo-na-peca" data-superficie={bruto.superficie} data-pronto={!!pronto}
    data-margens={[margens.topo, margens.direita, margens.base, margens.esquerda].join(" ")} className="relative h-full overflow-hidden bg-bg">
    <span id={idDaDescricao} className="sr-only">{t("fea.canvas")}</span>
    <div ref={sobre} className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div ref={numeros} className="contents">
        {bruto.zonas.map((_, i) => <div key={i} hidden className="absolute top-0 left-0">
          <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-[#d6336c] px-1 text-[10.5px] font-semibold text-white">{i + 1}</span>
        </div>)}
      </div>
      <div ref={forcas} className="contents">
        {bruto.apoios.map((a, i) => <div key={i} hidden className="absolute top-0 left-0">
          <span className="absolute right-2 bottom-1 rounded border border-line bg-panel px-1 text-[10.5px] whitespace-nowrap">{rotuloDaForca(a.forca_total_N)}</span>
        </div>)}
      </div>
      <div ref={pico} hidden className={marca}>
        <i className="absolute -top-[7px] -left-[7px] size-3.5 rounded-full border-2 border-text" />
        <span className={rotulo}>{t(bruto.diferenca_de ? "fea.largestDifference" : ["fos", "fadiga_vida", "fadiga_fator"].includes(bruto.grandeza) ? "fea.lowestLabel" : "fea.peakLabel", { valor: texto(bruto.pico.valor), id: bruto.pico.id })}</span>
      </div>
      <div ref={escolhido} hidden className={marca}>
        <i className="absolute -top-[6px] -left-[6px] size-3 rounded-full border-2 border-accent" />
        <span className={rotulo.replace("bottom-2", "top-2").replace("border-line", "border-accent")} />
      </div>
      <div ref={dica} hidden className="absolute top-0 left-0 max-w-72 truncate rounded border border-line bg-panel px-1.5 py-0.5 text-[11.5px] shadow-lg" />
      <svg ref={triade} aria-hidden className="absolute bottom-1 left-1 size-[68px]" viewBox="0 0 68 68">
        {([["X", "#e0484f"], ["Y", "#2fa866"], ["Z", "#3f82e8"]] as const).map(([nome, cor]) => <g key={nome}>
          <line x1={34} y1={34} x2={34} y2={34} stroke={cor} strokeWidth={2} />
          <text textAnchor="middle" fontSize={10} fontWeight={600} fill={cor}>{nome}</text>
        </g>)}
      </svg>
    </div>
    {(!pronto || erro) && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-6 text-center text-[13px] text-muted">
      <p role={erro ? "alert" : "status"} className="rounded bg-panel px-3 py-2">{t(erro || "scene.preparing")}</p>
    </div>}
  </div>
}
