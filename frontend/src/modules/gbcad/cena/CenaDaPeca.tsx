/** A peça em 3D: gira, aproxima, e o clique escolhe a face ou o plano. */
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Vector3 } from "three"

import { montarPalco, type Palco } from "@/components/cena-3d/palco"

import { PLANOS, type Malha, type PlanoBase, type Vetor } from "../motor/tipos"
import { DIRECOES, enquadrar, faceDoTriangulo, iluminar, limitesDe, montarModelo, type Vista } from "./modelo3d"

export interface PedidoDeVista { direcao: Vista | Vetor; chave: number }
const NENHUMA: ReadonlySet<number> = new Set()
const NOME_DO_PLANO: Record<PlanoBase, string> = { frente: "gbcad.plane.frente", topo: "gbcad.plane.topo", direita: "gbcad.plane.direita" }

export function CenaDaPeca({ malha, caixa, escolhida, daOperacao, planos, vista, aoEscolher, aoEscolherPlano }: {
  malha: Malha | null
  caixa: [Vetor, Vetor] | null
  escolhida: number | null
  /** As faces que a operação selecionada na árvore criou. */
  daOperacao: ReadonlySet<number>
  /** Mostra os três planos, para começar um esboço neles. */
  planos: boolean
  vista: PedidoDeVista
  aoEscolher: (face: number | null) => void
  aoEscolherPlano: (plano: PlanoBase) => void
}) {
  const { t } = useTranslation()
  const descricao = useId()
  const suporte = useRef<HTMLDivElement>(null), triade = useRef<SVGSVGElement>(null), nomes = useRef<HTMLDivElement>(null)
  const agora = useRef({ malha, planos, aoEscolher, aoEscolherPlano })
  agora.current = { malha, planos, aoEscolher, aoEscolherPlano }
  const modelo = useRef<ReturnType<typeof montarModelo> | null>(null)
  const [palco, definirPalco] = useState<Palco | null>(null)
  const [erro, definirErro] = useState("")
  const raioVisto = useRef(0)

  useEffect(() => {
    const painel = suporte.current
    if (!painel) return
    let cancelado = false, montado: Palco | null = null
    const m = montarModelo(), lugar = new Vector3()
    void montarPalco({
      painel, cena: m.cena, limites: limitesDe(null), acima: new Vector3(0, 0, 1), descricao, raioMinimo: 1e-3,
      antes: ({ direcao }) => iluminar(m.luz, direcao),
      depois: ({ camera }, largura, altura) => {
        // A tríade gira com a vista; os nomes dos planos seguem o canto de cada um.
        const giro = camera.matrixWorldInverse
        ;[...(triade.current?.children ?? [])].forEach((g, i) => {
          lugar.set(+(i === 0), +(i === 1), +(i === 2)).transformDirection(giro)
          const [linha, texto] = [g.children[0]!, g.children[1]!]
          linha.setAttribute("x2", String(34 + 20 * lugar.x)); linha.setAttribute("y2", String(34 - 20 * lugar.y))
          texto.setAttribute("x", String(34 + 27 * lugar.x)); texto.setAttribute("y", String(37.5 - 27 * lugar.y))
        })
        m.folhas().forEach((folha, i) => {
          const el = nomes.current?.children[i] as HTMLElement | undefined
          if (!el) return
          lugar.set(-0.5, 0.5, 0).applyMatrix4(folha.matrixWorld).project(camera)
          el.hidden = !agora.current.planos
          el.style.transform = `translate(${(lugar.x + 1) * largura / 2 + 6}px, ${(1 - lugar.y) * altura / 2 + 4}px)`
        })
      },
      aoClicar: (event) => {
        if (!montado) return
        const raio = montado.apontar(event), { malha: naTela, planos: comPlanos } = agora.current, peca = m.peca()
        const bate = peca && naTela ? raio.intersectObject(peca, false)[0] : undefined
        const face = bate && naTela ? faceDoTriangulo(naTela, bate.faceIndex!) : null
        if (face !== null) return agora.current.aoEscolher(face)
        const folha = comPlanos ? raio.intersectObjects(m.folhas(), false)[0] : undefined
        const plano = folha && m.planoDe(folha.object as Parameters<typeof m.planoDe>[0])
        if (plano) agora.current.aoEscolherPlano(plano)
        else agora.current.aoEscolher(null)
      },
      aoPerder: () => definirErro("scene.interrupted"),
      aoRecuperar: () => definirErro(""),
    }, () => cancelado).then((novo) => {
      if (!novo) { m.liberar(); return }
      montado = novo
      modelo.current = m
      raioVisto.current = 0
      definirPalco(novo)
    }).catch(() => { if (!cancelado) definirErro("scene.noWebGL") })
    return () => {
      cancelado = true
      if (montado) { montado.liberar(); m.liberar() }
      modelo.current = null
      definirPalco(null)
    }
  }, [descricao])

  const olhar = (p: Palco, direcao: Vetor) => {
    const limites = limitesDe(caixa), lado = modelo.current!.medirPlanos(limites) / 2
    // Com os planos à mostra, eles também precisam caber.
    const pontos = malha && !planos ? malha.posicoes
      : new Float32Array(PLANOS.flatMap((_, i) => [-lado, lado].flatMap((a) => [-lado, lado].flatMap((b) => { const v = [a, b]; v.splice(i, 0, 0); return v }))))
    const { alvo, alcance } = enquadrar(pontos, direcao, p.canvas.clientWidth / Math.max(p.canvas.clientHeight, 1))
    // O palco deixa 8 % de folga em volta; aqui entra mais um pouco.
    p.olhar(new Vector3(...direcao), alvo, 1.08 * alcance)
  }

  useEffect(() => {
    const m = modelo.current
    if (!palco || !m) return
    m.trocar(malha)
    const limites = limitesDe(caixa)
    m.medirPlanos(limites)
    palco.limitar(limites)
    const antes = raioVisto.current
    raioVisto.current = palco.raio
    // A primeira peça, e a que ficou muito maior ou menor do que a vista, aparecem inteiras. As outras não mexem na vista.
    if (!antes || palco.raio > 1.8 * antes || palco.raio < antes / 3) olhar(palco, antes ? palco.direcao.toArray() as Vetor : [...DIRECOES.iso])
    suporte.current!.dataset.triangulos = String((malha?.indices.length ?? 0) / 3)
  }, [palco, malha, caixa])

  useEffect(() => {
    const m = modelo.current
    if (!palco || !m) return
    const cor = getComputedStyle(suporte.current!).getPropertyValue("--accent").trim() || "#2583e9"
    m.realcar(escolhida === null ? NENHUMA : new Set([escolhida]), daOperacao, cor)
    palco.redesenhar()
  }, [palco, malha, escolhida, daOperacao])

  useEffect(() => {
    if (!palco || !modelo.current) return
    modelo.current.planos.visible = planos
    palco.redesenhar()
    if (planos && !malha) olhar(palco, [...DIRECOES.iso])
  }, [palco, planos])

  useEffect(() => {
    if (palco && vista.chave) olhar(palco, typeof vista.direcao === "string" ? [...DIRECOES[vista.direcao]] : vista.direcao)
  }, [vista])

  return <div ref={suporte} data-testid="peca-3d" data-pronta={!!palco} data-escolhida={escolhida ?? ""} className="absolute inset-0 overflow-hidden bg-bg">
    <span id={descricao} className="sr-only">{t("gbcad.canvas")}</span>
    <div ref={nomes} aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden text-[12px] font-semibold">
      {PLANOS.map((p) => <span key={p} hidden className="absolute top-0 left-0">{t(NOME_DO_PLANO[p])}</span>)}
    </div>
    <svg ref={triade} aria-hidden className="pointer-events-none absolute bottom-1 left-1 z-10 size-[68px]" viewBox="0 0 68 68">
      {([["X", "#e0484f"], ["Y", "#2fa866"], ["Z", "#3f82e8"]] as const).map(([nome, cor]) => <g key={nome}>
        <line x1={34} y1={34} x2={34} y2={34} stroke={cor} strokeWidth={2} />
        <text textAnchor="middle" fontSize={10} fontWeight={600} fill={cor}>{nome}</text>
      </g>)}
    </svg>
    {(!palco || erro) && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-6 text-center text-[13px] text-muted">
      <p role={erro ? "alert" : "status"} className="rounded bg-panel px-3 py-2">{t(erro || "scene.preparing")}</p>
    </div>}
  </div>
}
