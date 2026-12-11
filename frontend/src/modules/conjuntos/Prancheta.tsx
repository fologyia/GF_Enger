/**
 * Prancheta do conjunto: desenha peças (clique no início e no fim), põe apoios e ligações com um
 * clique e cargas com dois (força: ponto e direção; momento: ponto e sentido; distribuída: início e
 * fim na peça), abrindo o valor logo ali. No modo Forças mostra as reações, a deformada e o
 * diagrama escolhido. Coordenadas do mundo em mm com y para cima; a vista guarda centro e escala.
 *
 * Ponto sobre a peça fica exatamente na linha dela (sem arredondar x e y), senão a peça inclinada
 * não se liga: é o que faz uma peça nascer no meio de outra e ficar presa a ela (ligação em T).
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE, type WheelEvent } from "react"

import type { components } from "@/types/api"

import {
  adicionarApoio, adicionarCarga, adicionarPeca, comprimento, garantirNo, kN, kNm, moverNo, naGrade, GRADE_MM, noPerto, noPorId, nosEmT,
  fmt, pecaPerto, pontoDaCarga, pontoNaPeca, projetar, remover, trocar, type Apoio, type Carga, type No, type Distribuida, type Peca,
  type Portico, type ResultadoDoCaso, type ResultadoDoPortico,
} from "./lib/portico"
import { COR_DA_FAIXA, NOME_DO_GOVERNANTE, faixaDaUtilizacao, textoDoUso, utilizacaoDasPecas, utilizacaoDosNos } from "./lib/utilizacao"
import { NOME, extremos, leitura as lerNaPeca, texto, valorEm as interpola, type Grandeza } from "./lib/diagramas"
import { cotasDasPecas, cotasDosEixos } from "./lib/cotas"
import {
  apoiosComTipo, cargasNoCaso, colidiria, contar, duplicarSelecao, espelharSelecao, moverSelecao, nosComLigacao, nosDaSelecao, pecasComModulo,
  pecasComPontas, selecionarNaJanela, caixaDe, tudo,
} from "./lib/edicao"
import { encaixarPonto, type Encaixe } from "./lib/encaixe"
import {
  BarraDaPrancheta, CartaoDeLeitura, EntradaNumerica, EXIBICAO_PADRAO, type AcoesDaSelecao, type DadosDaLeitura, type Exibicao, type PontoExtremo,
  PainelDaSelecao, type ValoresDigitados,
} from "./PranchetaPaineis"
import { Cotas, EscalaDoTexto, JanelaDeSelecao, MarcaDoEncaixe, Medidas, useEscalaDoTexto, type AjusteDaCota, type EixosDaCota, type Medida } from "./PranchetaSvg"

export type Ferramenta =
  | "selecionar" | "peca" | "apoio:engaste" | "apoio:pino" | "apoio:rolete" | "apoio:mola" | "apoio:deslizante"
  | "ligacao:pino" | "forca" | "momento" | "distribuida" | "torque" | "medir"
export type Diagrama = Grandeza
type Envoltoria = components["schemas"]["EnvoltoriaDaPeca"]

interface Props {
  portico: Portico
  aoMudar: (p: Portico) => void
  ferramenta: Ferramenta
  definirFerramenta: (f: Ferramenta) => void
  selecao: string | null
  selecionar: (id: string | null) => void
  caso?: ResultadoDoCaso
  diagrama?: Diagrama | null
  deformada?: boolean
  modoLivre?: Record<string, number[]> | null
  /** Só olhar (modo Forças): seleciona, mas não arrasta nem apaga. */
  travado?: boolean
  /** O caso em que as cargas novas entram; as dos outros casos ficam apagadas. */
  casoAtivo?: string
  /** O item que impede a conta (pendência grave), marcado no desenho. */
  destaque?: string | null
  /** Multiplica o tamanho do diagrama e da deformada no desenho. */
  escala?: number
  /** Envoltória das combinações: o diagrama sai com a curva do maior e a do menor. */
  envoltoria?: Envoltoria[] | null
  /** O resultado inteiro: as propriedades (Sy) e as combinações, para a utilização no desenho. */
  resultado?: ResultadoDoPortico
}

type Onde = { no: string | null; peca: string | null; s: number }
/** Carga a meio caminho: o primeiro clique já foi. */
type Pendente =
  | { tipo: "forca"; x: number; y: number; onde: Onde }
  | { tipo: "momento"; x: number; y: number; onde: Onde; ultimo: number | null; giro: number }
  | { tipo: "distribuida"; x: number; y: number; pecas: string[] }
/** O valor da carga recém-posta, num campo ao lado dela. */
type Valor = { id: string; sx: number; sy: number; rotulo: string; unidade: string; inicial: number }

const PASSO_NA_PECA = 10 // mm
const GRAUS_DE_ENCAIXE = 15

const PX_DE_ENCAIXE = 12
const HALO = { stroke: "var(--color-bg)", strokeWidth: 3, paintOrder: "stroke" } as const
const COR = { peca: "var(--color-text)", sel: "var(--color-accent)", carga: "#e5484d", reacao: "#30a46c", diag: "#3e63dd", erro: "#f5a524" }

const CHAVE_DA_EXIBICAO = "gbenger.estruturas.exibicao"

function exibicaoGuardada(): Exibicao {
  try {
    const cru = JSON.parse(localStorage.getItem(CHAVE_DA_EXIBICAO) ?? "null") as Partial<Exibicao> | null
    return { ...EXIBICAO_PADRAO, ...(cru ?? {}) }
  } catch { return EXIBICAO_PADRAO }
}

/** O arraste em curso: mover um nó, mover a seleção, a janela de seleção ou deslizar a vista. */
type Arraste =
  | { tipo: "no"; id: string }
  | { tipo: "pan"; x: number; y: number; cx: number; cy: number }
  | { tipo: "grupo"; ids: string[]; ref: { x: number; y: number }; m0: { x: number; y: number }; base: Portico; moveu: boolean; id: string }
  | { tipo: "cota"; id: string; x0: number; y0: number; base: AjusteDaCota; eixos: EixosDaCota }
  | { tipo: "janela"; a: { x: number; y: number }; b: { x: number; y: number }; soma: boolean }

export function Prancheta(props: Props) {
  const { ferramenta, selecao, caso, diagrama, deformada, modoLivre, travado, destaque, envoltoria } = props
  const escala = props.escala ?? 1
  const [lendo, definirLendo] = useState<{ peca: string; s: number; sx: number; sy: number } | null>(null)
  const casoAtivo = props.casoAtivo ?? "C1"
  const caixa = useRef<HTMLDivElement>(null)
  const [tam, definirTam] = useState({ w: 800, h: 500 })
  const [vista, definirVista] = useState<{ cx: number; cy: number; k: number } | null>(null)
  const [cursor, definirCursor] = useState<Encaixe | null>(null)
  const [inicio, definirInicio] = useState<{ x: number; y: number } | null>(null)
  const [bruto, definirBruto] = useState<{ x: number; y: number; shift: boolean } | null>(null)
  const [pendente, definirPendente] = useState<Pendente | null>(null)
  const [valor, definirValor] = useState<Valor | null>(null)
  const [exibicao, definirExibicao] = useState<Exibicao>(exibicaoGuardada)
  const mudarExibicao = (parcial: Partial<Exibicao>) => definirExibicao((e) => {
    const novo = { ...e, ...parcial }
    try { localStorage.setItem(CHAVE_DA_EXIBICAO, JSON.stringify(novo)) } catch { /* sem armazenamento: vale só nesta sessão */ }
    return novo
  })
  const [multi, definirMulti] = useState<string[]>(() => (props.selecao ? [props.selecao] : []))
  const [janela, definirJanela] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null)
  const [ajustesDasCotas, definirAjustesDasCotas] = useState<Record<string, AjusteDaCota>>({})
  const [medidas, definirMedidas] = useState<Medida[]>([])
  const [medindoDe, definirMedindoDe] = useState<{ x: number; y: number } | null>(null)
  const [entrada, definirEntrada] = useState<{ modo: "peca" | "ponto"; inicial: string } | null>(null)
  const [numerico, definirNumerico] = useState<ValoresDigitados | null>(null)
  /** O pórtico durante um arraste: só vira alteração (e uma entrada no desfazer) quando se solta. */
  const [arrastando, definirArrastando] = useState<Portico | null>(null)
  const portico = arrastando ?? props.portico
  // O que a própria prancheta mandou: o resto (modelo pronto, texto, desfazer) vem de fora.
  // Pelo conteúdo: o cache do pai reaproveita os pedaços iguais e devolve outro objeto.
  const proprio = useRef<string | null>(null)
  const aoMudar = (p: Portico) => { proprio.current = JSON.stringify(p); props.aoMudar(p) }
  const copiado = useRef<{ ids: string[]; vezes: number } | null>(null)
  const [aviso, definirAviso] = useState<string | null>(null)
  const avisoDe = useRef(0)
  function avisar(texto: string) {
    definirAviso(texto)
    window.clearTimeout(avisoDe.current)
    avisoDe.current = window.setTimeout(() => definirAviso(null), 3500)
  }
  useEffect(() => { definirPendente(null); definirInicio(null); definirMedindoDe(null); definirEntrada(null); definirNumerico(null) }, [ferramenta])
  const arraste = useRef<Arraste | null>(null)
  const [fase, definirFase] = useState(0)
  const porticoInicial = useRef(portico)

  useEffect(() => {
    const el = caixa.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      if (!e) return
      const novo = { w: e.contentRect.width, h: e.contentRect.height }
      definirTam(novo)
      // A vista é fixada na primeira medida: desenhar não pode mexer no enquadramento.
      definirVista((atual) => atual ?? enquadrar(porticoInicial.current, novo))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Ao entrar ou sair do modo Forças a faixa de leitura aparece ou some: confere de novo.
  const mudouTravado = useRef(false)
  const travadoAntes = useRef(travado)
  if (travadoAntes.current !== travado) { travadoAntes.current = travado; mudouTravado.current = true }
  // Trocado de fora e com nó fora da tela (um modelo pronto, o texto desenhado): enquadra de novo.
  useEffect(() => {
    const p = props.portico
    if ((JSON.stringify(p) === proprio.current && !mudouTravado.current) || !vista || !(p.nos ?? []).length) return
    mudouTravado.current = false
    const baixo = travado ? FAIXA_DA_LEITURA + 70 : 20  // + as setas das reações, logo abaixo dos apoios
    const fora = (p.nos ?? []).some((n) => {
      const x = tam.w / 2 + (n.x - vista.cx) * vista.k, y = tam.h / 2 - (n.y - vista.cy) * vista.k
      return x < 20 || y < 50 || x > tam.w - 20 || y > tam.h - baixo
    })
    if (fora) definirVista(enquadrar(p, tam, travado ? FAIXA_DA_LEITURA : 0))
  }, [props.portico, travado])  // eslint-disable-line react-hooks/exhaustive-deps

  // Enquadra o desenho na primeira vez (ou centraliza a origem num conjunto vazio).
  const v = useMemo(() => vista ?? enquadrar(portico, tam), [vista, portico, tam])
  const tela = (x: number, y: number) => ({ x: tam.w / 2 + (x - v.cx) * v.k, y: tam.h / 2 - (y - v.cy) * v.k })
  const mundo = (sx: number, sy: number) => ({ x: v.cx + (sx - tam.w / 2) / v.k, y: v.cy - (sy - tam.h / 2) / v.k })
  const tol = PX_DE_ENCAIXE / v.k

  // Mecanismo: o modo livre balança.
  useEffect(() => {
    if (!modoLivre) return
    let id = 0
    const passo = (t: number) => { definirFase(Math.sin(t / 300)); id = requestAnimationFrame(passo) }
    id = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(id)
  }, [modoLivre])

  // ---- seleção: um item (o inspetor mostra) ou vários (o painel da seleção aparece)
  // O que o pai escolheu por fora (a lista de resultados, o aviso "o que falta") vira a seleção daqui.
  useEffect(() => {
    if (selecao == null) definirMulti((m) => (m.length <= 1 ? [] : m))
    else definirMulti((m) => (m.length === 1 && m[0] === selecao ? m : [selecao]))
  }, [selecao])
  const escolhidos = travado ? (selecao ? [selecao] : []) : multi.length ? multi : selecao ? [selecao] : []
  const marcado = useMemo(() => new Set(escolhidos), [escolhidos.join("|")])  // eslint-disable-line react-hooks/exhaustive-deps
  const sel = (id: string) => marcado.has(id)
  function definirSelecao(ids: string[]) {
    definirMulti(ids)
    props.selecionar(ids.length === 1 ? ids[0]! : null)
  }
  function escolherItem(id: string, somar: boolean) {
    if (somar && !travado) definirSelecao(multi.includes(id) ? multi.filter((x) => x !== id) : [...(multi.length ? multi : selecao ? [selecao] : []), id])
    else definirSelecao([id])
  }
  const emGrupo = escolhidos.length > 1

  function mudarSelecao(novo: Portico, ids?: string[]) {
    aoMudar(novo)
    if (ids) definirSelecao(ids)
  }
  function duplicar(ids: string[], vezes: number) {
    const passo = 2 * GRADE_MM * vezes
    const [novo, novos] = duplicarSelecao(portico, ids, passo, -passo)
    if (novos.length) mudarSelecao(novo, novos)
  }
  const acoes: AcoesDaSelecao = {
    mover: (dx, dy) => {
      if (colidiria(portico, escolhidos, dx, dy)) avisar("Não moveu: um nó pararia em cima de outro.")
      else aoMudar(moverSelecao(portico, escolhidos, dx, dy))
    },
    duplicar: () => duplicar(escolhidos, 1),
    espelhar: (eixo) => aoMudar(espelharSelecao(portico, escolhidos, eixo)),
    excluir: () => { aoMudar(escolhidos.reduce((p, id) => remover(p, id), portico)); definirSelecao([]) },
    limpar: () => definirSelecao([]),
    apoio: (tipo) => aoMudar(apoiosComTipo(portico, escolhidos, tipo)),
    caso: (c) => aoMudar(cargasNoCaso(portico, escolhidos, c)),
    ligacao: (l) => aoMudar(nosComLigacao(portico, escolhidos, l)),
    pontas: (articulada) => aoMudar(pecasComPontas(portico, escolhidos, articulada)),
    modulo: (mpa) => aoMudar(pecasComModulo(portico, escolhidos, mpa)),
  }

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,select,textarea")) return
      const ctrl = e.ctrlKey || e.metaKey
      if (e.key === "Escape") {
        // Esc desfaz o passo do meio; depois limpa a seleção; um outro Esc volta para Selecionar.
        if (medindoDe) definirMedindoDe(null)
        else if (pendente || inicio) { definirPendente(null); definirInicio(null) }
        else if (escolhidos.length && !travado) definirSelecao([])
        else props.definirFerramenta("selecionar")
        return
      }
      if (travado) return  // olhando os resultados: nada de editar
      if ((e.key === "Delete" || e.key === "Backspace") && escolhidos.length) {
        e.preventDefault()
        aoMudar(escolhidos.reduce((p, id) => remover(p, id), portico))
        definirSelecao([])
        return
      }
      if (ctrl && e.key.toLowerCase() === "a") { e.preventDefault(); definirSelecao(tudo(portico)); return }
      if (ctrl && e.key.toLowerCase() === "c" && escolhidos.length) { copiado.current = { ids: escolhidos, vezes: 0 }; return }
      if (ctrl && e.key.toLowerCase() === "v" && copiado.current) {
        e.preventDefault()
        copiado.current.vezes += 1
        duplicar(copiado.current.ids.filter((id) => tudo(portico).includes(id)), copiado.current.vezes)
        return
      }
      if (ctrl && e.key.toLowerCase() === "d" && escolhidos.length) { e.preventDefault(); duplicar(escolhidos, 1); return }
      if (ctrl || e.altKey) return
      if (e.key.toLowerCase() === "o") { mudarExibicao({ ortogonal: !exibicao.ortogonal }); return }
      if (e.key.toLowerCase() === "g") { mudarExibicao({ grade: !exibicao.grade }); return }
      if (e.key.toLowerCase() === "l") { mudarExibicao({ polar: !exibicao.polar }); return }
      // Digitar números enquanto desenha a peça: comprimento e ângulo (ou, sem ponto inicial, as coordenadas).
      if (ferramenta === "peca" && /^[0-9]$/.test(e.key) && !entrada && (inicio || cursor)) {
        e.preventDefault()
        definirEntrada({ modo: inicio ? "peca" : "ponto", inicial: e.key })
        definirNumerico(null)
      }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  })

  /** Encaixe: nó > ponto médio > ponto da peça (de 10 em 10 mm) > alinhamento com outro ponto > grade. */
  function encaixar(x: number, y: number): Encaixe {
    const partida = ferramenta === "peca" ? inicio : ferramenta === "medir" ? medindoDe : null
    return encaixarPonto(portico, x, y, {
      tol, grade: exibicao.grade, passoNaPeca: PASSO_NA_PECA, passoDaGrade: exibicao.passoDaGrade,
      referencias: partida ? [{ x: partida.x, y: partida.y, nome: "o início" }] : [],
      ortogonalDe: exibicao.ortogonal && partida ? partida : null,
      polarDe: exibicao.polar && partida ? partida : null,
    })
  }

  /** Onde uma carga concentrada fica: no nó, ou na peça a s do início. */
  function ondeDaCarga(p: Encaixe): Onde | null {
    if (p.no) return { no: p.no, peca: null, s: 0 }
    if (p.peca) return { no: null, peca: p.peca.id, s: p.s ?? 0 }
    return null
  }

  /** As peças que passam pelo ponto (para a distribuída: o segundo clique escolhe a mesma). */
  function pecasNoPonto(x: number, y: number): string[] {
    return (portico.pecas ?? []).filter((pc) => projetar(portico, pc, x, y).fora <= tol).map((pc) => pc.id)
  }

  /** A posição s na peça, presa às pontas e de 10 em 10 mm. */
  function sNaPeca(peca: Peca, x: number, y: number) {
    const l = comprimento(portico, peca)
    const { s } = projetar(portico, peca, x, y)
    if (s < tol) return 0
    if (l - s < tol) return l
    return Math.min(l, Math.max(0, naGrade(s, PASSO_NA_PECA)))
  }

  /** Direção do segundo clique da força: do ponto para o cursor, de 15 em 15° (Shift solta). */
  function direcaoDaForca(pend: { x: number; y: number }, cursorBruto: { x: number; y: number; shift: boolean } | null): [number, number] {
    if (!cursorBruto) return [0, -1]
    const dx = cursorBruto.x - pend.x, dy = cursorBruto.y - pend.y
    if (Math.hypot(dx, dy) * v.k < PX_DE_ENCAIXE) return [0, -1]
    let ang = Math.atan2(dy, dx)
    if (!cursorBruto.shift) { const passo = (GRAUS_DE_ENCAIXE * Math.PI) / 180; ang = Math.round(ang / passo) * passo }
    return [Math.cos(ang), Math.sin(ang)]
  }

  function abrirValor(id: string, x: number, y: number, rotulo: string, unidade: string, inicial: number) {
    const t = tela(x, y)
    definirValor({ id, sx: t.x, sy: t.y, rotulo, unidade, inicial })
  }

  function gravarValor(texto: string) {
    if (!valor) return
    const numero = Number(texto.replace(",", "."))
    definirValor(null)
    if (!Number.isFinite(numero) || numero === valor.inicial) return
    const c = (portico.cargas ?? []).find((x) => x.id === valor.id)
    if (!c) return
    const mod = Math.abs(numero)
    let parcial: Partial<Carga>
    if (c.tipo === "forca") {
      const f = Math.hypot(c.fx ?? 0, c.fy ?? 0) || 1
      const sinal = numero < 0 ? -1 : 1
      parcial = { fx: ((c.fx ?? 0) / f) * mod * 1000 * sinal, fy: ((c.fy ?? 0) / f) * mod * 1000 * sinal }
    } else if (c.tipo === "momento") {
      parcial = { mz: Math.sign(c.mz || 1) * Math.sign(numero || 1) * mod * 1e6 }
    } else if (c.tipo === "distribuida") {
      const sinal = Math.sign(c.wi || -1) * Math.sign(numero || 1)
      parcial = { wi: sinal * mod, wf: c.wf == null ? null : sinal * mod }
    } else {
      parcial = { t: Math.sign(c.t || 1) * Math.sign(numero || 1) * mod * 1e6 }
    }
    aoMudar(trocar<Carga>(portico, "cargas", c.id, parcial))
  }

  function local(e: PE | WheelEvent) {
    const r = caixa.current!.getBoundingClientRect()
    return { sx: e.clientX - r.left, sy: e.clientY - r.top }
  }

  function clicar(e: PE<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const m = mundo(sx, sy)
    const noFundo = ferramenta === "selecionar" && e.target === e.currentTarget && e.button === 0
    if (e.button === 1 || e.button === 2 || (noFundo && travado)) {
      if (noFundo) definirSelecao([])
      arraste.current = { tipo: "pan", x: sx, y: sy, cx: v.cx, cy: v.cy }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (noFundo) {
      // Arrastar o fundo desenha a janela de seleção; o botão do meio ou o direito desliza a vista.
      arraste.current = { tipo: "janela", a: { x: sx, y: sy }, b: { x: sx, y: sy }, soma: e.shiftKey }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (ferramenta === "medir") {
      const p = encaixar(m.x, m.y)
      if (!medindoDe) { definirMedindoDe({ x: p.x, y: p.y }); return }
      definirMedidas((ms) => [...ms.slice(-11), { a: medindoDe, b: { x: p.x, y: p.y } }])
      definirMedindoDe(null)
      return
    }
    if (ferramenta === "peca") {
      const p = encaixar(m.x, m.y)
      if (!inicio) { definirInicio({ x: p.x, y: p.y }); return }
      const [novo, id] = adicionarPeca(portico, inicio, p, tol)
      if (id) { aoMudar(novo); definirSelecao([id]) }
      definirInicio(e.shiftKey ? null : { x: p.x, y: p.y })  // continua desenhando a partir da ponta (Esc para)
      return
    }
    if (ferramenta.startsWith("apoio:") || ferramenta === "ligacao:pino") {
      const p = encaixar(m.x, m.y)
      if (!noPerto(portico, p.x, p.y, tol) && !pecaPerto(portico, p.x, p.y, tol)) return
      const [q, no] = garantirNo(portico, p.x, p.y, tol)
      if (ferramenta === "ligacao:pino") {
        const atual = noPorId(q, no)!
        aoMudar(trocar<No>(q, "nos", no, { ligacao: atual.ligacao === "pino" ? "rigida" : "pino" }))
        definirSelecao([no])
        return
      }
      const [r, id] = adicionarApoio(q, no, ferramenta.slice(6) as Apoio["tipo"])
      aoMudar(r)
      definirSelecao([id])
      return
    }
    if (ferramenta === "forca" || ferramenta === "momento") {
      if (!pendente) {
        const p = encaixar(m.x, m.y)
        const onde = ondeDaCarga(p)
        if (!onde) return
        definirPendente(ferramenta === "forca"
          ? { tipo: "forca", x: p.x, y: p.y, onde }
          : { tipo: "momento", x: p.x, y: p.y, onde, ultimo: null, giro: 0 })
        return
      }
      if (pendente.tipo === "forca") {
        const [ux, uy] = direcaoDaForca(pendente, { x: m.x, y: m.y, shift: e.shiftKey })
        const limpo = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n)
        const [q, id] = adicionarCarga(portico, { tipo: "forca", ...pendente.onde, fx: limpo(ux * 10000), fy: limpo(uy * 10000), direcao: "global", caso: casoAtivo })
        aoMudar(q); definirSelecao([id])
        abrirValor(id, pendente.x, pendente.y, "Força", "kN", 10)
      } else if (pendente.tipo === "momento") {
        const sinal = pendente.giro < 0 ? -1 : 1
        const [q, id] = adicionarCarga(portico, { tipo: "momento", ...pendente.onde, mz: sinal * 1e6, caso: casoAtivo })
        aoMudar(q); definirSelecao([id])
        abrirValor(id, pendente.x, pendente.y, sinal > 0 ? "Momento (anti-horário)" : "Momento (horário)", "kN·m", 1)
      }
      definirPendente(null)
      return
    }
    if (ferramenta === "torque") {
      // Torque no eixo de uma peça (eixo, barra reta): um clique sobre ela e o valor ao lado.
      const p = encaixar(m.x, m.y)
      const onde = ondeDaCarga(p)
      const peca = onde?.peca ?? (onde?.no ? (portico.pecas ?? []).find((pc) => pc.no_i === onde.no || pc.no_j === onde.no)?.id : null)
      if (!peca) return
      const pc = (portico.pecas ?? []).find((x) => x.id === peca)!
      const s = onde?.peca ? onde.s : pc.no_i === onde?.no ? 0 : comprimento(portico, pc)
      const [q, id] = adicionarCarga(portico, { tipo: "torque", peca, s, t: 1e6, caso: casoAtivo })
      aoMudar(q); definirSelecao([id])
      abrirValor(id, p.x, p.y, "Torque (no eixo)", "kN·m", 1)
      return
    }
    if (ferramenta === "distribuida") {
      if (!pendente || pendente.tipo !== "distribuida") {
        const p = encaixar(m.x, m.y)
        const pecas = pecasNoPonto(p.x, p.y)
        if (pecas.length) definirPendente({ tipo: "distribuida", x: p.x, y: p.y, pecas })
        return
      }
      const fim = encaixar(m.x, m.y)
      const peca = trechoDaDistribuida(pendente, fim)
      if (!peca) return  // o fim precisa estar na mesma peça
      const [q, id] = adicionarCarga(portico, { tipo: "distribuida", peca: peca.peca.id, a: peca.a, b: peca.b, wi: -5, wf: null, direcao: "global", caso: casoAtivo } as Omit<Distribuida, "id">)
      aoMudar(q); definirSelecao([id])
      const meio = pontoNaPeca(portico, peca.peca, (peca.a + (peca.b ?? comprimento(portico, peca.peca))) / 2)
      abrirValor(id, meio.x, meio.y, "Distribuída (para baixo)", "kN/m", 5)
      definirPendente(null)
      return
    }
    // selecionar: o alvo do clique já foi pego pelos elementos
  }

  /** O trecho da distribuída entre o primeiro clique e o ponto: a, b (null = até o fim) e a peça. */
  function trechoDaDistribuida(pend: { x: number; y: number; pecas: string[] }, fim: { x: number; y: number }) {
    const candidatas = (portico.pecas ?? []).filter((pc) => pend.pecas.includes(pc.id) && projetar(portico, pc, fim.x, fim.y).fora <= tol)
    const peca = candidatas[0]
    if (!peca) return null
    const l = comprimento(portico, peca)
    let a = sNaPeca(peca, pend.x, pend.y), b = sNaPeca(peca, fim.x, fim.y)
    if (Math.abs(b - a) < PASSO_NA_PECA / 2) { a = 0; b = l }  // dois cliques no mesmo ponto: a peça inteira
    if (b < a) [a, b] = [b, a]
    return { peca, a, b: l - b < 1e-6 ? null : b }
  }

  function mover(e: PE<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const m = mundo(sx, sy)
    definirCursor(encaixar(m.x, m.y))
    definirBruto({ x: m.x, y: m.y, shift: e.shiftKey })
    // Olhando (Forças): o valor dos esforços no ponto da peça sob o mouse.
    if (travado && (caso || envoltoria)) {
      const perto = pecaPerto(portico, m.x, m.y, tol * 1.5)
      definirLendo(perto ? { peca: perto.peca.id, s: perto.s, sx, sy } : null)
    }
    if (pendente?.tipo === "momento") {
      // O sentido é o giro que o mouse faz em volta do ponto.
      const dx = m.x - pendente.x, dy = m.y - pendente.y
      if (Math.hypot(dx, dy) * v.k > PX_DE_ENCAIXE) {
        const ang = Math.atan2(dy, dx)
        if (pendente.ultimo !== null) {
          let d = ang - pendente.ultimo
          if (d > Math.PI) d -= 2 * Math.PI
          if (d < -Math.PI) d += 2 * Math.PI
          definirPendente({ ...pendente, ultimo: ang, giro: Math.max(-2 * Math.PI, Math.min(2 * Math.PI, pendente.giro + d)) })
        } else definirPendente({ ...pendente, ultimo: ang })
      }
    }
    const a = arraste.current
    if (!a) return
    if (a.tipo === "pan") {
      definirVista({ k: v.k, cx: a.cx - (sx - a.x) / v.k, cy: a.cy + (sy - a.y) / v.k })
    } else if (a.tipo === "cota") {
      const dx = sx - a.x0, dy = sy - a.y0, e = a.eixos
      definirAjustesDasCotas((m) => ({ ...m, [a.id]: { n: a.base.n + dx * e.nx + dy * e.ny, t: a.base.t + dx * e.ux + dy * e.uy } }))
    } else if (a.tipo === "janela") {
      a.b = { x: sx, y: sy }
      definirJanela({ a: a.a, b: a.b })
    } else if (a.tipo === "grupo") {
      // O nó (ou a peça) que se segura anda na grade; o resto da seleção anda junto, na mesma distância.
      const arredonda = (n: number) => (exibicao.grade ? naGrade(n, exibicao.passoDaGrade) : Math.round(n))
      const dx = arredonda(a.ref.x + (m.x - a.m0.x)) - a.ref.x, dy = arredonda(a.ref.y + (m.y - a.m0.y)) - a.ref.y
      if (dx === 0 && dy === 0) { definirArrastando(null); return }
      if (colidiria(a.base, a.ids, dx, dy)) return
      a.moveu = true
      definirArrastando(moverSelecao(a.base, a.ids, dx, dy))
    } else {
      const p = encaixar(m.x, m.y)
      const outro = noPerto(portico, p.x, p.y, tol)
      if (!outro || outro.id === a.id) definirArrastando(moverNo(props.portico, a.id, p.x, p.y))
    }
  }

  /** Soltar o mouse: fecha o arraste (uma só alteração no desfazer) ou a janela de seleção. */
  function soltar() {
    const a = arraste.current
    arraste.current = null
    if (!a) return
    if (a.tipo === "cota") return
    if (a.tipo === "janela") {
      definirJanela(null)
      const largo = Math.abs(a.b.x - a.a.x) > 4 || Math.abs(a.b.y - a.a.y) > 4
      if (!largo) { if (!a.soma) definirSelecao([]); return }
      const p0 = mundo(a.a.x, a.a.y), p1 = mundo(a.b.x, a.b.y)
      const dentro = selecionarNaJanela(portico, caixaDe(p0, p1), a.b.x < a.a.x)
      definirSelecao(a.soma ? [...new Set([...escolhidos, ...dentro])] : dentro)
      return
    }
    if (a.tipo === "grupo" && !a.moveu) definirSelecao([a.id])  // clicou num item da seleção: fica só ele
    if (arrastando) aoMudar(arrastando)
    definirArrastando(null)
  }

  const ultimoCliqueNaCota = useRef<{ id: string; t: number } | null>(null)
  function pegarCota(id: string, eixos: EixosDaCota, e: PE) {
    // Duplo clique (o ponteiro capturado não deixa o dblclick chegar à linha): a cota volta ao lugar.
    const agora = Date.now(), ult = ultimoCliqueNaCota.current
    ultimoCliqueNaCota.current = { id, t: agora }
    if (ult && ult.id === id && agora - ult.t < 400) {
      definirAjustesDasCotas((m) => { const { [id]: _, ...resto } = m; return resto })
      return
    }
    const { sx, sy } = local(e)
    arraste.current = { tipo: "cota", id, x0: sx, y0: sy, base: ajustesDasCotas[id] ?? { n: 0, t: 0 }, eixos }
    ;(e.currentTarget as SVGElement).ownerSVGElement!.setPointerCapture(e.pointerId)
  }

  /** Segura um item da seleção (nó ou peça) para mover todos de uma vez. */
  function iniciarGrupo(e: PE, id: string, ref: { x: number; y: number }) {
    const { sx, sy } = local(e)
    arraste.current = { tipo: "grupo", ids: escolhidos, ref, m0: mundo(sx, sy), base: portico, moveu: false, id }
    ;(e.currentTarget as SVGElement).ownerSVGElement!.setPointerCapture(e.pointerId)
  }

  // ---- entrada numérica: o ângulo do cursor e o fim da peça digitada
  const anguloDoCursor = useMemo(() => {
    if (!inicio || !cursor) return 0
    return Math.round((Math.atan2(cursor.y - inicio.y, cursor.x - inicio.x) * 1800) / Math.PI) / 10
  }, [inicio, cursor])
  function fimDigitado(vals: ValoresDigitados | null): { x: number; y: number } | null {
    if (!inicio || !vals || vals.comprimento == null || vals.comprimento <= 0) return null
    const rad = ((vals.angulo ?? anguloDoCursor) * Math.PI) / 180
    const r = (n: number) => Math.round(n * 1000) / 1000
    return { x: r(inicio.x + vals.comprimento * Math.cos(rad)), y: r(inicio.y + vals.comprimento * Math.sin(rad)) }
  }
  function confirmarEntrada(vals: ValoresDigitados) {
    if (entrada?.modo === "peca") {
      const fim = fimDigitado(vals)
      if (!fim || !inicio) return
      const [novo, id] = adicionarPeca(portico, inicio, fim, 0.5)
      if (id) { aoMudar(novo); definirSelecao([id]) }
      definirInicio(fim)  // continua a partir da ponta, como no desenho com o mouse
    } else if (vals.x != null && vals.y != null) {
      definirInicio({ x: vals.x, y: vals.y })
    }
    definirEntrada(null)
    definirNumerico(null)
  }

  function zoom(e: WheelEvent<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const antes = mundo(sx, sy)
    const k = Math.min(20, Math.max(0.005, v.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    definirVista({ k, cx: antes.x - (sx - tam.w / 2) / k, cy: antes.y + (sy - tam.h / 2) / k })
  }

  const nos = portico.nos ?? [], pecas = portico.pecas ?? []
  const emT = useMemo(() => nosEmT(portico), [portico])
  // Deslocamentos para a deformada (escala: o maior vira 8 % do tamanho do desenho)
  const desl = modoLivre ?? (deformada ? caso?.deslocamentos : null)
  const tamanho = Math.max(1, ...nos.map((n) => Math.abs(n.x)), ...nos.map((n) => Math.abs(n.y)))
  // O maior deslocamento ao longo das peças (no meio do vão pode ser bem maior que nos nós).
  const maiorDesl = desl ? Math.max(1e-12, ...Object.values(desl).map(([a = 0, b = 0]) => Math.hypot(a, b)),
    ...(!modoLivre && caso ? caso.pecas.flatMap((r) => r.pontos.map((q) => Math.hypot(q.ux, q.uy))) : [])) : 1
  const escalaDesl = modoLivre ? (0.08 * tamanho / maiorDesl) * fase : (0.08 * tamanho * escala) / maiorDesl
  // As curvas de cada peça: do caso (uma) ou da envoltória (o maior e o menor em cada ponto).
  const curvas = useMemo(() => {
    if (!diagrama) return []
    if (envoltoria) {
      const ch = (k: "max" | "min") => `${diagrama}_${k}` as const
      return envoltoria.flatMap((e) => [
        { peca: e.peca, s: e.s, v: e[ch("max")], tipo: "max" as const },
        { peca: e.peca, s: e.s, v: e[ch("min")], tipo: "min" as const },
      ])
    }
    return (caso?.pecas ?? []).map((r) => ({ peca: r.peca, s: r.pontos.map((p) => p.s), v: r.pontos.map((p) => p[diagrama]), tipo: "caso" as const }))
  }, [diagrama, envoltoria, caso])
  const maiorDiag = Math.max(1e-12, ...curvas.flatMap((c) => c.v.map(Math.abs)))
  const maiorReacao = caso ? Math.max(1e-9, ...caso.reacoes.map((r) => Math.hypot(r.rx, r.ry))) : 1

  const tx = exibicao.texto
  const cotas = useMemo(() => [
    ...(exibicao.cotasPecas ? cotasDasPecas(portico) : []),
    ...(exibicao.cotasEixos ? cotasDosEixos(portico) : []),
  ], [portico, exibicao.cotasPecas, exibicao.cotasEixos])
  const nomeDaPeca = (id: string) => pecas.find((x) => x.id === id)?.nome || id

  // O cartão de leitura (modo Forças): o que o diagrama mostra, os extremos e o valor sob o cursor.
  const extremosGlobais = useMemo(() => {
    let maior: PontoExtremo | null = null, menor: PontoExtremo | null = null
    const piso = Math.max(1e-9, 0.02 * maiorDiag)
    for (const c of curvas) {
      if (envoltoria && c.tipo === "min") continue
      for (let i = 0; i < c.v.length; i++) {
        const x = c.v[i]!
        if (x > piso && (!maior || x > maior.valor)) maior = { valor: x, peca: c.peca, s: c.s[i]! }
      }
    }
    for (const c of curvas) {
      if (envoltoria && c.tipo === "max") continue
      for (let i = 0; i < c.v.length; i++) {
        const x = c.v[i]!
        if (x < -piso && (!menor || x < menor.valor)) menor = { valor: x, peca: c.peca, s: c.s[i]! }
      }
    }
    return { maior, menor }
  }, [curvas, envoltoria, maiorDiag])
  const centro = useMemo(() => {
    const ns = portico.nos ?? []
    return ns.length ? { x: ns.reduce((s, n) => s + n.x, 0) / ns.length, y: ns.reduce((s, n) => s + n.y, 0) / ns.length } : { x: 0, y: 0 }
  }, [portico.nos])
  // Utilização no desenho (modo Forças): do caso mostrado ou, na envoltória, o pior das combinações.
  const verUso = !!travado && exibicao.utilizacao && !modoLivre
  const { usoDasPecas, usoDosNos } = useMemo(() => {
    const lista = !verUso ? [] : envoltoria ? (props.resultado?.combinacoes ?? []) : caso ? [caso] : []
    return { usoDasPecas: utilizacaoDasPecas(portico, lista, props.resultado?.propriedades ?? []), usoDosNos: utilizacaoDosNos(lista) }
  }, [verUso, envoltoria, caso, portico, props.resultado])
  const resumoDoUso: DadosDaLeitura["utilizacao"] = verUso ? (() => {
    const itens = Object.entries(usoDasPecas)
    const pior = itens.reduce<(typeof itens)[number] | null>((a, b) => (!a || b[1].u > a[1].u ? b : a), null)
    const piorNo = Object.values(usoDosNos).reduce<(typeof usoDosNos)[string] | null>((a, b) => (!a || b.u > a.u ? b : a), null)
    return {
      pior: pior && { nome: nomeDaPeca(pior[0]), u: pior[1].u, governa: NOME_DO_GOVERNANTE[pior[1].governa], caso: pior[1].caso },
      piorLigacao: piorNo && { nome: piorNo.alvo, u: piorNo.u, tipo: piorNo.tipo === "apoio" ? "apoio" : "ligação", caso: piorNo.caso },
      semVerificacao: pecas.filter((p) => !usoDasPecas[p.id]).length,
      falham: itens.filter(([, x]) => x.u > 1 + 1e-9).length,
    }
  })() : null
  const dadosDaLeitura: DadosDaLeitura | null = travado && (caso || envoltoria) ? (() => {
    let cursorLido: DadosDaLeitura["cursor"] = null
    if (lendo) {
      const peca = pecas.find((x) => x.id === lendo.peca)
      const env = envoltoria?.find((e) => e.peca === lendo.peca)
      const pontos = caso?.pecas.find((r) => r.peca === lendo.peca)?.pontos
      const linhas: [string, string][] = []
      if (env && diagrama) {
        const ler = (k: "max" | "min") => texto(diagrama, interpola(env.s.map((s) => ({ s })), env[`${diagrama}_${k}`], lendo.s))
        linhas.push([`${NOME[diagrama]} maior`, ler("max")], [`${NOME[diagrama]} menor`, ler("min")])
      } else if (pontos) {
        const lido = lerNaPeca(pontos, lendo.s)
        for (const g of ["N", "V", "M", "flecha"] as const) linhas.push([NOME[g], texto(g, lido[g])])
      }
      const uso = verUso ? usoDasPecas[lendo.peca] : undefined
      if (uso) linhas.push(["U", `${textoDoUso(uso.u)} (${NOME_DO_GOVERNANTE[uso.governa]})`])
      if (peca && linhas.length) cursorLido = { peca: peca.nome || peca.id, s: lendo.s, linhas }
    }
    return {
      diagrama: diagrama ?? null, origem: envoltoria ? "Envoltória" : caso ? `Caso ${caso.caso}` : "", envoltoria: !!envoltoria,
      maior: extremosGlobais.maior && { ...extremosGlobais.maior, peca: nomeDaPeca(extremosGlobais.maior.peca) },
      menor: extremosGlobais.menor && { ...extremosGlobais.menor, peca: nomeDaPeca(extremosGlobais.menor.peca) },
      textoDoValor: (x: number) => (diagrama ? texto(diagrama, x) : fmt(x)),
      fatorDaDeformada: deformada && desl && !modoLivre ? escalaDesl : null, escalaDoDesenho: escala, cursor: cursorLido,
      utilizacao: resumoDoUso,
    }
  })() : null

  // O que a entrada numérica está desenhando (comprimento e ângulo digitados).
  const fimDaEntrada = entrada?.modo === "peca" ? fimDigitado(numerico) : null
  const pontoDaEntrada = entrada?.modo === "ponto" && numerico?.x != null && numerico.y != null ? { x: numerico.x, y: numerico.y } : null
  const dicaDoEncaixe = cursor && ferramenta !== "selecionar" ? dicaDoCursor(ferramenta, pendente, cursor, !!inicio, !!medindoDe) : null
  const rotuloDeFundo = ferramenta === "selecionar" && !travado ? "arrastar o fundo = janela de seleção (Shift soma) · botão do meio ou direito = mover" : "roda = zoom · botão do meio ou direito = mover"
  const posicaoDaEntrada = (() => {
    const ref = inicio ?? cursor ?? { x: v.cx, y: v.cy }
    const t = tela(ref.x, ref.y)
    return { esquerda: Math.min(Math.max(8, t.x + 18), Math.max(8, tam.w - 290)), topo: Math.min(Math.max(8, t.y + 18), Math.max(8, tam.h - 150)) }
  })()

  return (
    <EscalaDoTexto.Provider value={tx}>
    <div ref={caixa} className="relative h-full min-h-0 w-full overflow-hidden rounded border border-line bg-bg" data-testid="prancheta-do-conjunto">
      <svg width={tam.w} height={tam.h} className={ferramenta === "selecionar" ? "cursor-default" : "cursor-crosshair"}
        onPointerDown={clicar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onPointerLeave={() => definirLendo(null)}
        onWheel={zoom} onContextMenu={(e) => e.preventDefault()} role="application" aria-label="Prancheta do conjunto">
        <Grade v={v} tam={tam} tela={tela} passoDeEncaixe={exibicao.grade ? exibicao.passoDaGrade : null} />
        {/* diagrama sobre as peças, com o valor nos extremos (M do lado tracionado) */}
        {curvas.map((curva) => {
          const peca = pecas.find((x) => x.id === curva.peca)
          if (!peca || curva.s.length < 2) return null
          const alt = 0.12 * Math.min(tam.w, tam.h) * escala
          const sinal = diagrama === "M" ? -1 : 1
          const fora = (s: number, valor: number, mais = 0) => {
            const base = pontoNaPeca(portico, peca, s)
            const t = tela(base.x, base.y)
            const d = (valor / maiorDiag) * alt * sinal
            const extra = d === 0 ? 0 : Math.sign(d) * mais
            return { x: t.x - base.sn * (d + extra), y: t.y - base.c * (d + extra) }
          }
          const pts = curva.s.map((s, i) => fora(s, curva.v[i] ?? 0))
          const a = tela(...xy(pontoNaPeca(portico, peca, curva.s[0]!))), b = tela(...xy(pontoNaPeca(portico, peca, curva.s[curva.s.length - 1]!)))
          const cor = curva.tipo === "min" ? COR.carga : COR.diag
          const rotulos = extremos(curva.s, curva.v, maiorDiag).filter((e) => curva.tipo === "caso" || (curva.tipo === "max" ? e.v > 0 : e.v < 0))
          return (
            <g key={`d-${curva.peca}-${curva.tipo}`} pointerEvents="none" data-testid={`diagrama-${curva.peca}${curva.tipo === "caso" ? "" : `-${curva.tipo}`}`}>
              <polygon points={`${a.x},${a.y} ${pts.map((q) => `${q.x},${q.y}`).join(" ")} ${b.x},${b.y}`}
                fill={cor} fillOpacity={curva.tipo === "caso" ? 0.15 : 0.08} stroke={cor} strokeWidth={1.2} />
              {rotulos.map((e) => {
                const q = fora(e.s, e.v, 12)
                return (
                  <text key={e.v > 0 ? "mais" : "menos"} x={q.x} y={q.y + 4} fontSize={13 * tx} fontWeight={600} textAnchor="middle" fill={cor}
                    stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke" data-testid={`rotulo-${curva.peca}-${e.v > 0 ? "mais" : "menos"}${curva.tipo === "min" ? "-env" : ""}`}>
                    {texto(diagrama!, e.v)}
                  </text>
                )
              })}
            </g>
          )
        })}
        {/* peças */}
        {pecas.map((peca) => {
          const a = noPorId(portico, peca.no_i), b = noPorId(portico, peca.no_j)
          if (!a || !b) return null
          const ta = tela(a.x, a.y), tb = tela(b.x, b.y)
          const marcada = sel(peca.id)
          const meio = { x: (ta.x + tb.x) / 2, y: (ta.y + tb.y) / 2 }
          const uso = verUso ? usoDasPecas[peca.id] : undefined
          const faixa = verUso ? faixaDaUtilizacao(uso?.u) : null
          const corDaPeca = marcada ? COR.sel : faixa && faixa !== "sem" ? COR_DA_FAIXA[faixa] : COR.peca
          // Nome e U do lado de dentro do desenho; a cota da peça vai para fora (ver lib/cotas).
          const comp = Math.hypot(b.x - a.x, b.y - a.y) || 1
          let ix = (b.y - a.y) / comp, iy = -(b.x - a.x) / comp  // normal no mundo
          if (((a.x + b.x) / 2 - centro.x) * -ix + ((a.y + b.y) / 2 - centro.y) * -iy < 0) { ix = -ix; iy = -iy }
          iy = -iy  // para a tela (y para baixo)
          const deLado = Math.abs(ix) > 0.7
          const rotulo = (k: number) => deLado
            ? { x: meio.x + ix * 10, y: meio.y + 4 + (k ? 15 : 0) - 6, anchor: (ix > 0 ? "start" : "end") as "start" | "end" }
            : { x: meio.x + ix * (10 + 15 * k), y: meio.y + iy * (10 + 15 * k) + (iy > 0 ? 9 : 0), anchor: "middle" as const }
          const rNome = rotulo(0), rUso = rotulo(1)
          return (
            <g key={peca.id} data-testid={`peca-${peca.id}`} data-faixa={faixa ?? undefined}>
              <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke="transparent" strokeWidth={14}
                onPointerDown={(e) => {
                  if (ferramenta !== "selecionar") return
                  e.stopPropagation()
                  if (e.shiftKey && !travado) { escolherItem(peca.id, true); return }
                  if (emGrupo && marcado.has(peca.id)) { iniciarGrupo(e, peca.id, { x: a.x, y: a.y }); return }
                  escolherItem(peca.id, false)
                }} />
              {faixa && faixa !== "sem" && !marcada && (
                <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={corDaPeca} strokeWidth={11} strokeLinecap="round" opacity={0.22} pointerEvents="none" />
              )}
              <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={corDaPeca} strokeWidth={peca.secao ? 5 : 3}
                strokeLinecap="round" opacity={desl ? 0.35 : 1} pointerEvents="none" />
              {uso && (
                <text x={rUso.x} y={rUso.y} fontSize={12 * tx} fontWeight={700} textAnchor={rUso.anchor}
                  fill={COR_DA_FAIXA[faixa!]} stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke" pointerEvents="none"
                  data-testid={`uso-${peca.id}`}>
                  U {textoDoUso(uso.u)}
                  <title>{`U = ${textoDoUso(uso.u)}, governa a ${NOME_DO_GOVERNANTE[uso.governa]} (caso ${uso.caso})`
                    + (uso.tensao ? `\nTensão: σ ${fmt(uso.tensao.s)} / Sy ${fmt(uso.tensao.r)} MPa = ${textoDoUso(uso.tensao.u)}` : "\nTensão: sem Sy do material")
                    + (uso.flecha ? `\nFlecha: δ ${fmt(uso.flecha.s)} / adm. ${fmt(uso.flecha.r)} mm = ${textoDoUso(uso.flecha.u)}` : "")}</title>
                </text>
              )}
              <text x={rNome.x} y={rNome.y} fontSize={12 * tx} textAnchor={rNome.anchor} fill="var(--color-muted)" pointerEvents="none"
                stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke">
                {peca.nome}{peca.secao ? ` · ${peca.secao.nome}` : ""}
              </text>
              {/* ponta articulada: um anel na própria peça, logo antes do nó */}
              {([[peca.articulada_i, ta, tb], [peca.articulada_j, tb, ta]] as const).map(([solta, de, para], k) => {
                if (!solta) return null
                const d = Math.hypot(para.x - de.x, para.y - de.y) || 1
                const cx = de.x + ((para.x - de.x) / d) * 11, cy = de.y + ((para.y - de.y) / d) * 11
                return <circle key={k} cx={cx} cy={cy} r={4} fill="var(--color-bg)" stroke={marcada ? COR.sel : COR.peca} strokeWidth={1.6}
                  pointerEvents="none" data-testid={`ponta-articulada-${peca.id}-${k ? "j" : "i"}`} />
              })}
            </g>
          )
        })}
        {/* deformada */}
        {desl && pecas.map((peca) => {
          const pontos = caso && !modoLivre ? caso.pecas.find((r) => r.peca === peca.id)?.pontos : null
          if (pontos) {
            const d = pontos.map((p) => {
              const base = pontoNaPeca(portico, peca, p.s)
              const t = tela(base.x + p.ux * escalaDesl, base.y + p.uy * escalaDesl)
              return `${t.x},${t.y}`
            })
            return <polyline key={`def-${peca.id}`} points={d.join(" ")} fill="none" stroke={COR.sel} strokeWidth={2} strokeDasharray="5 3" pointerEvents="none" />
          }
          const a = noPorId(portico, peca.no_i)!, b = noPorId(portico, peca.no_j)!
          const [dax = 0, day = 0] = desl[a.id] ?? [], [dbx = 0, dby = 0] = desl[b.id] ?? []
          const ta = tela(a.x + dax * escalaDesl, a.y + day * escalaDesl), tb = tela(b.x + dbx * escalaDesl, b.y + dby * escalaDesl)
          return <line key={`def-${peca.id}`} x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={COR.carga} strokeWidth={3} strokeDasharray="6 3" pointerEvents="none" />
        })}
        {/* apoios */}
        {(portico.apoios ?? []).map((ap) => {
          const n = noPorId(portico, ap.no)
          if (!n) return null
          const t = tela(n.x, n.y)
          return (
            <g key={ap.id} data-testid={`apoio-${ap.id}`} onPointerDown={(e) => { if (ferramenta === "selecionar") { e.stopPropagation(); escolherItem(ap.id, e.shiftKey) } }}
              className="cursor-pointer">
              <SimboloDeApoio tipo={ap.tipo} x={t.x} y={t.y} angulo={ap.angulo_graus ?? 0} sel={sel(ap.id)} />
            </g>
          )
        })}
        {/* nós */}
        {nos.map((n) => {
          const t = tela(n.x, n.y)
          const marcado = sel(n.id)
          return (
            <g key={n.id} data-testid={`no-${n.id}`}>
              {verUso && usoDosNos[n.id] && (() => {
                const x = usoDosNos[n.id]!, cor = COR_DA_FAIXA[faixaDaUtilizacao(x.u)]
                return (
                  <g pointerEvents="none" data-testid={`uso-no-${n.id}`}>
                    <circle cx={t.x} cy={t.y} r={13} fill="none" stroke={cor} strokeWidth={2.5} />
                    <text x={t.x + 15} y={t.y - 10} fontSize={11 * tx} fontWeight={700} fill={cor} stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke">
                      U {textoDoUso(x.u)}
                    </text>
                  </g>
                )
              })()}
              {emT.has(n.id) && (
                <circle cx={t.x} cy={t.y} r={9} fill="none" stroke={COR.sel} strokeWidth={1.5} strokeDasharray="3 2" pointerEvents="none"
                  data-testid={`ligacao-em-t-${n.id}`}><title>Ligada no meio de outra peça</title></circle>
              )}
              {n.capacidade && (
                <text x={t.x + 9} y={t.y + 15} fontSize={10 * tx} fill="var(--color-muted)" pointerEvents="none">⛨</text>
              )}
              {n.ligacao === "pino"
                ? <circle cx={t.x} cy={t.y} r={6} fill="var(--color-bg)" stroke={marcado ? COR.sel : COR.peca} strokeWidth={2} />
                : <rect x={t.x - 3.5} y={t.y - 3.5} width={7} height={7} fill={marcado ? COR.sel : COR.peca} />}
              <circle cx={t.x} cy={t.y} r={10} fill="transparent" className={ferramenta === "selecionar" ? "cursor-move" : ""}
                onPointerDown={(e) => {
                  if (ferramenta !== "selecionar") return
                  e.stopPropagation()
                  if (e.shiftKey && !travado) { escolherItem(n.id, true); return }
                  if (travado) { escolherItem(n.id, false); return }
                  if (emGrupo && nosDaSelecao(portico, escolhidos).has(n.id)) { iniciarGrupo(e, n.id, { x: n.x, y: n.y }); return }
                  escolherItem(n.id, false)
                  arraste.current = { tipo: "no", id: n.id }
                  ;(e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId)
                }} />
            </g>
          )
        })}
        {/* cargas */}
        {(portico.cargas ?? []).map((c) => {
          const outroCaso = (c.caso ?? "C1") !== casoAtivo
          if (outroCaso && caso) return null  // no modo Forças, só as cargas do caso mostrado
          const marcada = sel(c.id)
          const pegar = (e: PE) => { if (ferramenta === "selecionar") { e.stopPropagation(); escolherItem(c.id, e.shiftKey) } }
          if (c.tipo === "distribuida") {
            const peca = pecas.find((x) => x.id === c.peca)
            if (!peca) return null
            return <g key={c.id} opacity={outroCaso ? 0.25 : 1}><Distribuida carga={c} portico={portico} peca={peca} tela={tela} sel={marcada} aoPegar={pegar} /></g>
          }
          if (c.tipo === "torque") {
            const peca = pecas.find((x) => x.id === c.peca)
            if (!peca) return null
            const base = pontoNaPeca(portico, peca, c.s ?? 0)
            const t = tela(base.x, base.y)
            // seta dupla ao longo do eixo da peça (regra da mão direita), um pouco acima dela
            const dx = base.c * Math.sign(c.t || 1), dy = -base.sn * Math.sign(c.t || 1)
            const ox = t.x - base.sn * 16, oy = t.y - base.c * 16
            return (
              <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`} opacity={outroCaso ? 0.25 : 1}>
                <Seta x={ox + dx * 18} y={oy + dy * 18} dx={dx} dy={dy} comp={36} cor={marcada ? COR.sel : COR.carga} chegando />
                <Seta x={ox + dx * 26} y={oy + dy * 26} dx={dx} dy={dy} comp={10} cor={marcada ? COR.sel : COR.carga} chegando />
                <text x={ox + 22} y={oy - 8} fontSize={12 * tx} fill={COR.carga} {...HALO}>T {kNm(Math.abs(c.t ?? 0))} kN·m</text>
              </g>
            )
          }
          const p = pontoDaCarga(portico, c)
          if (!p) return null
          const t = tela(p.x, p.y)
          if (c.tipo === "momento") {
            const anti = (c.mz ?? 0) >= 0
            return (
              <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`} opacity={outroCaso ? 0.25 : 1}>
                <path d={`M ${t.x + 16} ${t.y} A 16 16 0 1 ${anti ? 0 : 1} ${t.x} ${t.y - 16}`} fill="none" stroke={marcada ? COR.sel : COR.carga} strokeWidth={2} />
                <polygon points={anti ? `${t.x},${t.y - 16} ${t.x + 7},${t.y - 21} ${t.x + 7},${t.y - 11}` : `${t.x},${t.y - 16} ${t.x - 7},${t.y - 21} ${t.x - 7},${t.y - 11}`} fill={marcada ? COR.sel : COR.carga} />
                <text x={t.x + 20} y={t.y - 14} fontSize={12 * tx} fill={COR.carga} {...HALO}>{kNm(c.mz ?? 0)} kN·m</text>
              </g>
            )
          }
          // Força ao longo da peça e perpendicular a ela (local): em componentes globais para a seta.
          const [gx, gy] = componentesGlobais(portico, c)
          const f = Math.hypot(gx, gy) || 1
          return (
            <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`} opacity={outroCaso ? 0.25 : 1}>
              <Seta x={t.x} y={t.y} dx={gx / f} dy={-gy / f} comp={48} cor={marcada ? COR.sel : COR.carga} chegando
                texto={`${kN(f)} kN${c.excentricidade_mm ? ` · e ${Math.round(c.excentricidade_mm)} mm` : ""}`} />
            </g>
          )
        })}
        {/* reações */}
        {caso && !modoLivre && caso.reacoes.map((r) => {
          const n = noPorId(portico, r.no)
          if (!n) return null
          const t = tela(n.x, n.y)
          const f = Math.hypot(r.rx, r.ry)
          const comp = 24 + 40 * (f / maiorReacao)
          return (
            <g key={`r-${r.apoio}`} pointerEvents="none" data-testid={`reacao-${r.apoio}`}>
              {f > 1e-6 && <Seta x={t.x} y={t.y + 22} dx={r.rx / f} dy={-r.ry / f} comp={comp} cor={COR.reacao} chegando texto={`${kN(f)} kN`} />}
              {Math.abs(r.mz) > 1 && <text x={t.x + 12} y={t.y + 36} fontSize={12.5 * tx} fontWeight={600} fill={COR.reacao} {...HALO}>M {kNm(r.mz)} kN·m</text>}
            </g>
          )
        })}
        {/* o que impede a conta */}
        {destaque && (() => {
          const alvo = posicaoDoItem(portico, destaque)
          if (!alvo) return null
          if (alvo.tipo === "peca") {
            const a = tela(alvo.a.x, alvo.a.y), b = tela(alvo.b.x, alvo.b.y)
            return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR.erro} strokeWidth={11} strokeOpacity={0.35} strokeLinecap="round"
              pointerEvents="none" data-testid={`destaque-${destaque}`} />
          }
          const q = tela(alvo.x, alvo.y)
          return <circle cx={q.x} cy={q.y} r={22} fill={COR.erro} fillOpacity={0.15} stroke={COR.erro} strokeWidth={2} strokeDasharray="4 3"
            pointerEvents="none" data-testid={`destaque-${destaque}`} />
        })()}
        {/* cotas e medidas */}
        {cotas.length > 0 && (
          <Cotas cotas={cotas} tela={tela} ajustes={ajustesDasCotas} aoPegar={ferramenta === "selecionar" ? pegarCota : undefined}
            aoRestaurar={(id) => definirAjustesDasCotas((m) => { const { [id]: _, ...resto } = m; return resto })} />
        )}
        {(medidas.length > 0 || medindoDe) && (
          <Medidas medidas={medidas} tela={tela}
            curso={medindoDe && cursor && ferramenta === "medir" ? { a: medindoDe, b: { x: cursor.x, y: cursor.y } } : null} />
        )}
        {/* peça sendo desenhada */}
        {ferramenta === "peca" && inicio && (() => {
          const fim = fimDaEntrada ?? (cursor && !entrada ? { x: cursor.x, y: cursor.y } : null)
          if (!fim) return null
          const a = tela(inicio.x, inicio.y), b = tela(fim.x, fim.y)
          const dx = fim.x - inicio.x, dy = fim.y - inicio.y
          const l = Math.hypot(dx, dy)
          const ang = Math.round((Math.atan2(dy, dx) * 1800) / Math.PI) / 10
          return (
            <g pointerEvents="none" data-testid="previa-da-peca">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR.sel} strokeWidth={3} strokeDasharray="6 4" />
              <circle cx={a.x} cy={a.y} r={4} fill={COR.sel} />
              {/* Acima da etiqueta do encaixe (que fica logo à direita do cursor). */}
              <text x={b.x + 12} y={b.y - 30 * tx} fontSize={13 * tx} fontWeight={600} fill={COR.sel} {...HALO}>
                {Math.round(l).toLocaleString("pt-BR")} mm · {ang.toLocaleString("pt-BR")}°
              </text>
            </g>
          )
        })()}
        {pontoDaEntrada && (() => { const q = tela(pontoDaEntrada.x, pontoDaEntrada.y); return <circle cx={q.x} cy={q.y} r={6} fill="none" stroke={COR.sel} strokeWidth={2} pointerEvents="none" /> })()}
        {pendente && <Previa pendente={pendente} cursor={cursor} bruto={bruto} portico={portico} tela={tela}
          direcao={pendente.tipo === "forca" ? direcaoDaForca(pendente, bruto) : null}
          trecho={pendente.tipo === "distribuida" && cursor ? trechoDaDistribuida(pendente, cursor) : null} />}
        {ferramenta !== "selecionar" && cursor && !entrada && <MarcaDoEncaixe encaixe={cursor} tela={tela} dica={dicaDoEncaixe} />}
        {janela && <JanelaDeSelecao a={janela.a} b={janela.b} />}
        {lendo && (() => {
          const peca = pecas.find((x) => x.id === lendo.peca)
          if (!peca) return null
          const base = pontoNaPeca(portico, peca, lendo.s), q = tela(base.x, base.y)
          const nx = base.sn, ny = base.c  // perpendicular à peça, na tela
          return <line x1={q.x - nx * 40} y1={q.y - ny * 40} x2={q.x + nx * 40} y2={q.y + ny * 40} stroke={COR.sel} strokeWidth={1.5} strokeDasharray="3 2" pointerEvents="none" />
        })()}
      </svg>
      <div className="pointer-events-none absolute top-2 left-2 z-20 flex max-w-[calc(100%-1rem)] flex-col items-start gap-2">
        <BarraDaPrancheta exibicao={exibicao} mudar={mudarExibicao} travado={!!travado} medidas={medidas.length} limparMedidas={() => { definirMedidas([]); definirMedindoDe(null) }} />
      </div>
      {dadosDaLeitura && (
        <div className="pointer-events-none absolute right-2 bottom-7 left-2 z-20">
          <CartaoDeLeitura dados={dadosDaLeitura} fmtS={(s) => fmt(s / 1000)} />
        </div>
      )}
      {emGrupo && !travado && (
        <div className="pointer-events-none absolute bottom-9 left-1/2 z-20 flex w-full -translate-x-1/2 justify-center px-2">
          <PainelDaSelecao contagem={contar(portico, escolhidos)} casos={portico.casos ?? ["C1"]} acoes={acoes} />
        </div>
      )}
      {entrada && (
        <EntradaNumerica key={entrada.modo} modo={entrada.modo} inicial={entrada.inicial} anguloDoCursor={anguloDoCursor}
          esquerda={posicaoDaEntrada.esquerda} topo={posicaoDaEntrada.topo} aoMudar={definirNumerico} aoConfirmar={confirmarEntrada}
          aoDesistir={() => { definirEntrada(null); definirNumerico(null) }} />
      )}
      {aviso && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-30 -translate-x-1/2 rounded border border-warn/60 bg-panel px-3 py-1.5 text-[13px] text-warn shadow-lg" role="status" data-testid="aviso-da-prancheta">{aviso}</div>
      )}
      {valor && (
        <form className="absolute z-20 flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-1 text-[11.5px] shadow-lg"
          style={{ left: Math.min(Math.max(4, valor.sx + 14), tam.w - 220), top: Math.min(Math.max(4, valor.sy - 40), tam.h - 36) }}
          onSubmit={(e) => { e.preventDefault(); gravarValor(new FormData(e.currentTarget).get("valor") as string) }}
          data-testid="valor-da-carga">
          <span className="text-muted">{valor.rotulo}</span>
          <CampoDoValor inicial={valor.inicial} aoGravar={gravarValor} aoDesistir={() => definirValor(null)} />
          <span className="text-muted">{valor.unidade}</span>
        </form>
      )}
      <button type="button" className="absolute right-2 bottom-1 rounded border border-line bg-panel px-2 text-[12px] hover:bg-surface"
        onClick={() => definirVista(enquadrar(portico, tam, travado && (caso || envoltoria) ? FAIXA_DA_LEITURA : 0))} data-testid="enquadrar">Enquadrar</button>
      <div className="pointer-events-none absolute bottom-1 left-2 text-[12px] text-muted">
        {cursor ? `x ${Math.round(cursor.x)} · y ${Math.round(cursor.y)} mm` : ""} · {rotuloDeFundo}{pendente || inicio || medindoDe ? " · Esc desiste" : ""}
        {ferramenta === "peca" && !entrada ? " · digite números para medir" : ""}
      </div>
    </div>
    </EscalaDoTexto.Provider>
  )
}

const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y]

/** A força em componentes globais (a local vai ao longo e perpendicular à peça). */
function componentesGlobais(p: Portico, c: Extract<Carga, { tipo: "forca" }>): [number, number] {
  const fx = c.fx ?? 0, fy = c.fy ?? 0
  if (c.direcao !== "local" || !c.peca) return [fx, fy]
  const peca = (p.pecas ?? []).find((x) => x.id === c.peca)
  if (!peca) return [fx, fy]
  const b = pontoNaPeca(p, peca, 0)
  return [fx * b.c - fy * b.sn, fx * b.sn + fy * b.c]
}

/** Onde fica um item do desenho, para marcá-lo: a peça inteira ou um ponto. */
function posicaoDoItem(p: Portico, id: string): { tipo: "peca"; a: { x: number; y: number }; b: { x: number; y: number } } | { tipo: "ponto"; x: number; y: number } | null {
  const peca = (p.pecas ?? []).find((x) => x.id === id)
  if (peca) {
    const a = noPorId(p, peca.no_i), b = noPorId(p, peca.no_j)
    return a && b ? { tipo: "peca", a, b } : null
  }
  const no = noPorId(p, id) ?? noPorId(p, (p.apoios ?? []).find((a) => a.id === id)?.no ?? "")
  if (no) return { tipo: "ponto", x: no.x, y: no.y }
  const carga = (p.cargas ?? []).find((c) => c.id === id)
  if (!carga) return null
  if (carga.tipo === "distribuida" || carga.tipo === "torque") {
    const pc = (p.pecas ?? []).find((x) => x.id === carga.peca)
    if (!pc) return null
    const pt = pontoNaPeca(p, pc, carga.tipo === "torque" ? (carga.s ?? 0) : ((carga.a ?? 0) + (carga.b ?? comprimento(p, pc))) / 2)
    return { tipo: "ponto", x: pt.x, y: pt.y }
  }
  const pt = pontoDaCarga(p, carga)
  return pt ? { tipo: "ponto", ...pt } : null
}

/** Faixa de baixo ocupada pela leitura dos resultados no modo Forças (px). */
const FAIXA_DA_LEITURA = 120

function enquadrar(p: Portico, tam: { w: number; h: number }, baixo = 0) {
  const nos = p.nos ?? []
  if (!nos.length) return { cx: 1000, cy: 400, k: Math.min(tam.w / 3000, tam.h / 1500) }
  const xs = nos.map((n) => n.x), ys = nos.map((n) => n.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const w = Math.max(x1 - x0, 500), h = Math.max(y1 - y0, 500)
  if (!baixo) return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min((tam.w * 0.7) / w, (tam.h * 0.6) / h) }
  // Centrado no que sobra entre a barra de cima (~50 px) e a faixa de baixo, com folga para as setas das reações.
  const topo = 50, util = Math.max(tam.h - baixo - topo, tam.h * 0.4)
  const k = Math.min((tam.w * 0.7) / w, (util * 0.62) / h)
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + (topo - baixo) / 2 / k - 25 / k, k }
}

function Grade({ v, tam, tela, passoDeEncaixe }: {
  v: { cx: number; cy: number; k: number }; tam: { w: number; h: number }; tela: (x: number, y: number) => { x: number; y: number }
  passoDeEncaixe: number | null
}) {
  // Com encaixe: as linhas caem nos pontos de encaixe (o passo, ou um múltiplo dele com ao menos 14 px).
  // Sem encaixe: o passo em mm que dá ~40 px.
  const passo = passoDeEncaixe
    ? passoDeEncaixe * ([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((m) => passoDeEncaixe * m * v.k >= 14) ?? 1000)
    : [10, 50, 100, 250, 500, 1000, 2500, 5000].find((s) => s >= 40 / v.k) ?? 10000
  const x0 = Math.floor((v.cx - tam.w / 2 / v.k) / passo) * passo, x1 = v.cx + tam.w / 2 / v.k
  const y0 = Math.floor((v.cy - tam.h / 2 / v.k) / passo) * passo, y1 = v.cy + tam.h / 2 / v.k
  const linhas = []
  for (let x = x0; x <= x1; x += passo) { const t = tela(x, 0); linhas.push(<line key={`x${x}`} x1={t.x} y1={0} x2={t.x} y2={tam.h} stroke="var(--color-line)" strokeWidth={x === 0 ? 1.2 : 0.5} />) }
  for (let y = y0; y <= y1; y += passo) { const t = tela(0, y); linhas.push(<line key={`y${y}`} x1={0} y1={t.y} x2={tam.w} y2={t.y} stroke="var(--color-line)" strokeWidth={y === 0 ? 1.2 : 0.5} />) }
  return <g pointerEvents="none" opacity={0.6}>{linhas}</g>
}

function Seta({ x, y, dx, dy, comp, cor, chegando, texto }: { x: number; y: number; dx: number; dy: number; comp: number; cor: string; chegando?: boolean; texto?: string }) {
  // dx, dy em tela (y para baixo), unitários. "chegando": a ponta encosta em (x, y).
  const tx = useEscalaDoTexto()
  const px = chegando ? x : x + dx * comp, py = chegando ? y : y + dy * comp
  const qx = px - dx * comp, qy = py - dy * comp
  const ox = -dy * 5, oy = dx * 5
  return (
    <g>
      <line x1={qx} y1={qy} x2={px - dx * 6} y2={py - dy * 6} stroke={cor} strokeWidth={2.2} />
      <polygon points={`${px},${py} ${px - dx * 10 + ox},${py - dy * 10 + oy} ${px - dx * 10 - ox},${py - dy * 10 - oy}`} fill={cor} />
      {texto && <text x={qx + 4} y={qy - 4} fontSize={12 * tx} fontWeight={600} fill={cor} {...HALO}>{texto}</text>}
    </g>
  )
}

function SimboloDeApoio({ tipo, x, y, angulo, sel }: { tipo: Apoio["tipo"]; x: number; y: number; angulo: number; sel: boolean }) {
  const cor = sel ? COR.sel : "var(--color-muted)"
  return (
    <g transform={`rotate(${-angulo} ${x} ${y})`} stroke={cor} strokeWidth={1.6} fill="none">
      {tipo === "engaste" && (
        <>
          <line x1={x - 14} y1={y + 3} x2={x + 14} y2={y + 3} strokeWidth={3} />
          {[-12, -4, 4, 12].map((d) => <line key={d} x1={x + d} y1={y + 4} x2={x + d - 6} y2={y + 11} />)}
        </>
      )}
      {(tipo === "pino" || tipo === "rolete") && (
        <>
          <polygon points={`${x},${y + 3} ${x - 10},${y + 17} ${x + 10},${y + 17}`} fill="var(--color-bg)" />
          {tipo === "rolete" ? (
            <>
              <circle cx={x - 5} cy={y + 21} r={3} />
              <circle cx={x + 5} cy={y + 21} r={3} />
              <line x1={x - 13} y1={y + 25} x2={x + 13} y2={y + 25} />
            </>
          ) : <line x1={x - 13} y1={y + 18} x2={x + 13} y2={y + 18} />}
        </>
      )}
      {tipo === "deslizante" && (
        // engaste sobre roletes: trava o giro e a direção perpendicular ao trilho, corre ao longo dele
        <>
          <line x1={x - 14} y1={y + 3} x2={x + 14} y2={y + 3} strokeWidth={3} />
          <circle cx={x - 7} cy={y + 9} r={3} />
          <circle cx={x + 7} cy={y + 9} r={3} />
          <line x1={x - 15} y1={y + 13} x2={x + 15} y2={y + 13} />
          {[-12, -4, 4, 12].map((d) => <line key={d} x1={x + d} y1={y + 14} x2={x + d - 5} y2={y + 19} />)}
        </>
      )}
      {tipo === "mola" && (
        <>
          <polyline points={`${x},${y + 3} ${x - 6},${y + 7} ${x + 6},${y + 11} ${x - 6},${y + 15} ${x + 6},${y + 19} ${x},${y + 23}`} />
          <line x1={x - 12} y1={y + 24} x2={x + 12} y2={y + 24} />
        </>
      )}
      <circle cx={x} cy={y + 12} r={16} fill="transparent" stroke="none" />
    </g>
  )
}

function Distribuida({ carga, portico, peca, tela, sel, aoPegar }: {
  carga: Distribuida; portico: Portico; peca: NonNullable<Portico["pecas"]>[number]
  tela: (x: number, y: number) => { x: number; y: number }; sel: boolean; aoPegar: (e: PE) => void
}) {
  const tx = useEscalaDoTexto()
  const a = noPorId(portico, peca.no_i)!, b = noPorId(portico, peca.no_j)!
  const l = Math.hypot(b.x - a.x, b.y - a.y)
  const s0 = carga.a ?? 0, s1 = carga.b ?? l
  const wi = carga.wi ?? 0, wf = carga.wf ?? wi
  const maior = Math.max(Math.abs(wi), Math.abs(wf), 1e-9)
  const cor = sel ? COR.sel : COR.carga
  const setas = []
  const n = 7
  const topo: string[] = []
  for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0) * k) / n
    const w = wi + ((wf - wi) * k) / n
    const base = pontoNaPeca(portico, peca, s)
    const t = tela(base.x, base.y)
    // direção da carga em tela
    const [dx, dy] = carga.direcao === "local" ? [-base.sn * Math.sign(w), -base.c * Math.sign(w)]
      : carga.direcao === "axial" ? [base.c * Math.sign(w), -base.sn * Math.sign(w)] : [0, -Math.sign(w)]
    const comp = 10 + 22 * (Math.abs(w) / maior)
    topo.push(`${t.x - dx * comp},${t.y - dy * comp}`)
    if (Math.abs(w) > 1e-9) setas.push(<Seta key={k} x={t.x} y={t.y} dx={dx} dy={dy} comp={comp} cor={cor} chegando />)
  }
  const meio = (topo[Math.floor(n / 2)] ?? "0,0").split(",").map(Number)
  return (
    <g onPointerDown={aoPegar} className="cursor-pointer" data-testid={`carga-${carga.id}`}>
      <polyline points={topo.join(" ")} fill="none" stroke={cor} strokeWidth={1.5} />
      {setas}
      <text x={(meio[0] ?? 0) + 4} y={(meio[1] ?? 0) - 4} fontSize={12 * tx} fontWeight={600} fill={cor} {...HALO}>{fmtW(wi)}{wf !== wi ? `→${fmtW(wf)}` : ""} kN/m</text>
    </g>
  )
}

const fmtW = (w: number) => Number(Math.abs(w).toPrecision(3)).toLocaleString("pt-BR")

/**
 * O campo do valor da carga recém-posta. O foco vem no tique seguinte: o clique que pôs a carga
 * ainda vai tirar o foco de qualquer campo (o mousedown vem depois do pointerdown).
 */
function CampoDoValor({ inicial, aoGravar, aoDesistir }: { inicial: number; aoGravar: (texto: string) => void; aoDesistir: () => void }) {
  const campo = useRef<HTMLInputElement>(null)
  const pronto = useRef(false)
  useEffect(() => {
    const id = window.setTimeout(() => { campo.current?.focus(); campo.current?.select(); pronto.current = true }, 0)
    return () => window.clearTimeout(id)
  }, [])
  return (
    <input ref={campo} name="valor" defaultValue={String(inicial).replace(".", ",")}
      className="h-6 w-16 rounded border border-line bg-surface px-1 text-right font-mono text-[12px]" data-testid="valor-da-carga-campo"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); aoDesistir() } }}
      onBlur={(e) => { if (pronto.current) aoGravar(e.currentTarget.value) }} />
  )
}

/** O texto ao lado do cursor: em que ele vai encaixar e qual é o próximo clique. */
function dicaDoCursor(ferramenta: Ferramenta, pendente: Pendente | null, c: Encaixe, desenhando: boolean, medindo = false): string | null {
  const alvo = c.no ? `nó ${c.no}` : c.peca ? `${c.peca.nome || c.peca.id} · ${Math.round(c.s ?? 0)} mm` : null
  if (pendente?.tipo === "forca") return "2º clique: para onde a força aponta (Shift: ângulo livre)"
  if (pendente?.tipo === "momento") return `2º clique: gire o mouse em volta para o sentido (${pendente.giro < 0 ? "horário" : "anti-horário"})`
  if (pendente?.tipo === "distribuida") return c.peca || c.no ? `fim da distribuída: ${alvo ?? ""}` : "fim da distribuída: na mesma peça"
  if (ferramenta === "peca") {
    if (c.guias.length) return `${desenhando ? "termina" : "começa"} ${c.rotulo.charAt(0).toLowerCase()}${c.rotulo.slice(1)}`
    if (c.tipo === "meio" && c.peca) return `${desenhando ? "termina" : "começa"} no ponto médio de ${c.peca.nome || c.peca.id}: liga a ela`
    if (c.peca && !c.no) return `${desenhando ? "termina" : "começa"} no meio de ${c.peca.nome || c.peca.id}: liga a ela`
    if (c.no) return `${desenhando ? "termina" : "começa"} no nó ${c.no}: liga às peças dele`
    return null
  }
  if (ferramenta.startsWith("apoio:") || ferramenta === "ligacao:pino") return alvo ? `em ${alvo}` : "clique num nó ou sobre uma peça"
  if (ferramenta === "forca" || ferramenta === "momento") return alvo ? `1º clique: ${alvo}` : "clique num nó ou sobre uma peça"
  if (ferramenta === "distribuida") return alvo ? `início da distribuída: ${alvo}` : "clique no início, sobre uma peça"
  if (ferramenta === "torque") return alvo ? `torque em ${alvo}` : "clique sobre a peça (eixo)"
  if (ferramenta === "medir") return c.guias.length ? c.rotulo : alvo ? `${medindo ? "até" : "de"} ${alvo}` : medindo ? "segundo ponto da medida" : "primeiro ponto da medida"
  return null
}

function Previa({ pendente, cursor, bruto, portico, tela, direcao, trecho }: {
  pendente: Pendente; cursor: Encaixe | null; bruto: { x: number; y: number } | null; portico: Portico
  tela: (x: number, y: number) => { x: number; y: number }; direcao: [number, number] | null
  trecho: { peca: Peca; a: number; b: number | null } | null
}) {
  const t = tela(pendente.x, pendente.y)
  if (pendente.tipo === "forca" && direcao) {
    return <g pointerEvents="none" opacity={0.7}><Seta x={t.x} y={t.y} dx={direcao[0]} dy={-direcao[1]} comp={48} cor={COR.sel} chegando texto="10 kN" /></g>
  }
  if (pendente.tipo === "momento") {
    const anti = pendente.giro >= 0
    return (
      <g pointerEvents="none" opacity={0.75}>
        <path d={`M ${t.x + 18} ${t.y} A 18 18 0 1 ${anti ? 0 : 1} ${t.x} ${t.y - 18}`} fill="none" stroke={COR.sel} strokeWidth={2} />
        <polygon points={anti ? `${t.x},${t.y - 18} ${t.x + 7},${t.y - 23} ${t.x + 7},${t.y - 13}` : `${t.x},${t.y - 18} ${t.x - 7},${t.y - 23} ${t.x - 7},${t.y - 13}`} fill={COR.sel} />
        {bruto && (() => { const b = tela(bruto.x, bruto.y); return <line x1={t.x} y1={t.y} x2={b.x} y2={b.y} stroke={COR.sel} strokeDasharray="3 3" /> })()}
      </g>
    )
  }
  if (pendente.tipo === "distribuida") {
    if (trecho) {
      const carga: Distribuida = { id: "previa", tipo: "distribuida", peca: trecho.peca.id, a: trecho.a, b: trecho.b, wi: -5, wf: null, direcao: "global", caso: "" }
      return <g pointerEvents="none" opacity={0.6}><Distribuida carga={carga} portico={portico} peca={trecho.peca} tela={tela} sel aoPegar={() => {}} /></g>
    }
    const c = cursor ? tela(cursor.x, cursor.y) : t
    return <g pointerEvents="none"><circle cx={t.x} cy={t.y} r={4} fill={COR.sel} /><line x1={t.x} y1={t.y} x2={c.x} y2={c.y} stroke={COR.sel} strokeDasharray="4 3" /></g>
  }
  return null
}
