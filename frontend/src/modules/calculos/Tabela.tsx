/**
 * Uma tabela do caderno, com o teclado do Excel: setas, Tab, Enter, F2, colar, copiar, repetir para baixo. A
 * diferença é que a fórmula é da coluna, com nome, e vale para todas as linhas; um valor digitado por cima
 * dela vale, mas fica marcado. Só as linhas à vista são desenhadas: dez mil não pesam.
 */
import { ArrowDownAZ, ArrowLeft, ArrowRight, ArrowUpAZ, ChevronDown, ClipboardCopy, Filter, Group, Plus, Rows3, Sigma, Table2, Trash2, X } from "lucide-react"
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone, cx } from "@/components/ui"
import type { ColunaCalculada, ColunaDeTabela, Resultado, TabelaCalculada, TabelaDoCaderno, TipoDeColuna, Total } from "@/lib/calculo/caderno"
import { casasExatas, emTexto, escreverNumero } from "@/lib/calculo/escrever"
import { nomeDeFormula } from "@/lib/calculo/ler"
import { guardarFormula, mostrarExpressao } from "@/lib/calculo/linha"
import { colar, copiar, escreverCelula, filtrar, nomeEUnidade, nomeLivre, ordenar, paraEditar, porCelula } from "@/lib/calculo/tabela"
import { textoDaUnidade } from "@/lib/calculo/unidades"
import { dataIso, Falha, type Valor } from "@/lib/calculo/valores"
import { executarComando } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"

import { Balao, Expressao, textoDoErro, useEscrita } from "./comum"
import { CampoDeConta, ContaBonita, useCorDosNomes, type CampoDeContaRef } from "./ContaBonita"
import { novoId } from "./dados"

const ALTURA = 29, NUMEROS = 46, MAIS_LINHAS = 16
/** A fórmula que se está escrevendo numa coluna. */
export interface Rascunho { tabela: string; coluna: string; texto: string }
type MudarTabela = (f: (t: TabelaDoCaderno) => TabelaDoCaderno, junta?: string) => void
/** Onde se está (`l`, `c`) e de onde a seleção começou (`dl`, `dc`), em linhas e colunas à vista. */
interface Selecao { l: number; c: number; dl: number; dc: number }

const CAMPO = "h-7 w-full rounded border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent"
const TOTAIS: readonly Total[] = ["soma", "media", "maximo", "minimo", "contar", "nenhum"]
const TIPOS: readonly TipoDeColuna[] = ["numero", "texto", "data", "logico"]
const ehNumero = (c: ColunaCalculada | undefined) => !!c && (c.tipo === "numero" || c.tipo === "data" || (c.tipo === "qualquer" && c.valores.some((v) => typeof v === "number")))

function MenuDaColuna({ t: tabela, coluna: c, k, calculada, mudar, renomear, formula, excluir, resumir }: {
  t: TabelaDoCaderno; coluna: ColunaDeTabela; /** O lugar dela. */ k: number; calculada: ColunaCalculada | undefined; mudar: MudarTabela; renomear: (nome: string) => void; formula: () => void; excluir: () => void; /** Só nas colunas de texto: soma as outras por cada valor desta. */ resumir?: (() => void) | undefined
}) {
  const { t } = useTranslation(), trocar = (m: Partial<ColunaDeTabela>) => mudar((x) => ({ ...x, colunas: x.colunas.map((o) => { if (o.id !== c.id) return o; const nova = { ...o, ...m }; for (const chave of Object.keys(m) as (keyof ColunaDeTabela)[]) if (nova[chave] === undefined || nova[chave] === "") delete nova[chave]; return nova }) }))
  const mover = (passo: number) => mudar((x) => { const colunas = [...x.colunas], [dela] = colunas.splice(k, 1); colunas.splice(k + passo, 0, dela!); return { ...x, colunas } })
  const inserir = (onde: number) => mudar((x) => ({ ...x, colunas: [...x.colunas.slice(0, onde), { id: novoId(), nome: nomeLivre(t("calc.column", { n: x.colunas.length + 1 }), x.colunas.map((o) => o.nome)) }, ...x.colunas.slice(onde)] }))
  return <Balao rotulo={t("calc.columnMenu", { nome: c.nome })} className="w-72" botao={({ aberto, alternar }) => <button type="button" tabIndex={-1} aria-expanded={aberto} aria-label={t("calc.columnMenu", { nome: c.nome })} onPointerDown={(e) => e.stopPropagation()} onClick={alternar}
    className={cx("grid size-5 place-items-center rounded text-muted hover:bg-surface-2 hover:text-text", !aberto && "opacity-0 group-hover/col:opacity-100 focus-visible:opacity-100")}><ChevronDown size={14} aria-hidden /></button>}>
    {(fechar) => <div className="space-y-2.5">
      <label className="block"><span className="mb-1 block text-muted">{t("calc.columnName")}</span><input defaultValue={c.nome} className={CAMPO} onBlur={(e) => renomear(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { renomear(e.currentTarget.value); fechar() } }} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="mb-1 block text-muted">{t("calc.unit")}</span><input defaultValue={c.unidade ?? ""} placeholder={calculada?.u ? textoDaUnidade(calculada.u) || "—" : "—"} className={CAMPO} onBlur={(e) => { const u = e.target.value.trim(); if (u !== (c.unidade ?? "")) trocar({ unidade: u }) }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }} /></label>
        <label className="block"><span className="mb-1 block text-muted">{t("calc.decimals")}</span><input type="number" min={0} max={10} value={c.casas ?? ""} placeholder={t("calc.auto")} className={CAMPO} onChange={(e) => trocar({ casas: e.target.value === "" ? undefined : Math.max(0, Math.min(10, Number(e.target.value))) } as Partial<ColunaDeTabela>)} /></label>
        <label className="block"><span className="mb-1 block text-muted">{t("calc.kind")}</span><select value={c.tipo ?? ""} disabled={!!c.formula} className={CAMPO} onChange={(e) => trocar({ tipo: (e.target.value || undefined) } as Partial<ColunaDeTabela>)}><option value="">{t("calc.auto")}</option>{TIPOS.map((x) => <option key={x} value={x}>{t(`calc.kind.${x}`)}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-muted">{t("calc.total")}</span><select value={c.total ?? ""} className={CAMPO} onChange={(e) => trocar({ total: (e.target.value || undefined) } as Partial<ColunaDeTabela>)}><option value="">{t("calc.auto")}</option>{TOTAIS.map((x) => <option key={x} value={x}>{t(`calc.total.${x}`)}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap gap-1.5"><Botao onClick={() => { fechar(); formula() }}><Sigma size={14} aria-hidden />{t(c.formula ? "calc.editFormula" : "calc.addFormula")}</Botao>
        {resumir && <Botao onClick={() => { fechar(); resumir() }}><Group size={14} aria-hidden />{t("calc.groupBy", { nome: c.nome })}</Botao>}</div>
      <div className="flex flex-wrap gap-1 border-t border-line pt-2.5">
        <BotaoIcone rotulo={t("calc.sortUp")} onClick={() => mudar((x) => ordenar(x, calculada?.valores ?? [], false))}><ArrowDownAZ size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.sortDown")} onClick={() => mudar((x) => ordenar(x, calculada?.valores ?? [], true))}><ArrowUpAZ size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.moveLeft")} disabled={k === 0} onClick={() => mover(-1)}><ArrowLeft size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.moveRight")} disabled={k === tabela.colunas.length - 1} onClick={() => mover(1)}><ArrowRight size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.insertColumn")} onClick={() => { inserir(k); fechar() }}><Plus size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.deleteColumn")} className="ml-auto hover:text-err" disabled={tabela.colunas.length === 1} onClick={() => { fechar(); excluir() }}><Trash2 size={15} /></BotaoIcone>
      </div>
    </div>}
  </Balao>
}

export const BlocoDeTabela = memo(function BlocoDeTabela({ tabela, calculada, resultado, tabelas, nomes, rascunho, rascunhar, mudar, renomear, renomearColuna, remover, apontar, resumir }: {
  tabela: TabelaDoCaderno; calculada: TabelaCalculada | undefined; resultado: Resultado; tabelas: readonly TabelaDoCaderno[]; nomes: readonly string[]
  rascunho: Rascunho | null; rascunhar: (r: Rascunho | null) => void; mudar: MudarTabela; renomear: (nome: string) => void; renomearColuna: (id: string, nome: string) => void; remover: () => void
  /** Uma conta espera um valor: põe nela o nome desta coluna. */ apontar: (tabela: TabelaDoCaderno, coluna: ColunaDeTabela) => boolean
  /** Põe no caderno a tabela que soma esta por uma coluna. */ resumir: (tabela: TabelaDoCaderno, coluna: ColunaDeTabela) => void
}) {
  const { t } = useTranslation(), escrita = useEscrita(), avisar = useMensagens((s) => s.avisar)
  const { colunas } = tabela, calculadas = useMemo(() => calculada?.colunas ?? new Map<string, ColunaCalculada>(), [calculada])
  const [sel, escolher] = useState<Selecao>({ l: 0, c: 0, dl: 0, dc: 0 }), [texto, escrever] = useState<string | null>(null), [novo, marcarNovo] = useState(false), [focada, focar] = useState(false)
  const [topo, rolar] = useState(0), [busca, buscar] = useState<string | null>(null), [titulo, editarTitulo] = useState<string | null>(null), [nome, escreverNome] = useState<string | null>(null)
  const rolo = useRef<HTMLDivElement>(null), celula = useRef<HTMLInputElement>(null), campo = useRef<CampoDeContaRef>(null), puxando = useRef<{ id: string; x: number; largura: number } | null>(null)
  const vista = useMemo(() => filtrar(tabela, calculadas, busca ?? "", escrita), [tabela, calculadas, busca, escrita]), filtrada = !!busca?.trim()
  const linhas = vista.length + (filtrada ? 0 : 1), l = Math.min(sel.l, linhas - 1), c = Math.min(sel.c, colunas.length - 1), dl = Math.min(sel.dl, linhas - 1), dc = Math.min(sel.dc, colunas.length - 1)
  const [l1, l2, c1, c2] = [Math.min(l, dl), Math.max(l, dl), Math.min(c, dc), Math.max(c, dc)], coluna = colunas[c], naLinha = vista[l] ?? tabela.linhas.length
  const escrevendo = rascunho?.tabela === tabela.id ? rascunho : null, cor = useCorDosNomes(resultado, tabela)

  const numeros = useMemo(() => new Map(colunas.map((x) => [x.id, (calculadas.get(x.id)?.valores ?? []).slice(0, 400).filter((v): v is number => typeof v === "number")])), [colunas, calculadas])
  const casas = useMemo(() => new Map(colunas.map((x) => { const k = calculadas.get(x.id); return [x.id, x.casas ?? (k?.tipo === "data" ? 0 : casasExatas(numeros.get(x.id)!, Object.values(k?.u.moeda ?? {}).some((n) => n > 0), 3))] })), [colunas, calculadas, numeros])
  const larguras = useMemo(() => colunas.map((x) => {
    if (x.largura) return x.largura
    const k = calculadas.get(x.id), unidade = k ? textoDaUnidade(k.u) : x.unidade ?? "", letras = Math.max(x.nome.length + (unidade ? unidade.length + 3 : 0) + 3, ...[...(k?.valores.slice(0, 80) ?? []), ...(k?.valores.slice(-20) ?? [])].map((v) => (k ? escreverCelula(v, k, escrita, casas.get(x.id)).length : 0)))
    return Math.round(Math.max(84, Math.min(290, letras * 7.3 + 22)))
  }), [colunas, calculadas, casas, escrita])
  const esquerda = (k: number) => NUMEROS + larguras.slice(0, k).reduce((a, b) => a + b, 0), total = esquerda(colunas.length) + 40, molde = { gridTemplateColumns: `${NUMEROS}px ${larguras.map((x) => `${x}px`).join(" ")} 40px` } satisfies CSSProperties
  const comFormula = colunas.some((x) => x.formula || escrevendo?.coluna === x.id), cabeca = comFormula ? 48 : 32

  // A célula em que se está fica sempre à vista.
  useLayoutEffect(() => {
    const r = rolo.current
    if (!r || !focada) return
    const y = l * ALTURA, x = esquerda(c), alto = r.clientHeight - cabeca - ALTURA - 4
    if (y < r.scrollTop) r.scrollTop = y
    else if (y + ALTURA > r.scrollTop + alto) r.scrollTop = y + ALTURA - alto
    if (x - NUMEROS < r.scrollLeft) r.scrollLeft = x - NUMEROS
    else if (x + larguras[c]! > r.scrollLeft + r.clientWidth) r.scrollLeft = x + larguras[c]! - r.clientWidth
  }, [l, c, focada]) // eslint-disable-line react-hooks/exhaustive-deps

  const ir = (nl: number, nc: number, estende = false) => { const a = Math.max(0, Math.min(linhas - 1, nl)), b = Math.max(0, Math.min(colunas.length - 1, nc)); escolher(estende ? { l: a, c: b, dl, dc } : { l: a, c: b, dl: a, dc: b }) }
  const largar = () => { escrever(null); marcarNovo(false) }
  /** Guarda o que se escreveu na célula e anda. "=" abre a fórmula da coluna inteira. */
  function guardar(passoL = 0, passoC = 0) {
    if (texto !== null && coluna) mudar((x) => porCelula(x, naLinha, coluna.id, texto, escrita, novoId))
    largar()
    if (passoL || passoC) {
      const nc = c + passoC
      // Tab no fim da linha vai para o começo da próxima.
      if (nc >= colunas.length) escolher({ l: l + 1, c: 0, dl: l + 1, dc: 0 })
      else { const nl = Math.max(0, l + passoL), b = Math.max(0, nc); escolher({ l: nl, c: b, dl: nl, dc: b }) }
    }
  }
  const editar = () => { if (coluna) { const v = tabela.linhas[naLinha]?.v[coluna.id], k = calculadas.get(coluna.id)?.valores[naLinha]; escrever(paraEditar(v ?? (typeof k === "number" && coluna.formula ? Number(k.toPrecision(12)) : null), escrita)); marcarNovo(false) } }
  const apagar = () => mudar((x) => { const ids = colunas.slice(c1, c2 + 1).map((o) => o.id), alvo = new Set(vista.slice(l1, l2 + 1)); return { ...x, linhas: x.linhas.map((o, i) => (alvo.has(i) ? { ...o, v: { ...o.v, ...Object.fromEntries(ids.map((id) => [id, null])) } } : o)) } })
  const tirarLinhas = () => { const alvo = new Set(vista.slice(l1, l2 + 1)); mudar((x) => ({ ...x, linhas: x.linhas.filter((_, i) => !alvo.has(i)) })); ir(l1, c) }
  const porLinha = () => mudar((x) => ({ ...x, linhas: [...x.linhas.slice(0, naLinha), { id: novoId(), v: {} }, ...x.linhas.slice(naLinha)] }))
  const novaColuna = () => { const id = novoId(); mudar((x) => ({ ...x, colunas: [...x.colunas, { id, nome: nomeLivre(t("calc.column", { n: x.colunas.length + 1 }), x.colunas.map((o) => o.nome)) }] })); editarTitulo(id); requestAnimationFrame(() => { if (rolo.current) rolo.current.scrollLeft = 1e6 }) }
  const abrirFormula = (id: string, inicio = "") => { const x = colunas.find((o) => o.id === id); largar(); rascunhar({ tabela: tabela.id, coluna: id, texto: inicio || (x?.formula ? mostrarExpressao(x.formula, escrita) : "") }) }
  function guardarRascunho() {
    if (!escrevendo) return
    const formula = guardarFormula(escrevendo.texto, escrita, nomes), id = escrevendo.coluna, feitos = calculadas.get(id)
    mudar((x) => {
      const antes = x.colunas.find((o) => o.id === id)
      if (!antes || (antes.formula ?? "") === formula) return x
      const { formula: _, tipo, ...resto } = antes
      // A fórmula toma o lugar do que estava digitado; sem ela, ficam os valores que ela tinha dado.
      const valores = formula ? (antes.formula ? undefined : () => null) : (i: number) => { const v = feitos?.valores[i]; return v instanceof Falha || v === undefined ? null : typeof v === "number" && feitos?.tipo === "data" ? dataIso(v) : v }
      if (formula && !antes.formula && x.linhas.some((o) => (o.v[id] ?? null) !== null)) avisar("info", t("calc.formulaReplaced"))
      return { ...x, colunas: x.colunas.map((o) => (o.id !== id ? o : formula ? { ...resto, formula } : { ...resto, ...(tipo ? { tipo } : {}) })), ...(valores ? { linhas: x.linhas.map((o, i) => ({ ...o, v: { ...o.v, [id]: valores(i) } })) } : {}) }
    })
    rascunhar(null)
  }

  function teclar(e: KeyboardEvent<HTMLInputElement>) {
    const ctrl = e.ctrlKey || e.metaKey, tecla = e.key, parar = () => { e.preventDefault(); e.stopPropagation() }
    if (texto !== null) {
      if (tecla === "Enter") { parar(); guardar(e.shiftKey ? -1 : 1) } else if (tecla === "Tab") { parar(); guardar(0, e.shiftKey ? -1 : 1) } else if (tecla === "Escape") { parar(); largar() }
      // Começou digitando: a seta guarda e anda. Com F2 ou dois cliques, ela anda dentro do texto.
      else if (novo && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(tecla)) { parar(); guardar(tecla === "ArrowUp" ? -1 : tecla === "ArrowDown" ? 1 : 0, tecla === "ArrowLeft" ? -1 : tecla === "ArrowRight" ? 1 : 0) }
      return
    }
    const pagina = Math.max(1, Math.floor(((rolo.current?.clientHeight ?? 300) - cabeca) / ALTURA) - 2), seta = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-pagina, 0], PageDown: [pagina, 0] } as Record<string, [number, number]>)[tecla]
    if (seta) { parar(); const longe = ctrl ? 1e6 : 1; ir(l + seta[0] * (seta[0] && ctrl ? longe : 1), c + seta[1] * (seta[1] && ctrl ? longe : 1), e.shiftKey) }
    else if (tecla === "Tab") { parar(); if (!e.shiftKey && c === colunas.length - 1) ir(l + 1, 0); else ir(l, c + (e.shiftKey ? -1 : 1)) }
    else if (tecla === "Enter") { parar(); ir(l + (e.shiftKey ? -1 : 1), c) }
    else if (tecla === "Home" || tecla === "End") { parar(); ir(ctrl ? (tecla === "Home" ? 0 : linhas - 1) : l, tecla === "Home" ? 0 : colunas.length - 1, e.shiftKey) }
    else if (tecla === "F2") { parar(); editar() }
    else if (tecla === "Delete" || tecla === "Backspace") { parar(); apagar() }
    else if (tecla === "Escape") { parar(); escolher({ l, c, dl: l, dc: c }) }
    else if (ctrl && tecla.toLowerCase() === "a") { parar(); escolher({ l: 0, c: 0, dl: Math.max(0, vista.length - 1), dc: colunas.length - 1 }) }
    else if (ctrl && tecla.toLowerCase() === "z") { parar(); executarComando(e.shiftKey ? "refazer" : "desfazer") }
    else if (ctrl && tecla.toLowerCase() === "y") { parar(); executarComando("refazer") }
    // Ctrl+D repete para baixo o que está na primeira linha escolhida.
    else if (ctrl && tecla.toLowerCase() === "d") { parar(); mudar((x) => { const de = x.linhas[vista[l1]!]; if (!de) return x; const ids = colunas.slice(c1, c2 + 1).map((o) => o.id), alvo = new Set(vista.slice(l1 + 1, l2 + 1)); return { ...x, linhas: x.linhas.map((o, i) => (alvo.has(i) ? { ...o, v: { ...o.v, ...Object.fromEntries(ids.map((id) => [id, de.v[id] ?? null])) } } : o)) } }) }
  }
  const levar = (e: ClipboardEvent) => { if (texto !== null) return false; e.preventDefault(); e.clipboardData.setData("text/plain", copiar(tabela, calculadas, vista.slice(l1, l2 + 1), colunas.slice(c1, c2 + 1), escrita)); return true }
  function trazer(e: ClipboardEvent) {
    const colado = e.clipboardData.getData("text/plain")
    if (texto !== null || !colado) return
    e.preventDefault()
    e.stopPropagation()
    const alvo = Array.from({ length: l2 - l1 + 1 }, (_, i) => vista[l1 + i] ?? tabela.linhas.length)
    try { mudar((x) => colar(x, alvo, c1, colado, escrita, novoId, (n) => t("calc.column", { n }))) } catch (erro) { avisar("erro", (erro as Error).message) }
  }

  const doPonto = (alvo: EventTarget): [number, number] | null => { const e = (alvo as Element).closest<HTMLElement>("[data-l]"); return e ? [Number(e.dataset.l), Number(e.dataset.c)] : null }
  function apertar(e: PointerEvent) {
    const onde = doPonto(e.target)
    if (!onde || e.button !== 0) return
    const x = colunas[onde[1]]
    // Escrevendo a fórmula desta tabela, ou uma conta que espera um valor: o clique dá o nome da coluna.
    if (x && escrevendo && campo.current?.esperaValor()) { e.preventDefault(); campo.current.inserir(nomeDeFormula(x.nome)); return }
    if (x && !escrevendo && apontar(tabela, x)) { e.preventDefault(); return }
    e.preventDefault()
    if (texto !== null) guardar()
    if (escrevendo) guardarRascunho()
    if (e.detail === 2) { escolher({ l: onde[0], c: onde[1], dl: onde[0], dc: onde[1] }); editar(); celula.current?.focus(); return }
    if (onde[1] < 0) escolher({ l: onde[0], c: 0, dl: e.shiftKey ? dl : onde[0], dc: colunas.length - 1 })
    else if (e.shiftKey) escolher({ l: onde[0], c: onde[1], dl, dc })
    else escolher({ l: onde[0], c: onde[1], dl: onde[0], dc: onde[1] })
    celula.current?.focus({ preventScroll: true })
  }
  const arrastar = (e: PointerEvent) => { if (e.buttons !== 1 || texto !== null || escrevendo || !focada) return; const onde = doPonto(e.target); if (onde && onde[1] >= 0 && (onde[0] !== l || onde[1] !== c)) escolher({ l: onde[0], c: onde[1], dl, dc }) }
  function daColuna(e: PointerEvent, k: number) {
    const x = colunas[k]!
    if (escrevendo && escrevendo.coluna !== x.id && campo.current?.esperaValor()) { e.preventDefault(); campo.current.inserir(nomeDeFormula(x.nome)); return }
    if (!escrevendo && apontar(tabela, x)) { e.preventDefault(); return }
    e.preventDefault()
    if (escrevendo) guardarRascunho()
    escolher({ l: 0, c: k, dl: Math.max(0, vista.length - 1), dc: k })
    celula.current?.focus({ preventScroll: true })
  }
  // A coluna nova já nasce pedindo o nome.
  useEffect(() => { if (titulo && !colunas.some((x) => x.id === titulo)) editarTitulo(null) }, [titulo, colunas])

  const primeira = Math.max(0, Math.floor(topo / ALTURA) - 6), ultima = Math.min(linhas, primeira + MAIS_LINHAS + 14)
  const altura = Math.min(linhas, MAIS_LINHAS) * ALTURA + cabeca + ALTURA + 2
  const daCelula = coluna && calculadas.get(coluna.id), valor: Valor = daCelula?.valores[naLinha] ?? null, varias = l1 !== l2 || c1 !== c2, porCima = !!coluna?.formula && !!daCelula?.porCima.includes(naLinha)
  const escolhidos = useMemo(() => { if (!varias) return []; const saida: number[] = []; for (let j = c1; j <= c2; j++) { const k = calculadas.get(colunas[j]!.id); if (k && k.tipo !== "data") for (let i = l1; i <= l2; i++) { const v = k.valores[vista[i] ?? -1]; if (typeof v === "number") saida.push(v) } } return saida }, [varias, l1, l2, c1, c2, calculadas, colunas, vista])
  const conta = (n: number) => escreverNumero(n, escrita, undefined), soma = escolhidos.reduce((a, b) => a + b, 0)

  return <section aria-label={tabela.nome} data-testid="tabela" className="rounded-[9px] border border-line bg-panel">
    <header className="flex h-11 items-center gap-2 border-b border-line pr-2 pl-3">
      <Table2 size={16} aria-hidden className="shrink-0 text-(--teal)" />
      <input value={nome ?? tabela.nome} aria-label={t("calc.tableName")} onChange={(e) => escreverNome(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => { if (nome?.trim()) renomear(nome.trim()); escreverNome(null) }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") escreverNome(null) }} className="h-7 w-44 rounded border border-transparent bg-transparent px-1.5 text-[14px] font-semibold outline-none hover:border-line focus:border-accent focus:bg-surface" />
      <span className="text-[12px] text-muted tabular-nums">{filtrada ? t("calc.rowsOf", { vistas: vista.length, total: tabela.linhas.length }) : t("calc.rows", { count: tabela.linhas.length })}</span>
      <span className="ml-auto flex items-center gap-0.5">
        {busca !== null && <input autoFocus type="search" value={busca} placeholder={t("calc.filter")} aria-label={t("calc.filter")} onChange={(e) => { buscar(e.target.value); escolher({ l: 0, c, dl: 0, dc: c }) }} onKeyDown={(e) => { if (e.key === "Escape") buscar(null) }} className={cx(CAMPO, "mr-1 !w-48")} />}
        <BotaoIcone rotulo={t("calc.filter")} ativo={busca !== null} onClick={() => buscar(busca === null ? "" : null)}><Filter size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.copyTable")} onClick={() => void navigator.clipboard?.writeText(copiar(tabela, calculadas, vista, colunas, escrita, true)).then(() => avisar("ok", t("calc.tableCopied")), () => undefined)}><ClipboardCopy size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.deleteTable")} onClick={remover}><Trash2 size={15} /></BotaoIcone>
      </span>
    </header>
    <BarraDaFormula {...{ tabela, coluna: escrevendo ? colunas.find((x) => x.id === escrevendo.coluna) : coluna, calculada: escrevendo ? calculadas.get(escrevendo.coluna) : daCelula, resultado, tabelas, campo, cor, escrevendo, rascunhar, guardar: guardarRascunho, abrir: abrirFormula }} valor={coluna && !escrevendo && !coluna.formula ? paraEditar(tabela.linhas[naLinha]?.v[coluna.id], escrita) : undefined} />
    <div ref={rolo} className="relative overflow-auto" style={{ maxHeight: altura + 12 }} onScroll={(e) => rolar(e.currentTarget.scrollTop)}>
      <div role="grid" aria-rowcount={tabela.linhas.length + 1} aria-colcount={colunas.length} style={{ width: total, minWidth: "100%" }} onPointerDown={apertar} onPointerMove={arrastar} onMouseDown={(e) => { if (!(e.target as Element).closest("input, select, [role=dialog]")) e.preventDefault() }}>
        <div role="row" className="sticky top-0 z-20 grid border-b border-line bg-surface text-[12.5px]" style={{ ...molde, height: cabeca }}>
          <span className="sticky left-0 z-10 border-r border-line bg-surface" />
          {colunas.map((x, k) => {
            const calc = calculadas.get(x.id), u = calc ? textoDaUnidade(calc.u) : x.unidade, erro = calc?.erro
            return <div key={x.id} role="columnheader" data-testid={`coluna-${nomeDeFormula(x.nome)}`} title={erro ? textoDoErro(erro, resultado) : undefined} onPointerDown={(e) => { if (titulo !== x.id) daColuna(e, k); e.stopPropagation() }} onDoubleClick={() => editarTitulo(x.id)}
              className={cx("group/col relative flex min-w-0 cursor-default flex-col justify-center border-r border-line px-2 select-none", k >= c1 && k <= c2 && focada && "bg-accent-soft", escrevendo?.coluna === x.id && "bg-accent-soft")}>
              {titulo === x.id ? <input autoFocus defaultValue={x.unidade ? `${x.nome} (${x.unidade})` : x.nome} aria-label={t("calc.columnName")} onPointerDown={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} className="h-6 w-full rounded border border-accent bg-panel px-1 text-[12.5px] outline-none"
                onBlur={(e) => { const lido = nomeEUnidade(e.target.value); editarTitulo(null); if (lido.nome) renomearColuna(x.id, lido.nome); if ((lido.unidade ?? "") !== (x.unidade ?? "") && lido.nome) mudar((o) => ({ ...o, colunas: o.colunas.map((q) => { if (q.id !== x.id) return q; const { unidade: _, ...resto } = q; return { ...resto, ...(lido.unidade ? { unidade: lido.unidade } : {}) } }) })) }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.currentTarget.blur(); celula.current?.focus() } if (e.key === "Escape") { e.currentTarget.value = x.unidade ? `${x.nome} (${x.unidade})` : x.nome; e.currentTarget.blur() } }} />
                : <span className="flex min-w-0 items-center gap-1"><strong className="truncate">{x.nome}</strong>{u && <span className="shrink-0 text-muted">({u})</span>}
                  <span className="ml-auto shrink-0"><MenuDaColuna t={tabela} coluna={x} k={k} calculada={calc} mudar={mudar} renomear={(n) => { if (n.trim() && n.trim() !== x.nome) renomearColuna(x.id, n.trim()) }} formula={() => abrirFormula(x.id)} resumir={!ehNumero(calc) && tabela.linhas.length > 1 ? () => resumir(tabela, x) : undefined} excluir={() => { mudar((o) => ({ ...o, colunas: o.colunas.filter((q) => q.id !== x.id) })); ir(l, Math.max(0, k - 1)) }} /></span></span>}
              {comFormula && <span className={cx("truncate text-[11.5px]", erro ? "text-err" : "text-muted")}>{erro ? textoDoErro(erro, resultado) : x.formula ? <>= <Expressao neutra={x.formula} escrita={escrita} resultado={resultado} /></> : "\u00a0"}</span>}
              <span aria-hidden onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); puxando.current = { id: x.id, x: e.clientX, largura: larguras[k]! } }} onPointerUp={() => { puxando.current = null }}
                onPointerMove={(e) => { const p = puxando.current; if (p) mudar((o) => ({ ...o, colunas: o.colunas.map((q) => (q.id === p.id ? { ...q, largura: Math.max(48, Math.min(600, Math.round(p.largura + e.clientX - p.x))) } : q)) }), `largura ${x.id}`) }}
                className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize hover:bg-accent/40" />
            </div>
          })}
          <button type="button" aria-label={t("calc.newColumn")} title={t("calc.newColumn")} onPointerDown={(e) => e.stopPropagation()} onClick={novaColuna} className="grid place-items-center text-muted hover:bg-surface-2 hover:text-text"><Plus size={15} aria-hidden /></button>
        </div>
        <div className="relative" style={{ height: linhas * ALTURA }}>
          {Array.from({ length: Math.max(0, ultima - primeira) }, (_, q) => {
            const i = primeira + q, onde = vista[i], nova = onde === undefined
            return <div key={nova ? "nova" : tabela.linhas[onde]!.id} role="row" aria-rowindex={i + 2} className="absolute left-0 grid w-full border-b border-line/50 text-[13px]" style={{ ...molde, top: i * ALTURA, height: ALTURA }}>
              <span data-l={i} data-c={-1} className={cx("sticky left-0 z-10 flex cursor-default items-center justify-end border-r border-line bg-surface pr-2 text-[11.5px] text-muted tabular-nums select-none", i >= l1 && i <= l2 && focada && "text-text")}>{nova ? <Plus size={12} aria-hidden /> : onde + 1}</span>
              {colunas.map((x, k) => {
                const calc = calculadas.get(x.id), v: Valor = nova ? null : calc?.valores[onde] ?? null, falha = v instanceof Falha, sobre = !nova && !!x.formula && !!calc?.porCima.includes(onde)
                const dentro = i >= l1 && i <= l2 && k >= c1 && k <= c2 && focada, ativa = i === l && k === c && focada
                return <span key={x.id} role="gridcell" data-l={i} data-c={k} aria-selected={dentro || undefined} title={falha ? textoDoErro(v, resultado) : undefined}
                  className={cx("relative flex items-center overflow-hidden border-r border-line/50 px-2 whitespace-nowrap select-none", ehNumero(calc) ? "justify-end tabular-nums" : "", x.formula ? "text-text" : typeof v === "number" ? "text-(--blue)" : "", dentro && !ativa && "bg-accent-soft", sobre && "text-warn")}>
                  <span className="truncate">{falha ? (calc?.erro ? <span className="text-muted">—</span> : <span className="text-[11.5px] text-err">{textoDoErro(v, resultado)}</span>) : calc ? escreverCelula(v, calc, escrita, casas.get(x.id)) : ""}</span>
                  {sobre && <i aria-hidden className="absolute top-0 right-0 border-t-[7px] border-l-[7px] border-t-warn border-l-transparent" />}
                </span>
              })}
              <span />
            </div>
          })}
          {coluna && <input ref={celula} value={texto ?? ""} aria-label={t("calc.cellOf", { coluna: coluna.nome, linha: naLinha + 1 })} data-testid="celula" spellCheck={false} autoComplete="off"
            onChange={(e) => { const v = e.target.value; if (texto === null && v.startsWith("=")) { abrirFormula(coluna.id, v.slice(1) || " "); return } if (texto === null) marcarNovo(true); escrever(v) }}
            onKeyDown={teclar} onCopy={levar} onCut={(e) => { if (levar(e)) apagar() }} onPaste={trazer} onFocus={() => focar(true)} onBlur={(e) => { if (texto !== null) guardar(); if (!e.relatedTarget?.closest("[data-da-tabela]")) focar(false) }}
            className={cx("absolute z-10 box-border border-2 border-accent bg-panel px-1.5 text-[13px] outline-none", !focada && "opacity-0", texto === null && "pointer-events-none !bg-transparent text-transparent caret-transparent", ehNumero(daCelula) && "text-right tabular-nums")}
            style={{ left: esquerda(c), top: l * ALTURA, width: texto === null ? larguras[c]! + 1 : Math.max(larguras[c]! + 1, Math.min(420, texto.length * 7.6 + 24)), height: ALTURA + 1 }} />}
        </div>
        <div role="row" className="sticky bottom-0 z-20 grid border-t border-line bg-surface text-[13px]" style={{ ...molde, height: ALTURA + 1 }} data-testid="totais">
          <span className="sticky left-0 z-10 grid place-items-center border-r border-line bg-surface text-muted"><Sigma size={13} aria-hidden /></span>
          {colunas.map((x) => {
            const calc = calculadas.get(x.id), v = numeros.get(x.id)!.length || x.total === "contar" ? calc?.total ?? null : null, qual = x.total
            return <label key={x.id} title={t("calc.changeTotal")} className="relative flex items-center justify-end gap-1.5 overflow-hidden border-r border-line/50 px-2 hover:bg-surface-2">
              {v !== null && qual && qual !== "soma" && qual !== "nenhum" && <span className="truncate text-[11px] text-muted">{t(`calc.total.${qual}`)}</span>}
              <strong className="truncate tabular-nums">{v instanceof Falha ? <span className="text-[11.5px] text-err">{textoDoErro(v, resultado)}</span> : calc && v !== null ? (qual === "contar" ? escreverNumero(v as number, escrita, 0) : escreverCelula(v, calc, escrita, casas.get(x.id))) : ""}</strong>
              <select value={qual ?? ""} aria-label={t("calc.totalOf", { nome: x.nome })} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => { const novo = e.target.value as Total | ""; mudar((o) => ({ ...o, colunas: o.colunas.map((q) => { if (q.id !== x.id) return q; const { total: _, ...resto } = q; return { ...resto, ...(novo ? { total: novo } : {}) } }) })) }} className="absolute inset-0 cursor-pointer opacity-0">
                <option value="">{t("calc.auto")}</option>{TOTAIS.map((o) => <option key={o} value={o}>{t(`calc.total.${o}`)}</option>)}</select>
            </label>
          })}
          <span />
        </div>
      </div>
    </div>
    <footer data-da-tabela className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-2.5 py-1 text-[12.5px] text-muted tabular-nums">
      <span className="flex items-center gap-1">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={porLinha} disabled={filtrada} className="flex h-6 items-center gap-1 rounded px-1.5 hover:bg-surface-2 hover:text-text disabled:opacity-40"><Rows3 size={13} aria-hidden />{t("calc.insertRow")}</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={tirarLinhas} disabled={vista[l1] === undefined} className="flex h-6 items-center gap-1 rounded px-1.5 hover:bg-surface-2 hover:text-err disabled:opacity-40"><X size={13} aria-hidden />{t("calc.deleteRows", { count: Math.max(1, Math.min(l2, vista.length - 1) - l1 + 1) })}</button>
      </span>
      {valor instanceof Falha && !daCelula?.erro ? <span className="text-err" role="status">{textoDoErro(valor, resultado)}</span> : porCima && <span className="flex items-center gap-2 text-warn">{t("calc.overridden")}<Botao className="!h-6" onMouseDown={(e) => e.preventDefault()} onClick={apagar}>{t("calc.backToFormula")}</Botao></span>}
      {escolhidos.length > 1 && <span className="ml-auto flex gap-4" data-testid="soma-da-selecao"><span>{t("calc.total.soma")} <strong className="text-text">{conta(soma)}</strong></span><span>{t("calc.total.media")} <strong className="text-text">{conta(soma / escolhidos.length)}</strong></span>
        <span>{t("calc.total.minimo")} <strong className="text-text">{conta(escolhidos.reduce((a, b) => Math.min(a, b)))}</strong></span><span>{t("calc.total.maximo")} <strong className="text-text">{conta(escolhidos.reduce((a, b) => Math.max(a, b)))}</strong></span><span>{t("calc.total.contar")} <strong className="text-text">{escolhidos.length}</strong></span></span>}
    </footer>
  </section>
})

/** A barra de cima: a fórmula da coluna em que se está, ou o que está digitado na célula. */
function BarraDaFormula({ tabela, coluna, calculada, resultado, tabelas, campo, cor, escrevendo, rascunhar, guardar, abrir, valor }: {
  tabela: TabelaDoCaderno; coluna: ColunaDeTabela | undefined; calculada: ColunaCalculada | undefined; resultado: Resultado; tabelas: readonly TabelaDoCaderno[]; campo: RefObject<CampoDeContaRef | null>; cor: ReturnType<typeof useCorDosNomes>
  escrevendo: Rascunho | null; rascunhar: (r: Rascunho | null) => void; guardar: () => void; abrir: (coluna: string) => void; valor?: string | undefined
}) {
  const { t } = useTranslation(), escrita = useEscrita()
  if (!coluna) return null
  const amostra = calculada?.valores.find((v) => typeof v === "number")
  return <div className="flex min-h-10 items-center gap-2.5 border-b border-line px-3 py-1 text-[13px]">
    <span className="shrink-0 font-semibold text-(--teal)">{coluna.nome}</span><span className="text-muted">=</span>
    {escrevendo ? <>
      <CampoDeConta key={escrevendo.coluna} ref={campo} valor={escrevendo.texto.trimStart()} mudar={(texto) => rascunhar({ ...escrevendo, texto })} resultado={resultado} tabelas={tabelas} dona={tabela} menos={coluna.id} rotulo={t("calc.formulaOf", { nome: coluna.nome })} dica={t("calc.formulaHint")} testid="editor-da-formula"
        aoTeclar={(e) => { if (e.key === "Enter") { e.preventDefault(); guardar() } if (e.key === "Escape") { e.preventDefault(); rascunhar(null) } }} aoSair={guardar} />
      {typeof amostra === "number" && calculada && !calculada.erro && <span className="shrink-0 text-muted tabular-nums">{t("calc.firstRow")} <strong className="text-text">{emTexto(amostra, calculada.u, calculada.tipo, escrita)}</strong></span>}
      {calculada?.erro && calculada.erro.chave !== "unfinished" && calculada.erro.chave !== "empty" && <span className="max-w-[45%] truncate text-muted" role="status">{textoDoErro(calculada.erro, resultado)}</span>}
    </> : coluna.formula ? <button type="button" onClick={() => abrir(coluna.id)} title={t("calc.editFormula")} data-testid="formula-da-coluna" className="min-w-0 flex-1 cursor-text overflow-x-auto rounded px-1 text-left hover:bg-surface"><ContaBonita texto={mostrarExpressao(coluna.formula, escrita)} cor={cor} className="!text-[16px]" /></button>
      : <><span className="min-w-0 flex-1 truncate">{valor || <span className="text-muted">{t("calc.typedColumn")}</span>}</span><button type="button" onClick={() => abrir(coluna.id)} className="flex h-6 shrink-0 items-center gap-1 rounded border border-line px-2 text-[12px] text-muted hover:border-accent hover:text-text"><Sigma size={12} aria-hidden />{t("calc.addFormula")}</button></>}
  </div>
}
