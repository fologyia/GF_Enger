/** A peça em 3D: a cena ocupa todo o espaço que os painéis deixam, e os controles pairam sobre ela. */
import { Crosshair, Flame, Loader2, Maximize, Play, Slice, SlidersHorizontal, Spline, Square } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { ampliacaoBoa, PALETAS, type CampoAberto, type Escala, type Paleta } from "@/components/cena-3d/campo"
import { CampoNaPeca, type Corte, type Foco, type PontoLido, type Vista } from "@/components/cena-3d/CampoNaPeca"
import type { Margens } from "@/components/cena-3d/palco"
import { Botao, BotaoIcone, cx } from "@/components/ui"
import { useComandos } from "@/stores/comandos"

import { Flutuante } from "./Flutuante"
import { DA_FADIGA, DOS_CICLOS, MENOR_E_PIOR, numero, valorDoCampo, type Grandeza, type Referencia, type ResultadoDaRodada } from "./modelo"

const VISTAS: Vista[] = ["iso", "front", "top", "side", "back"]
/** O que a escala de cores e a leitura do ponto tomam da cena. Em cima, é a altura da barra. */
const MARGENS = { direita: 108, base: 42, esquerda: 12 }
const CURTO = "rounded border border-line bg-bg px-1.5 py-1 text-[12px] outline-none focus:border-accent"
/** Cada controle que paira: só ele recebe o clique; no resto, o mouse continua girando a peça. */
const PAIRA = "pointer-events-auto flex items-center rounded-md border border-line bg-panel/90 text-[12px] shadow-sm backdrop-blur-sm"
const TEXTO = "flex h-6 items-center gap-1 rounded px-1.5 text-[11.5px] whitespace-nowrap text-muted hover:bg-surface hover:text-text"

function Seletor({ rotulo, className, children, ...resto }: React.SelectHTMLAttributes<HTMLSelectElement> & { rotulo: string }) {
  return <label className={cx(PAIRA, "h-7 min-w-0 pl-2 text-muted focus-within:border-accent")}>{rotulo}
    <select {...resto} className={cx("h-full min-w-0 cursor-pointer rounded-md bg-transparent px-1 font-medium text-text outline-none [&>option]:bg-panel", className)}>{children}</select>
  </label>
}

/** Campo da escala: vazio volta ao automático. */
function Extremo({ rotulo, valor, automatico, mudar }: { rotulo: string; valor: number | null; automatico: string; mudar: (v: number | null) => void }) {
  return <label className="flex items-center gap-1 text-muted">{rotulo}
    <input type="number" step="any" className={CURTO + " w-20"} placeholder={automatico} value={valor ?? ""}
      onChange={(e) => mudar(e.currentTarget.value === "" ? null : e.currentTarget.valueAsNumber)} />
  </label>
}

/** Sem largura, a barra do alto quebra em duas linhas: a peça começa embaixo dela. */
function useMargens() {
  const barra = useRef<HTMLDivElement>(null)
  const [altura, medir] = useState(32)
  useLayoutEffect(() => {
    const el = barra.current!, partes = Array.from(el.querySelectorAll("[data-linha]"))
    const olho = new ResizeObserver(() => {
      const topo = el.getBoundingClientRect().top
      medir(Math.round(Math.max(...partes.map((p) => p.getBoundingClientRect().bottom - topo))))
    })
    ;[el, ...partes].forEach((p) => olho.observe(p))
    return () => olho.disconnect()
  }, [])
  return { barra, margens: useMemo((): Margens => ({ ...MARGENS, topo: altura + 16 }), [altura]) }
}

const rotuloDaForca = (n: number) => `${numero(n / 1000, 2)} kN`

function Chave({ marcado, mudar, children, dica }: { marcado: boolean; mudar: (v: boolean) => void; children: ReactNode; dica?: string }) {
  return <label className="flex items-center gap-1.5" title={dica}>
    <input type="checkbox" checked={marcado} onChange={(e) => mudar(e.currentTarget.checked)} />{children}
  </label>
}

function Legenda({ escala, campo, unidade, limite, ler, marca }: {
  unidade: string; escala: Escala; campo: CampoAberto; limite: number | null | undefined; ler: (v: number) => string; marca: string
}) {
  const { t } = useTranslation()
  const { minimo, maximo, paleta, realce } = escala
  // A peça fora da verificação não estica a escala: o que passa do máximo satura, e a legenda avisa.
  const maior = useMemo(() => campo.pontosValor.reduce((a, b) => Math.max(a, b), -Infinity), [campo])
  const altura = (v: number) => 100 * (maximo - v) / Math.max(maximo - minimo, 1e-12)
  const cores = PALETAS[paleta].map((c, i, todas) => `rgb(${c.join(" ")}) ${100 * i / (todas.length - 1)}%`).join(", ")
  return <div aria-label={t("fea.scale")} role="img"
    className="pointer-events-none absolute top-1/2 right-2 z-10 flex h-[min(27rem,62%)] w-[5.9rem] -translate-y-1/2 flex-col gap-2 rounded-md bg-panel/70 px-1.5 py-2 text-[11px] tabular-nums backdrop-blur-sm">
    <span className="font-medium">{unidade || campo.bruto.rotulo}</span>
    <div className="relative ml-1 min-h-0 flex-1">
      <div className="absolute inset-y-0 left-0 w-4 rounded-sm border border-line" style={{ background: `linear-gradient(to top, ${cores})` }} />
      {realce && <div className="absolute left-0 w-4 bg-[rgb(205_211_219)]" style={realce.abaixo
        ? { top: 0, height: `${Math.max(0, Math.min(100, altura(realce.limite)))}%` }
        : { bottom: 0, top: `${Math.max(0, Math.min(100, altura(realce.limite)))}%` }} />}
      {Array.from({ length: 6 }, (_, i) => maximo - (maximo - minimo) * i / 5).map((v, i) => <span key={i}
        className="absolute left-5 -translate-y-1/2 text-muted" style={{ top: `${i * 20}%` }}>
        {i === 0 && maior > maximo + 1e-4 * Math.abs(maximo) ? "≥ " : ""}{ler(v)}</span>)}
      {limite != null && limite > minimo && limite < maximo && <span className="absolute left-0 flex w-full items-center" style={{ top: `${altura(limite)}%` }}>
        <i className="h-0.5 w-5 bg-text" /><b className="ml-9 rounded bg-panel px-0.5">{marca}</b></span>}
    </div>
    <span className="mt-1 flex items-center gap-1.5 text-muted"><i className="size-3 rounded-sm border border-line bg-[rgb(168_177_188)]" />{t("fea.noData")}</span>
  </div>
}

function LegendaDoRegime() {
  const { t } = useTranslation()
  return <ul aria-label={t("fea.scale")}
    className="pointer-events-none absolute top-1/2 right-2 z-10 flex w-[7.5rem] -translate-y-1/2 flex-col gap-2 rounded-md bg-panel/70 px-1.5 py-2 text-[11px] backdrop-blur-sm">
    {PALETAS.regime.map((c, i) => <li key={i} className="flex items-start gap-1.5">
      <i className="mt-0.5 size-3 shrink-0 rounded-sm border border-line" style={{ background: `rgb(${c.join(" ")})` }} />{t(`fea.regime.${i}`)}</li>)}
  </ul>
}

export function Peca({
  campo, r, rodadas, grandeza, etapa, completar, pendente, foco, apelidos, referencias, comparar, descontar, pecas, mostrarPecas, escolher, trocarRodada, mudarCompletar, irAoPico,
  deformada, deformar, usarNo, usarNaLinha, usarNaRegiao,
}: {
  campo: CampoAberto; r: ResultadoDaRodada; rodadas: { chave: string; nome: string }[]
  grandeza: Grandeza; etapa: number | null; completar: boolean; pendente: boolean; foco: Foco | null
  apelidos: Record<string, string>
  referencias: (Referencia & { nome: string })[]
  comparar: Referencia | null
  descontar: (r: Referencia | null) => void
  pecas: string[]
  mostrarPecas: (nomes: string[]) => void
  escolher: (grandeza: Grandeza, etapa: number | null) => void
  trocarRodada: (chave: string) => void
  mudarCompletar: (v: boolean) => void
  irAoPico: () => void
  /** Fica com quem pede o campo: sem a deformada, os deslocamentos de cada vértice não precisam vir. */
  deformada: boolean
  deformar: (v: boolean) => void
  /** Leva o nó clicado para o último par da boca, nos critérios do projeto. */
  usarNo?: (lado: "e" | "d", no: number) => void
  /** Leva o nó clicado para a última linha na espessura. */
  usarNaLinha?: (ponta: "inicio" | "fim", no: number) => void
  /** Leva o ponto clicado para uma região de convergência de malha. */
  usarNaRegiao?: (ponto: [number, number, number]) => void
}) {
  const { t } = useTranslation()
  const menorEPior = MENOR_E_PIOR.includes(campo.bruto.grandeza), regime = campo.bruto.grandeza === "regime"
  const [limites, limitar] = useState<[number | null, number | null]>([null, null])
  const [paleta, pintar] = useState<"sequencial" | "solidworks">("sequencial")
  const [realce, realcar] = useState(false)
  const [translucida, clarear] = useState(true)
  const [pontos, mostrarPontos] = useState(false)
  const [zonas, mostrarZonas] = useState(false)
  const [apoios, mostrarApoios] = useState(false)
  const [vezes, ampliar] = useState<number | null>(null)
  const [animar, mexer] = useState(false)
  const [percorrer, andar] = useState(false)
  const [corte, cortar] = useState<Corte | null>(null)
  const [vista, olhar] = useState<{ nome: Vista; chave: number }>({ nome: "iso", chave: 0 })
  const [ponto, escolherPonto] = useState<PontoLido | null>(null)
  const { bruto } = campo
  const verificadas = (r.pecas ?? []).filter((p) => p.verificada).map((p) => p.nome)

  useEffect(() => { limitar([null, null]) }, [bruto.grandeza, r.chave])
  // Outro campo, outra etapa: o valor lido antes não vale mais.
  useEffect(() => { escolherPonto(null) }, [bruto])
  useEffect(() => { cortar(null); ampliar(null); andar(false) }, [r.chave])
  const ver = (nome: Vista) => olhar((antes) => ({ nome, chave: antes.chave + 1 }))
  useEffect(() => useComandos.getState().registrar({ ajustar: () => ver("atual") }), [])

  const diferenca = !!bruto.diferenca_de
  const extremo = Math.max(Math.abs(bruto.minimo), Math.abs(bruto.maximo), 1e-9)
  // Ao percorrer, a mesma cor vale o mesmo em todas as etapas.
  const doPercurso = percorrer ? (r.campos ?? []).filter((c) => c.grandeza === grandeza).map((c) => c.estatistica) : []
  const menor = Math.min(bruto.minimo, ...doPercurso.map((e) => e.minimo)), maior = Math.max(bruto.maximo, ...doPercurso.map((e) => e.maximo))
  const automatico: [number, number] = regime ? [0, 3] : diferenca ? [-extremo, extremo] : [menorEPior || menor < 0 ? menor : 0, maior]
  const tamanho = Math.hypot(...[0, 1, 2].map((k) => bruto.caixa_max[k]! - bruto.caixa_min[k]!))
  const temDeformada = !!bruto.deslocamento_maximo_mm
  // Uma ampliação só para todas as etapas: assim dá para comparar uma com a outra.
  const maiorDeslocamento = Math.max(bruto.deslocamento_maximo_mm ?? 0, ...(r.campos ?? []).filter((c) => c.grandeza === "ures").map((c) => c.estatistica.maximo))
  const ampliacao = vezes ?? ampliacaoBoa(maiorDeslocamento, tamanho)
  const minimo = limites[0] ?? automatico[0]
  const maximo = Math.max(limites[1] ?? automatico[1], minimo + 1e-9)
  // A vida vem em logaritmo, para a cor: na tela, ela se lê e se digita em ciclos.
  const log = !!bruto.logaritmica
  const real = (v: number) => log ? 10 ** v : v
  const interno = (v: number | null) => v == null || !log ? v : v > 0 ? Math.log10(v) : null
  const digitado = (v: number | null) => v == null || !log ? v : Math.round(10 ** v)
  const exigida = r.fadigas?.[0]?.vida_exigida
  const limite = log && exigida ? Math.log10(exigida) : bruto.limite
  const escala = useMemo<Escala>(() => {
    // Na paleta do SolidWorks o FOS também inverte: vermelho é sempre o pior.
    const nome: Paleta = regime ? "regime" : diferenca ? "divergente" : paleta === "solidworks" ? "solidworks" : menorEPior ? "invertida" : "sequencial"
    return { minimo, maximo, paleta: nome, realce: realce && limite != null ? { limite, abaixo: menorEPior } : undefined }
  }, [minimo, maximo, paleta, realce, limite, menorEPior, diferenca, regime])
  const daUnidade = bruto.unidade === "ciclos" || bruto.unidade === "blocos" ? t(`fea.fat.unit.${bruto.unidade}`) : bruto.unidade
  const unidade = daUnidade ? ` ${daUnidade}` : ""
  const apelido = (p: PontoLido) => apelidos[`${r.chave}:${p.faceId}`] || p.face
  const ler = (v: number) => valorDoCampo(real(v), bruto.grandeza)
  const texto = (v: number) => regime ? t(`fea.regime.${Math.round(v)}`) : ler(v) + unidade
  const etapas = [...new Set(r.campos?.filter((c) => !DA_FADIGA.includes(c.grandeza)).map((c) => c.etapa ?? null))]
  // A fadiga não tem etapa: ao vê-la, a lista continua mostrando os campos da etapa avaliada.
  const daFadiga = DA_FADIGA.includes(grandeza)
  const base = daFadiga && !etapas.includes(etapa) ? r.etapa_avaliada ?? etapas[0] ?? null : etapa
  const camposDaEtapa = (r.campos ?? []).filter((c) => (c.etapa ?? null) === base && !DA_FADIGA.includes(c.grandeza))
  // Os campos dos ciclos só existem na etapa do último alívio; a lista leva até lá de qualquer etapa. Os da fadiga, em nenhuma.
  const dosCiclos = (r.campos ?? []).filter((c) => DA_FADIGA.includes(c.grandeza) || (DOS_CICLOS.includes(c.grandeza) && (c.etapa ?? null) !== base))
  const irPara = (nova: number | null) => {
    const tem = r.campos?.some((c) => c.grandeza === grandeza && (c.etapa ?? null) === nova)
    escolher(tem ? grandeza : r.campos?.find((c) => (c.etapa ?? null) === nova)?.grandeza ?? grandeza, nova)
  }
  // Passa de uma etapa para a outra depois que a atual aparece.
  useEffect(() => {
    if (!percorrer || daFadiga || pendente || etapas.length < 2) return
    const espera = window.setTimeout(() => irPara(etapas[(etapas.indexOf(etapa) + 1) % etapas.length]!), 1200)
    return () => window.clearTimeout(espera)
  })
  const eixo = corte?.eixo ?? 0
  const [de, ate] = [bruto.caixa_min[eixo]!, bruto.caixa_max[eixo]!]
  const temPeca = bruto.superficie !== "pontos"
  const { barra, margens } = useMargens()

  return <section aria-label={t("fea.piece")} className="relative h-full min-h-0 overflow-hidden">
    <div className={cx("h-full", pendente && "opacity-80")}>
      <CampoNaPeca campo={campo} escala={escala} translucida={translucida} mostrarPontos={pontos} mostrarZonas={zonas} corte={corte}
        mostrarApoios={apoios} rotuloDaForca={rotuloDaForca} deformar={deformada && temDeformada ? ampliacao : 0} animar={animar}
        vista={vista} foco={foco} margens={margens} texto={texto} apelido={apelido} aoEscolher={escolherPonto} />
    </div>
    {regime ? <LegendaDoRegime /> : <Legenda escala={escala} campo={campo} unidade={daUnidade} limite={limite} ler={ler}
      marca={bruto.grandeza === "tensao_vm" ? "fy" : t(log ? "fea.fat.required" : "fea.limit")} />}

    <div ref={barra} className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-wrap items-start justify-between gap-1.5">
      <div className="flex max-w-full min-w-0 flex-col items-start gap-1.5">
        <div data-linha className="flex max-w-full flex-wrap items-center gap-1.5">
          {rodadas.length > 1 && <Seletor rotulo={t("fea.run")} className="max-w-52" value={r.chave} onChange={(e) => trocarRodada(e.currentTarget.value)}>
            {rodadas.map((x) => <option key={x.chave} value={x.chave}>{x.nome}</option>)}
          </Seletor>}
          {(r.pecas?.length ?? 0) > 1 && <Seletor rotulo={t("fea.parts")} className="max-w-44" value={pecas.length ? JSON.stringify(pecas) : ""}
            onChange={(e) => mostrarPecas(e.currentTarget.value ? JSON.parse(e.currentTarget.value) as string[] : [])}>
            <option value="">{t("fea.partsAll")}</option>
            {verificadas.length > 1 && verificadas.length < r.pecas!.length && <option value={JSON.stringify(verificadas)}>{t("fea.partsChecked")}</option>}
            {r.pecas!.map((p) => <option key={p.nome} value={JSON.stringify([p.nome])}>{p.nome}{p.verificada ? "" : ` (${t("fea.auxiliary")})`}</option>)}
          </Seletor>}
          <Seletor rotulo={t("fea.field")} className="max-w-64" value={grandeza} onChange={(e) => {
            const nova = e.currentTarget.value as Grandeza, doCiclo = dosCiclos.find((c) => c.grandeza === nova)
            escolher(nova, doCiclo ? doCiclo.etapa ?? null : base)
          }}>
            {camposDaEtapa.map((c) => <option key={c.grandeza + c.local} value={c.grandeza}>{t(`fea.q.${c.grandeza}`)}</option>)}
            {dosCiclos.map((c) => <option key={c.grandeza} value={c.grandeza}>{t(`fea.q.${c.grandeza}`)}</option>)}
          </Seletor>
          {etapas.length > 1 && <Seletor rotulo={t("fea.step")} value={String(etapa)}
            onChange={(e) => { andar(false); irPara(e.currentTarget.value === "null" ? null : Number(e.currentTarget.value)) }}>
            {!etapas.includes(etapa) && <option value={String(etapa)} disabled>—</option>}
            {etapas.map((e) => <option key={String(e)} value={String(e)}>{e ?? "—"}</option>)}
          </Seletor>}
          {etapas.length > 1 && !daFadiga && <span className={PAIRA}><BotaoIcone rotulo={t(percorrer ? "fea.stop" : "fea.playSteps")} ativo={percorrer} className="!h-[26px]"
            onClick={() => andar(!percorrer)}>{percorrer ? <Square size={13} /> : <Play size={14} />}</BotaoIcone></span>}
          {referencias.length > 0 && <Seletor rotulo={t("fea.compareWith")} className="max-w-44" value={comparar ? JSON.stringify([comparar.rodada, comparar.etapa]) : ""} onChange={(e) => {
            if (!e.currentTarget.value) return descontar(null)
            const [rodada, qual] = JSON.parse(e.currentTarget.value) as [string, number | null]
            descontar({ rodada, etapa: qual })
          }}>
            <option value="">{t("fea.compareNone")}</option>
            {referencias.map((x) => <option key={JSON.stringify([x.rodada, x.etapa])} value={JSON.stringify([x.rodada, x.etapa])}>{x.nome}</option>)}
          </Seletor>}
          {pendente && <span role="status" className={cx(PAIRA, "h-7 gap-1.5 px-2 text-muted")}><Loader2 size={13} aria-hidden className="animate-spin" />{t("fea.updating")}</span>}
        </div>
        {temDeformada && deformada && <div role="group" aria-label={t("fea.deformed")} className={cx(PAIRA, "gap-1.5 px-2 py-1")}>{t("fea.deformed")}
          <input type="number" min={0} step="any" aria-label={t("fea.amplification")} className={CURTO + " w-20"} value={ampliacao}
            onChange={(e) => ampliar(e.currentTarget.value === "" ? null : Math.max(0, e.currentTarget.valueAsNumber))} />×
          <Botao className="!h-6 !px-2" aria-pressed={animar} onClick={() => mexer(!animar)}>{t(animar ? "fea.stop" : "fea.animate")}</Botao>
        </div>}
        {corte && <div role="group" aria-label={t("fea.cut")} className={cx(PAIRA, "gap-2 px-2 py-1")}>{t("fea.cut")}
          <select aria-label={t("fea.cutAxis")} className={CURTO} value={corte.eixo} onChange={(e) => {
            const k = Number(e.currentTarget.value) as Corte["eixo"]
            cortar({ ...corte, eixo: k, posicao: (bruto.caixa_min[k]! + bruto.caixa_max[k]!) / 2 })
          }}>{["X", "Y", "Z"].map((n, k) => <option key={n} value={k}>{n}</option>)}</select>
          <input type="range" aria-label={t("fea.cutPosition")} className="w-44" min={de} max={ate} step={(ate - de) / 400 || 1} value={corte.posicao}
            onChange={(e) => cortar({ ...corte, posicao: e.currentTarget.valueAsNumber })} />
          <span className="w-16 text-right tabular-nums">{numero(corte.posicao, 1)} mm</span>
          <Chave marcado={corte.inverter} mudar={(v) => cortar({ ...corte, inverter: v })}>{t("fea.cutFlip")}</Chave>
        </div>}
      </div>
      <div data-linha className="ml-auto flex max-w-full flex-wrap justify-end gap-1.5">
        <div role="group" aria-label={t("fea.views")} className={cx(PAIRA, "gap-px p-px")}>
          {VISTAS.map((v) => <button key={v} type="button" className={TEXTO} onClick={() => ver(v)}>{t(`fea.view.${v}`)}</button>)}
          <button type="button" className={TEXTO} onClick={irAoPico}><Crosshair size={13} aria-hidden />{t("fea.goToPeak")}</button>
          <BotaoIcone rotulo={t("fea.fit")} atalho="F" className="!size-6" onClick={() => ver("atual")}><Maximize size={14} /></BotaoIcone>
        </div>
        <div className={cx(PAIRA, "gap-px p-px")}>
          {temDeformada && <BotaoIcone rotulo={t("fea.deformed")} dica={`${t("fea.deformed")}. ${t("fea.deformedHelp")}`} ativo={deformada} className="!size-6"
            onClick={() => deformar(!deformada)}><Spline size={14} /></BotaoIcone>}
          <BotaoIcone rotulo={t("fea.cut")} ativo={!!corte} className="!size-6"
            onClick={() => cortar(corte ? null : { eixo: 0, posicao: (bruto.caixa_min[0] + bruto.caixa_max[0]) / 2, inverter: false })}><Slice size={14} /></BotaoIcone>
          {limite != null && <BotaoIcone rotulo={t(menorEPior ? "fea.highlightBelow" : "fea.highlight", { limite: texto(limite) })} ativo={realce} className="!size-6"
            onClick={() => realcar(!realce)}><Flame size={14} /></BotaoIcone>}
          <Flutuante rotulo={t("fea.display")} icone={<SlidersHorizontal size={14} />} className="right-0 w-72 max-h-[70vh]">
            <div className="space-y-2.5">
              {!regime && <div className="flex items-center justify-between gap-2">
                <Extremo rotulo={t("fea.min")} valor={digitado(limites[0])} automatico={ler(automatico[0])} mudar={(v) => limitar([interno(v), limites[1]])} />
                <Extremo rotulo={t("fea.max")} valor={digitado(limites[1])} automatico={ler(automatico[1])} mudar={(v) => limitar([limites[0], interno(v)])} />
              </div>}
              {!diferenca && !regime && <label className="flex items-center justify-between gap-2 text-muted">{t("fea.palette")}
                <select className={CURTO + " text-text"} value={paleta} onChange={(e) => pintar(e.currentTarget.value as typeof paleta)}>
                  <option value="sequencial">{t("fea.palette.sequential")}</option>
                  <option value="solidworks">SolidWorks</option>
                </select>
              </label>}
              {!!bruto.apoios?.length && <Chave marcado={apoios} mudar={mostrarApoios}>{t("fea.supports")}</Chave>}
              {!!bruto.zonas?.length && <Chave marcado={zonas} mudar={mostrarZonas}>{t("fea.zones", { n: bruto.zonas.length })}</Chave>}
              {temPeca && <Chave marcado={translucida} mudar={clarear} dica={t("fea.translucentHelp")}>{t("fea.translucent")}</Chave>}
              {temPeca && <Chave marcado={pontos} mudar={mostrarPontos}>{t("fea.points")}</Chave>}
              {bruto.grandeza === "tensao_vm" && !!r.nos_so_no_fos && <Chave marcado={completar} mudar={mudarCompletar} dica={t("fea.fromFosHelp")}>{t("fea.fromFos")}</Chave>}
            </div>
          </Flutuante>
        </div>
      </div>
    </div>

    <div className="pointer-events-none absolute right-2 bottom-2 left-[82px] z-20 flex items-end justify-between gap-2 text-[11.5px]">
      <div className={cx(PAIRA, "min-w-0 flex-wrap gap-x-2 gap-y-1 px-2 py-1 !text-[11.5px]")}>
        <output aria-label={t("fea.selectedPoint")} className="min-w-0">
          {ponto ? t(bruto.local === "no" ? "fea.nodeReading" : "fea.elementReading", {
            id: ponto.id, valor: texto(ponto.valor), x: numero(ponto.x, 2), y: numero(ponto.y, 2), z: numero(ponto.z, 2),
          }) + (ponto.face ? ` · ${apelido(ponto)}` : "") : <span className="text-muted">{t("fea.clickPoint")}</span>}
        </output>
        {ponto && bruto.local === "no" && usarNo && <span className="flex flex-wrap gap-1">
          {(["e", "d"] as const).map((lado) => <Botao key={lado} className="!h-6 !px-2" title={t("fea.proj.useNodeHelp")}
            onClick={() => usarNo(lado, ponto.id)}>{t(lado === "e" ? "fea.proj.useAsE" : "fea.proj.useAsD")}</Botao>)}
          {usarNaLinha && (["inicio", "fim"] as const).map((ponta) => <Botao key={ponta} className="!h-6 !px-2" title={t("fea.lin.useNodeHelp")}
            onClick={() => usarNaLinha(ponta, ponto.id)}>{t(ponta === "inicio" ? "fea.lin.useAsStart" : "fea.lin.useAsEnd")}</Botao>)}
          {usarNaRegiao && <Botao className="!h-6 !px-2" title={t("fea.mesh.useHelp")}
            onClick={() => usarNaRegiao([ponto.x, ponto.y, ponto.z])}>{t("fea.mesh.use")}</Botao>}
        </span>}
      </div>
      <span className="shrink-0 rounded bg-panel/80 px-1.5 py-1 text-right text-muted">
        {t(bruto.local === "no" ? "fea.nodeCount" : "fea.elementCount", { count: campo.pontosId.length })}
        {diferenca && ` · ${t("fea.difference", { nome: bruto.diferenca_de })}`}
        {!!bruto.sem_par && ` · ${t("fea.unmatched", { n: bruto.sem_par })}`}
        {deformada && temDeformada && ` · ${t("fea.deformedBy", { vezes: numero(ampliacao, ampliacao < 1 ? 2 : 0), maximo: numero(bruto.deslocamento_maximo_mm, 3) })}`}
        {bruto.aviso && <b className="font-medium text-warn"> · {t(`fea.warn.${bruto.aviso}`)}</b>}
      </span>
    </div>
  </section>
}
