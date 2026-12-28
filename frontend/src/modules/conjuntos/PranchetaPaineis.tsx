/**
 * Os painéis HTML por cima da prancheta: a barra de exibição (cotas, ortogonal, grade, tamanho do
 * texto), o painel da seleção (editar vários itens), a entrada numérica ao desenhar e o cartão de
 * leitura dos resultados no modo Forças.
 */
import { ChevronDown, ChevronRight, FlipHorizontal2, FlipVertical2, Copy, Repeat2, Trash2, X } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"

import { NOME } from "./lib/diagramas"
import type { Grandeza } from "./lib/diagramas"
import { lerDefinicao } from "@/lib/variaveis"

import { contaComVariavel, lerPadrao, NOME_DA_DIRECAO, SETA_DA_DIRECAO, type Direcao } from "./lib/parametrico"
import { NOME_DO_APOIO, type Apoio } from "./lib/portico"
import { COR_DA_FAIXA, faixaDaUtilizacao, nomeDaFaixa, textoDoUso, type Faixa } from "./lib/utilizacao"

const BOTAO = "h-6 rounded border px-2 text-[12px] whitespace-nowrap"

function Alternar({ ligado, aoAlternar, children, titulo, testId }: { ligado: boolean; aoAlternar: () => void; children: ReactNode; titulo: string; testId: string }) {
  return (
    <button type="button" aria-pressed={ligado} title={titulo} onClick={aoAlternar} data-testid={testId}
      className={cx(BOTAO, ligado ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface hover:bg-surface-2")}>
      {children}
    </button>
  )
}

export interface Exibicao {
  cotasPecas: boolean; cotasEixos: boolean; ortogonal: boolean; grade: boolean; texto: number; utilizacao: boolean
  /** A peça sai de 15 em 15° a partir do início. */
  polar: boolean
  /** Passo da grade de encaixe, mm. */
  passoDaGrade: number
  /** Mostra no desenho onde as variáveis do projeto são usadas ("L = vao"). */
  variaveis: boolean
}
export const EXIBICAO_PADRAO: Exibicao = {
  cotasPecas: false, cotasEixos: false, ortogonal: false, grade: true, texto: 1, utilizacao: true, polar: false, passoDaGrade: 50, variaveis: false,
}
export const PASSOS_DA_GRADE = [10, 25, 50, 100, 250, 500, 1000] as const
export const TAMANHOS_DO_TEXTO = [1, 1.25, 1.5, 1.75] as const

export function BarraDaPrancheta({ exibicao, mudar, travado }: {
  exibicao: Exibicao; mudar: (parcial: Partial<Exibicao>) => void; travado: boolean
}) {
  const i = TAMANHOS_DO_TEXTO.findIndex((t) => t >= exibicao.texto - 1e-9)
  const passo = (d: 1 | -1) => TAMANHOS_DO_TEXTO[Math.min(TAMANHOS_DO_TEXTO.length - 1, Math.max(0, (i < 0 ? 0 : i) + d))]!
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded border border-line bg-panel/95 p-1 shadow" data-testid="barra-da-prancheta" role="toolbar" aria-label="Exibição da prancheta">
      <Alternar ligado={exibicao.cotasPecas} aoAlternar={() => mudar({ cotasPecas: !exibicao.cotasPecas })} testId="cotas-das-pecas"
        titulo="Comprimento de cada peça (e o ângulo das inclinadas), partido onde há carga. Clique numa cota para mudar a medida: o resto do desenho anda junto">Cotas das peças</Alternar>
      <Alternar ligado={exibicao.cotasEixos} aoAlternar={() => mudar({ cotasEixos: !exibicao.cotasEixos })} testId="cotas-dos-eixos"
        titulo="Distâncias entre os nós em x (embaixo) e em y (à esquerda), com o total. Clique numa cota para mudar a distância: o que está além anda junto">Cotas dos eixos</Alternar>
      <Alternar ligado={exibicao.variaveis} aoAlternar={() => mudar({ variaveis: !exibicao.variaveis })} testId="ver-variaveis"
        titulo="Mostra no desenho onde cada variável do projeto é usada; passe o mouse numa variável para destacar o que ela move">Variáveis</Alternar>
      {travado && (
        <>
          <span className="mx-0.5 h-4 w-px bg-line" />
          <Alternar ligado={exibicao.utilizacao} aoAlternar={() => mudar({ utilizacao: !exibicao.utilizacao })} testId="mostrar-utilizacao"
            titulo="Pinta as peças por U = S/R (tensão contra Sy e flecha contra L/limite) e as ligações e apoios pela capacidade">Utilização</Alternar>
        </>
      )}
      {!travado && (
        <>
          <span className="mx-0.5 h-4 w-px bg-line" />
          <Alternar ligado={exibicao.ortogonal} aoAlternar={() => mudar({ ortogonal: !exibicao.ortogonal })} testId="ortogonal"
            titulo="Ortogonal (O): a peça sai só na horizontal ou na vertical, também ao arrastar um nó, e encaixa onde cruza outra peça">Ortogonal</Alternar>
          <Alternar ligado={exibicao.polar} aoAlternar={() => mudar({ polar: !exibicao.polar })} testId="polar"
            titulo="Ângulo polar (L): a peça sai de 15 em 15° (0, 15, 30, 45…) e o comprimento anda na grade">Polar 15°</Alternar>
          <Alternar ligado={exibicao.grade} aoAlternar={() => mudar({ grade: !exibicao.grade })} testId="encaixe-na-grade"
            titulo="Encaixe na grade (G): os pontos livres arredondam para a grade">Grade</Alternar>
          <select className="h-6 rounded border border-line bg-surface px-0.5 text-[12px]" value={exibicao.passoDaGrade}
            disabled={!exibicao.grade} aria-label="Passo da grade" title="Passo da grade de encaixe" data-testid="passo-da-grade"
            onChange={(e) => mudar({ passoDaGrade: Number(e.target.value) })}>
            {PASSOS_DA_GRADE.map((p) => <option key={p} value={p}>{p.toLocaleString("pt-BR")} mm</option>)}
          </select>
        </>
      )}
      <span className="mx-0.5 h-4 w-px bg-line" />
      <span className="flex items-center gap-0.5" title="Tamanho dos textos do desenho">
        <button type="button" className={cx(BOTAO, "border-line bg-surface px-1.5 hover:bg-surface-2")} aria-label="Texto menor" data-testid="texto-menor"
          disabled={i <= 0} onClick={() => mudar({ texto: passo(-1) })}>A−</button>
        <span className="w-9 text-center font-mono text-[11px] text-muted" data-testid="tamanho-do-texto">{Math.round(exibicao.texto * 100)}%</span>
        <button type="button" className={cx(BOTAO, "border-line bg-surface px-1.5 hover:bg-surface-2")} aria-label="Texto maior" data-testid="texto-maior"
          disabled={i >= TAMANHOS_DO_TEXTO.length - 1} onClick={() => mudar({ texto: passo(1) })}>A+</button>
      </span>
    </div>
  )
}

// ------------------------------------------------------------------ seleção múltipla

export interface AcoesDaSelecao {
  mover: (dx: number, dy: number) => void
  duplicar: () => void
  repetir: () => void
  espelhar: (eixo: "vertical" | "horizontal") => void
  excluir: () => void
  limpar: () => void
  apoio: (tipo: Apoio["tipo"]) => void
  caso: (caso: string) => void
  ligacao: (l: "rigida" | "pino") => void
  pontas: (articulada: boolean) => void
  modulo: (mpa: number) => void
}

const numero = (t: string) => Number(t.trim().replace(",", "."))

function Plural({ n, um, varios }: { n: number; um: string; varios: string }) {
  return n ? <span>{n} {n === 1 ? um : varios}</span> : null
}

export function PainelDaSelecao({ contagem, casos, acoes }: {
  contagem: { nos: number; pecas: number; apoios: number; bases: number; cargas: number }; casos: string[]; acoes: AcoesDaSelecao
}) {
  const [dx, definirDx] = useState("0"), [dy, definirDy] = useState("0"), [modulo, definirModulo] = useState("")
  const aplicarMover = () => {
    const x = numero(dx), y = numero(dy)
    if (Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0)) { acoes.mover(x, y); definirDx("0"); definirDy("0") }
  }
  const campo = "h-6 w-[72px] rounded border border-line bg-surface px-1 text-right font-mono text-[12px]"
  const lista = "h-6 rounded border border-line bg-surface px-1 text-[12px]"
  return (
    <div className="pointer-events-auto flex max-w-[94%] flex-wrap items-center gap-x-3 gap-y-1.5 rounded border border-accent/60 bg-panel/97 px-2.5 py-1.5 text-[12px] shadow-lg"
      role="group" aria-label="Edição da seleção" data-testid="painel-da-selecao">
      <strong className="flex items-center gap-1.5 text-accent" data-testid="resumo-da-selecao">
        <Plural n={contagem.pecas} um="peça" varios="peças" />
        <Plural n={contagem.nos} um="nó" varios="nós" />
        <Plural n={contagem.apoios} um="apoio" varios="apoios" />
        <Plural n={contagem.bases} um="apoio distribuído" varios="apoios distribuídos" />
        <Plural n={contagem.cargas} um="carga" varios="cargas" />
      </strong>
      <span className="flex items-center gap-1">
        <span className="text-muted">Mover</span>
        Δx <input className={campo} value={dx} onChange={(e) => definirDx(e.target.value)} aria-label="Deslocamento em x, mm"
          onKeyDown={(e) => { if (e.key === "Enter") aplicarMover() }} data-testid="mover-dx" />
        Δy <input className={campo} value={dy} onChange={(e) => definirDy(e.target.value)} aria-label="Deslocamento em y, mm"
          onKeyDown={(e) => { if (e.key === "Enter") aplicarMover() }} data-testid="mover-dy" />
        <span className="text-muted">mm</span>
        <button type="button" className={cx(BOTAO, "border-line bg-surface hover:bg-surface-2")} onClick={aplicarMover} data-testid="aplicar-mover">Mover</button>
      </span>
      <span className="flex items-center gap-1">
        <button type="button" className={cx(BOTAO, "flex items-center gap-1 border-line bg-surface hover:bg-surface-2")} onClick={acoes.duplicar} data-testid="duplicar-selecao"
          title="Copia com um deslocamento (Ctrl+D). Ctrl+C e Ctrl+V também copiam e colam.">
          <Copy size={13} /> Duplicar
        </button>
        <button type="button" className={cx(BOTAO, "flex items-center gap-1 border-line bg-surface hover:bg-surface-2")} onClick={acoes.repetir} data-testid="repetir-selecao"
          title="Repete N vezes com um passo: digite 3x, 3 vezes a cada 2000 ou 4x =vao →. Mostra a prévia antes de confirmar. (Com a seleção, digite o número direto.)">
          <Repeat2 size={13} /> Repetir…
        </button>
        <button type="button" className={cx(BOTAO, "flex items-center gap-1 border-line bg-surface hover:bg-surface-2")} onClick={() => acoes.espelhar("vertical")} data-testid="espelhar-vertical"
          title="Espelha em volta de uma linha vertical pelo centro da seleção (esquerda ↔ direita), com as cargas">
          <FlipHorizontal2 size={13} /> Espelhar ↔
        </button>
        <button type="button" className={cx(BOTAO, "flex items-center gap-1 border-line bg-surface hover:bg-surface-2")} onClick={() => acoes.espelhar("horizontal")} data-testid="espelhar-horizontal"
          title="Espelha em volta de uma linha horizontal pelo centro da seleção (em cima ↕ embaixo), com as cargas">
          <FlipVertical2 size={13} /> Espelhar ↕
        </button>
      </span>
      {contagem.apoios > 0 && (
        <label className="flex items-center gap-1"><span className="text-muted">Apoios</span>
          <select className={lista} value="" onChange={(e) => e.target.value && acoes.apoio(e.target.value as Apoio["tipo"])} data-testid="lote-apoio">
            <option value="">trocar tipo…</option>
            {(Object.keys(NOME_DO_APOIO) as Apoio["tipo"][]).map((t) => <option key={t} value={t}>{NOME_DO_APOIO[t]}</option>)}
          </select>
        </label>
      )}
      {contagem.cargas > 0 && casos.length > 1 && (
        <label className="flex items-center gap-1"><span className="text-muted">Cargas</span>
          <select className={lista} value="" onChange={(e) => e.target.value && acoes.caso(e.target.value)} data-testid="lote-caso">
            <option value="">mudar de caso…</option>
            {casos.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      )}
      {(contagem.nos > 0 || contagem.pecas > 0) && (
        <label className="flex items-center gap-1"><span className="text-muted">Nós</span>
          <select className={lista} value="" onChange={(e) => e.target.value && acoes.ligacao(e.target.value as "rigida" | "pino")} data-testid="lote-ligacao">
            <option value="">ligação…</option>
            <option value="rigida">Rígida</option>
            <option value="pino">Pino</option>
          </select>
        </label>
      )}
      {contagem.pecas > 0 && (
        <>
          <label className="flex items-center gap-1"><span className="text-muted">Pontas</span>
            <select className={lista} value="" onChange={(e) => e.target.value && acoes.pontas(e.target.value === "soltas")} data-testid="lote-pontas">
              <option value="">das peças…</option>
              <option value="soltas">Articular as duas</option>
              <option value="presas">Prender as duas</option>
            </select>
          </label>
          <span className="flex items-center gap-1"><span className="text-muted">E</span>
            <input className={campo} value={modulo} placeholder="200000" onChange={(e) => definirModulo(e.target.value)} aria-label="Módulo de elasticidade, MPa"
              onKeyDown={(e) => { const v = numero(modulo); if (e.key === "Enter" && v > 0) { acoes.modulo(v); definirModulo("") } }} data-testid="lote-modulo" />
            <span className="text-muted">MPa</span>
          </span>
        </>
      )}
      <span className="ml-auto flex items-center gap-1">
        <button type="button" className={cx(BOTAO, "flex items-center gap-1 border-err/50 bg-surface text-err hover:bg-err/10")} onClick={acoes.excluir} data-testid="excluir-selecao"
          title="Apaga tudo o que está escolhido (Delete)"><Trash2 size={13} /> Excluir</button>
        <button type="button" className={cx(BOTAO, "border-line bg-surface px-1.5 hover:bg-surface-2")} onClick={acoes.limpar} aria-label="Limpar a seleção" title="Limpar a seleção (Esc)"><X size={13} /></button>
      </span>
    </div>
  )
}

// ------------------------------------------------------------------ entrada numérica ao desenhar

export interface ValoresDigitados { comprimento: number | null; angulo: number | null; x: number | null; y: number | null }

/**
 * Digitar em vez de arrastar. Peça: comprimento (mm) e ângulo (° a partir do eixo x, anti-horário; vazio =
 * a direção do cursor). Ponto: x e y em mm. Tab troca de campo, Enter confirma, Esc desiste.
 */
export function EntradaNumerica({ modo, inicial, anguloDoCursor, esquerda, topo, aoMudar, aoConfirmar, aoDesistir, lerTexto }: {
  modo: "peca" | "ponto"; inicial: string; anguloDoCursor: number; esquerda: number; topo: number
  aoMudar: (v: ValoresDigitados) => void; aoConfirmar: (v: ValoresDigitados, textos: { a: string; b: string }) => void; aoDesistir: () => void
  /** Número, conta com unidade, "=vao" ou "vao = 3 m" (a conta de agora; null = ainda não fecha). */
  lerTexto?: (texto: string, unidade: string) => number | null
}) {
  const [a, definirA] = useState(inicial), [b, definirB] = useState("")
  const primeiro = useRef<HTMLInputElement>(null)
  useEffect(() => { primeiro.current?.focus(); primeiro.current?.setSelectionRange(inicial.length, inicial.length) }, [inicial])
  const ler = (t: string, unidade: string): number | null => {
    if (t.trim() === "") return null
    if (lerTexto) return lerTexto(t, unidade)
    const v = Number(t.trim().replace(",", "."))
    return Number.isFinite(v) ? v : null
  }
  const valores = (ta: string, tb: string): ValoresDigitados => modo === "peca"
    ? { comprimento: ler(ta, "mm"), angulo: ler(tb, "°"), x: null, y: null } : { comprimento: null, angulo: null, x: ler(ta, "mm"), y: ler(tb, "mm") }
  const atual = valores(a, b)
  const pronto = modo === "peca" ? atual.comprimento !== null && atual.comprimento > 0 : atual.x !== null && atual.y !== null
  const campo = "h-7 w-24 rounded border border-line bg-surface px-1.5 text-right font-mono text-[13px] outline-none focus:border-accent"
  const tecla = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === "Escape") { e.preventDefault(); aoDesistir() }
    if (e.key === "Enter") { e.preventDefault(); if (pronto) aoConfirmar(atual, { a, b }) }
  }
  return (
    <form className="absolute z-30 w-[250px] rounded border border-accent bg-panel/97 px-2.5 py-2 text-[12.5px] shadow-xl" style={{ left: esquerda, top: topo }}
      onSubmit={(e) => e.preventDefault()} data-testid="entrada-numerica" aria-label={modo === "peca" ? "Medidas da peça" : "Coordenadas do ponto"}>
      <div className="mb-1 font-semibold text-accent">{modo === "peca" ? "Medidas da peça" : "Ponto por coordenadas"}</div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-1.5 gap-y-1">
        <span className="text-muted">{modo === "peca" ? "Comprimento" : "x"}</span>
        <input ref={primeiro} className={campo} value={a} onKeyDown={tecla} data-testid="entrada-a"
          onChange={(e) => { definirA(e.target.value); aoMudar(valores(e.target.value, b)) }} aria-label={modo === "peca" ? "Comprimento, mm" : "x, mm"} />
        <span className="text-muted">mm</span>
        <span className="text-muted">{modo === "peca" ? "Ângulo" : "y"}</span>
        <input className={campo} value={b} onKeyDown={tecla} data-testid="entrada-b"
          placeholder={modo === "peca" ? String(Math.round(anguloDoCursor * 10) / 10).replace(".", ",") : ""}
          onChange={(e) => { definirB(e.target.value); aoMudar(valores(a, e.target.value)) }} aria-label={modo === "peca" ? "Ângulo, graus" : "y, mm"} />
        <span className="text-muted">{modo === "peca" ? "°" : "mm"}</span>
      </div>
      <div className="mt-1 text-[11.5px] text-muted">
        {modo === "peca" ? "Ângulo vazio = direção do cursor. 0° → direita, 90° ↑. =vao liga a peça à variável; vao = 3 m cria. " : ""}Tab troca de campo · Enter {pronto ? "confirma" : "(falta um número)"} · Esc desiste
      </div>
    </form>
  )
}

// ------------------------------------------------------------------ cota paramétrica

/**
 * O campo que abre ao clicar numa cota: digita-se a medida nova (conta e unidade valem: 6 m, 5000+250)
 * e o desenho estica (o resto anda junto). Na cota de uma peça inteira, "=vao" liga o comprimento à
 * variável do projeto e "vao = 6 m" cria. Enter (ou sair do campo) muda; Esc desiste.
 */
export function EditorDaCota({ rotulo, inicial, explicacao, comVariavel, esquerda, topo, lerTexto, aoConfirmar, aoDesistir }: {
  rotulo: string; inicial: string; explicacao: string; comVariavel: boolean; esquerda: number; topo: number
  /** A medida de agora do que se digitou (mm), para a prévia; null = ainda não fecha. */
  lerTexto: (texto: string) => number | null
  aoConfirmar: (texto: string) => void; aoDesistir: () => void
}) {
  const [texto, definirTexto] = useState(inicial)
  const campo = useRef<HTMLInputElement>(null)
  const pronto = useRef(false)
  const feito = useRef(false)
  useEffect(() => {
    // O foco vem no tique seguinte: o clique que abriu ainda está terminando.
    const id = window.setTimeout(() => { campo.current?.focus(); campo.current?.select(); pronto.current = true }, 0)
    return () => window.clearTimeout(id)
  }, [])
  const valor = texto.trim() === "" ? null : lerTexto(texto)
  const fechar = (confirmar: boolean) => {
    if (feito.current) return
    feito.current = true
    if (confirmar && texto.trim() !== inicial.trim()) aoConfirmar(texto)
    else aoDesistir()
  }
  return (
    <form className="absolute z-30 w-[240px] rounded border border-accent bg-panel/97 px-2.5 py-2 text-[12.5px] shadow-xl" style={{ left: esquerda, top: topo }}
      onSubmit={(e) => { e.preventDefault(); fechar(true) }} data-testid="editor-da-cota" aria-label="Mudar a medida">
      <div className="mb-1 truncate font-semibold text-accent" title={rotulo}>{rotulo}</div>
      <div className="flex items-center gap-1.5">
        <input ref={campo} className="h-7 w-32 rounded border border-line bg-surface px-1.5 text-right font-mono text-[13px] outline-none focus:border-accent"
          value={texto} onChange={(e) => definirTexto(e.target.value)} data-testid="editor-da-cota-campo" aria-label={`${rotulo}, mm`}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); fechar(false) } }}
          onBlur={() => { if (pronto.current) fechar(true) }} />
        <span className="text-muted">mm</span>
        {valor !== null && texto.trim() !== inicial.trim() && (
          <span className="truncate font-mono text-[11.5px] text-muted" data-testid="editor-da-cota-previa">= {Number(valor.toFixed(3)).toLocaleString("pt-BR")}</span>
        )}
      </div>
      <p className="mt-1 text-[11.5px] text-muted">{explicacao}</p>
      <p className="mt-0.5 text-[11.5px] text-muted">
        Enter muda · Esc desiste{comVariavel ? " · =vao liga à variável; vao = 6 m cria" : ""}
      </p>
    </form>
  )
}

// ------------------------------------------------------------------ repetir

/** O que a repetição vai fazer, para a prévia: quantas vezes, o passo (mm), o texto do passo e a direção. */
export interface PreviaDaRepeticao { vezes: number; passo: number; passoTexto: string | null; direcao: Direcao }

/**
 * Repetir a seleção: digita-se o padrão ("3x", "3 vezes a cada 2000", "4x =vao ↑"), a prévia aparece
 * tracejada no desenho e só vale ao confirmar (Enter). Sem passo, as cópias ficam lado a lado (a
 * largura da seleção). Só cargas sobre peças: a repetição anda ao longo da peça.
 */
export function PainelDeRepeticao({ inicial, contagem, soCargas, passoNatural, lerPasso, aoMudar, aoConfirmar, aoDesistir }: {
  inicial: string; contagem: string; soCargas: boolean
  passoNatural: (d: Direcao) => number | null
  lerPasso: (texto: string) => number | null
  aoMudar: (p: PreviaDaRepeticao | null) => void
  aoConfirmar: (p: PreviaDaRepeticao) => void
  aoDesistir: () => void
}) {
  const [texto, definirTexto] = useState(inicial)
  const [direcaoEscolhida, definirDirecao] = useState<Direcao>(soCargas ? "fim" : "direita")
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => { campo.current?.focus(); campo.current?.setSelectionRange(inicial.length, inicial.length) }, [inicial])
  const lido = lerPadrao(texto)
  let previa: PreviaDaRepeticao | null = null
  let problema: string | null = null
  if ("erro" in lido) problema = lido.erro
  else {
    const direcao = lido.direcao && (soCargas ? lido.direcao === "fim" || lido.direcao === "inicio" || lido.direcao === "direita" || lido.direcao === "esquerda" : lido.direcao !== "fim" && lido.direcao !== "inicio")
      ? lido.direcao : direcaoEscolhida
    const passo = lido.passo ? lerPasso(lido.passo) : passoNatural(direcao)
    if (passo === null) problema = lido.passo ? `Não entendi o passo "${lido.passo}".` : "Diga o passo: 3x a cada 2000."
    else if (!(passo > 0)) problema = "O passo tem de ser maior que zero."
    else previa = { vezes: lido.vezes, passo, passoTexto: lido.passo, direcao }
  }
  const chave = previa ? `${previa.vezes}|${previa.passo}|${previa.direcao}|${previa.passoTexto}` : ""
  useEffect(() => { aoMudar(previa) }, [chave])  // eslint-disable-line react-hooks/exhaustive-deps
  const direcoes: Direcao[] = soCargas ? ["fim", "inicio"] : ["direita", "esquerda", "cima", "baixo"]
  const tecla = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === "Escape") { e.preventDefault(); aoDesistir() }
    if (e.key === "Enter") { e.preventDefault(); if (previa) aoConfirmar(previa) }
  }
  const variavel = !!previa?.passoTexto && (!!lerDefinicao(previa.passoTexto) || !!contaComVariavel(previa.passoTexto))
  return (
    <form className="pointer-events-auto w-[330px] rounded border border-accent bg-panel/97 px-2.5 py-2 text-[12.5px] shadow-xl"
      onSubmit={(e) => e.preventDefault()} data-testid="painel-de-repeticao" aria-label="Repetir a seleção">
      <div className="mb-1 flex items-center gap-1.5 font-semibold text-accent"><Repeat2 size={14} /> Repetir {contagem}</div>
      <input ref={campo} value={texto} onChange={(e) => definirTexto(e.target.value)} onKeyDown={tecla} data-testid="padrao-de-repeticao"
        placeholder={soCargas ? "3x a cada 500 → fim" : "3x a cada 2000 →"} aria-label="Padrão de repetição"
        className={cx("h-7 w-full rounded border bg-surface px-1.5 font-mono text-[13px] outline-none focus:border-accent", problema ? "border-err" : "border-line")} />
      <div className="mt-1 flex items-center gap-1">
        {direcoes.map((d) => (
          <button key={d} type="button" aria-pressed={previa?.direcao === d} title={NOME_DA_DIRECAO[d]} data-testid={`direcao-${d}`}
            onClick={() => { definirDirecao(d); campo.current?.focus() }}
            className={cx("h-6 rounded border px-1.5 text-[12px]", previa?.direcao === d ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface hover:bg-surface-2")}>
            {SETA_DA_DIRECAO[d]}
          </button>
        ))}
      </div>
      <p className={cx("mt-1 text-[12px]", problema ? "text-err" : "text-text")} data-testid="resumo-da-repeticao" role="status">
        {problema ?? (previa && `${previa.vezes} ${previa.vezes === 1 ? "cópia" : "cópias"} a cada ${previa.passo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} mm ${NOME_DA_DIRECAO[previa.direcao]}`
          + (lido && !("erro" in lido) && !lido.passo ? " (lado a lado)" : "") + (variavel ? " · ligadas à variável" : ""))}
      </p>
      <p className="mt-0.5 text-[11.5px] text-muted">
        3x · 3 vezes a cada 2000 · 4x =vao ↑ · 2x 1,5 m ←. A prévia tracejada mostra o resultado; nada muda até confirmar.
      </p>
      <div className="mt-1.5 flex justify-end gap-1">
        <button type="button" className={cx(BOTAO, "border-line bg-surface hover:bg-surface-2")} onClick={aoDesistir} data-testid="cancelar-repeticao">Cancelar (Esc)</button>
        <button type="button" disabled={!previa} className={cx(BOTAO, "border-accent bg-accent text-white disabled:opacity-50")}
          onClick={() => previa && aoConfirmar(previa)} data-testid="confirmar-repeticao">Confirmar (Enter)</button>
      </div>
    </form>
  )
}

// ------------------------------------------------------------------ variáveis no desenho

export interface UsoDaVariavel { nome: string; itens: number; valor: string }

/** As variáveis usadas no desenho; passar o mouse destaca o que cada uma move. */
export function ListaDeVariaveis({ usos, realce, realcar }: { usos: UsoDaVariavel[]; realce: string | null; realcar: (nome: string | null) => void }) {
  return (
    <div className="pointer-events-auto max-w-[260px] rounded border border-line bg-panel/95 px-2 py-1.5 text-[12px] shadow" data-testid="lista-de-variaveis"
      onPointerLeave={() => realcar(null)}>
      <div className="mb-0.5 font-semibold">Variáveis no desenho</div>
      {usos.length === 0 && <p className="text-muted">Nenhum campo do desenho usa variável. Digite =nome ou nome = valor num campo.</p>}
      <ul>
        {usos.map((u) => (
          <li key={u.nome}>
            <button type="button" className={cx("flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left", realce === u.nome ? "bg-accent-soft text-accent" : "hover:bg-surface")}
              onPointerEnter={() => realcar(u.nome)} onFocus={() => realcar(u.nome)} onBlur={() => realcar(null)} data-testid={`variavel-no-desenho-${u.nome}`}>
              <b className="font-mono">{u.nome}</b>
              <span className="text-muted">{u.valor}</span>
              <span className="ml-auto text-[11px] text-muted">{u.itens} {u.itens === 1 ? "campo" : "campos"}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ------------------------------------------------------------------ leitura dos resultados

export interface PontoExtremo { valor: number; peca: string; s: number }

export interface DadosDaLeitura {
  diagrama: Grandeza | null
  /** "Caso C1", "Combinação ELU" ou "Envoltória". */
  origem: string
  envoltoria: boolean
  maior: PontoExtremo | null
  menor: PontoExtremo | null
  textoDoValor: (v: number) => string
  fatorDaDeformada: number | null
  escalaDoDesenho: number
  cursor: { peca: string; s: number; linhas: [string, string][] } | null
  /** Resumo da utilização pintada no desenho (null quando desligada). */
  utilizacao?: {
    /** `incompleta`: a peça ainda tem verificação faltando, e o U dela é só um piso. */
    pior: { nome: string; u: number; governa: string; caso: string; incompleta: boolean } | null
    piorLigacao: { nome: string; u: number; tipo: string; caso: string } | null
    semVerificacao: number
    falham: number
    incompletas: number
  } | null
}

const NOME_COMPLETO: Record<Grandeza, string> = { M: "Momento fletor", V: "Esforço cortante", N: "Esforço normal", flecha: "Deslocamento (flecha)" }

/** A faixa de leitura dos resultados, embaixo do desenho: o que o diagrama mostra, os extremos e o valor sob o cursor. */
export function CartaoDeLeitura({ dados, fmtS }: { dados: DadosDaLeitura; fmtS: (s: number) => string }) {
  const [aberto, definirAberto] = useState(true)
  const d = dados
  const Seta = aberto ? ChevronDown : ChevronRight
  return (
    <div className="pointer-events-auto w-full rounded border border-line bg-panel/97 text-[13px] shadow-lg" data-testid="cartao-de-leitura">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-2.5 py-1.5">
        <button type="button" className="flex items-center gap-1.5 rounded px-1 py-0.5 text-left font-semibold hover:bg-surface" aria-expanded={aberto}
          onClick={() => definirAberto((x) => !x)} data-testid="recolher-leitura" title={aberto ? "Recolher a leitura" : "Mostrar a leitura"}>
          <Seta size={14} />
          <span>{d.diagrama ? `${NOME_COMPLETO[d.diagrama]} (${NOME[d.diagrama]})` : "Resultados"}</span>
          <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px] font-normal text-muted">{d.origem}</span>
        </button>
        {aberto && d.diagrama && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5" data-testid="legenda-do-diagrama">
              {d.envoltoria ? (
                <>
                  <Legenda cor="var(--color-accent)" texto="maior entre as combinações" />
                  <Legenda cor="#e5484d" texto="menor entre as combinações" />
                </>
              ) : (
                <Legenda cor="#3e63dd" texto={d.diagrama === "M" ? "momento, desenhado do lado tracionado" : `${NOME_COMPLETO[d.diagrama].toLowerCase()}, com sinal`} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5" data-testid="extremos-do-diagrama">
              {d.maior && <span><span className="text-muted">Maior </span><b className="font-mono">{d.textoDoValor(d.maior.valor)}</b> <span className="text-muted">{d.maior.peca} · s = {fmtS(d.maior.s)} m</span></span>}
              {d.menor && <span><span className="text-muted">Menor </span><b className="font-mono">{d.textoDoValor(d.menor.valor)}</b> <span className="text-muted">{d.menor.peca} · s = {fmtS(d.menor.s)} m</span></span>}
              {!d.maior && !d.menor && <span className="text-muted">Sem valores relevantes neste caso.</span>}
            </div>
            <span className="text-[12px] text-muted" data-testid="escala-na-leitura">ampliação do desenho {d.escalaDoDesenho.toLocaleString("pt-BR")}× (+ e − na barra)</span>
          </>
        )}
        {aberto && !d.diagrama && <span className="text-[12.5px] text-muted">Escolha M, V, N ou δ na barra acima para desenhar o diagrama.</span>}
        {aberto && d.utilizacao && <ResumoDaUtilizacao u={d.utilizacao} envoltoria={d.envoltoria} />}
        {aberto && d.fatorDaDeformada !== null && (
          <span className="text-[12.5px]" data-testid="fator-da-deformada">
            Veja a deformada ampliada {d.fatorDaDeformada.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}×: o deslocamento real é bem menor.
          </span>
        )}
      </div>
      {aberto && (
        <div className="border-t border-line px-3 py-1.5" data-testid={d.cursor ? "leitura-da-peca" : "leitura-vazia"}>
          {d.cursor ? (
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-0.5">
              <span className="text-muted">{d.cursor.peca} · s = {fmtS(d.cursor.s)} m</span>
              {d.cursor.linhas.map(([r, v]) => <span key={r} className="font-mono text-[13.5px]">{r} = {v}</span>)}
            </div>
          ) : <span className="text-[12.5px] text-muted">Passe o mouse sobre uma peça para ler N, V, M e δ naquele ponto.</span>}
        </div>
      )}
    </div>
  )
}

function ResumoDaUtilizacao({ u, envoltoria }: { u: NonNullable<DadosDaLeitura["utilizacao"]>; envoltoria: boolean }) {
  const { t } = useTranslation()
  const Marca = ({ faixa }: { faixa: Faixa }) => (
    <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-5 rounded-full" style={{ background: COR_DA_FAIXA[faixa] }} />{nomeDaFaixa(faixa)}</span>
  )
  const Valor = ({ v, incompleta = false }: { v: number; incompleta?: boolean }) => {
    const faixa = faixaDaUtilizacao(v, incompleta)
    return <b className="font-mono" style={{ color: COR_DA_FAIXA[faixa] }}>{faixa === "parcial" ? "≥ " : ""}{textoDoUso(v)}</b>
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12.5px]" data-testid="resumo-da-utilizacao">
      <span className="font-semibold">{t("structure.use.title")}</span>
      {u.pior ? (
        <span data-testid="pior-utilizacao">
          <span className="text-muted">{t("structure.use.worstMember")} </span><Valor v={u.pior.u} incompleta={u.pior.incompleta} />{" "}
          <span className="text-muted">{u.pior.nome} · {u.pior.governa}{envoltoria ? ` · ${u.pior.caso}` : ""}</span>
        </span>
      ) : <span className="text-muted">{t("structure.use.giveSection")}</span>}
      {u.piorLigacao && (
        <span data-testid="pior-ligacao">
          <span className="text-muted">{t(`structure.use.worst.${u.piorLigacao.tipo}`)} </span><Valor v={u.piorLigacao.u} />{" "}
          <span className="text-muted">{u.piorLigacao.nome}{envoltoria ? ` · ${u.piorLigacao.caso}` : ""}</span>
        </span>
      )}
      {u.falham > 0 && <span className="font-semibold text-err" data-testid="pecas-que-falham">{t("structure.use.fail", { count: u.falham })}</span>}
      {u.incompletas > 0 && (
        <span className="font-semibold" style={{ color: COR_DA_FAIXA.parcial }} data-testid="pecas-incompletas">{t("structure.use.partial", { count: u.incompletas })}</span>
      )}
      <span className="flex flex-wrap items-center gap-x-3 text-[11.5px] text-muted" data-testid="legenda-da-utilizacao">
        <Marca faixa="ok" /><Marca faixa="atencao" /><Marca faixa="falha" />
        {u.incompletas > 0 && <Marca faixa="parcial" />}
        {u.semVerificacao > 0 && <span>{t("structure.use.noCheck", { count: u.semVerificacao })}</span>}
      </span>
    </div>
  )
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-block h-3 w-5 shrink-0 rounded-sm border" style={{ background: `color-mix(in srgb, ${cor} 25%, transparent)`, borderColor: cor }} />
      <span>{texto}</span>
    </div>
  )
}
