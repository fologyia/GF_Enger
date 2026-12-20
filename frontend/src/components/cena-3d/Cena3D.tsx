import { useTranslation } from "react-i18next"
import { useEffect, useId, useRef, useState } from "react"
import { AmbientLight, DirectionalLight, GridHelper, Scene, Vector3, type OrthographicCamera } from "three"

import { Botao } from "@/components/ui"

import { liberarCena, montarCena, type DadosDaCena, type ElementoDaCena, type Rotulo } from "./geometria"
import { montarPalco, type Palco } from "./palco"
import type { Backend3D } from "./renderizador"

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
  const { t } = useTranslation()
  const idDaDescricao = useId()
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

    const cenaThree = new Scene()
    const modelo = montarCena(dados)
    cenaThree.add(modelo.grupo, new AmbientLight("#dceaff", 1.65))
    const luz = new DirectionalLight("#ffffff", 2.1)
    cenaThree.add(luz)
    const candidatos = [...modelo.selecao.keys()]
    const apontarRotulos = criarRotulos(painelDeRotulos, modelo.rotulos)
    let pronto = false
    let ativo: ElementoDaCena | null = null
    let palco: Palco | null = null
    const selecionar = (elemento: ElementoDaCena | null) => {
      ativo?.destacar(false)
      ativo = elemento
      ativo?.destacar(true)
      definirSelecionado(elemento)
      palco?.redesenhar()
    }

    void montarPalco({
      painel, cena: cenaThree, limites: modelo.limites, acima: new Vector3(0, 0, 1), descricao: idDaDescricao, backend,
      antes: ({ direcao }) => luz.position.copy(direcao).add(new Vector3(-0.25, 0.25, 0.6)),
      depois: ({ direcao, camera, medir }, largura, altura) => {
        if (exibirRotulos.current) apontarRotulos(camera, largura, altura)
        const azimute = Math.atan2(direcao.y, direcao.x) * 180 / Math.PI
        const elevacao = Math.asin(Math.max(-1, Math.min(1, direcao.z))) * 180 / Math.PI
        informarOrientacao.current?.({ azimute, elevacao })
        if (!pronto) {
          pronto = true
          definirQuadro({ ...medir(), barrasSolidas: modelo.solidas })
        }
      },
      aoClicar: (event) => {
        for (const hit of palco?.apontar(event).intersectObjects(candidatos, false) ?? []) {
          const elemento = modelo.selecao.get(hit.object)?.(hit)
          if (elemento) { selecionar(elemento); return }
        }
        selecionar(null)
      },
      aoPerder: () => definirErro("scene.interrupted"),
      aoRecuperar: () => definirErro(""),
    }, () => cancelado).then((montado) => {
      if (!montado) { liberarCena(cenaThree); return }
      palco = montado
      const { raio, centro } = montado
      const piso = new GridHelper(raio * 2.1, 20, "#71869b", "#71869b")
      piso.rotateX(Math.PI / 2)
      piso.position.set(centro.x, centro.y, modelo.limites.min.z - raio * 0.025)
      piso.material.transparent = true
      piso.material.opacity = 0.26
      cenaThree.add(piso)
      const irParaVista = ([, azimute, elevacao]: readonly [string, number, number]) => {
        const a = azimute * Math.PI / 180
        const e = elevacao * Math.PI / 180
        montado.olhar(new Vector3(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)))
      }
      mudarVista.current = irParaVista
      alterarRotulos.current = montado.redesenhar
      montado.canvas.addEventListener("keydown", (event) => { if (event.key === "Escape") selecionar(null) })
      const inicial = dados.vistas[0]
      if (inicial) irParaVista(inicial)

      limpar = () => {
        montado.liberar()
        liberarCena(cenaThree)
        mudarVista.current = null
        alterarRotulos.current = null
      }
    }).catch(() => { if (!cancelado) definirErro("scene.noWebGL") })
    return () => {
      cancelado = true
      // Os rótulos nascem antes do palco: saem aqui, mesmo que ele nem tenha chegado a montar.
      painelDeRotulos.replaceChildren()
      limpar?.()
    }
  }, [backend, dados, idDaDescricao, temGeometria])

  return (
    <div className="flex h-full min-h-[16rem] flex-col overflow-hidden rounded-md border border-line">
      <span id={idDaDescricao} className="sr-only">{t("scene.canvas")}</span>
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-2 py-1.5">
        {dados.vistas.map((vista, i) => <Botao key={vista[0]} disabled={!quadro} onClick={() => mudarVista.current?.(vista)}
          title={i === 0 ? t("scene.initialView") : undefined}>{t(`scene.view.${vista[0]}`, { defaultValue: vista[0] })}</Botao>)}
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-muted">
          <input type="checkbox" checked={mostrarRotulos} onChange={(event) => {
            exibirRotulos.current = event.target.checked
            definirMostrarRotulos(event.target.checked)
            alterarRotulos.current?.()
          }} />
          {t("scene.labels")}
        </label>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-bg" ref={suporte} data-testid="prancheta-3d"
        data-triangulos={quadro?.triangulos} data-chamadas={quadro?.chamadas} data-barras-solidas={quadro?.barrasSolidas}>
        <div ref={rotulos} hidden={!mostrarRotulos} className="pointer-events-none absolute inset-0 z-10" />
        {(!quadro || erro) && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-6 text-center text-[13px] text-muted">
          <p role={erro ? "alert" : "status"} className="rounded bg-panel px-3 py-2">
            {erro ? t(erro) : temGeometria ? t("scene.preparing") : t("scene.empty")}
          </p>
        </div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-2 py-1.5 text-[11px]">
        <output aria-label={t("scene.selection")} className="min-w-0 truncate">
          {selecionado ? [selecionado.nome, selecionado.grupo, selecionado.perfil].filter(Boolean).join(" · ") : t("scene.select")}
        </output>
        <span className="text-muted">
          {t("scene.bars", { count: cena.barras.length })} · {t("scene.panels", { count: cena.paineis.length })}
        </span>
      </div>
    </div>
  )
}
