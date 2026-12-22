/**
 * Um caderno aberto: à esquerda as contas, uma por linha; à direita os estudos delas, em matriz e em curva.
 * Tudo se refaz enquanto se digita, e o caderno se guarda sozinho.
 */
import { ArrowRight, ChevronLeft, ClipboardPaste, CloudAlert, CloudCheck, FileSpreadsheet, FolderOpen, Grid3x3, Loader2, Redo2, RotateCcw, Table2, Undo2 } from "lucide-react"
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels"

import { Botao, BotaoIcone, cx, Vazio } from "@/components/ui"
import { calcular, nomesDe, numeroDe, type ColunaDeTabela, type LinhaDeConta, type TabelaDoCaderno } from "@/lib/calculo/caderno"
import { estudoSugerido, matrizDe, type Estudo, type Fonte } from "@/lib/calculo/estudo"
import { planilhaDoCaderno, type Rotulos } from "@/lib/calculo/excel/planilha"
import { nomeDaFuncao } from "@/lib/calculo/funcoes"
import { lerFormula, nomeDeFormula } from "@/lib/calculo/ler"
import { guardarFormula, guardarLinha, lerLinha, trocarNumero } from "@/lib/calculo/linha"
import { nomeLivre, pareceTabela, renomearColuna, renomearTabela, resumirPor, tabelaDeCelulas } from "@/lib/calculo/tabela"
import { textoDaUnidade } from "@/lib/calculo/unidades"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { lerPlanilha } from "@/modules/formula-studio/lib/planilha"
import { vistaDaArea } from "@/modules/inicio/areas"
import { mensagemDoErro } from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { Balao, NomeBonito, useEscrita } from "./comum"
import { Contas, type Edicao } from "./Contas"
import type { CampoDeContaRef } from "./ContaBonita"
import { baixarPlanilha, novoId, useAtualizarLista, useCadernos, type Bloco } from "./dados"
import { definirResumo, ficarComEsta, salvarAgora, useCaderno, type Situacao } from "./estado"
import { BlocoDeEstudo, nomeDaConta } from "./Estudo"
import { MiniMatriz } from "./Matriz"
import { contaPrincipal, resumoDe } from "./resumo"
import { BlocoDeTabela, type Rascunho } from "./Tabela"

function Guardado({ situacao }: { situacao: Situacao }) {
  const { t } = useTranslation(), abrir = useCaderno((s) => s.abrir), id = useCaderno((s) => s.aberto?.id)
  if (situacao === "conflito") return <span role="alert" className="flex items-center gap-2 text-[12.5px] text-warn">{t("calc.conflict")}
    <Botao onClick={() => { if (id) { useCaderno.setState({ situacao: "salvo" }); void abrir(id) } }}>{t("calc.openTheirs")}</Botao><Botao onClick={() => void ficarComEsta()}>{t("calc.keepMine")}</Botao></span>
  const [Icone, chave] = situacao === "falhou" ? [CloudAlert, "calc.notSaved"] as const : situacao === "salvo" ? [CloudCheck, "calc.saved"] as const : [Loader2, "calc.saving"] as const
  return <span role="status" data-testid="situacao-do-caderno" data-situacao={situacao} className={cx("flex items-center gap-1.5 text-[12px]", situacao === "falhou" ? "text-warn" : "text-muted")}><Icone size={15} aria-hidden className={cx(situacao === "salvando" && "animate-spin")} />{t(chave)}</span>
}

/** A pasta de um caderno: uma das que já existem ou uma nova. */
export function EscolherPasta({ pasta, mudar, className }: { pasta: string; mudar: (p: string) => void; className?: string }) {
  const { t } = useTranslation(), { data } = useCadernos(), [nova, escrever] = useState("")
  const pastas = [...new Set((data ?? []).map((c) => c.pasta).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  return <Balao rotulo={t("calc.folder")} lado="esquerda" className="w-60" botao={({ aberto, alternar }) => <button type="button" aria-expanded={aberto} onClick={alternar} className={cx("flex h-7 items-center gap-1.5 rounded px-2 text-[12.5px] text-muted hover:bg-surface-2 hover:text-text", className)}>
    <FolderOpen size={14} aria-hidden />{pasta || t("calc.noFolder")}</button>}>
    {(fechar) => <form onSubmit={(e) => { e.preventDefault(); if (nova.trim()) { mudar(nova.trim()); escrever(""); fechar() } }}>
      {["", ...pastas].map((p) => <button key={p} type="button" aria-pressed={p === pasta} onClick={() => { mudar(p); fechar() }} className={cx("block w-full rounded px-2 py-1 text-left hover:bg-accent-soft", p === pasta && "font-semibold", !p && "text-muted")}>{p || t("calc.noFolder")}</button>)}
      <input value={nova} onChange={(e) => escrever(e.target.value)} maxLength={80} placeholder={t("calc.newFolder")} aria-label={t("calc.newFolder")} className="mt-1.5 h-8 w-full rounded border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent" />
    </form>}
  </Balao>
}

/** Antes do primeiro estudo: o que um clique monta, já com as cores de verdade. */
function SugestaoDeEstudo({ fonte, principal, montar, sozinha }: { fonte: Fonte; principal: string | undefined; montar: (e: Estudo) => void; /** Não há mais nada desse lado: explica para que ele serve. */ sozinha: boolean }) {
  const { t } = useTranslation()
  const sugestao = useMemo(() => { const e = principal ? estudoSugerido("sugestao", principal, fonte) : null, m = e && matrizDe(e, fonte); return e && m && m.menor !== m.maior ? { e, m } : null }, [principal, fonte])
  const nome = (id: string) => <strong className="text-text"><NomeBonito nome={nomeDeFormula(fonte.base.contas.get(id)?.nome ?? "")} /></strong>
  if (!sugestao) return sozinha && <div className="grid min-h-80 flex-1 place-items-center rounded-[9px] border-[1.5px] border-dashed border-line p-8 text-center">
    <div className="max-w-md"><Grid3x3 size={30} strokeWidth={1.4} aria-hidden className="mx-auto mb-3 text-muted" /><p className="text-[14px] font-semibold">{t("calc.studiesHere")}</p><p className="mt-1.5 text-[13px] leading-relaxed text-muted">{t("calc.studiesHelp")}</p></div></div>
  const { e, m } = sugestao
  return <button type="button" data-testid="sugestao-de-estudo" onClick={() => montar({ ...e, id: novoId() })} className="group flex w-full items-center gap-6 rounded-[9px] border-[1.5px] border-dashed border-line bg-panel/50 p-5 text-left hover:border-accent hover:bg-panel">
    <MiniMatriz matriz={m} className="h-32 w-52 shrink-0 opacity-80 group-hover:opacity-100" />
    <span className="min-w-0"><span className="block text-[15px] font-semibold">{t("calc.suggestTitle", { nome: nomeDaConta(fonte.base.contas.get(e.resultado)) })}</span>
      <span className="mt-1.5 block text-[13px] leading-relaxed text-muted">{t("calc.suggestWith")} {nome(e.linhas.conta)}{e.colunas && <> {t("calc.and")} {nome(e.colunas.conta)}</>}. {t("calc.suggestWhy", { count: e.colunas ? 2 : 1 })}</span>
      <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent">{t("calc.buildStudy")}<ArrowRight size={15} aria-hidden /></span></span>
  </button>
}

const MAIS = "flex h-10 min-w-44 flex-1 items-center justify-center gap-2 rounded-[9px] border border-dashed border-line text-[13px] text-muted hover:border-accent hover:text-text disabled:opacity-50"

const temMudanca = (a: readonly LinhaDeConta[], b: readonly LinhaDeConta[]) => a !== b && a.some((l) => { const antes = b.find((x) => x.id === l.id); return !!antes && antes.texto !== l.texto })

function Mesa() {
  const { t } = useTranslation(), escrita = useEscrita(), avisar = useMensagens((s) => s.avisar), irPara = useEstacao((s) => s.irPara)
  const { aberto, conteudo, referencia, passado, futuro, situacao, mudar, identificar, desfazer, refazer, compararDaqui } = useCaderno()
  const [edicao, editar] = useState<Edicao | null>(null), direita = useRef<HTMLDivElement>(null), registrar = useComandos((s) => s.registrar)
  const [nome, escreverNome] = useState<string | null>(null), [rascunho, rascunhar] = useState<Rascunho | null>(null), campo = useRef<CampoDeContaRef>(null)

  const guardadas = useMemo(() => conteudo.blocos.filter((b): b is TabelaDoCaderno => b.tipo === "tabela"), [conteudo.blocos])
  const nomes = useMemo(() => nomesDe(conteudo.contas, guardadas), [conteudo.contas, guardadas])
  // A fórmula que se está escrevendo já enche a coluna; pela metade, vale a última que fechou.
  const ultima = useRef("")
  const tabelas = useMemo(() => {
    if (!rascunho) { ultima.current = ""; return guardadas }
    const formula = guardarFormula(rascunho.texto, escrita, nomes)
    try { if (formula) { lerFormula(formula); ultima.current = formula } } catch { /* ainda falta um pedaço */ }
    return ultima.current ? guardadas.map((t) => (t.id === rascunho.tabela ? { ...t, colunas: t.colunas.map((c) => (c.id === rascunho.coluna ? { ...c, formula: ultima.current } : c)) } : t)) : guardadas
  }, [guardadas, rascunho, escrita, nomes])
  // A linha aberta vale enquanto se escreve: o resultado dela e tudo o que depende dela já acompanham.
  const contas = useMemo(() => (edicao ? conteudo.contas.map((l) => (l.id === edicao.id ? { ...l, texto: guardarLinha(edicao.texto, escrita, nomes) } : l)) : conteudo.contas), [conteudo.contas, edicao, escrita, nomes])
  const base = useMemo(() => calcular(contas, tabelas, { escrita }), [contas, tabelas, escrita])
  const antes = useMemo(() => calcular(referencia.contas, referencia.blocos.filter((b): b is TabelaDoCaderno => b.tipo === "tabela"), { escrita }), [referencia, escrita])
  const fonte = useMemo<Fonte>(() => ({ contas, tabelas, opcoes: { escrita }, base }), [contas, tabelas, escrita, base]), semPressa = useDeferredValue(fonte)

  useEffect(() => registrar({ desfazer, refazer, salvar: () => void salvarAgora() }), [registrar, desfazer, refazer])
  const id = aberto?.id
  useEffect(() => { if (id) definirResumo(id, () => resumoDe({ ...conteudo, contas }, base, escrita)) }, [id, conteudo, contas, base, escrita])

  const mudarBloco = useCallback((id: string, f: (b: Estudo) => Estudo) => mudar((c) => ({ ...c, blocos: c.blocos.map((b) => (b.id === id && b.tipo === "estudo" ? f(b) : b)) })), [mudar])
  const remover = useCallback((id: string) => mudar((c) => ({ ...c, blocos: c.blocos.filter((b) => b.id !== id) })), [mudar])
  const por = (b: Bloco) => {
    mudar((c) => ({ ...c, blocos: [...c.blocos, b] }))
    requestAnimationFrame(() => direita.current?.querySelector(`[data-bloco="${b.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }))
  }
  const nomeDeTabela = () => nomeLivre(t("calc.tableDefault"), [...guardadas.map((x) => x.nome), ...conteudo.contas.flatMap((l) => { const x = lerLinha(l.texto); return x.tipo === "conta" && x.nome ? [x.nome] : [] })])
  const novaTabela = () => por({ id: novoId(), tipo: "tabela", nome: nomeDeTabela(), colunas: ["item", "amount", "value"].map((c) => ({ id: novoId(), nome: t(`calc.start.${c}`) })), linhas: [1, 2, 3].map(() => ({ id: novoId(), v: {} })) })
  const resumir = (x: TabelaDoCaderno, c: ColunaDeTabela) => por(resumirPor(x, base.tabelas.get(x.id)?.colunas ?? new Map(), c, nomeLivre(t("calc.groupName", { nome: c.nome }), guardadas.map((o) => o.nome)), t("calc.total.contar"), novoId))
  function colarTabela(texto: string): boolean {
    if (!pareceTabela(texto)) return false
    try { por(tabelaDeCelulas(lerPlanilha(texto.replace(/\r?\n$/, "")), nomeDeTabela(), escrita, novoId, (n) => t("calc.column", { n }))) } catch (erro) { avisar("erro", (erro as Error).message) }
    return true
  }
  const doExcel = () => void (navigator.clipboard?.readText() ?? Promise.reject(new Error("sem"))).then((texto) => { if (!colarTabela(texto)) avisar("info", t("calc.nothingCopied")) }, () => avisar("info", t("calc.pasteByKey")))
  const mudarTabela = useCallback((id: string, f: (x: TabelaDoCaderno) => TabelaDoCaderno, junta?: string) => mudar((c) => { const blocos = c.blocos.map((b) => (b.id === id && b.tipo === "tabela" ? f(b) : b)); return blocos.every((b, i) => b === c.blocos[i]) ? c : { ...c, blocos } }, junta && `${id} ${junta}`), [mudar])
  /** Uma conta aberta à espera de um valor recebe a coluna: somada, ou inteira dentro de uma função. */
  const apontar = useCallback((x: TabelaDoCaderno, c: ColunaDeTabela) => {
    const aberta = campo.current
    if (!aberta?.esperaValor()) return false
    const coluna = `${nomeDeFormula(x.nome)}.${nomeDeFormula(c.nome)}`
    aberta.inserir(aberta.dentroDeFuncao() ? coluna : `${nomeDaFuncao("soma", escrita === "en")}(${coluna})`)
    return true
  }, [escrita])
  const estudar = (resultado: string) => {
    const e = estudoSugerido(novoId(), resultado, fonte)
    if (e) por(e)
    else avisar("info", t("calc.nothingToVary", { nome: nomeDaConta(base.contas.get(resultado)) }))
  }
  const usar = useCallback((valores: ReadonlyMap<string, number>) => {
    const { contas: agora } = calcular(useCaderno.getState().conteudo.contas, tabelas, { escrita })
    mudar((c) => ({ ...c, contas: c.contas.map((l) => { const v = valores.get(l.id), d = agora.get(l.id); return v === undefined || !d || numeroDe(d) === v ? l : { ...l, texto: trocarNumero(l.texto, v, textoDaUnidade(d.u)) } }) }))
  }, [mudar, tabelas, escrita])

  const [baixando, marcarBaixa] = useState(false)
  async function baixar() {
    if (!aberto) return
    marcarBaixa(true)
    try {
      const rotulos = Object.fromEntries((["contas", "nome", "valor", "unidade", "conta", "estudo", "total"] as const).map((k) => [k, t(`calc.sheet.${k}`)])) as unknown as Rotulos
      const planilha = planilhaDoCaderno(aberto.nome, { contas, blocos: conteudo.blocos.map((b) => tabelas.find((x) => x.id === b.id) ?? b) }, base, escrita, rotulos)
      baixarArquivo(await baixarPlanilha(planilha), `${aberto.nome.replace(/[\\/:*?"<>|]+/g, " ").trim() || "caderno"}.xlsx`)
      if (planilha.semFormula.length) avisar("info", t("calc.xlsx.someAsValue", { count: planilha.semFormula.length, nomes: planilha.semFormula.slice(0, 4).join(", ") }))
    } catch (erro) {
      avisar("erro", mensagemDoErro(erro))
    } finally {
      marcarBaixa(false)
    }
  }

  if (!aberto) return null
  const mudou = temMudanca(conteudo.contas, referencia.contas), principal = contaPrincipal({ ...conteudo, contas }, base)
  return <div className="flex h-full flex-col" data-testid="caderno" onPaste={(e) => { if (!(e.target as Element).closest("input, textarea") && colarTabela(e.clipboardData.getData("text/plain"))) e.preventDefault() }}>
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
      <BotaoIcone rotulo={t("calc.allNotebooks")} onClick={() => irPara(vistaDaArea("calculos"))}><ChevronLeft size={18} /></BotaoIcone>
      <input value={nome ?? aberto.nome} aria-label={t("calc.notebookName")} data-testid="nome-do-caderno" maxLength={120} onChange={(e) => escreverNome(e.target.value)} onFocus={(e) => e.target.select()}
        onBlur={() => { if (nome?.trim() && nome.trim() !== aberto.nome) identificar({ nome: nome.trim() }); escreverNome(null) }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") escreverNome(null) }}
        className="h-8 w-[min(26rem,34vw)] rounded border border-transparent bg-transparent px-2 text-[15px] font-semibold outline-none hover:border-line focus:border-accent focus:bg-surface" />
      <EscolherPasta pasta={aberto.pasta} mudar={(pasta) => identificar({ pasta })} />
      <Guardado situacao={situacao} />
      <span className="ml-auto flex items-center gap-1">
        {mudou && <span className="mr-2 flex items-center gap-1.5 text-[12.5px] text-warn" data-testid="mudancas">{t("calc.changedValues")}
          <Botao onClick={() => mudar((c) => ({ ...c, contas: c.contas.map((l) => referencia.contas.find((x) => x.id === l.id) ?? l) }))}><RotateCcw size={13} aria-hidden />{t("calc.backToStart")}</Botao>
          <Botao onClick={compararDaqui}>{t("calc.compareFromHere")}</Botao></span>}
        <Botao className="mr-1" disabled={baixando || !conteudo.contas.length && !conteudo.blocos.length} onClick={() => void baixar()}><FileSpreadsheet size={14} aria-hidden />{t("calc.xlsx.download")}</Botao>
        <BotaoIcone rotulo={t("shell.undo")} atalho="Ctrl+Z" disabled={!passado.length} onClick={desfazer}><Undo2 size={16} /></BotaoIcone>
        <BotaoIcone rotulo={t("shell.redo")} atalho="Ctrl+Y" disabled={!futuro.length} onClick={refazer}><Redo2 size={16} /></BotaoIcone>
      </span>
    </header>
    <PanelGroup direction="horizontal" autoSaveId="gbenger-studio:caderno" className="min-h-0 flex-1">
      <Panel id="contas" order={1} defaultSize={37} minSize={24} className="min-w-0">
        <div className="h-full overflow-y-auto p-3"><div className="rounded-[9px] border border-line bg-panel px-2.5 pt-1.5 pb-2">
          <Contas campo={campo} contas={conteudo.contas} nomes={nomes} resultado={base} referencia={antes} tabelas={tabelas} edicao={edicao} editar={editar} mudar={mudar} estudar={estudar} fonte={fonte} />
        </div></div>
      </Panel>
      <PanelResizeHandle aria-label={t("calc.resize")} className="w-px bg-line transition-colors hover:bg-accent data-[resize-handle-state=drag]:bg-accent" />
      <Panel id="estudos" order={2} minSize={30} className="min-w-0">
        <div ref={direita} className="flex h-full flex-col gap-3 overflow-y-auto p-3">
          {conteudo.blocos.map((b) => <div key={b.id} data-bloco={b.id}>{b.tipo === "estudo" ? <BlocoDeEstudo estudo={b} fonte={semPressa} mudar={(f) => mudarBloco(b.id, f)} usar={usar} remover={() => remover(b.id)} />
            : <BlocoDeTabela tabela={tabelas.find((x) => x.id === b.id) ?? b} calculada={base.tabelas.get(b.id)} resultado={base} tabelas={tabelas} nomes={nomes} rascunho={rascunho} rascunhar={rascunhar} mudar={(f, junta) => mudarTabela(b.id, f, junta)}
                renomear={(n) => mudar((c) => renomearTabela(c, b.id, n))} renomearColuna={(id, n) => mudar((c) => renomearColuna(c, b.id, id, n))} remover={() => remover(b.id)} apontar={apontar} resumir={resumir} />}</div>)}
          {!conteudo.blocos.some((b) => b.tipo === "estudo") && <SugestaoDeEstudo fonte={semPressa} principal={principal?.id} montar={por} sozinha={!conteudo.blocos.length} />}
          <div className="flex shrink-0 flex-wrap gap-2">
            {conteudo.blocos.some((b) => b.tipo === "estudo") && <button type="button" onClick={() => principal && estudar(principal.id)} disabled={!principal} className={MAIS}><Grid3x3 size={15} aria-hidden />{t("calc.anotherStudy")}</button>}
            <button type="button" onClick={novaTabela} className={MAIS}><Table2 size={15} aria-hidden />{t("calc.newTable")}</button>
            <button type="button" onClick={doExcel} className={MAIS}><ClipboardPaste size={15} aria-hidden />{t("calc.pasteExcel")}</button>
          </div>
        </div>
      </Panel>
    </PanelGroup>
  </div>
}

export function PaginaDoCaderno() {
  const { t } = useTranslation(), id = useEstacao((s) => s.caderno), irPara = useEstacao((s) => s.irPara), abertoId = useCaderno((s) => s.aberto?.id), abrir = useCaderno((s) => s.abrir)
  const [erro, falhar] = useState<string | null>(null), atualizar = useAtualizarLista(), relista = useRef(atualizar)
  relista.current = atualizar
  // Sem caderno escolhido, a lista deles é a primeira tela da área.
  useEffect(() => { if (!id) irPara(vistaDaArea("calculos")) }, [id, irPara])
  useEffect(() => {
    if (!id || abertoId === id) return
    let vale = true
    falhar(null)
    abrir(id).catch((e: unknown) => { if (vale) falhar(mensagemDoErro(e)) })
    return () => { vale = false }
  }, [id, abertoId, abrir])
  // Ao sair ou esconder a janela, o que falta gravar vai já.
  useEffect(() => {
    const guardar = () => { if (document.visibilityState === "hidden") void salvarAgora() }
    const avisar = (e: BeforeUnloadEvent) => { if (useCaderno.getState().situacao !== "salvo") { void salvarAgora(); e.preventDefault() } }
    document.addEventListener("visibilitychange", guardar)
    window.addEventListener("beforeunload", avisar)
    return () => { document.removeEventListener("visibilitychange", guardar); window.removeEventListener("beforeunload", avisar); void salvarAgora().then(() => relista.current()) }
  }, [])
  if (erro) return <Vazio titulo={erro}><Botao onClick={() => irPara(vistaDaArea("calculos"))}>{t("calc.allNotebooks")}</Botao></Vazio>
  return id && abertoId === id ? <Mesa key={id} /> : <Vazio titulo={t("calc.opening")} />
}
