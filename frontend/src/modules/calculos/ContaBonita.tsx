/**
 * A conta desenhada — fração, expoente, raiz — e o campo em que ela se escreve já nessa forma. Quem digita
 * de verdade é um campo de texto comum, invisível por cima do desenho: acento, copiar, colar e leitor de
 * tela funcionam como em qualquer lugar, e o desenho mostra o cursor na parte certa da conta.
 */
import "katex/dist/katex.min.css"
import "./conta.css"
import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from "react"

import { cx } from "@/components/ui"
import { andar, apagar, arrumarSelecao, canetaEm, digitar, filaDaCaneta, filasEm, inserir, irPara, montarBonita, porModelo, type Bonita, type Caneta, type Fila, type Modelo, type Peca } from "@/lib/calculo/bonita"
import type { Resultado, TabelaDoCaderno } from "@/lib/calculo/caderno"
import { chaveDoNome } from "@/lib/calculo/ler"

import { useEscrita } from "./comum"
import { ListaDeSugestoes, palavraNoCursor, sugerir, type Sugestao } from "./Sugestoes"

type CorDoNome = (nome: string) => string | undefined
/** Azul é dado, que se pode mudar; verde é coluna de tabela; branco é conta. O que não existe fica com a cor comum. */
export function useCorDosNomes(resultado: Resultado, dona?: TabelaDoCaderno): CorDoNome {
  const nomes = [...resultado.contas.values()].flatMap((c) => (c.dado && c.nome ? [chaveDoNome(c.nome)] : [])).join("|"), colunas = (dona?.colunas ?? []).map((c) => chaveDoNome(c.nome)).join("|")
  // Só muda quando muda a lista de dados: um valor arrastado não redesenha todas as contas.
  return useMemo(() => {
    const dados = new Set(nomes.split("|")), daTabela = new Set(colunas.split("|"))
    return (nome) => (nome.includes(".") || daTabela.has(chaveDoNome(nome)) ? "var(--teal)" : dados.has(chaveDoNome(nome)) ? "var(--blue)" : undefined)
  }, [nomes, colunas])
}

interface Contexto { cor: CorDoNome; cursor?: { fila: number; onde: number; /** Muda a cada tecla: o cursor recomeça aceso. */ vez: string }; selecao?: readonly [number, number] }
const alta = (p: Peca): boolean => p.t === "fracao" || (p.t !== "letra" && p.t !== "expoente" && p.dentro.pecas.some(alta))
const Parentese = ({ lado, barra }: { lado: "a" | "b"; barra?: boolean }) => <svg aria-hidden viewBox="0 0 8 40" preserveAspectRatio="none" className="conta-parentese">
  <path d={barra ? "M4 0V40" : lado === "a" ? "M7 0.5C1.5 10 1.5 30 7 39.5" : "M1 0.5C6.5 10 6.5 30 1 39.5"} fill="none" stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke" /></svg>

function Pecas({ f, ctx }: { f: Fila; ctx: Contexto }) {
  const { cursor } = ctx, onde = cursor?.fila === f.id ? f.pecas.filter((p) => p.ate <= cursor.onde).length : -1
  const saida: ReactNode[] = []
  const caneta = (k: number) => { if (k === onde) saida.push(<i key={cursor!.vez} data-cursor className="conta-cursor" />) }
  for (let k = 0; k < f.pecas.length; k++) {
    const p = f.pecas[k]!, depois = f.pecas[k + 1]
    caneta(k)
    // O expoente de algo alto (uma fração entre parênteses) sobe até o topo dele.
    if (p.t !== "letra" && p.t !== "expoente" && depois?.t === "expoente" && alta(p)) {
      saida.push(<span key={k} className="conta-par"><UmaPeca p={p} dona={f} ctx={ctx} />{k + 1 === onde && <i key={cursor!.vez} data-cursor className="conta-cursor" />}<UmaPeca p={depois} dona={f} ctx={ctx} /></span>)
      k++
    } else saida.push(<UmaPeca key={k} p={p} dona={f} ctx={ctx} />)
    if (f.papel === "linha" && p.t === "letra" && p.estilo === "op") saida.push(<wbr key={`q${k}`} />)
  }
  caneta(f.pecas.length)
  return <>{saida}</>
}
/** Sobe ou desce a fração até a barra ficar na altura do sinal de menos, com qualquer coisa em cima e embaixo. */
function BarraNoEixo(props: ComponentProps<"span">) {
  const caixa = useRef<HTMLSpanElement>(null)
  useFontesProntas()
  // As frações de dentro se acertam antes das de fora: o efeito delas roda primeiro.
  useLayoutEffect(() => {
    const e = caixa.current, linha = e?.querySelector(":scope > .conta-cima > .conta-base"), baixo = e?.querySelector(":scope > .conta-baixo")
    if (!e?.parentElement || !linha || !baixo) return
    const abaixo = baixo.getBoundingClientRect().top - linha.getBoundingClientRect().bottom
    e.style.verticalAlign = `${(abaixo + 0.25 * Number.parseFloat(getComputedStyle(e.parentElement).fontSize || "0")).toFixed(2)}px`
  })
  return <span ref={caixa} {...props} />
}
/** Refaz as medidas quando a letra das fórmulas termina de carregar. */
let fontesProntas = false
const semFontes = typeof document === "undefined" || !document.fonts
function useFontesProntas() {
  return useSyncExternalStore((avisar) => { if (!semFontes && !fontesProntas) void document.fonts.load('18px "KaTeX_Main"').then(() => document.fonts.ready).then(() => { fontesProntas = true; avisar() }, () => undefined); return () => undefined }, () => fontesProntas)
}
const classeDaFila = (f: Fila, ctx: Contexto, outra?: string) => cx("conta-fila", outra, !f.pecas.length && f.papel !== "linha" && "conta-vazia", !f.pecas.length && ctx.cursor?.fila === f.id && "conta-vazia-aqui")

function UmaPeca({ p, dona, ctx }: { p: Peca; dona: Fila; ctx: Contexto }) {
  const pega = !!ctx.selecao && ctx.selecao[0] < ctx.selecao[1] && p.de >= ctx.selecao[0] && p.ate <= ctx.selecao[1]
  const dados = { "data-f": dona.id, "data-de": p.de, "data-ate": p.ate }, escolhida = pega && "conta-pega"
  if (pega) ctx = { cor: ctx.cor }
  if (p.t === "letra") return <span {...dados} className={cx(`conta-${p.estilo}`, escolhida)} style={p.nome && (p.estilo === "letra" || p.estilo === "indice" || p.estilo === "nome") ? { color: ctx.cor(p.nome) } : undefined}>{p.mostra}</span>
  if (p.t === "fracao") return <BarraNoEixo {...dados} className={cx("conta-fracao", escolhida)}>
    <span data-fila={p.cima.id} className={classeDaFila(p.cima, ctx, "conta-cima")}><Pecas f={p.cima} ctx={ctx} /><i className="conta-base" /></span>
    <span data-fila={p.baixo.id} className={classeDaFila(p.baixo, ctx, "conta-baixo")}><Pecas f={p.baixo} ctx={ctx} /></span>
  </BarraNoEixo>
  if (p.t === "expoente") return <span {...dados} className={cx("conta-expoente", escolhida)}><span data-fila={p.dentro.id} className={classeDaFila(p.dentro, ctx)}><Pecas f={p.dentro} ctx={ctx} /></span></span>
  if (p.t === "raiz") return <span {...dados} className={cx("conta-raiz", escolhida)}>
    <svg aria-hidden viewBox="0 0 12 24" preserveAspectRatio="none" className="conta-radical"><path d="M0.6 14.2 3 12.6 6.4 22.6 11.6 0.6" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
    <span data-fila={p.dentro.id} className={classeDaFila(p.dentro, ctx, "conta-sob")}><Pecas f={p.dentro} ctx={ctx} /></span>
  </span>
  if (p.oculto) return <span {...dados} className={cx(escolhida)}><Pecas f={p.dentro} ctx={ctx} /></span>
  const dentro = <span data-fila={p.dentro.id} className={classeDaFila(p.dentro, ctx)}><Pecas f={p.dentro} ctx={ctx} /></span>
  if (p.barra || alta(p)) return <span {...dados} className={cx("conta-grupo", escolhida)}><Parentese lado="a" barra={p.barra} />{dentro}<Parentese lado="b" barra={p.barra} /></span>
  return <span {...dados} className={cx(escolhida)}>({dentro}<span className={cx(!p.fechado && "opacity-40")}>)</span></span>
}

/** A conta pronta, só para ver. */
export const ContaBonita = memo(function ContaBonita({ texto, cor, className, soNome = false }: { texto: string; cor: CorDoNome; className?: string; /** Só o que vem antes do "=". */ soNome?: boolean }) {
  const escrita = useEscrita(), b = useMemo(() => montarBonita(texto, escrita), [texto, escrita])
  const linha = soNome ? { ...b.linha, pecas: b.linha.pecas.slice(0, b.linha.pecas.findIndex((p) => p.t === "letra" && p.mostra === "=")) } : b.linha
  return <span data-fila={0} className={cx("conta", className)}><Pecas f={linha} ctx={{ cor }} /></span>
})
/** Sem cores de nome: num exemplo ou num botão. */
export const semCor: CorDoNome = () => undefined

/** Em que lugar do texto, e em que parte do desenho, está um ponto da tela. */
export function lugarDoPonto(raiz: HTMLElement, b: Bonita, x: number, y: number): Pick<Caneta, "de" | "nivel"> {
  const perto = 3
  const dentro = [...raiz.querySelectorAll<HTMLElement>("[data-fila]"), ...(raiz.matches("[data-fila]") ? [raiz] : [])].flatMap((e) => {
    const f = b.filas[Number(e.dataset.fila)], r = e.getBoundingClientRect()
    return f && x >= r.left - perto && x <= r.right + perto && y >= r.top - perto && y <= r.bottom + perto ? [f] : []
  }).sort((p, q) => q.fundo - p.fundo)
  const f = dentro[0] ?? b.linha
  let melhor = { onde: f.papel === "linha" ? b.texto.length : f.de, longe: Infinity }
  for (const e of raiz.querySelectorAll<HTMLElement>(`[data-f="${f.id}"]`)) {
    const r = e.getBoundingClientRect(), fora = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
    for (const [borda, onde] of [[r.left, Number(e.dataset.de)], [r.right, Number(e.dataset.ate)]] as const) {
      const longe = Math.abs(x - borda) + (f.papel === "linha" ? fora * 40 : 0)
      if (longe < melhor.longe) melhor = { onde, longe }
    }
  }
  const { de, nivel } = irPara(b, f, melhor.onde)
  return { de, nivel }
}

export interface CampoDeContaRef {
  modelo: (m: Modelo) => void
  /** Põe um nome, uma função ou um símbolo no cursor; "()" deixa o cursor dentro dos parênteses. */
  inserir: (texto: string) => void
  focar: () => void
  /** A conta espera um valor onde está o cursor: clicar noutra linha põe o nome dela aqui. */
  esperaValor: () => boolean
  /** O cursor está entre os parênteses de uma função: ali cabe uma coluna inteira. */
  dentroDeFuncao: () => boolean
}

export function CampoDeConta({ ref, valor, mudar, resultado, tabelas = [], dona, menos, inicio, aoTeclar, aoSair, aoColar, rotulo, dica, testid, className }: {
  ref?: Ref<CampoDeContaRef>; valor: string; mudar: (texto: string) => void
  resultado: Resultado; tabelas?: readonly TabelaDoCaderno[]; /** A tabela em que a fórmula está. */ dona?: TabelaDoCaderno; /** A própria linha, que não se sugere a si mesma. */ menos?: string
  inicio?: Pick<Caneta, "de" | "nivel">; aoTeclar?: (e: KeyboardEvent<HTMLInputElement>) => void; aoSair?: () => void; aoColar?: (e: React.ClipboardEvent) => void
  rotulo: string; dica?: string; testid?: string; className?: string
}) {
  const escrita = useEscrita(), cor = useCorDosNomes(resultado, dona)
  const campo = useRef<HTMLInputElement>(null), caixa = useRef<HTMLSpanElement>(null), lista = useRef<HTMLSpanElement>(null), ancora = useRef<number | null>(null)
  const historia = useRef<{ antes: Caneta[]; depois: Caneta[] }>({ antes: [], depois: [] })
  const [c, por] = useState<Caneta>(() => (inicio ? { ...canetaEm(valor, inicio.de, inicio.nivel) } : canetaEm(valor)))
  const [marcada, marcar] = useState(-1), [fechada, fechar] = useState(true)
  // O texto mudou por fora (um nome apontado, a linha trocada): o cursor vai para o fim dele.
  if (valor !== c.texto) por(canetaEm(valor))

  const b = useMemo(() => montarBonita(c.texto, escrita, c.digitando ? c.de : undefined), [c, escrita])
  const palavra = c.de === c.ate && !fechada ? palavraNoCursor(c.texto, c.de) : null
  const itens = palavra ? sugerir(palavra.palavra, resultado, tabelas, escrita, menos, dona) : []

  useLayoutEffect(() => { campo.current?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => {
    const e = campo.current
    if (!e) return
    if (document.activeElement === e && (e.selectionStart !== c.de || e.selectionEnd !== c.ate)) e.setSelectionRange(c.de, c.ate)
    const aqui = caixa.current?.querySelector<HTMLElement>("[data-cursor]")
    aqui?.scrollIntoView({ block: "nearest", inline: "nearest" })
    if (lista.current && aqui && caixa.current) lista.current.style.left = `${Math.max(0, aqui.getBoundingClientRect().left - caixa.current.getBoundingClientRect().left - 12)}px`
  }, [c, itens.length])

  function escrever(novo: Caneta, sugerindo = true) {
    if (novo.texto !== c.texto) { historia.current.antes.push(c); historia.current.depois = [] }
    ancora.current = null
    por({ ...novo })
    marcar(-1)
    fechar(!sugerindo)
    if (novo.texto !== c.texto) mudar(novo.texto)
  }
  const mover = (novo: Caneta) => { ancora.current = null; por({ ...novo }); fechar(true) }
  const selecionar = (foco: number) => { ancora.current ??= c.de; const [de, ate] = arrumarSelecao(b, ancora.current, foco); por({ ...c, de, ate, nivel: 0, digitando: false }); fechar(true) }
  useImperativeHandle(ref, () => ({
    modelo: (m) => { campo.current?.focus(); escrever(porModelo(c, m, escrita), false) },
    inserir: (texto) => { campo.current?.focus(); escrever(inserir(c, texto, escrita), false) },
    focar: () => campo.current?.focus(),
    esperaValor: () => c.de === c.ate && /(?:[-+*/^(;,=<>×÷−&]|^)\s*$/.test(c.texto.slice(0, c.de)) && (!!c.texto.slice(0, c.de).trim() || !!dona),
    dentroDeFuncao: () => { let abertos = 0; for (let k = c.de - 1; k >= 0; k--) { if (c.texto[k] === ")") abertos++; else if (c.texto[k] === "(" && --abertos < 0) return /[\p{L}\p{Nd}_.]\s*$/u.test(c.texto.slice(0, k)) } return false },
  }))
  const usar = (s: Sugestao) => { if (palavra) escrever(inserir(c, s.funcao ? `${s.escrever})` : s.escrever, escrita, palavra.de), false) }

  /** O que o navegador escreveu no campo, passado para o desenho: a diferença é o que se digitou. */
  function mudou(e: React.ChangeEvent<HTMLInputElement>) {
    const texto = e.target.value, onde = e.target.selectionStart ?? texto.length, sobra = c.texto.length - c.ate, meio = texto.slice(c.de, texto.length - sobra)
    const noCursor = texto.length >= c.de + sobra && texto.startsWith(c.texto.slice(0, c.de)) && texto.endsWith(c.texto.slice(c.ate))
    escrever(noCursor && meio ? digitar(c, meio, escrita) : { texto, de: onde, ate: onde, nivel: 0, digitando: true })
  }
  function desfazer(volta: boolean) {
    const { antes, depois } = historia.current, alvo = (volta ? antes : depois).pop()
    if (!alvo) return
    ;(volta ? depois : antes).push(c)
    por({ ...alvo })
    mudar(alvo.texto)
    fechar(true)
  }
  function teclar(e: KeyboardEvent<HTMLInputElement>) {
    const ctrl = e.ctrlKey || e.metaKey, tecla = e.key, passar = (n: Caneta | null) => { if (n) { e.preventDefault(); mover(n) } return !!n }
    if (itens.length) {
      if (tecla === "ArrowDown" || tecla === "ArrowUp") { e.preventDefault(); marcar((m) => (m < 0 ? (tecla === "ArrowDown" ? 0 : itens.length - 1) : (m + (tecla === "ArrowDown" ? 1 : itens.length - 1)) % itens.length)); return }
      if (tecla === "Tab" || (tecla === "Enter" && marcada >= 0)) { e.preventDefault(); usar(itens[Math.max(marcada, 0)]!); return }
      if (tecla === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(true); return }
    }
    if (ctrl && !e.altKey && (tecla.toLowerCase() === "z" || tecla.toLowerCase() === "y")) { e.preventDefault(); e.stopPropagation(); desfazer(tecla.toLowerCase() === "z" && !e.shiftKey); return }
    if (!ctrl && !e.altKey) {
      if (tecla === "ArrowLeft" || tecla === "ArrowRight") {
        e.preventDefault()
        const para = tecla === "ArrowLeft" ? "esquerda" : "direita"
        if (e.shiftKey) { const a = ancora.current ?? c.de, foco = a === c.de ? c.ate : c.de, n = andar({ ...c, de: foco, ate: foco }, para, escrita); selecionar(n?.de ?? foco); return }
        if (c.de !== c.ate) mover(canetaEm(c.texto, para === "esquerda" ? c.de : c.ate, 0))
        else { const n = andar(c, para, escrita); if (n) mover(n) }
        return
      }
      if (!e.shiftKey && (tecla === "ArrowUp" || tecla === "ArrowDown") && passar(andar(c, tecla === "ArrowUp" ? "cima" : "baixo", escrita))) return
      if (tecla === "Tab" && passar(andar(c, e.shiftKey ? "volta" : "proxima", escrita))) return
      if (!e.shiftKey && (tecla === "Home" || tecla === "End")) { e.preventDefault(); const onde = tecla === "Home" ? 0 : c.texto.length; mover(irPara(b, b.linha, onde)); return }
      if ((tecla === "Backspace" || tecla === "Delete") && c.texto) { e.preventDefault(); escrever(apagar(c, tecla === "Backspace" ? "antes" : "depois", escrita)); return }
    }
    aoTeclar?.(e)
  }
  const ponto = (e: PointerEvent) => lugarDoPonto(caixa.current!, b, e.clientX, e.clientY)
  function apertar(e: PointerEvent) {
    if (e.button !== 0) return
    e.preventDefault()
    campo.current?.focus()
    const lugar = ponto(e)
    if (e.shiftKey) { selecionar(lugar.de); return }
    if (e.detail === 2) {
      const [antes, depois] = [/[\p{L}\p{Nd}_.,]*$/u.exec(c.texto.slice(0, lugar.de))![0], /^[\p{L}\p{Nd}_.,]*/u.exec(c.texto.slice(lugar.de))![0]]
      por({ ...c, de: lugar.de - antes.length, ate: lugar.de + depois.length, nivel: 0, digitando: false })
      return
    }
    if (e.detail > 2) { por({ ...c, de: 0, ate: c.texto.length, nivel: 0, digitando: false }); return }
    mover({ ...canetaEm(c.texto, lugar.de), nivel: lugar.nivel })
    ancora.current = lugar.de
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const arrastar = (e: PointerEvent) => { if (e.buttons === 1 && ancora.current !== null && e.currentTarget.hasPointerCapture(e.pointerId)) { const { de } = ponto(e); if (de !== ancora.current || c.de !== c.ate) selecionar(de) } }

  const f = filaDaCaneta(b, c), junto = c.de === c.ate
  return <span ref={caixa} className={cx("relative block min-w-0 flex-1 cursor-text", className)} onPointerDown={apertar} onPointerMove={arrastar} onMouseDown={(e) => e.preventDefault()}>
    <input ref={campo} value={c.texto} spellCheck={false} autoComplete="off" autoCapitalize="off" aria-label={rotulo} data-testid={testid} onChange={mudou} onKeyDown={teclar} onBlur={(e) => { if (!e.relatedTarget?.closest("[data-da-conta]")) aoSair?.() }} onPaste={aoColar}
      onSelect={(e) => { const { selectionStart: de, selectionEnd: ate } = e.currentTarget; if (de !== null && ate !== null && (de !== c.de || ate !== c.ate) && e.currentTarget.value === c.texto) por({ ...c, de, ate, nivel: 0, digitando: false }) }}
      className="pointer-events-none absolute inset-0 w-full opacity-0" />
    <span aria-hidden data-fila={0} className="conta">
      <Pecas f={b.linha} ctx={{ cor, ...(junto ? { cursor: { fila: f.id, onde: filasEm(b, c.de).length ? c.de : f.ate, vez: `${c.de}:${c.nivel}:${c.texto.length}` } } : { selecao: [c.de, c.ate] }) }} />
      {!c.texto && dica && <span className="font-sans text-[14px] text-muted/80">{dica}</span>}
    </span>
    {itens.length > 0 && <span ref={lista} className="absolute top-full z-30" onPointerDown={(e) => e.stopPropagation()}><ListaDeSugestoes itens={itens} marcada={marcada} usar={usar} /></span>}
  </span>
}
