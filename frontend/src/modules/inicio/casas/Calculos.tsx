/**
 * A tela dos Cálculos começa pela conta: digitou, o resultado aparece ali mesmo, e o Enter a abre num
 * caderno. Embaixo, os cadernos guardados e os começos prontos, de vários assuntos.
 */
import { ArrowRight, Copy, CopyPlus, FilePlus2, NotebookPen, Shapes, Trash2, Undo2 } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone, cx } from "@/components/ui"
import { calcular, type TabelaDoCaderno } from "@/lib/calculo/caderno"
import { faltaPreencher } from "@/lib/calculo/bonita"
import { escreverValor } from "@/lib/calculo/escrever"
import { nomeDeFormula } from "@/lib/calculo/ler"
import { guardarLinha } from "@/lib/calculo/linha"
import { Falha } from "@/lib/calculo/valores"
import { quando } from "@/lib/quando"
import { AbrirPlanilha } from "@/modules/calculos/AbrirPlanilha"
import { BarraDaConta } from "@/modules/calculos/BarraDaConta"
import { EscolherPasta } from "@/modules/calculos/Caderno"
import { textoDoErro, useEscrita } from "@/modules/calculos/comum"
import { CampoDeConta, ContaBonita, semCor, type CampoDeContaRef } from "@/modules/calculos/ContaBonita"
import { abrirCaderno, criarCaderno, excluirCaderno, lerConteudo, mudarCaderno, novoId, restaurarCaderno, useAtualizarLista, useCadernos, type CadernoNaLista, type Conteudo } from "@/modules/calculos/dados"
import { salvarAgora, useCaderno } from "@/modules/calculos/estado"
import { MiniMatriz } from "@/modules/calculos/Matriz"
import { copiarConteudo, modelosProntos } from "@/modules/calculos/modelos"
import { nomeDaPrimeira, resumoDe } from "@/modules/calculos/resumo"
import { mensagemDoErro } from "@/services/api"
import { motivoDeBloqueio } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { combina } from "../areas"
import { ComIndice, Titulo } from "../pecas"
import type { Casa } from "./tipos"

/** Cria o caderno no servidor e já o abre, sem ler de volta. */
function useNovoCaderno() {
  const { t } = useTranslation(), escrita = useEscrita(), avisar = useMensagens((s) => s.avisar), abrirNaTela = useEstacao((s) => s.abrirCaderno), atualizar = useAtualizarLista(), [criando, marcar] = useState(false)
  const criar = async (nome: string, conteudo: Conteudo) => {
    if (criando) return
    marcar(true)
    try {
      await salvarAgora()
      const caderno = await criarCaderno((nome || t("calc.newName")).slice(0, 120), conteudo, resumoDe(conteudo, calcular(conteudo.contas, conteudo.blocos.filter((b): b is TabelaDoCaderno => b.tipo === "tabela"), { escrita }), escrita))
      useCaderno.getState().carregar(caderno)
      abrirNaTela(caderno.id)
      void atualizar()
    } catch (erro) {
      avisar("erro", mensagemDoErro(erro))
    } finally {
      marcar(false)
    }
  }
  return { criar, criando }
}

const EXEMPLOS = { "pt-BR": ["R$ 350-15%", "15 kW/1750 rpm em N·m", "25 °C em °F", "22/12/2026+45 dias", "raiz(3^2+4^2)", "850 km/(11 km/L)*R$ 6,19/L"], en: ["$ 350-15%", "15 kW/1750 rpm in N·m", "25 °C in °F", "22/12/2026+45 days", "sqrt(3^2+4^2)", "850 km/(11 km/L)*$ 1.10/L"], neutra: [] } as const

function ContaRapida({ criar, criando }: ReturnType<typeof useNovoCaderno>) {
  const { t } = useTranslation(), escrita = useEscrita(), avisar = useMensagens((s) => s.avisar), campo = useRef<CampoDeContaRef>(null), [texto, escrever] = useState("")
  const resultado = useMemo(() => calcular([{ id: "rapida", texto: guardarLinha(texto, escrita) }], [], { escrita }), [texto, escrita]), conta = resultado.contas.get("rapida")
  const falha = conta?.erro ?? (conta?.valor instanceof Falha ? conta.valor : undefined), escrito = conta && !falha ? escreverValor(conta.valor, conta.u, conta.tipo, escrita) : null
  const calada = !texto.trim() || !falha || falha.chave === "unfinished" || falha.chave === "empty" || faltaPreencher(texto, escrita)
  const abrir = () => { if (texto.trim()) void criar(nomeDaPrimeira(texto, escrita), { contas: [{ id: novoId(), texto: guardarLinha(texto, escrita) }], blocos: [] }) }
  return <section className="rounded-[9px] border bg-panel px-5 pt-3.5 pb-4" style={{ borderColor: "color-mix(in srgb, var(--cor) 55%, var(--line))" }}>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><h2 className="text-[14px] font-semibold">{t("calc.typeOne")}</h2><BarraDaConta campo={campo} className="ml-auto" /></div>
    <div className="mt-2 grid items-center gap-x-6 gap-y-3 rounded-lg border border-line bg-surface px-4 py-2 focus-within:border-(--cor) lg:grid-cols-[minmax(0,1fr)_auto]">
      <CampoDeConta ref={campo} valor={texto} mudar={escrever} resultado={resultado} menos="rapida" rotulo={t("calc.typeOne")} dica={t("calc.typeHint")} testid="conta-rapida" className="conta-grande flex min-h-16 items-center"
        aoTeclar={(e) => { if (e.key === "Enter") { e.preventDefault(); abrir() } }} />
      <output aria-live="polite" data-testid="resultado-rapido" className="flex min-h-10 min-w-40 items-baseline justify-end gap-2 whitespace-nowrap lg:border-l lg:border-line lg:pl-6">
        {escrito?.numero ? <><span className="text-[15px] text-muted">{escrito.antes || "="}</span><span className="text-[30px] leading-none font-semibold tabular-nums">{escrito.numero}</span>{escrito.depois && <span className="text-[16px] text-muted">{escrito.depois}</span>}
            <BotaoIcone rotulo={t("calc.copy")} className="self-center" onMouseDown={(e) => e.preventDefault()} onClick={() => void navigator.clipboard?.writeText(escrito.numero).then(() => avisar("ok", t("calc.copied", { valor: escrito.numero })), () => undefined)}><Copy size={15} /></BotaoIcone></>
          : !calada && <span className="max-w-72 text-right text-[12.5px] whitespace-normal text-muted">{textoDoErro(falha!, resultado)}</span>}
      </output>
    </div>
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12.5px]">
      <span className="text-muted">{t("calc.try")}</span>
      {EXEMPLOS[escrita].map((e) => <button key={e} type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { escrever(e); campo.current?.focar() }} aria-label={e} className="grid min-h-8 place-items-center rounded-md border border-line bg-surface px-2.5 hover:border-(--cor)"><ContaBonita texto={e} cor={semCor} className="!text-[15px]" /></button>)}
      <Botao variante="primario" className="ml-auto h-8 px-3 text-[13px]" disabled={!texto.trim() || criando} onClick={abrir}>{t("calc.openNotebook")}<ArrowRight size={15} aria-hidden /></Botao>
    </div>
  </section>
}

/** As ações de cada caderno ficam apagadas até o mouse chegar na linha. */
const ACAO = "opacity-45 group-hover:opacity-100 focus-visible:opacity-100"

function Lista({ cadernos, filtro, criar }: { cadernos: readonly CadernoNaLista[]; filtro: string; criar: ReturnType<typeof useNovoCaderno>["criar"] }) {
  const { t } = useTranslation(), avisar = useMensagens((s) => s.avisar), abrirNaTela = useEstacao((s) => s.abrirCaderno), atualizar = useAtualizarLista()
  const [pasta, escolher] = useState<string | null>(null), [excluido, marcar] = useState<CadernoNaLista | null>(null)
  const pastas = [...new Set(cadernos.map((c) => c.pasta).filter(Boolean))].sort((a, b) => a.localeCompare(b)), naPasta = pasta !== null && pastas.includes(pasta) ? pasta : null
  const vistos = cadernos.filter((c) => (naPasta === null || c.pasta === naPasta) && combina([c.nome, c.pasta, c.resumo?.nome, c.resumo?.valor].filter(Boolean).join(" "), filtro))
  const fazer = (f: () => Promise<unknown>) => void f().then(() => atualizar(), (erro: unknown) => avisar("erro", mensagemDoErro(erro)))
  if (!vistos.length && !excluido && filtro) return null
  return <section aria-label={t("calc.yours")}>
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <h2 className="mr-2 flex items-center gap-2 text-[13px] font-semibold"><NotebookPen size={15} aria-hidden className="text-muted" />{t("calc.yours")}</h2>
      {pastas.length > 0 && [null, ...pastas].map((p) => <button key={p ?? ""} type="button" aria-pressed={p === naPasta} onClick={() => escolher(p)} className={cx("h-6 rounded-full border px-2.5 text-[12px]", p === naPasta ? "border-(--cor) font-semibold" : "border-line text-muted hover:text-text")}>{p ?? t("calc.all")}</button>)}
      <span className="ml-auto flex items-center gap-2"><AbrirPlanilha criar={criar} /><Botao onClick={() => void criar("", { contas: [], blocos: [] })}><FilePlus2 size={14} aria-hidden />{t("calc.blank")}</Botao></span>
    </div>
    {excluido && <p role="status" className="mb-2 flex items-center gap-3 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px]">{t("calc.deleted", { nome: excluido.nome })}
      <Botao onClick={() => fazer(async () => { await restaurarCaderno(excluido.id); marcar(null) })}><Undo2 size={14} aria-hidden />{t("calc.undoDelete")}</Botao></p>}
    <ul className="overflow-hidden rounded-[9px] border border-line bg-panel" data-testid="lista-de-cadernos">
      {vistos.map((c) => <li key={c.id} className="group flex items-center gap-3 border-b border-line/70 pr-2 pl-3.5 last:border-b-0 hover:bg-surface/60">
        <button type="button" onClick={() => abrirNaTela(c.id)} className="grid min-h-10 min-w-0 flex-1 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7.5rem] items-center gap-4 text-left">
          <span className="truncate text-[13.5px] font-semibold">{c.nome}</span>
          <span className="flex min-w-0 items-baseline gap-2 text-[13px]">{c.resumo && <><span className="truncate text-muted"><ComIndice texto={nomeDeFormula(c.resumo.nome).length > 3 ? c.resumo.nome : nomeDeFormula(c.resumo.nome)} /></span><strong className="ml-auto whitespace-nowrap tabular-nums">{c.resumo.valor}</strong></>}</span>
          <span className="text-right text-[12px] text-muted">{quando(c.atualizado_em)}</span>
        </button>
        <span className="flex w-52 shrink-0 items-center justify-end gap-0.5">
          <EscolherPasta pasta={c.pasta} mudar={(p) => fazer(() => mudarCaderno(c.id, { pasta: p }))} className={cx("max-w-36 overflow-hidden", !c.pasta && ACAO)} />
          <BotaoIcone rotulo={t("calc.duplicate")} className={ACAO} onClick={() => fazer(async () => { const inteiro = await abrirCaderno(c.id); await criarCaderno(t("calc.copyOf", { nome: c.nome }).slice(0, 120), copiarConteudo(lerConteudo(inteiro.conteudo), novoId), c.resumo, c.pasta) })}><CopyPlus size={15} /></BotaoIcone>
          <BotaoIcone rotulo={t("calc.deleteNotebook")} className={ACAO} onClick={() => fazer(async () => { await excluirCaderno(c.id); if (useCaderno.getState().aberto?.id === c.id) useCaderno.setState({ aberto: null }); marcar(c) })}><Trash2 size={15} /></BotaoIcone>
        </span>
      </li>)}
      {!vistos.length && <li className="px-3.5 py-3 text-[13px] text-muted">{t("calc.noneYet")}</li>}
    </ul>
  </section>
}

function Modelos({ filtro, criar }: { filtro: string; criar: ReturnType<typeof useNovoCaderno>["criar"] }) {
  const { t } = useTranslation(), escrita = useEscrita(), modelos = useMemo(() => modelosProntos(escrita), [escrita])
  const vistos = modelos.filter((m) => combina(`${m.nome} ${m.conteudo.contas.map((c) => c.texto).join(" ")}`, filtro))
  if (!vistos.length) return null
  return <section aria-label={t("calc.models")}>
    <Titulo Icone={Shapes}>{t("calc.models")}</Titulo>
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-3" data-testid="modelos">
      {vistos.map((m) => <li key={m.id}><button type="button" onClick={() => void criar(m.nome, copiarConteudo(m.conteudo, novoId))} className="flex h-full w-full flex-col rounded-[9px] border border-line bg-panel px-3.5 pt-3.5 pb-3 text-left hover:border-(--cor) focus-visible:border-(--cor)">
        {m.matriz && <MiniMatriz matriz={m.matriz} className="mb-3 h-24 w-full" />}
        <span className="text-[13px] leading-snug font-semibold">{m.nome}</span>
        {m.resultado && <span className="mt-1 flex items-baseline justify-between gap-2 text-[12.5px]"><span className="truncate text-muted">{m.resultado.nome}</span><strong className="whitespace-nowrap tabular-nums">{m.resultado.valor}</strong></span>}
      </button></li>)}
    </ul>
  </section>
}

export const Calculos: Casa = ({ modulos, filtro }) => {
  const { t } = useTranslation(), novo = useNovoCaderno(), { data, isPending, isError, error } = useCadernos()
  const modulo = modulos.find((m) => m.id === "calculos"), motivo = modulo ? motivoDeBloqueio(modulo) : null
  if (motivo) return <p className="text-muted">{motivo}</p>
  return <>
    {!filtro && <ContaRapida {...novo} />}
    {isError ? <p role="alert" className="text-err">{mensagemDoErro(error)}</p> : isPending ? <p role="status" className="text-muted">{t("calc.loadingList")}</p> : <Lista cadernos={data} filtro={filtro} criar={novo.criar} />}
    <Modelos filtro={filtro} criar={novo.criar} />
  </>
}
