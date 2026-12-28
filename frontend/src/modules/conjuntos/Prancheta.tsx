/**
 * Prancheta do conjunto: desenha peças (clique no início e no fim), põe apoios e ligações com um
 * clique e cargas com dois (força: ponto e direção; momento: ponto e sentido; distribuída: início e
 * fim na peça), abrindo o valor logo ali. O apoio distribuído é como a distribuída: dois cliques na peça. No modo Forças mostra as reações, a deformada e o
 * diagrama escolhido. Coordenadas do mundo em mm com y para cima; a vista guarda centro e escala.
 *
 * Ponto sobre a peça fica exatamente na linha dela (sem arredondar x e y), senão a peça inclinada
 * não se liga: é o que faz uma peça nascer no meio de outra e ficar presa a ela (ligação em T).
 *
 * As cotas são paramétricas: clicar numa abre o campo da medida e a nova medida estica o desenho, com
 * o resto andando junto (lib/esticar). Arrastar uma peça move a peça; o duplo clique escolhe a
 * estrutura ligada a ela, para arrastar tudo; Espaço + arrastar move a vista.
 */
import { Lightbulb } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE, type WheelEvent } from "react"
import { useTranslation } from "react-i18next"

import { traduzir } from "@/idioma"
import { lerValorDigitado } from "@/lib/numero"
import { lerComVariaveis, lerDefinicao, textoDaGrandeza, vinculoDoCampo, type VinculoDeVariavel } from "@/lib/variaveis"
import { useCriarVariavel, useLeitorComVariaveis } from "@/modules/variaveis/contexto"
import type { components } from "@/types/api"

import {
  adicionarApoio, adicionarApoioDistribuido, adicionarCarga, adicionarPeca, arrastarTrecho, comprimento, comRigidez, garantirNo, K_DA_BASE, ladoDaBase, trechoDoApoio, kN, kNm, moverNo, naGrade, GRADE_MM, noPerto, noPorId, nosEmT,
  fmt, pecaPerto, pontoDaCarga, pontoNaPeca, projetar, remover, semONo, trocar, type Apoio, type ApoioDistribuido, type Carga, type No, type Distribuida, type Peca,
  type Portico, type ReacaoDistribuida, type ResultadoDoCaso, type ResultadoDoPortico,
} from "./lib/portico"
import {
  COR_DA_FAIXA, dicaDoUso, faixaDaPeca, faixaDaUtilizacao, nomeDoGovernante, textoDoUso, textoDoUsoDaPeca, utilizacaoDasPecas, utilizacaoDosNos,
} from "./lib/utilizacao"
import { SugestaoDeSecao } from "./SugestaoDeSecao"
import { NOME, extremos, leitura as lerNaPeca, texto, valorEm as interpola, type Grandeza } from "./lib/diagramas"
import { cotasDasPecas, cotasDosEixos, type Cota } from "./lib/cotas"
import {
  apoiosComTipo, cargasNoCaso, colidiria, contar, duplicarSelecao, espelharSelecao, estruturaLigada, moverSelecao, nosComLigacao, nosDaSelecao,
  pecasComModulo, pecasComPontas, selecionarNaJanela, caixaDe, tudo,
} from "./lib/edicao"
import { aplicarCota } from "./lib/esticar"
import { encaixarPonto, type Encaixe } from "./lib/encaixe"
import { campoDaChave } from "./lib/variaveis"
import { contaComVariavel, passoNatural, repetirSelecao, soCargasNaPeca, vinculosDasCopias } from "./lib/parametrico"
import {
  BarraDaPrancheta, CartaoDeLeitura, EditorDaCota, EntradaNumerica, EXIBICAO_PADRAO, ListaDeVariaveis, PainelDeRepeticao, type AcoesDaSelecao, type DadosDaLeitura,
  type Exibicao, type PontoExtremo, PainelDaSelecao, type PreviaDaRepeticao, type UsoDaVariavel, type ValoresDigitados,
} from "./PranchetaPaineis"
import { Cotas, EscalaDoTexto, JanelaDeSelecao, MarcaDoEncaixe, useEscalaDoTexto, type AjusteDaCota, type EixosDaCota } from "./PranchetaSvg"

export type Ferramenta =
  | "selecionar" | "peca" | "apoio:engaste" | "apoio:pino" | "apoio:rolete" | "apoio:mola" | "apoio:deslizante"
  | "apoio-distribuido" | "ligacao:pino" | "forca" | "momento" | "distribuida" | "torque"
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
  /** Os campos ligados a variáveis do projeto ("<id>:<campo>"), para mostrar no desenho e levar nas cópias. */
  vinculos?: Readonly<Record<string, VinculoDeVariavel>>
  vincular?: (chave: string, vinculo: VinculoDeVariavel | null) => void
  /** Onde as cotas arrastadas ficaram, e o aviso de que uma mudou de lugar (ao soltar). */
  cotasMovidas?: Record<string, AjusteDaCota>
  guardarCotas?: (cotas: Record<string, AjusteDaCota>) => void
}

/** O nome curto de cada campo na etiqueta do desenho ("L = vao"). */
const NOME_CURTO: Record<string, string> = {
  x: "x", y: "y", comprimento: "L", inclinacao: "θ", distancia: "d", distancia_a: "a", distancia_b: "b", intensidade: "F", mz: "M",
  wi: "w", wf: "w₂", fx: "F∥", fy: "F⊥", t: "T", resiste_forca: "R", resiste_momento: "Rm", angulo: "θ", kx: "kx", ky: "ky", kr: "kθ",
  area: "A", inercia: "I", modulo_w: "W", inercia_fora: "Iy", area_cisalhamento: "Av", torcao: "J", empenamento: "Cw", travamento: "Lb", modulo_e: "E", angulo_forca: "θ", excentricidade: "e", limite_flecha: "L/",
  base_a: "a", base_b: "b", base_k: "k", base_kt: "kt", base_largura: "larg.",
}
const lerMm = (texto: string) => lerValorDigitado(texto, 0, "mm")

type Onde = { no: string | null; peca: string | null; s: number }
/** Carga a meio caminho: o primeiro clique já foi. */
type Pendente =
  | { tipo: "forca"; x: number; y: number; onde: Onde }
  | { tipo: "momento"; x: number; y: number; onde: Onde; ultimo: number | null; giro: number }
  | { tipo: "distribuida" | "apoio-distribuido"; x: number; y: number; pecas: string[] }
/** O valor da carga (ou a rigidez do apoio distribuído) recém-posta, num campo ao lado dela. */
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
  | { tipo: "no"; id: string; x0: number; y0: number; moveu: boolean }
  | { tipo: "base"; id: string; parte: "a" | "b" | "meio"; x0: number; y0: number; s0: number; moveu: boolean }
  | { tipo: "pan"; x: number; y: number; cx: number; cy: number }
  | { tipo: "grupo"; ids: string[]; ref: { x: number; y: number }; m0: { x: number; y: number }; base: Portico; moveu: boolean; id: string }
  | { tipo: "cota"; cota: Cota; x0: number; y0: number; base: AjusteDaCota; eixos: EixosDaCota; moveu: boolean }
  | { tipo: "janela"; a: { x: number; y: number }; b: { x: number; y: number }; soma: boolean }

export function Prancheta(props: Props) {
  const { ferramenta, selecao, caso, diagrama, deformada, modoLivre, travado, destaque, envoltoria } = props
  useTranslation()  // as dicas do desenho saem por `traduzir`: trocar o idioma redesenha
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
  const [ajustesDasCotas, definirAjustesDasCotas] = useState<Record<string, AjusteDaCota>>(props.cotasMovidas ?? {})
  /** A cota clicada, com o campo da medida aberto perto do texto (px na tela). */
  const [editandoCota, definirEditandoCota] = useState<{ cota: Cota; sx: number; sy: number } | null>(null)
  /** Espaço apertado com o mouse no desenho: arrastar move a vista. */
  const espaco = useRef(false)
  const mouseNoDesenho = useRef(false)
  const [comEspaco, definirComEspaco] = useState(false)
  const [deslizando, definirDeslizando] = useState(false)
  const [entrada, definirEntrada] = useState<{ modo: "peca" | "ponto"; inicial: string } | null>(null)
  const [numerico, definirNumerico] = useState<ValoresDigitados | null>(null)
  /** Repetir: o que se escolheu ao abrir e a prévia do padrão digitado (só vale ao confirmar). */
  const [repeticao, definirRepeticao] = useState<{ ids: string[]; inicial: string } | null>(null)
  const [previaRep, definirPreviaRep] = useState<PreviaDaRepeticao | null>(null)
  /** A variável com o mouse em cima (lista ou etiqueta): o que ela move fica destacado. */
  const [realce, definirRealce] = useState<string | null>(null)
  /** A peça que não passa com o pop-up da sugestão de seção aberto, e onde (na tela). */
  const [sugerindo, definirSugerindo] = useState<{ peca: string; x: number; y: number } | null>(null)
  const leitor = useLeitorComVariaveis()
  const criarVariavel = useCriarVariavel()
  /** O pórtico durante um arraste: só vira alteração (e uma entrada no desfazer) quando se solta. */
  const [arrastando, definirArrastando] = useState<Portico | null>(null)
  const portico = arrastando ?? props.portico
  /** Onde o nó que se arrasta encaixou. */
  const [encaixeDoNo, definirEncaixeDoNo] = useState<Encaixe | null>(null)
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
  useEffect(() => {
    definirPendente(null); definirInicio(null); definirEntrada(null); definirNumerico(null)
    definirRepeticao(null); definirPreviaRep(null); definirEditandoCota(null)
  }, [ferramenta])
  useEffect(() => {
    const solta = () => { espaco.current = false; definirComEspaco(false) }
    const baixo = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !mouseNoDesenho.current || (e.target instanceof Element && e.target.closest("input,select,textarea,button"))) return
      e.preventDefault()  // sem rolar a página
      if (!espaco.current) { espaco.current = true; definirComEspaco(true) }
    }
    const cima = (e: KeyboardEvent) => { if (e.code === "Space") solta() }
    window.addEventListener("keydown", baixo)
    window.addEventListener("keyup", cima)
    window.addEventListener("blur", solta)
    return () => { window.removeEventListener("keydown", baixo); window.removeEventListener("keyup", cima); window.removeEventListener("blur", solta) }
  }, [])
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
  const opcoesDeEncaixe = { tol, grade: exibicao.grade, passoNaPeca: PASSO_NA_PECA, passoDaGrade: exibicao.passoDaGrade }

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
    repetir: () => abrirRepeticao(""),
    espelhar: (eixo) => aoMudar(espelharSelecao(portico, escolhidos, eixo)),
    excluir: () => { aoMudar(escolhidos.reduce((p, id) => remover(p, id), portico)); definirSelecao([]) },
    limpar: () => definirSelecao([]),
    apoio: (tipo) => aoMudar(apoiosComTipo(portico, escolhidos, tipo)),
    caso: (c) => aoMudar(cargasNoCaso(portico, escolhidos, c)),
    ligacao: (l) => aoMudar(nosComLigacao(portico, escolhidos, l)),
    pontas: (articulada) => aoMudar(pecasComPontas(portico, escolhidos, articulada)),
    modulo: (mpa) => aoMudar(pecasComModulo(portico, escolhidos, mpa)),
  }

  function abrirRepeticao(inicial: string) {
    if (!escolhidos.length || travado) return
    definirRepeticao({ ids: escolhidos, inicial })
    definirPreviaRep(null)
  }
  const idsDaRepeticao = repeticao ? repeticao.ids.filter((id) => tudo(portico).includes(id)) : []
  const rep = useMemo(() => (repeticao && previaRep && idsDaRepeticao.length
    ? repetirSelecao(portico, idsDaRepeticao, previaRep.vezes, previaRep.passo, previaRep.direcao) : null),
  [repeticao, previaRep, portico])  // eslint-disable-line react-hooks/exhaustive-deps
  // A prévia que sai da tela: a vista se ajusta para mostrar o resultado inteiro antes de confirmar.
  useEffect(() => {
    if (!rep || !vista) return
    const fora = (rep.portico.nos ?? []).some((n) => {
      const x = tam.w / 2 + (n.x - vista.cx) * vista.k, y = tam.h / 2 - (n.y - vista.cy) * vista.k
      return x < 20 || y < 50 || x > tam.w - 20 || y > tam.h - 30
    })
    if (fora) definirVista(enquadrar(rep.portico, tam))
  }, [rep])  // eslint-disable-line react-hooks/exhaustive-deps
  async function confirmarRepeticao(previa: PreviaDaRepeticao) {
    if (!repeticao || !idsDaRepeticao.length) return
    let valores = leitor.valores
    let conta: string | null = null
    if (previa.passoTexto) {
      // "vao = 2 m" no passo: cria a variável antes; "=vao" ou "vao/2": as cópias ficam ligadas a ela.
      const def = lerDefinicao(previa.passoTexto)
      if (def) {
        const criada = await criarVariavel(def.nome, def.expressao, "mm")
        if ("erro" in criada) { avisar(criada.erro); return }
        valores = criada.valores
        conta = def.nome
      } else conta = contaComVariavel(previa.passoTexto)
    }
    const r = repetirSelecao(portico, idsDaRepeticao, previa.vezes, previa.passo, previa.direcao)
    if (!r.novos.length) { avisar("Nada a repetir: as cópias cairiam sobre o que já existe ou fora da peça."); return }
    aoMudar(r.portico)
    if (props.vincular) {
      const vinculos = vinculosDasCopias(portico, idsDaRepeticao, r, props.vinculos ?? {}, conta, previa.direcao, (expressao, unidade, rotulo) => {
        const lido = lerComVariaveis(`=${expressao}`, valores, unidade, rotulo)
        return lido.erro === undefined ? lido.vinculo : null
      })
      for (const [chave, v] of Object.entries(vinculos)) props.vincular(chave, v)
    }
    definirRepeticao(null)
    definirPreviaRep(null)
    definirSelecao(r.novos)
  }

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,select,textarea")) return
      const ctrl = e.ctrlKey || e.metaKey
      if (e.key === "Escape") {
        // Esc desfaz o passo do meio; depois limpa a seleção; um outro Esc volta para Selecionar.
        if (sugerindo) definirSugerindo(null)
        else if (repeticao) { definirRepeticao(null); definirPreviaRep(null) }
        else if (editandoCota) definirEditandoCota(null)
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
      // Com algo escolhido, digitar um número abre a repetição ("3x a cada 2000 →").
      if (ferramenta === "selecionar" && escolhidos.length && /^[0-9]$/.test(e.key) && !repeticao) {
        e.preventDefault()
        abrirRepeticao(e.key)
        return
      }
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
    const partida = ferramenta === "peca" ? inicio : null
    return encaixarPonto(portico, x, y, {
      ...opcoesDeEncaixe,
      referencias: partida ? [{ x: partida.x, y: partida.y, nome: "o início" }] : [],
      ortogonalDe: exibicao.ortogonal && partida ? partida : null,
      polarDe: exibicao.polar && partida ? partida : null,
    })
  }

  /** O encaixe do nó que se arrasta: ele e as peças dele não contam, e o ortogonal vale para a outra ponta delas. */
  function encaixarNo(id: string, x: number, y: number): [Encaixe, Portico] {
    const [resto, vizinhos] = semONo(props.portico, id)
    const desvio = (o: No) => Math.min(Math.abs(o.x - x), Math.abs(o.y - y))
    const eixo = exibicao.ortogonal ? [...vizinhos].sort((a, b) => desvio(a) - desvio(b))[0] : null
    return [encaixarPonto(resto, x, y, {
      ...opcoesDeEncaixe, ortogonalDe: eixo ?? null, referencias: vizinhos.map((o) => ({ x: o.x, y: o.y, nome: `nó ${o.id}` })),
    }), resto]
  }

  /** O apoio distribuído com a ponta (ou o trecho inteiro) levada para baixo do mouse. */
  function baseArrastada(a: Extract<Arraste, { tipo: "base" }>, x: number, y: number): Portico | null {
    const ad = (props.portico.apoios_distribuidos ?? []).find((d) => d.id === a.id)
    const peca = ad && (props.portico.pecas ?? []).find((pc) => pc.id === ad.peca)
    if (!ad || !peca) return null
    const novo = arrastarTrecho(props.portico, ad, a.parte, projetar(props.portico, peca, x, y).s, a.s0, tol)
    return novo && trocar<ApoioDistribuido>(props.portico, "apoios_distribuidos", a.id, novo)
  }

  function pegarBase(e: PE, ad: ApoioDistribuido, parte: "a" | "b" | "meio") {
    const { sx, sy } = local(e), m = mundo(sx, sy)
    const peca = (portico.pecas ?? []).find((pc) => pc.id === ad.peca)
    if (!peca) return
    arraste.current = { tipo: "base", id: ad.id, parte, x0: sx, y0: sy, s0: projetar(portico, peca, m.x, m.y).s, moveu: false }
    ;(e.currentTarget as SVGElement).ownerSVGElement!.setPointerCapture(e.pointerId)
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

  async function gravarValor(texto: string) {
    if (!valor) return
    definirValor(null)
    // "=P" ou "P = 10 kN": o valor vem da variável do projeto (criada na hora) e a carga fica ligada a ela.
    const comVariavel = texto.trim().startsWith("=") || !!lerDefinicao(texto)
    const daBase = (portico.apoios_distribuidos ?? []).find((x) => x.id === valor.id)
    const lido = comVariavel ? await leitor.ler(texto, valor.unidade, `${daBase ? "Apoio" : "Carga"} ${valor.id}`, (x) => lerValorDigitado(x, valor.inicial, valor.unidade)) : null
    if (lido?.erro !== undefined) { avisar(lido.erro); return }
    const numero = lido ? lido.valor : Number(texto.replace(",", "."))
    if (!Number.isFinite(numero) || (numero === valor.inicial && !lido?.vinculo)) return
    if (daBase) {
      if (!(numero > 0)) { avisar("A rigidez da base tem de ser maior que zero."); return }
      aoMudar(trocar<ApoioDistribuido>(portico, "apoios_distribuidos", daBase.id, comRigidez(daBase, numero)))
      if (lido?.vinculo && props.vincular) props.vincular(`${daBase.id}:base_k`, { ...lido.vinculo, rotulo: `Apoio ${daBase.id}: rigidez` })
      return
    }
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
    const novo = trocar<Carga>(portico, "cargas", c.id, parcial)
    aoMudar(novo)
    if (lido?.vinculo && props.vincular) {
      const campos = c.tipo === "forca" ? ["intensidade"] : c.tipo === "momento" ? ["mz"] : c.tipo === "torque" ? ["t"] : c.wf == null ? ["wi"] : ["wi", "wf"]
      for (const campo of campos) {
        const chave = `${c.id}:${campo}`, atual = campoDaChave(novo, chave)
        // Só liga se o campo ficou com o número da variável (o sinal pode ter virado a direção).
        if (atual && vinculoDoCampo(lido.vinculo, atual.valor, atual.unidade)) props.vincular(chave, { ...lido.vinculo, rotulo: `Carga ${c.id}: ${campo}` })
      }
    }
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
      deslizar(e)
      return
    }
    if (noFundo) {
      // Arrastar o fundo desenha a janela de seleção; o botão do meio ou o direito desliza a vista.
      arraste.current = { tipo: "janela", a: { x: sx, y: sy }, b: { x: sx, y: sy }, soma: e.shiftKey }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (ferramenta === "peca") {
      const p = encaixar(m.x, m.y)
      if (!inicio) { definirInicio({ x: p.x, y: p.y }); return }
      // O encaixe já pegou o nó que era para pegar: juntar com outro vizinho entortaria a peça.
      const [novo, id] = adicionarPeca(portico, inicio, p, 1)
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
    if (ferramenta === "distribuida" || ferramenta === "apoio-distribuido") {
      if (!pendente || pendente.tipo !== ferramenta) {
        const p = encaixar(m.x, m.y)
        const pecas = pecasNoPonto(p.x, p.y)
        if (pecas.length) definirPendente({ tipo: ferramenta, x: p.x, y: p.y, pecas })
        return
      }
      const fim = encaixar(m.x, m.y)
      const peca = trechoDaDistribuida(pendente, fim)
      if (!peca) return  // o fim precisa estar na mesma peça
      if (ferramenta === "apoio-distribuido") {
        const [q, id] = adicionarApoioDistribuido(portico, peca.peca.id, peca.a, peca.b)
        aoMudar(q); definirSelecao([id])
        const meio = pontoNaPeca(portico, peca.peca, (peca.a + (peca.b ?? comprimento(portico, peca.peca))) / 2)
        abrirValor(id, meio.x, meio.y, "Rigidez da base", "N/mm²", K_DA_BASE)
        definirPendente(null)
        return
      }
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
    mouseNoDesenho.current = true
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
      // Só um clique abre o campo da medida; andou mais que uns pixels, é arrastar a cota.
      const dx = sx - a.x0, dy = sy - a.y0, e = a.eixos
      if (!a.moveu && Math.hypot(dx, dy) < 4) return
      a.moveu = true
      definirAjustesDasCotas((m) => ({ ...m, [a.cota.id]: { n: a.base.n + dx * e.nx + dy * e.ny, t: a.base.t + dx * e.ux + dy * e.uy } }))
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
      // Um clique com a mão tremida não move nada.
      if (!a.moveu && Math.hypot(sx - a.x0, sy - a.y0) < 4) return
      a.moveu = true
      if (a.tipo === "base") { definirArrastando(baseArrastada(a, m.x, m.y)); return }
      const [p, resto] = encaixarNo(a.id, m.x, m.y)
      definirEncaixeDoNo(p)
      if (!noPerto(resto, p.x, p.y, 1)) definirArrastando(moverNo(props.portico, a.id, p.x, p.y))
    }
  }

  /** Soltar o mouse: fecha o arraste (uma só alteração no desfazer) ou a janela de seleção. */
  function soltar() {
    const a = arraste.current
    arraste.current = null
    definirEncaixeDoNo(null)
    definirDeslizando(false)
    if (!a) return
    if (a.tipo === "cota") {
      if (a.moveu) props.guardarCotas?.(ajustesDasCotas)
      else if (!travado) abrirCota(a.cota, a.eixos.meio)
      return
    }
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

  /** Segura a cota: arrastar afasta ou desliza a linha; soltar sem andar abre o campo da medida. */
  function pegarCota(cota: Cota, eixos: EixosDaCota, e: PE) {
    const { sx, sy } = local(e)
    arraste.current = { tipo: "cota", cota, x0: sx, y0: sy, base: ajustesDasCotas[cota.id] ?? { n: 0, t: 0 }, eixos, moveu: false }
    ;(e.currentTarget as SVGElement).ownerSVGElement!.setPointerCapture(e.pointerId)
  }

  function abrirCota(cota: Cota, meio: { x: number; y: number }) {
    definirEditandoCota({ cota, sx: meio.x, sy: meio.y })
  }

  /** O texto digitado na cota: a medida nova (ou a variável) e o desenho esticado, com o resto junto. */
  async function confirmarCota(texto: string) {
    const aberta = editandoCota
    definirEditandoCota(null)
    if (!aberta) return
    const { cota } = aberta
    const pecaId = cota.edicao.tipo === "peca" ? cota.edicao.peca : null
    const peca = pecaId ? pecas.find((x) => x.id === pecaId) : undefined
    const chave = peca ? `${peca.id}:comprimento` : null
    const lido = await leitor.ler(texto, "mm", cota.rotulo, lerMm)
    if (lido.erro !== undefined) { avisar(lido.erro); return }
    const r = aplicarCota(portico, cota.edicao, lido.valor)
    if ("erro" in r) { avisar(r.erro); return }
    aoMudar(r)
    // O que andou para fora da tela volta a aparecer.
    const fora = (r.nos ?? []).some((n) => {
      const q = tela(n.x, n.y)
      return q.x < 20 || q.y < 50 || q.x > tam.w - 20 || q.y > tam.h - 30
    })
    if (fora) definirVista(enquadrar(r, tam))
    if (chave && props.vincular) {
      // A cota da peça inteira é o comprimento: "=vao" liga; um número solta o que estava ligado.
      if (lido.vinculo) props.vincular(chave, { ...lido.vinculo, rotulo: `Peça ${peca!.nome || peca!.id}: comprimento` })
      else if (props.vinculos?.[chave]) props.vincular(chave, null)
    } else if (lido.vinculo) {
      avisar("A medida veio da variável, mas só a cota da peça inteira fica ligada a ela.")
    }
  }

  /** Segura um item da seleção (nó ou peça) para mover todos de uma vez. */
  function iniciarGrupo(e: PE, id: string, ref: { x: number; y: number }, ids: string[] = escolhidos) {
    const { sx, sy } = local(e)
    arraste.current = { tipo: "grupo", ids, ref, m0: mundo(sx, sy), base: portico, moveu: false, id }
    ;(e.currentTarget as SVGElement).ownerSVGElement!.setPointerCapture(e.pointerId)
  }
  /** A peça do último clique na prancheta (null se foi em outra coisa): o duplo clique a usa. */
  const ultimoCliqueNaPeca = useRef<string | null>(null)
  /** Começa a deslizar a vista (botão do meio ou direito, ou Espaço + arrastar). */
  function deslizar(e: PE<SVGSVGElement>) {
    const { sx, sy } = local(e)
    arraste.current = { tipo: "pan", x: sx, y: sy, cx: v.cx, cy: v.cy }
    definirDeslizando(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  // ---- entrada numérica: o ângulo do cursor e o fim da peça digitada
  const anguloDoCursor = useMemo(() => {
    if (!inicio || !cursor) return 0
    return Math.round((Math.atan2(cursor.y - inicio.y, cursor.x - inicio.x) * 1800) / Math.PI) / 10
  }, [inicio, cursor])
  function fimDigitado(vals: ValoresDigitados | null): { x: number; y: number } | null {
    if (!inicio || !vals || vals.comprimento == null || vals.comprimento <= 0) return null
    const rad = ((vals.angulo ?? anguloDoCursor) * Math.PI) / 180
    const r = (n: number) => Math.round(n * 1e6) / 1e6
    return { x: r(inicio.x + vals.comprimento * Math.cos(rad)), y: r(inicio.y + vals.comprimento * Math.sin(rad)) }
  }
  async function confirmarEntrada(vals: ValoresDigitados, textos: { a: string; b: string }) {
    if (entrada?.modo === "peca") {
      // "=vao" ou "vao = 3 m" no comprimento (ou no ângulo): a peça nasce ligada à variável.
      const comVariavel = (t: string) => t.trim().startsWith("=") || !!lerDefinicao(t)
      const lerCampo = async (t: string, unidade: string, rotulo: string) =>
        comVariavel(t) ? leitor.ler(t, unidade, rotulo, (x) => lerValorDigitado(x, 0, unidade)) : null
      const [lidoL, lidoA] = [await lerCampo(textos.a, "mm", "Comprimento da peça"), textos.b.trim() ? await lerCampo(textos.b, "°", "Inclinação da peça") : null]
      if (lidoL?.erro !== undefined || lidoA?.erro !== undefined) { avisar((lidoL?.erro ?? lidoA?.erro)!); return }
      const valores = { ...vals, comprimento: lidoL ? lidoL.valor : vals.comprimento, angulo: lidoA ? lidoA.valor : vals.angulo }
      const fim = fimDigitado(valores)
      if (!fim || !inicio) return
      const [novo, id] = adicionarPeca(portico, inicio, fim, 0.5)
      if (id) {
        aoMudar(novo)
        definirSelecao([id])
        if (lidoL?.vinculo) props.vincular?.(`${id}:comprimento`, { ...lidoL.vinculo, rotulo: `Peça ${id}: comprimento` })
        if (lidoA?.vinculo) props.vincular?.(`${id}:inclinacao`, { ...lidoA.vinculo, rotulo: `Peça ${id}: inclinação` })
      }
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
  // A reação por metro dos apoios distribuídos: todos na mesma escala.
  const maiorPorMetro = caso ? Math.max(1e-9, ...(caso.distribuidas ?? []).flatMap((d) => [Math.abs(d.q_max), Math.abs(d.q_min)])) : 1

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
      pior: pior && {
        nome: nomeDaPeca(pior[0]), u: pior[1].u, governa: nomeDoGovernante(pior[1].governa), caso: pior[1].caso, incompleta: pior[1].naoConferidas.length > 0,
      },
      piorLigacao: piorNo && { nome: piorNo.alvo, u: piorNo.u, tipo: piorNo.tipo === "apoio" ? "apoio" : "ligacao", caso: piorNo.caso },
      semVerificacao: pecas.filter((p) => !usoDasPecas[p.id]).length,
      falham: itens.filter(([, x]) => x.u > 1 + 1e-9).length,
      incompletas: itens.filter(([, x]) => x.naoConferidas.length > 0).length,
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
      if (uso) linhas.push(["U", `${textoDoUsoDaPeca(uso)} (${nomeDoGovernante(uso.governa)})`])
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

  // Variáveis no desenho: as etiquetas "L = vao" por item e, com o mouse numa variável, o que ela move.
  const vinculosVistos = exibicao.variaveis ? Object.entries(props.vinculos ?? {}) : []
  const usos: UsoDaVariavel[] = (() => {
    const contagem = new Map<string, number>()
    for (const [, vinc] of vinculosVistos) for (const nome of Object.keys(vinc.usa)) contagem.set(nome, (contagem.get(nome) ?? 0) + 1)
    return [...contagem].sort(([a], [b]) => a.localeCompare(b)).map(([nome, itens]) => {
      const g = leitor.valores.get(nome)
      return { nome, itens, valor: g ? textoDaGrandeza(g) : "" }
    })
  })()
  const etiquetas = (() => {
    const porItem = new Map<string, { campo: string; v: VinculoDeVariavel }[]>()
    for (const [chave, vinc] of vinculosVistos) {
      const k = chave.lastIndexOf(":")
      const id = chave.slice(0, k)
      porItem.set(id, [...(porItem.get(id) ?? []), { campo: chave.slice(k + 1), v: vinc }])
    }
    return [...porItem].flatMap(([id, lista]) => {
      const alvo = posicaoDoItem(portico, id)
      if (!alvo) return []
      const ponto = alvo.tipo === "peca" ? { x: (alvo.a.x + alvo.b.x) / 2, y: (alvo.a.y + alvo.b.y) / 2 } : alvo
      const tipo = alvo.tipo === "peca" ? "peca" as const : (portico.cargas ?? []).some((c) => c.id === id) ? "carga" as const : "ponto" as const
      return [{ id, lista, ponto, tipo, peca: alvo.tipo === "peca" ? alvo : null }]
    })
  })()
  const realcados = realce ? etiquetas.filter((e) => e.lista.some((x) => realce in x.v.usa)) : []
  const novosDaRepeticao = new Set(rep?.novos ?? [])

  // O que a entrada numérica está desenhando (comprimento e ângulo digitados).
  const fimDaEntrada = entrada?.modo === "peca" ? fimDigitado(numerico) : null
  const pontoDaEntrada = entrada?.modo === "ponto" && numerico?.x != null && numerico.y != null ? { x: numerico.x, y: numerico.y } : null
  const dicaDoEncaixe = cursor && ferramenta !== "selecionar" ? dicaDoCursor(ferramenta, pendente, cursor, !!inicio) : null
  const rotuloDeFundo = ferramenta === "selecionar" && !travado
    ? "arraste a peça para mover · duplo clique = a estrutura toda · fundo = janela de seleção · Espaço + arrastar = mover a vista"
    : "roda = zoom · Espaço + arrastar, botão do meio ou direito = mover a vista"
  const posicaoDaEntrada = (() => {
    const ref = inicio ?? cursor ?? { x: v.cx, y: v.cy }
    const t = tela(ref.x, ref.y)
    return { esquerda: Math.min(Math.max(8, t.x + 18), Math.max(8, tam.w - 290)), topo: Math.min(Math.max(8, t.y + 18), Math.max(8, tam.h - 150)) }
  })()

  return (
    <EscalaDoTexto.Provider value={tx}>
    <div ref={caixa} className="relative h-full min-h-0 w-full overflow-hidden rounded border border-line bg-bg" data-testid="prancheta-do-conjunto">
      <svg width={tam.w} height={tam.h}
        className={`select-none ${deslizando ? "cursor-grabbing" : comEspaco ? "cursor-grab" : ferramenta === "selecionar" ? "cursor-default" : "cursor-crosshair"}`}
        onPointerEnter={() => { mouseNoDesenho.current = true }}
        onPointerDownCapture={(e) => {
          ultimoCliqueNaPeca.current = null
          if (sugerindo) definirSugerindo(null)
          // Espaço + arrastar: a vista anda, por cima de qualquer peça ou cota.
          if (espaco.current && e.button === 0) { e.stopPropagation(); deslizar(e) }
        }}
        onPointerDown={clicar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onPointerLeave={() => { definirLendo(null); mouseNoDesenho.current = false }}
        onDoubleClick={() => {
          // O ponteiro fica preso à prancheta no arraste, então o duplo clique chega aqui, não na peça.
          const id = ultimoCliqueNaPeca.current
          if (id && ferramenta === "selecionar" && !travado) definirSelecao(estruturaLigada(portico, id))
        }}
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
          const faixa = verUso ? faixaDaPeca(uso) : null
          const corDaPeca = marcada ? COR.sel : faixa && faixa !== "sem" ? COR_DA_FAIXA[faixa] : COR.peca
          // Nome e U do lado de dentro do desenho; a cota da peça vai para fora (ver lib/cotas).
          const comp = Math.hypot(b.x - a.x, b.y - a.y) || 1
          let ix = (b.y - a.y) / comp, iy = -(b.x - a.x) / comp  // normal no mundo
          if (((a.x + b.x) / 2 - centro.x) * -ix + ((a.y + b.y) / 2 - centro.y) * -iy < 0) { ix = -ix; iy = -iy }
          iy = -iy  // para a tela (y para baixo)
          const deLado = Math.abs(ix) > 0.7
          // Com um apoio distribuído do mesmo lado, o nome passa para depois das molas (e da reação delas).
          const lado = ladoDaBase((b.x - a.x) / comp, (b.y - a.y) / comp)
          const pula = (portico.apoios_distribuidos ?? []).some((x) => x.peca === peca.id) && lado.x * ix + lado.y * iy > 0
            ? ALTURA_DA_BASE + (caso && !modoLivre ? 9 + ALTURA_DA_REACAO + 16 : 8) : 0
          const sobe = deLado && pula ? 32 : 0  // na coluna, a resultante está escrita no meio
          const rotulo = (k: number) => deLado
            ? { x: meio.x + ix * (10 + pula), y: meio.y + 4 + (k ? 15 : 0) - 6 - sobe, anchor: (ix > 0 ? "start" : "end") as "start" | "end" }
            : { x: meio.x + ix * (10 + pula + 15 * k), y: meio.y + iy * (10 + pula + 15 * k) + (iy > 0 ? 9 : 0), anchor: "middle" as const }
          const rNome = rotulo(0), rUso = rotulo(1)
          return (
            <g key={peca.id} data-testid={`peca-${peca.id}`} data-faixa={faixa ?? undefined}>
              <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke="transparent" strokeWidth={14}
                className={ferramenta === "selecionar" && !travado ? "cursor-move" : undefined}
                onPointerDown={(e) => {
                  if (ferramenta !== "selecionar" || e.button !== 0) return
                  e.stopPropagation()
                  if (travado) { escolherItem(peca.id, false); return }
                  if (e.shiftKey) { escolherItem(peca.id, true); return }
                  ultimoCliqueNaPeca.current = peca.id  // o duplo clique (na prancheta) pega a estrutura ligada
                  // Arrastar a peça a move (com a seleção inteira, se ela faz parte de uma).
                  if (emGrupo && marcado.has(peca.id)) { iniciarGrupo(e, peca.id, { x: a.x, y: a.y }); return }
                  escolherItem(peca.id, false)
                  iniciarGrupo(e, peca.id, { x: a.x, y: a.y }, [peca.id])
                }} />
              {faixa && faixa !== "sem" && !marcada && (
                <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={corDaPeca} strokeWidth={11} strokeLinecap="round" opacity={0.22} pointerEvents="none" />
              )}
              <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={corDaPeca} strokeWidth={peca.secao ? 5 : 3}
                strokeLinecap="round" opacity={desl ? 0.35 : 1} pointerEvents="none" />
              {uso && (
                <text x={rUso.x} y={rUso.y} fontSize={12 * tx} fontWeight={700} textAnchor={rUso.anchor}
                  fill={COR_DA_FAIXA[faixa!]} stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke"
                  data-testid={`uso-${peca.id}`}>
                  U {textoDoUsoDaPeca(uso)}
                  <title>{dicaDoUso(uso)}</title>
                </text>
              )}
              {uso && faixa === "falha" && peca.forma && peca.forma.tipo !== "texto" && (() => {
                // a lâmpada logo depois do "U 1,23" (antes, quando o texto cresce para a esquerda): o pop-up da sugestão
                const largura = (2 + textoDoUso(uso.u).length) * 0.62 * 12 * tx
                const cx = rUso.anchor === "start" ? rUso.x + largura + 10 : rUso.anchor === "end" ? rUso.x - largura - 10 : rUso.x + largura / 2 + 10
                const cy = rUso.y - 4 * tx
                return (
                  <g role="button" aria-label={`Sugerir uma seção que faça ${peca.nome || peca.id} passar`} className="cursor-pointer"
                    data-testid={`sugerir-${peca.id}`}
                    onPointerDown={(e) => { e.stopPropagation(); definirSugerindo({ peca: peca.id, x: cx, y: cy }) }}>
                    <circle cx={cx} cy={cy} r={8} fill="var(--color-panel)" stroke={COR_DA_FAIXA.falha} strokeWidth={1.4} />
                    <Lightbulb x={cx - 5} y={cy - 5} width={10} height={10} color={COR_DA_FAIXA.falha} strokeWidth={2.4} />
                    <title>Sugerir uma seção que passe</title>
                  </g>
                )
              })()}
              <text x={rNome.x} y={rNome.y} fontSize={12 * tx} textAnchor={rNome.anchor} fill="var(--color-muted)" pointerEvents="none"
                stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke">
                {peca.nome}{peca.secao ? ` · ${peca.secao.nome}` : ""}
              </text>
              {peca.travada_a_cada_mm != null && (
                <Travamentos de={ta} ate={tb} comprimento={comp} cada={peca.travada_a_cada_mm} cor={marcada ? COR.sel : COR.peca} id={peca.id} />
              )}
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
        {/* apoios distribuídos */}
        {(portico.apoios_distribuidos ?? []).map((ad) => (
          <BaseDistribuida key={ad.id} apoio={ad} portico={portico} tela={tela} sel={sel(ad.id)}
            aoPegar={(e) => {
              if (ferramenta !== "selecionar") return
              e.stopPropagation()
              escolherItem(ad.id, e.shiftKey)
              if (!travado && !e.shiftKey) pegarBase(e, ad, "meio")
            }}
            aoPegarPonta={ferramenta === "selecionar" && !travado && escolhidos.length === 1 && sel(ad.id)
              ? (e, ponta) => { e.stopPropagation(); pegarBase(e, ad, ponta) } : undefined} />
        ))}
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
                  const { sx, sy } = local(e)
                  arraste.current = { tipo: "no", id: n.id, x0: sx, y0: sy, moveu: false }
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
        {caso && !modoLivre && (caso.distribuidas ?? []).map((d) => (
          <ReacaoDaBase key={`rd-${d.apoio}`} reacao={d} portico={portico} tela={tela} maior={maiorPorMetro} />
        ))}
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
        {/* cotas (clicar muda a medida) */}
        {cotas.length > 0 && (
          <Cotas cotas={cotas} tela={tela} ajustes={ajustesDasCotas} aoPegar={ferramenta === "selecionar" ? pegarCota : undefined}
            editando={editandoCota?.cota.id ?? null} />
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
        {/* repetição: as cópias tracejadas, antes de confirmar */}
        {rep && (
          <g pointerEvents="none" data-testid="previa-da-repeticao" data-novos={rep.novos.length}>
            {rep.portico.pecas.filter((pc) => novosDaRepeticao.has(pc.id)).map((pc) => {
              const a = noPorId(rep.portico, pc.no_i), b = noPorId(rep.portico, pc.no_j)
              if (!a || !b) return null
              const ta = tela(a.x, a.y), tb = tela(b.x, b.y)
              return <line key={pc.id} x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={COR.sel} strokeWidth={3} strokeDasharray="7 5" strokeLinecap="round" opacity={0.85} />
            })}
            {rep.portico.nos.filter((n) => novosDaRepeticao.has(n.id)).map((n) => {
              const t = tela(n.x, n.y)
              return <rect key={n.id} x={t.x - 4} y={t.y - 4} width={8} height={8} fill="var(--color-bg)" stroke={COR.sel} strokeWidth={1.5} />
            })}
            {rep.portico.apoios.filter((a) => novosDaRepeticao.has(a.id)).map((ap) => {
              const n = noPorId(rep.portico, ap.no)
              if (!n) return null
              const t = tela(n.x, n.y)
              return <g key={ap.id} opacity={0.45}><SimboloDeApoio tipo={ap.tipo} x={t.x} y={t.y} angulo={ap.angulo_graus ?? 0} sel /></g>
            })}
            {(rep.portico.apoios_distribuidos ?? []).filter((a) => novosDaRepeticao.has(a.id)).map((ad) => (
              <g key={ad.id} opacity={0.45}><BaseDistribuida apoio={ad} portico={rep.portico} tela={tela} sel aoPegar={() => {}} /></g>
            ))}
            {rep.portico.cargas.filter((c) => novosDaRepeticao.has(c.id)).map((c) => {
              const peca = rep.portico.pecas.find((x) => x.id === c.peca)
              if (c.tipo === "distribuida") {
                if (!peca) return null
                const l = comprimento(rep.portico, peca)
                const a = pontoNaPeca(rep.portico, peca, c.a ?? 0), b = pontoNaPeca(rep.portico, peca, c.b ?? l)
                const ta = tela(a.x, a.y), tb = tela(b.x, b.y)
                return <line key={c.id} x1={ta.x - a.sn * 16} y1={ta.y - a.c * 16} x2={tb.x - b.sn * 16} y2={tb.y - b.c * 16} stroke={COR.carga} strokeWidth={2} strokeDasharray="5 4" />
              }
              const pt = c.tipo === "torque" ? (peca ? pontoNaPeca(rep.portico, peca, c.s ?? 0) : null) : pontoDaCarga(rep.portico, c)
              if (!pt) return null
              const t = tela(pt.x, pt.y)
              return <circle key={c.id} cx={t.x} cy={t.y} r={8} fill="none" stroke={COR.carga} strokeWidth={2} strokeDasharray="3 3" data-testid={`previa-carga-${c.id}`} />
            })}
          </g>
        )}
        {/* variáveis no desenho: com o mouse numa delas, o resto apaga e o que ela move fica em destaque */}
        {exibicao.variaveis && realce && (
          <g pointerEvents="none" data-testid="realce-da-variavel" data-itens={realcados.length}>
            <rect x={0} y={0} width={tam.w} height={tam.h} fill="var(--color-bg)" opacity={0.6} />
            {realcados.map((e) => {
              if (e.peca) {
                const a = tela(e.peca.a.x, e.peca.a.y), b = tela(e.peca.b.x, e.peca.b.y)
                return <line key={e.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR.sel} strokeWidth={7} strokeLinecap="round" opacity={0.8} />
              }
              const q = tela(e.ponto.x, e.ponto.y)
              return <circle key={e.id} cx={q.x} cy={q.y} r={13} fill={COR.sel} fillOpacity={0.2} stroke={COR.sel} strokeWidth={2.5} />
            })}
          </g>
        )}
        {etiquetas.map((e) => {
          const q = tela(e.ponto.x, e.ponto.y)
          const apagada = realce && !e.lista.some((x) => realce in x.v.usa)
          // Peça: do lado oposto ao nome (que fica para dentro do desenho). Carga: ao lado da haste. Nó e apoio: em cima, à direita.
          let dx = 10, dy = -14, ancora: "start" | "middle" | "end" = "start"
          if (e.peca) {
            const { a, b } = e.peca
            const comp = Math.hypot(b.x - a.x, b.y - a.y) || 1
            let ix = (b.y - a.y) / comp, iy = -(b.x - a.x) / comp
            if (((a.x + b.x) / 2 - centro.x) * -ix + ((a.y + b.y) / 2 - centro.y) * -iy < 0) { ix = -ix; iy = -iy }
            dx = -ix * 16; dy = iy * 16
            ancora = Math.abs(ix) > 0.7 ? (ix < 0 ? "start" : "end") : "middle"
          } else if (e.tipo === "carga") { dx = 8; dy = -20 }
          const passo = 15 * tx
          return (
            <g key={`var-${e.id}`} data-testid={`etiqueta-variavel-${e.id}`} opacity={apagada ? 0.25 : 1}>
              {e.lista.map((x, i) => {
                const texto = `${NOME_CURTO[x.campo] ?? x.campo} = ${x.v.expressao}`
                const largura = texto.length * 6.6 * tx + 8
                // Empilha para longe do item: para cima quando a etiqueta fica acima dele.
                const y = q.y + dy + (dy < 0 ? -(e.lista.length - 1 - i) * passo : i * passo + 8 * tx)
                const x0 = ancora === "start" ? q.x + dx - 4 : ancora === "end" ? q.x + dx - largura + 4 : q.x + dx - largura / 2
                return (
                  <g key={x.campo} className="cursor-default" onPointerEnter={() => definirRealce(Object.keys(x.v.usa)[0] ?? null)}
                    onPointerLeave={() => definirRealce(null)}>
                    <rect x={x0} y={y - 11 * tx} width={largura} height={14 * tx} rx={3} fill="var(--color-panel)" stroke={COR.sel} strokeOpacity={0.5} strokeWidth={1} />
                    <text x={x0 + largura / 2} y={y} fontSize={11.5 * tx} fontWeight={600} textAnchor="middle" fill={COR.sel}>
                      {texto}
                      <title>{`${x.v.rotulo}: ${x.v.expressao}`}</title>
                    </text>
                  </g>
                )
              })}
            </g>
          )
        })}
        {pontoDaEntrada && (() => { const q = tela(pontoDaEntrada.x, pontoDaEntrada.y); return <circle cx={q.x} cy={q.y} r={6} fill="none" stroke={COR.sel} strokeWidth={2} pointerEvents="none" /> })()}
        {pendente && <Previa pendente={pendente} cursor={cursor} bruto={bruto} portico={portico} tela={tela}
          direcao={pendente.tipo === "forca" ? direcaoDaForca(pendente, bruto) : null}
          trecho={(pendente.tipo === "distribuida" || pendente.tipo === "apoio-distribuido") && cursor ? trechoDaDistribuida(pendente, cursor) : null} />}
        {ferramenta !== "selecionar" && cursor && !entrada && <MarcaDoEncaixe encaixe={cursor} tela={tela} dica={dicaDoEncaixe} />}
        {encaixeDoNo && <MarcaDoEncaixe encaixe={encaixeDoNo} tela={tela} dica={null} />}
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
        <BarraDaPrancheta exibicao={exibicao} mudar={mudarExibicao} travado={!!travado} />
        {exibicao.variaveis && <ListaDeVariaveis usos={usos} realce={realce} realcar={definirRealce} />}
      </div>
      {repeticao && !travado && (
        <div className="pointer-events-none absolute top-12 right-2 z-30">
          <PainelDeRepeticao key={repeticao.ids.join("|")} inicial={repeticao.inicial} soCargas={soCargasNaPeca(portico, idsDaRepeticao)}
            contagem={(() => { const c = contar(portico, idsDaRepeticao); return [c.pecas && `${c.pecas} ${c.pecas === 1 ? "peça" : "peças"}`, c.cargas && `${c.cargas} ${c.cargas === 1 ? "carga" : "cargas"}`, (c.apoios + c.bases) > 0 && !c.pecas && `${c.apoios + c.bases} ${c.apoios + c.bases === 1 ? "apoio" : "apoios"}`, !c.pecas && c.nos && `${c.nos} ${c.nos === 1 ? "nó" : "nós"}`].filter(Boolean).join(", ") })()}
            passoNatural={(d) => passoNatural(portico, idsDaRepeticao, d)}
            lerPasso={(t) => { const r = leitor.lerJa(t, "mm", "Passo da repetição", lerMm); return r && r.erro === undefined ? r.valor : null }}
            aoMudar={definirPreviaRep} aoConfirmar={(p) => void confirmarRepeticao(p)}
            aoDesistir={() => { definirRepeticao(null); definirPreviaRep(null) }} />
        </div>
      )}
      {dadosDaLeitura && (
        <div className="pointer-events-none absolute right-2 bottom-7 left-2 z-20">
          <CartaoDeLeitura dados={dadosDaLeitura} fmtS={(s) => fmt(s / 1000)} />
        </div>
      )}
      {sugerindo && verUso && (() => {
        const peca = pecas.find((x) => x.id === sugerindo.peca)
        if (!peca) return null
        return (
          <SugestaoDeSecao portico={props.portico} peca={peca.id} nome={peca.nome || peca.id}
            esquerda={Math.min(Math.max(4, sugerindo.x + 14), Math.max(4, tam.w - 290))}
            topo={Math.min(Math.max(4, sugerindo.y + 10), Math.max(4, tam.h - 210))}
            aoTrocar={(forma) => { aoMudar(trocar<Peca>(props.portico, "pecas", peca.id, { forma })); definirSugerindo(null) }}
            aoFechar={() => definirSugerindo(null)} />
        )
      })()}
      {emGrupo && !travado && (
        <div className="pointer-events-none absolute bottom-9 left-1/2 z-20 flex w-full -translate-x-1/2 justify-center px-2">
          <PainelDaSelecao contagem={contar(portico, escolhidos)} casos={portico.casos ?? ["C1"]} acoes={acoes} />
        </div>
      )}
      {entrada && (
        <EntradaNumerica key={entrada.modo} modo={entrada.modo} inicial={entrada.inicial} anguloDoCursor={anguloDoCursor}
          esquerda={posicaoDaEntrada.esquerda} topo={posicaoDaEntrada.topo} aoMudar={definirNumerico} aoConfirmar={(vals, textos) => void confirmarEntrada(vals, textos)}
          lerTexto={(t, unidade) => { const r = leitor.lerJa(t, unidade, "Medida", (x) => lerValorDigitado(x, 0, unidade)); return r && r.erro === undefined ? r.valor : null }}
          aoDesistir={() => { definirEntrada(null); definirNumerico(null) }} />
      )}
      {editandoCota && !travado && (() => {
        const { cota } = editandoCota
        const ed = cota.edicao
        const pecaId = ed.tipo === "peca" || ed.tipo === "trecho" ? ed.peca : null
        const peca = pecaId ? pecas.find((x) => x.id === pecaId) : undefined
        const vinculo = ed.tipo === "peca" ? props.vinculos?.[`${ed.peca}:comprimento`] : undefined
        const explicacao = ed.tipo === "peca"
          ? `O início (nó ${peca?.no_i ?? "?"}) fica; o fim e o que está além dele andam junto. Cargas medidas de um lugar seguem a medida delas.`
          : ed.tipo === "trecho" ? "O que vem depois deste trecho anda junto: a peça cresce ou encolhe o mesmo tanto."
            : ed.total ? "Todas as distâncias desta linha crescem na mesma proporção."
              : `A linha ${ed.eixo === "x" ? "da direita" : "de cima"} e tudo o que está além dela andam junto.`
        return (
          <EditorDaCota key={cota.id} rotulo={cota.rotulo} comVariavel={ed.tipo === "peca"} explicacao={explicacao}
            inicial={vinculo ? `=${vinculo.expressao}` : String(Number(cota.valor.toFixed(3))).replace(".", ",")}
            esquerda={Math.min(Math.max(8, editandoCota.sx - 120), Math.max(8, tam.w - 250))}
            topo={Math.min(Math.max(8, editandoCota.sy + 14), Math.max(8, tam.h - 140))}
            lerTexto={(t) => { const r = leitor.lerJa(t, "mm", cota.rotulo, lerMm); return r && r.erro === undefined ? r.valor : null }}
            aoConfirmar={(t) => void confirmarCota(t)} aoDesistir={() => definirEditandoCota(null)} />
        )
      })()}
      {aviso && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-30 -translate-x-1/2 rounded border border-warn/60 bg-panel px-3 py-1.5 text-[13px] text-warn shadow-lg" role="status" data-testid="aviso-da-prancheta">{aviso}</div>
      )}
      {valor && (
        <form className="absolute z-20 flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-1 text-[11.5px] shadow-lg"
          style={{ left: Math.min(Math.max(4, valor.sx + 14), tam.w - 220), top: Math.min(Math.max(4, valor.sy - 40), tam.h - 36) }}
          onSubmit={(e) => { e.preventDefault(); void gravarValor(new FormData(e.currentTarget).get("valor") as string) }}
          data-testid="valor-da-carga">
          <span className="text-muted">{valor.rotulo}</span>
          <CampoDoValor inicial={valor.inicial} aoGravar={(t) => void gravarValor(t)} aoDesistir={() => definirValor(null)} />
          <span className="text-muted">{valor.unidade}</span>
          {(portico.apoios_distribuidos ?? []).some((x) => x.id === valor.id) && (
            // No pointerdown: o clique tiraria o foco do campo, que gravaria a rigidez e fecharia a caixa antes.
            <button type="button" className="rounded border border-line px-1.5 py-0.5 hover:bg-surface" title={traduzir("structure.base.rigidHint")}
              onPointerDown={(e) => {
                e.preventDefault()
                definirValor(null)
                aoMudar(trocar<ApoioDistribuido>(portico, "apoios_distribuidos", valor.id, { rigido: true }))
              }} data-testid="base-rigida">{traduzir("structure.base.rigid")}</button>
          )}
        </form>
      )}
      <button type="button" className="absolute right-2 bottom-1 rounded border border-line bg-panel px-2 text-[12px] hover:bg-surface"
        onClick={() => definirVista(enquadrar(rep?.portico ?? portico, tam, travado && (caso || envoltoria) ? FAIXA_DA_LEITURA : 0))} data-testid="enquadrar">Enquadrar</button>
      <div className="pointer-events-none absolute bottom-1 left-2 text-[12px] text-muted">
        {cursor ? `x ${Math.round(cursor.x)} · y ${Math.round(cursor.y)} mm` : ""} · {rotuloDeFundo}{pendente || inicio ? " · Esc desiste" : ""}
        {ferramenta === "peca" && !entrada ? " · digite números para medir" : ""}
        {ferramenta === "selecionar" && !travado && escolhidos.length > 0 && !repeticao ? " · digite 3x para repetir" : ""}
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
/** O que segura a peça fora do plano: um × em cada travamento; miúdos e seguidos quando é no comprimento todo. */
function Travamentos({ de, ate, comprimento: l, cada, cor, id }: {
  de: { x: number; y: number }; ate: { x: number; y: number }; comprimento: number; cada: number; cor: string; id: string
}) {
  const px = Math.hypot(ate.x - de.x, ate.y - de.y)
  if (l <= 0 || px < 12) return null
  // muito juntos para se ver um a um, eles saem como os do comprimento todo
  const continuo = cada <= 0 || (cada / l) * px < 9
  const passo = continuo ? Math.max(l * (14 / px), 1e-6) : cada
  const lugares: number[] = []
  for (let s = passo; s < l - 0.5 && lugares.length < 400; s += passo) lugares.push(s / l)
  const r = continuo ? 2.6 : 5
  const d = lugares.map((q) => {
    const x = de.x + (ate.x - de.x) * q, y = de.y + (ate.y - de.y) * q
    return `M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}`
  }).join("")
  return (
    <g data-testid={`travamentos-${id}`} data-quantos={continuo ? "todos" : lugares.length}>
      <path d={d} fill="none" stroke="var(--color-bg)" strokeWidth={4.5} strokeLinecap="round" pointerEvents="none" />
      <path d={d} fill="none" stroke={cor} strokeWidth={1.7} strokeLinecap="round" pointerEvents="none" />
      <title>{cada > 0 ? traduzir("structure.bracing.markEvery", { d: fmt(cada) }) : traduzir("structure.bracing.markFull")}</title>
    </g>
  )
}

function posicaoDoItem(p: Portico, id: string): { tipo: "peca"; a: { x: number; y: number }; b: { x: number; y: number } } | { tipo: "ponto"; x: number; y: number } | null {
  const peca = (p.pecas ?? []).find((x) => x.id === id)
  if (peca) {
    const a = noPorId(p, peca.no_i), b = noPorId(p, peca.no_j)
    return a && b ? { tipo: "peca", a, b } : null
  }
  const no = noPorId(p, id) ?? noPorId(p, (p.apoios ?? []).find((a) => a.id === id)?.no ?? "")
  if (no) return { tipo: "ponto", x: no.x, y: no.y }
  const base = (p.apoios_distribuidos ?? []).find((a) => a.id === id)
  const trecho = base && trechoDoApoio(p, base)
  if (trecho) {
    const pt = pontoNaPeca(p, trecho.peca, (trecho.a + trecho.b) / 2)
    return { tipo: "ponto", x: pt.x, y: pt.y }
  }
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

/** Da peça até o chão das molas do apoio distribuído (px). */
const ALTURA_DA_BASE = 18
/** A seta da maior reação por metro dos apoios distribuídos (px). */
const ALTURA_DA_REACAO = 34

/** As pontas do trecho na tela, a direção da peça e o lado em que a base é desenhada. */
function geometriaDaBase(p: Portico, ad: ApoioDistribuido, tela: (x: number, y: number) => { x: number; y: number }) {
  const t = trechoDoApoio(p, ad)
  if (!t) return null
  const wa = pontoNaPeca(p, t.peca, t.a), wb = pontoNaPeca(p, t.peca, t.b)
  const a = tela(wa.x, wa.y), b = tela(wb.x, wb.y)
  return { a, b, comp: Math.hypot(b.x - a.x, b.y - a.y), u: { x: wa.c, y: -wa.sn }, lado: ladoDaBase(wa.c, wa.sn) }
}

/** O apoio distribuído: molas lado a lado ao longo do trecho, sobre o chão hachurado; no rígido, o chão encosta na peça. */
function BaseDistribuida({ apoio, portico, tela, sel, aoPegar, aoPegarPonta }: {
  apoio: ApoioDistribuido; portico: Portico; tela: (x: number, y: number) => { x: number; y: number }; sel: boolean; aoPegar: (e: PE) => void
  /** Escolhido: as alças das duas pontas do trecho. */
  aoPegarPonta?: (e: PE, ponta: "a" | "b") => void
}) {
  const g = geometriaDaBase(portico, apoio, tela)
  if (!g) return null
  const { a, u, lado, comp } = g
  const em = (s: number, fundo: number) => `${a.x + u.x * s + lado.x * fundo},${a.y + u.y * s + lado.y * fundo}`
  const linha = (s0: number, f0: number, s1: number, f1: number) => `M${em(s0, f0)} L${em(s1, f1)}`
  const molas = Math.max(1, Math.min(60, Math.round(comp / 22)))
  const riscos = Math.max(1, Math.min(160, Math.round(comp / 8)))
  const H = apoio.rigido ? 4 : ALTURA_DA_BASE
  return (<>
    <g onPointerDown={aoPegar} className={aoPegarPonta ? "cursor-move" : "cursor-pointer"} data-testid={`apoio-distribuido-${apoio.id}`}
      stroke={sel ? COR.sel : "var(--color-muted)"} fill="none" strokeLinejoin="round">
      {!apoio.rigido && Array.from({ length: molas + 1 }, (_, i) => (comp * i) / molas).map((s, i) => (
        <path key={`m${i}`} strokeWidth={1.2} d={`M${em(s, 3)} L${em(s - 3.5, 6)} L${em(s + 3.5, 9)} L${em(s - 3.5, 12)} L${em(s + 3.5, 15)} L${em(s, H)}`} />
      ))}
      <path strokeWidth={2} d={linha(-5, H, comp + 5, H)} />
      <path strokeWidth={1} d={Array.from({ length: riscos + 1 }, (_, i) => (comp * i) / riscos).map((s) => linha(s + 3, H, s - 3, H + 6)).join(" ")} />
      <path d={`${linha(-4, 4, comp + 4, 4)} L${em(comp + 4, H + 7)} L${em(-4, H + 7)} Z`} fill="transparent" stroke="none" />
      <title>{`Apoio distribuído ${apoio.id}`}</title>
    </g>
    {aoPegarPonta && (["a", "b"] as const).map((ponta) => {
      // Do outro lado da peça: fora das setas da reação e do nó da ponta.
      const s = ponta === "a" ? 0 : comp, x = a.x + u.x * s - lado.x * 16, y = a.y + u.y * s - lado.y * 16
      return (
        <g key={ponta} className="cursor-grab" onPointerDown={(e) => aoPegarPonta(e, ponta)} data-testid={`alca-${apoio.id}-${ponta}`}>
          <line x1={a.x + u.x * s} y1={a.y + u.y * s} x2={x} y2={y} stroke={COR.sel} strokeWidth={1} />
          <circle cx={x} cy={y} r={11} fill="transparent" />
          <circle cx={x} cy={y} r={5} fill="var(--color-bg)" stroke={COR.sel} strokeWidth={2} />
          <title>{traduzir("structure.base.handle")}</title>
        </g>
      )
    })}
  </>)
}

/** A reação do apoio distribuído: setas na proporção da força por metro e a resultante escrita. */
function ReacaoDaBase({ reacao, portico, tela, maior }: {
  reacao: ReacaoDistribuida; portico: Portico; tela: (x: number, y: number) => { x: number; y: number }; maior: number
}) {
  const tx = useEscalaDoTexto()
  const peca = (portico.pecas ?? []).find((x) => x.id === reacao.peca)
  const pontos = reacao.pontos
  if (!peca || pontos.length < 2) return null
  const pico = Math.max(Math.abs(reacao.q_max), Math.abs(reacao.q_min))
  const rigido = (portico.apoios_distribuidos ?? []).find((x) => x.id === reacao.apoio)?.rigido
  const fundo = (rigido ? 4 : ALTURA_DA_BASE) + 9
  const { c, sn } = pontoNaPeca(portico, peca, 0)
  const lado = ladoDaBase(c, sn)
  // q positivo empurra para a esquerda da peça: na tela, (−sen, −cos).
  const contra = lado.x * sn + lado.y * c  // +1 quando a base está desenhada do lado de onde o q positivo empurra
  const lugar = (s: number, longe: number) => {
    const w = pontoNaPeca(portico, peca, s), t = tela(w.x, w.y)
    return { x: t.x + lado.x * longe, y: t.y + lado.y * longe }
  }
  const altura = (q: number) => ALTURA_DA_REACAO * (Math.abs(q) / maior)
  const de = lugar(reacao.a, 0), ate = lugar(reacao.b, 0)
  const setas = Math.max(2, Math.min(24, Math.round(Math.hypot(ate.x - de.x, ate.y - de.y) / 28)))
  // Setas a passos iguais no trecho: os pontos da curva se juntam onde há nó ou carga.
  const escolhidos = Array.from({ length: setas + 1 }, (_, i) => {
    const s = reacao.a + ((reacao.b - reacao.a) * i) / setas
    const k = Math.max(1, pontos.findIndex((p) => p.s >= s))
    const p0 = pontos[k - 1]!, p1 = pontos[k]!
    return { s, q: p0.q + ((p1.q - p0.q) * (s - p0.s)) / (p1.s - p0.s || 1) }
  })
  const contorno = pontos.map((q) => { const t = lugar(q.s, fundo + altura(q.q)); return `${t.x},${t.y}` })
  const texto = lugar((reacao.a + reacao.b) / 2, fundo + altura(pico) + 6)
  const deLado = Math.abs(lado.x) > 0.7
  return (
    <g pointerEvents="none" data-testid={`reacao-distribuida-${reacao.apoio}`}>
      <polyline points={contorno.join(" ")} fill="none" stroke={COR.reacao} strokeWidth={1.4} />
      {escolhidos.map((q) => {
        const h = altura(q.q)
        if (h < 9) return null  // pequena para uma seta: fica só a linha
        const empurra = q.q * contra > 0  // a base empurra a peça; negativo, ela puxa
        const ponta = lugar(q.s, empurra ? fundo : fundo + h)
        const sinal = empurra ? -1 : 1
        return <Seta key={q.s} x={ponta.x} y={ponta.y} dx={lado.x * sinal} dy={lado.y * sinal} comp={h} cor={COR.reacao} chegando />
      })}
      <text x={texto.x} y={texto.y + (deLado ? 4 : 9)} fontSize={12 * tx} fontWeight={600} textAnchor={deLado ? (lado.x > 0 ? "start" : "end") : "middle"}
        fill={COR.reacao} {...HALO}>
        {kN(Math.hypot(reacao.rx, reacao.ry))} kN · até {fmt(pico)} kN/m
      </text>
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
function dicaDoCursor(ferramenta: Ferramenta, pendente: Pendente | null, c: Encaixe, desenhando: boolean): string | null {
  const alvo = c.no ? `nó ${c.no}` : c.peca ? `${c.peca.nome || c.peca.id} · ${Math.round(c.s ?? 0)} mm` : null
  if (pendente?.tipo === "forca") return "2º clique: para onde a força aponta (Shift: ângulo livre)"
  if (pendente?.tipo === "momento") return `2º clique: gire o mouse em volta para o sentido (${pendente.giro < 0 ? "horário" : "anti-horário"})`
  if (pendente?.tipo === "apoio-distribuido") return c.peca || c.no ? `fim do apoio: ${alvo ?? ""}` : "fim do apoio: na mesma peça"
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
  if (ferramenta === "apoio-distribuido") return alvo ? `início do apoio: ${alvo}` : "clique no início, sobre uma peça"
  if (ferramenta === "torque") return alvo ? `torque em ${alvo}` : "clique sobre a peça (eixo)"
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
  if (pendente.tipo === "distribuida" || pendente.tipo === "apoio-distribuido") {
    if (trecho && pendente.tipo === "apoio-distribuido") {
      const apoio: ApoioDistribuido = { id: "previa", peca: trecho.peca.id, a: trecho.a, b: trecho.b, rigido: false, desliza: false, k_N_mm2: K_DA_BASE, kt_N_mm2: K_DA_BASE }
      return <g pointerEvents="none" opacity={0.6}><BaseDistribuida apoio={apoio} portico={portico} tela={tela} sel aoPegar={() => {}} /></g>
    }
    if (trecho) {
      const carga: Distribuida = { id: "previa", tipo: "distribuida", peca: trecho.peca.id, a: trecho.a, b: trecho.b, wi: -5, wf: null, direcao: "global", caso: "" }
      return <g pointerEvents="none" opacity={0.6}><Distribuida carga={carga} portico={portico} peca={trecho.peca} tela={tela} sel aoPegar={() => {}} /></g>
    }
    const c = cursor ? tela(cursor.x, cursor.y) : t
    return <g pointerEvents="none"><circle cx={t.x} cy={t.y} r={4} fill={COR.sel} /><line x1={t.x} y1={t.y} x2={c.x} y2={c.y} stroke={COR.sel} strokeDasharray="4 3" /></g>
  }
  return null
}
