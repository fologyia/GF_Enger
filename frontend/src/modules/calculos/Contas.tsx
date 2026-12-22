/**
 * As contas, uma por linha, na forma bonita. Digitou, o resultado sai na hora e o caderno inteiro acompanha.
 * Enter vai para a próxima; clicar no nome de outra linha põe o nome dela na conta, como clicar numa célula
 * do Excel; e o valor de um dado se arrasta para os lados para ver o que muda.
 */
import { Grid3x3, Plus, Trash2 } from "lucide-react"
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as EventoDoPonteiro, type RefObject } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { faltaPreencher, montarBonita, type Caneta } from "@/lib/calculo/bonita"
import { numeroDe, type ContaCalculada, type LinhaDeConta, type Resultado, type TabelaDoCaderno } from "@/lib/calculo/caderno"
import { emTexto, escreverValor } from "@/lib/calculo/escrever"
import { passoRedondo } from "@/lib/calculo/estudo"
import { chaveDoNome, nomeDeFormula } from "@/lib/calculo/ler"
import { guardarLinha, lerLinha, mostrarLinha, trocarNumero } from "@/lib/calculo/linha"
import { renomearConta } from "@/lib/calculo/tabela"
import { levarPara, mesmaGrandeza, textoDaUnidade } from "@/lib/calculo/unidades"
import { Falha } from "@/lib/calculo/valores"

import { BarraDaConta } from "./BarraDaConta"
import { textoDoErro, useEscrita } from "./comum"
import { CampoDeConta, ContaBonita, lugarDoPonto, useCorDosNomes, type CampoDeContaRef } from "./ContaBonita"
import { novoId, type Conteudo } from "./dados"
import { MenuDoResultado } from "./MenuDoResultado"

export interface Edicao { id: string; texto: string; /** Nasceu agora: vazia, some ao sair. */ nova?: boolean; /** Onde se clicou na conta. */ inicio?: Pick<Caneta, "de" | "nivel"> }
type Mudar = (f: (c: Conteudo) => Conteudo, junta?: string) => void

const chaveDaLinha = (texto: string) => { const l = lerLinha(texto); return l.tipo === "conta" && l.nome ? chaveDoNome(l.nome) : null }

/** Quanto mudou desde que o caderno foi aberto. */
function Diferenca({ agora, antes }: { agora: ContaCalculada; antes?: ContaCalculada }) {
  const escrita = useEscrita(), { t } = useTranslation()
  const a = numeroDe(agora), b0 = numeroDe(antes)
  if (a === null || b0 === null || !antes || !mesmaGrandeza(antes.u, agora.u)) return null
  const b = levarPara(antes.u, agora.u)(b0), d = b === 0 ? null : ((a - b) / Math.abs(b)) * 100
  if (Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-12)) return null
  const era = t("calc.was", { valor: emTexto(b, agora.u, agora.tipo, escrita) })
  return <span className="text-[11.5px] whitespace-nowrap text-warn tabular-nums" title={era}>
    {agora.dado || d === null ? era : `${d >= 0 ? "+" : "−"}${Math.abs(d).toLocaleString(escrita, { maximumFractionDigits: Math.abs(d) < 10 ? 1 : 0 })}%`}</span>
}

/** O valor de um dado: clicar edita, arrastar para os lados muda. */
function ValorDoDado({ conta, linha, mudar, editar }: { conta: ContaCalculada; linha: LinhaDeConta; mudar: Mudar; editar: () => void }) {
  const escrita = useEscrita(), { t } = useTranslation()
  const [arrastando, arrastar] = useState(false)
  const inicio = useRef<{ x: number; v: number; passo: number } | null>(null)
  const { antes, numero, depois } = escreverValor(conta.valor, conta.u, conta.tipo, escrita, linha.casas)
  const trocar = (v: number) => mudar((c) => ({ ...c, contas: c.contas.map((l) => (l.id === linha.id ? { ...l, texto: trocarNumero(l.texto, v, textoDaUnidade(conta.u)) } : l)) }), `arrastar ${linha.id}`)
  const mover = (e: EventoDoPonteiro) => {
    const i = inicio.current
    if (!i || (!arrastando && Math.abs(e.clientX - i.x) < 4)) return
    arrastar(true)
    const v = Number((Math.round(i.v / i.passo + Math.trunc((e.clientX - i.x) / 5) * (e.shiftKey ? 10 : 1)) * i.passo).toPrecision(10))
    trocar(i.v > 0 && v <= 0 ? i.passo : v)
  }
  const soltar = () => { if (inicio.current && !arrastando) editar(); inicio.current = null; arrastar(false) }
  const v = numeroDe(conta), passo = v === null ? 1 : passoRedondo((Math.abs(v) || 1) * 0.02)
  return <button type="button" title={t("calc.dragHint")} data-testid={`valor-${conta.nome ? nomeDeFormula(conta.nome) : conta.id}`}
    onPointerDown={(e) => { if (v === null || conta.tipo !== "numero") { editar(); return } e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); inicio.current = { x: e.clientX, v, passo } }}
    onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}
    onKeyDown={(e) => { if (e.key === "Enter") editar(); if (v !== null && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); trocar(Number((v + (e.key === "ArrowUp" ? passo : -passo)).toPrecision(10))) } }}
    className={cx("flex cursor-ew-resize items-baseline gap-1 rounded-md border px-2 py-0.5 whitespace-nowrap tabular-nums", arrastando ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-accent")}>
    {antes && <span className="text-[12px] text-muted">{antes}</span>}<span className="text-[14px] font-semibold text-(--blue)">{numero}</span>{depois && <span className="text-[12px] text-muted">{depois}</span>}
  </button>
}

export function Contas({ campo, contas, nomes, resultado, referencia, tabelas, edicao, editar, mudar, estudar, fonte }: {
  /** O campo da linha aberta: uma tabela também põe nomes nele. */ campo: RefObject<CampoDeContaRef | null>
  contas: readonly LinhaDeConta[]; /** Tudo o que tem nome no caderno. */ nomes: readonly string[]; resultado: Resultado; referencia: Resultado; tabelas: readonly TabelaDoCaderno[]; edicao: Edicao | null; editar: (e: Edicao | null) => void
  mudar: Mudar; estudar: (resultado: string) => void; fonte: { contas: readonly LinhaDeConta[]; tabelas: readonly TabelaDoCaderno[] }
}) {
  const { t } = useTranslation(), escrita = useEscrita(), cor = useCorDosNomes(resultado)
  const aoAbrir = useRef<((c: CampoDeContaRef) => void) | null>(null)
  // Um botão clicado sem linha aberta: a linha abre, e a forma entra nela.
  useEffect(() => { if (edicao && campo.current && aoAbrir.current) { aoAbrir.current(campo.current); aoAbrir.current = null } }, [edicao])

  /** Grava a linha aberta. Devolve as linhas de depois, para quem vai para a vizinha. */
  function gravar(e: Edicao | null = edicao): readonly LinhaDeConta[] {
    if (!e) return contas
    const guardada = guardarLinha(e.texto, escrita, nomes), atual = contas.find((l) => l.id === e.id)
    if (!guardada && e.nova) { const depois = contas.filter((l) => l.id !== e.id); mudar((c) => ({ ...c, contas: c.contas.filter((l) => l.id !== e.id) }), `linha ${e.id}`); return depois }
    if (!atual || atual.texto === guardada) return contas
    // Trocou o nome de um dado: quem o usa acompanha, em vez de ficar sem ele.
    const [de, para] = [lerLinha(atual.texto), lerLinha(guardada)].map((x) => (x.tipo === "conta" ? x.nome : undefined))
    const trocar = (c: Conteudo): Conteudo => { const nova = { ...c, contas: c.contas.map((l) => (l.id === e.id ? { ...l, texto: guardada } : l)) }; return de && para && !nova.contas.some((l) => l.id !== e.id && chaveDaLinha(l.texto) === chaveDoNome(de)) ? renomearConta(nova, de, para) : nova }
    mudar(trocar, e.nova ? `linha ${e.id}` : undefined)
    return trocar({ contas: [...contas], blocos: [] }).contas
  }
  const abrir = (l: LinhaDeConta | undefined, inicio?: Edicao["inicio"]) => editar(l ? { id: l.id, texto: mostrarLinha(l.texto, escrita), ...(inicio ? { inicio } : {}) } : null)
  function inserir(depoisDe: string | null) {
    const nova: LinhaDeConta = { id: novoId(), texto: "" }
    mudar((c) => { const i = depoisDe === null ? c.contas.length : c.contas.findIndex((l) => l.id === depoisDe) + 1; return { ...c, contas: [...c.contas.slice(0, i), nova, ...c.contas.slice(i)] } }, `linha ${nova.id}`)
    editar({ id: nova.id, texto: "", nova: true })
  }
  function apagar(id: string) {
    const i = contas.findIndex((l) => l.id === id), vizinha = contas[i - 1] ?? contas[i + 1]
    mudar((c) => ({ ...c, contas: c.contas.filter((l) => l.id !== id) }))
    abrir(vizinha)
  }
  function teclar(e: KeyboardEvent<HTMLInputElement>) {
    if (!edicao) return
    const i = contas.findIndex((l) => l.id === edicao.id)
    if (e.key === "Enter") {
      e.preventDefault()
      const depois = gravar(), proxima = depois[depois.findIndex((l) => l.id === edicao.id) + 1]
      if (!edicao.texto.trim() && edicao.nova) return editar(null)
      // Escrevendo linhas novas, continua numa nova; revendo as que existem, desce para a próxima.
      if (e.shiftKey || e.ctrlKey || edicao.nova || !proxima) inserir(edicao.id)
      else abrir(proxima)
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const depois = gravar(), j = depois.findIndex((l) => l.id === edicao.id), k = j < 0 ? (e.key === "ArrowUp" ? i - 1 : i) : j + (e.key === "ArrowUp" ? -1 : 1)
      if (depois[k]) abrir(depois[k])
    } else if (e.key === "Escape") {
      e.preventDefault()
      const original = contas.find((l) => l.id === edicao.id)
      if (edicao.nova && !original?.texto) mudar((c) => ({ ...c, contas: c.contas.filter((l) => l.id !== edicao.id) }), `linha ${edicao.id}`)
      editar(null)
    } else if (e.key === "Backspace" && !edicao.texto) {
      e.preventDefault()
      apagar(edicao.id)
    }
  }
  /** Várias linhas coladas viram várias contas. */
  function colar(e: React.ClipboardEvent) {
    const linhas = e.clipboardData.getData("text/plain").split(/\r?\n/).filter((l) => l.trim())
    if (linhas.length < 2 || !edicao) return
    e.preventDefault()
    const [primeira, ...resto] = linhas, novas = resto.map((texto): LinhaDeConta => ({ id: novoId(), texto: guardarLinha(texto, escrita, nomes) }))
    mudar((c) => { const i = c.contas.findIndex((l) => l.id === edicao.id); return { ...c, contas: [...c.contas.slice(0, i), { ...c.contas[i]!, texto: guardarLinha(edicao.texto + primeira!, escrita, nomes) }, ...novas, ...c.contas.slice(i + 1)] } })
    editar(null)
  }
  /** Com a conta à espera de um valor, clicar noutra linha põe o nome dela no cursor; senão, abre a linha onde se clicou. */
  function apontar(e: MouseEvent, conta: ContaCalculada | undefined, l: LinhaDeConta) {
    if (edicao && conta?.nome && campo.current?.esperaValor()) {
      e.preventDefault()
      campo.current.inserir(nomeDeFormula(conta.nome))
      return
    }
    if ((e.target as Element).closest("button, [role=dialog]")) return
    e.preventDefault()
    const desenho = e.currentTarget.querySelector<HTMLElement>(".conta"), texto = mostrarLinha(l.texto, escrita)
    gravar()
    abrir(l, desenho && !conta?.dado ? lugarDoPonto(desenho, montarBonita(texto, escrita), e.clientX, e.clientY) : undefined)
  }
  // Um caderno novo já abre pronto para digitar.
  const comecou = useRef(false)
  useEffect(() => { if (!comecou.current && !contas.length) inserir(null); comecou.current = true }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="flex flex-col" data-testid="contas">
    <BarraDaConta campo={campo} className="sticky top-0 z-20 -mx-1 mb-1.5 border-b border-line bg-panel px-1 pb-1.5"
      semCampo={(fazer) => { aoAbrir.current = fazer; inserir(contas.at(-1)?.id ?? null) }} />
    {contas.map((l) => {
      const conta = resultado.contas.get(l.id), aberta = edicao?.id === l.id, lida = lerLinha(aberta ? guardarLinha(edicao.texto, escrita, nomes) : l.texto)
      const falha = conta?.erro ?? (conta?.valor instanceof Falha ? conta.valor : undefined), dado = !!conta?.dado && !falha, nome = lida.tipo === "conta" ? lida.nome : undefined
      // Enquanto falta preencher um lugar, não há o que dizer: a conta ainda está sendo escrita.
      const calada = aberta && !!falha && (!edicao.texto.trim() || falha.chave === "unfinished" || falha.chave === "empty" || faltaPreencher(edicao.texto, escrita))
      return <div key={l.id} data-testid="linha-de-conta" data-nome={nome ? nomeDeFormula(nome) : undefined} onMouseDown={(e) => { if (!aberta) apontar(e, conta, l) }}
        className={cx("group relative rounded-md border pr-1 pl-3", aberta ? "border-accent/70 bg-surface/70" : "cursor-text border-transparent hover:bg-surface/40", lida.tipo === "titulo" && !aberta && "mt-3 first:mt-0")}>
        <div className="flex min-h-[35px] items-center gap-3">
          {aberta ? <CampoDeConta key={l.id} ref={campo} valor={edicao.texto} mudar={(texto) => editar({ ...edicao, texto })} resultado={resultado} tabelas={tabelas} menos={l.id} {...(edicao.inicio ? { inicio: edicao.inicio } : {})}
              aoTeclar={teclar} aoSair={() => { gravar(); editar(null) }} aoColar={colar} rotulo={t("calc.line")} dica={t("calc.placeholder")} testid="editor-da-linha" className="py-1.5" />
            : <span className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden py-0.5">
              {lida.tipo === "conta" ? <ContaBonita texto={mostrarLinha(l.texto, escrita)} cor={cor} soNome={dado && !!nome} /> : lida.tipo === "vazia" ? " "
                : <span className={lida.tipo === "titulo" ? "text-[16px] font-semibold" : "text-[13.5px] text-muted italic"}>{lida.texto}</span>}
            </span>}
          {conta && !falha && <Diferenca agora={conta} antes={referencia.contas.get(l.id)} />}
          {conta && !falha && (dado ? <ValorDoDado conta={conta} linha={l} mudar={mudar} editar={() => { gravar(); abrir(l) }} />
            : <MenuDoResultado conta={conta} linha={l} mudar={mudar} estudar={() => estudar(l.id)} fonte={{ ...fonte, base: resultado }} />)}
          {falha && !calada && <span className={cx("max-w-[55%] text-right text-[12px]", aberta ? "text-muted" : "text-err")} role={aberta ? "status" : undefined} title={textoDoErro(falha, resultado)}>{textoDoErro(falha, resultado)}</span>}
          <span className="flex w-12 shrink-0 items-center gap-0.5">
            {conta && !falha && !dado && conta.tipo === "numero" ? <button type="button" aria-label={t("calc.study")} title={t("calc.study")} onMouseDown={(e) => e.preventDefault()} onClick={() => estudar(l.id)} className="grid size-6 place-items-center rounded text-accent/70 hover:bg-surface-2 hover:text-accent"><Grid3x3 size={15} aria-hidden /></button> : <span aria-hidden className="size-6" />}
            <button type="button" aria-label={t("calc.deleteLine")} title={t("calc.deleteLine")} onMouseDown={(e) => e.preventDefault()} onClick={() => { const i = contas.indexOf(l); mudar((c) => ({ ...c, contas: c.contas.filter((x) => x.id !== l.id) })); if (aberta) abrir(contas[i - 1] ?? contas[i + 1]) }}
              className="grid size-6 place-items-center rounded text-muted opacity-0 group-hover:opacity-100 hover:bg-surface-2 hover:text-err focus-visible:opacity-100"><Trash2 size={14} aria-hidden /></button>
          </span>
        </div>
        {conta?.avisos.map((a) => <p key={a.chave} className="pb-1.5 text-[12px] text-warn">{textoDoErro(a)}</p>)}
      </div>
    })}
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { gravar(); inserir(contas.at(-1)?.id ?? null) }} data-testid="nova-linha"
      className="mt-1 flex h-10 items-center gap-2 rounded-md px-3 text-left text-[13px] text-muted hover:bg-surface/40 hover:text-text"><Plus size={15} aria-hidden />{contas.length ? t("calc.newLine") : t("calc.placeholder")}</button>
  </div>
}
