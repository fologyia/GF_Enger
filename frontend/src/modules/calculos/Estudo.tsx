/**
 * Um estudo: como um resultado muda quando um ou dois dados variam. A frase do alto diz o que varia e se
 * muda ali mesmo; embaixo, a matriz e as curvas mostram a mesma coisa, e um clique leva o caderno para lá.
 */
import { ArrowLeftRight, Check, ClipboardCopy, Crosshair, Grid3x3, Plus, Trash2, X } from "lucide-react"
import { memo, useId, useMemo, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { BotaoIcone, cx } from "@/components/ui"
import { numeroDe, type ContaCalculada } from "@/lib/calculo/caderno"
import { casasJuntas, emTexto, escreverNumero } from "@/lib/calculo/escrever"
import { curvasDe, faixaEmVolta, MAIS_PASSOS, matrizDe, oQueMaisPesa, type Estudo, type Fonte, type Variacao } from "@/lib/calculo/estudo"
import { lerNumero, nomeDeFormula, trocarEscrita } from "@/lib/calculo/ler"
import { guardarLinha } from "@/lib/calculo/linha"
import { textoDaUnidade } from "@/lib/calculo/unidades"
import { traduzir } from "@/idioma"
import { useMensagens } from "@/stores/mensagens"

import { NomeBonito, nomeLido, useEscrita } from "./comum"
import { Grafico } from "./Grafico"
import { LegendaDaMatriz, TabelaDaMatriz, type Lugar } from "./Matriz"

export const nomeDaConta = (c: Pick<ContaCalculada, "nome"> | undefined) => (c?.nome ? nomeLido(nomeDeFormula(c.nome)) : traduzir("calc.unnamed"))
const CAMPO = "h-7 rounded border border-line bg-surface px-1.5 text-[13px] outline-none focus:border-accent"

/** Um número que só vale ao sair do campo ou no Enter; as setas andam de passo em passo. */
function CampoNumero({ valor, mudar, rotulo, passo, largura = "w-16", inteiro = false }: { valor: number; mudar: (v: number) => void; rotulo: string; passo: number; largura?: string; inteiro?: boolean }) {
  const escrita = useEscrita(), escrito = escreverNumero(valor, escrita).replace("−", "-"), [texto, escrever] = useState<string | null>(null)
  const guardar = (t: string | null) => { const v = t === null ? null : lerNumero(t, escrita); escrever(null); if (v !== null && v !== valor) mudar(inteiro ? Math.round(v) : v) }
  return <input value={texto ?? escrito} aria-label={rotulo} inputMode="decimal" onChange={(e) => escrever(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => guardar(texto)}
    onKeyDown={(e) => {
      if (e.key === "Enter") guardar(texto)
      if (e.key === "Escape") escrever(null)
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const v = (texto === null ? valor : lerNumero(texto, escrita) ?? valor) + (e.key === "ArrowUp" ? passo : -passo); escrever(null); mudar(Number(v.toPrecision(10))) }
    }} className={cx(CAMPO, largura, "text-right tabular-nums")} />
}

function Escolha({ valor, mudar, rotulo, opcoes, className }: { valor: string; mudar: (v: string) => void; rotulo: string; opcoes: readonly { id: string; nome: string }[]; className?: string }) {
  return <select value={valor} aria-label={rotulo} onChange={(e) => mudar(e.target.value)} className={cx(CAMPO, "max-w-44 cursor-pointer font-semibold", className)}>
    {!opcoes.some((o) => o.id === valor) && <option value={valor}>—</option>}
    {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
  </select>
}

/** "L vai de 2 a 6 m em 9 valores" */
function FraseDaVariacao({ v, mudar, dados, outro, base, antes, depois }: {
  v: Variacao; mudar: (v: Variacao) => void; dados: readonly { id: string; nome: string }[]; outro?: string; base: Fonte["base"]; antes: ReactNode; depois?: ReactNode
}) {
  const { t } = useTranslation(), passo = v.passos > 1 ? Math.abs(v.ate - v.de) / (v.passos - 1) || 1 : Math.abs(v.de) * 0.1 || 1
  const trocarDado = (id: string) => { const d = base.contas.get(id), x = numeroDe(d); if (d && x !== null) mudar({ conta: id, ...faixaEmVolta(x, v.passos, !textoDaUnidade(d.u) && Number.isInteger(x)), un: textoDaUnidade(d.u) }) }
  return <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
    {antes}<Escolha valor={v.conta} mudar={trocarDado} rotulo={t("calc.vary")} opcoes={dados.filter((d) => d.id !== outro)} />
    <span className="text-muted">{t("calc.from")}</span><CampoNumero valor={v.de} mudar={(de) => mudar({ ...v, de })} rotulo={t("calc.rangeFrom")} passo={passo} />
    <span className="text-muted">{t("calc.to")}</span><CampoNumero valor={v.ate} mudar={(ate) => mudar({ ...v, ate })} rotulo={t("calc.rangeTo")} passo={passo} />{v.un && <span className="text-muted">{v.un}</span>}
    <span className="text-muted">{t("calc.in")}</span><CampoNumero valor={v.passos} mudar={(n) => mudar({ ...v, passos: Math.min(MAIS_PASSOS, Math.max(2, n)) })} rotulo={t("calc.howMany")} passo={1} largura="w-11" inteiro /><span className="text-muted">{t("calc.values")}</span>
    {depois}
  </span>
}

/** As colunas que viram curvas: até seis, espalhadas, sempre com a de agora. */
export function colunasDoGrafico(quantas: number, agora: number | undefined, mais = 6): number[] {
  if (quantas <= mais) return Array.from({ length: quantas }, (_, i) => i)
  const escolhidas = new Set(Array.from({ length: mais }, (_, i) => Math.round((i * (quantas - 1)) / (mais - 1))))
  if (agora !== undefined && !escolhidas.has(agora)) {
    const perto = [...escolhidas].filter((i) => i !== 0 && i !== quantas - 1).sort((a, b) => Math.abs(a - agora) - Math.abs(b - agora))[0]
    if (perto !== undefined) escolhidas.delete(perto)
    escolhidas.add(agora)
  }
  return [...escolhidas].sort((a, b) => a - b)
}

export const BlocoDeEstudo = memo(function BlocoDeEstudo({ estudo: e, fonte, mudar, usar, remover }: {
  estudo: Estudo; fonte: Fonte; mudar: (f: (e: Estudo) => Estudo) => void; /** Leva o caderno para estes valores. */ usar: (valores: ReadonlyMap<string, number>) => void; remover: () => void
}) {
  const { t } = useTranslation(), escrita = useEscrita(), titulo = useId(), avisar = useMensagens((s) => s.avisar)
  const [apontado, apontar] = useState<Lugar | null>(null), { base } = fonte
  const alvo = base.contas.get(e.resultado), dadoL = base.contas.get(e.linhas.conta), dadoC = e.colunas && base.contas.get(e.colunas.conta)
  const pesos = useMemo(() => oQueMaisPesa(e.resultado, fonte), [e.resultado, fonte])
  const matriz = useMemo(() => (alvo && dadoL && (!e.colunas || dadoC) ? matrizDe(e, fonte) : null), [e, fonte, alvo, dadoL, dadoC])
  const daMatriz = useMemo(() => (matriz ? colunasDoGrafico(matriz.colunas.length, matriz.agora?.[1]) : []), [matriz])
  const curvas = useMemo(() => (matriz ? curvasDe(e, daMatriz.map((j) => matriz.colunas[j]!), fonte) : null), [e, fonte, matriz, daMatriz])
  const resultados = [...base.contas.values()].filter((c) => !c.dado && c.tipo === "numero" && !c.erro).map((c) => ({ id: c.id, nome: nomeDaConta(c) }))
  // Os dados que mexem neste resultado, do que mais pesa ao que menos pesa.
  const dados = [...pesos.map((p) => p.conta), ...(alvo?.usa ?? []).filter((id) => !pesos.some((p) => p.conta === id) && base.contas.get(id)?.dado && numeroDe(base.contas.get(id)) !== null)].map((id) => ({ id, nome: nomeDaConta(base.contas.get(id)) }))
  const outro = dados.find((d) => d.id !== e.linhas.conta)

  if (!alvo || !dadoL || (e.colunas && !dadoC) || !matriz || !curvas) return <section aria-labelledby={titulo} data-testid="estudo" className="flex items-center gap-3 rounded-[9px] border border-line bg-panel px-4 py-3 text-[13px]">
    <Grid3x3 size={16} aria-hidden className="text-muted" /><p id={titulo} className="flex-1 text-muted">{t("calc.studyLost")}</p>
    {resultados.length > 0 && !alvo && <Escolha valor="" mudar={(resultado) => mudar((x) => ({ ...x, resultado }))} rotulo={t("calc.result")} opcoes={resultados} />}
    <BotaoIcone rotulo={t("calc.removeStudy")} onClick={remover}><Trash2 size={15} /></BotaoIcone></section>

  const nomes = { linha: nomeDaConta(dadoL), unidadeDaLinha: dadoL.u, ...(dadoC ? { coluna: nomeDaConta(dadoC), unidadeDaColuna: dadoC.u } : {}), resultado: nomeDaConta(alvo) }
  const variar = (d: string, passos: number): Variacao | undefined => { const c = base.contas.get(d), v = numeroDe(c); return c && v !== null ? { conta: d, ...faixaEmVolta(v, passos, !textoDaUnidade(c.u) && Number.isInteger(v)), un: textoDaUnidade(c.u) } : undefined }
  const lugar = apontado ?? matriz.agora
  const levar = ([i, j]: Lugar) => { const c = matriz.colunas[j]; usar(new Map([[e.linhas.conta, matriz.linhas[i]!], ...(e.colunas && c != null ? [[e.colunas.conta, c] as const] : [])])) }
  const escreverDado = (c: ContaCalculada, v: number) => emTexto(v, c.u, "numero", escrita)
  const limiteEscrito = e.limite?.valor ? trocarEscrita(e.limite.valor, "neutra", escrita).replaceAll(" / ", "/") : "", limite = e.limite && limiteEscrito ? `${e.limite.sentido === "max" ? "≤" : "≥"} ${limiteEscrito}` : undefined
  const casas = casasJuntas(matriz.valores.flat(), Object.values(matriz.u.moeda).some((n) => n > 0))
  /** A matriz como se cola no Excel: colunas por tabulação. */
  const copiar = () => {
    const n = (v: number | null) => (v === null ? "" : escreverNumero(v, escrita).replace("−", "-"))
    const linhas = [[`${nomes.linha} \\ ${nomes.coluna ?? nomes.resultado}`, ...matriz.colunas.map((c) => (c === null ? nomes.resultado : n(c)))], ...matriz.linhas.map((l, i) => [n(l), ...matriz.valores[i]!.map((v) => (v === null ? "" : String(Number(v.toPrecision(10))).replace(".", escrita === "en" ? "." : ",")))])]
    void navigator.clipboard?.writeText(linhas.map((l) => l.join("\t")).join("\n")).then(() => avisar("ok", t("calc.matrixCopied")), () => undefined)
  }

  return <section aria-labelledby={titulo} data-testid="estudo" className="@container rounded-[9px] border border-line bg-panel">
    <header className="flex flex-wrap items-start gap-x-3 gap-y-2 border-b border-line px-4 py-2.5 text-[13px]">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1.5">
        <h3 id={titulo} className="sr-only">{t("calc.studyOf", { nome: nomes.resultado })}</h3>
        <Escolha valor={e.resultado} mudar={(resultado) => mudar((x) => ({ ...x, resultado }))} rotulo={t("calc.result")} opcoes={resultados} />
        <FraseDaVariacao v={e.linhas} mudar={(linhas) => mudar((x) => ({ ...x, linhas }))} dados={dados} {...(e.colunas ? { outro: e.colunas.conta } : {})} base={base} antes={<span className="text-muted">{t("calc.while")}</span>} />
        {e.colunas ? <FraseDaVariacao v={e.colunas} mudar={(colunas) => mudar((x) => ({ ...x, colunas }))} dados={dados} outro={e.linhas.conta} base={base} antes={<span className="text-muted">{t("calc.and")}</span>}
            depois={<button type="button" aria-label={t("calc.oneVariable")} title={t("calc.oneVariable")} onClick={() => mudar(({ colunas: _, ...x }) => x)} className="grid size-6 place-items-center rounded text-muted hover:bg-surface-2 hover:text-text"><X size={14} aria-hidden /></button>} />
          : outro && <button type="button" onClick={() => mudar((x) => { const colunas = variar(outro.id, 7); return colunas ? { ...x, colunas } : x })} className="flex h-7 items-center gap-1 rounded border border-dashed border-line px-2 text-muted hover:border-accent hover:text-text"><Plus size={13} aria-hidden />{t("calc.secondVariable")}</button>}
        <span className="flex items-center gap-1.5">
          <select value={e.limite?.sentido ?? ""} aria-label={t("calc.limitKind")} className={cx(CAMPO, "ml-1 cursor-pointer")} onChange={(ev) => { const sentido = ev.target.value; mudar(({ limite: atual, ...x }) => (sentido === "max" || sentido === "min" ? { ...x, limite: { sentido, valor: atual?.valor ?? "" } } : x)) }}>
            <option value="">{t("calc.limit.none")}</option><option value="max">{t("calc.limit.max")}</option><option value="min">{t("calc.limit.min")}</option></select>
          {e.limite && <CampoDoLimite valor={limiteEscrito} mudar={(valor) => mudar((x) => (x.limite ? { ...x, limite: { ...x.limite, valor: guardarLinha(valor, escrita) } } : x))} dica={nomes.linha} />}
          {matriz.erroDoLimite && e.limite?.valor && <span className="text-[12px] text-err" role="alert">{t("calc.limit.wrong")}</span>}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <BotaoIcone rotulo={t("calc.aroundNow")} className={cx(!matriz.agora && "text-warn")} onClick={() => mudar((x) => { const linhas = variar(x.linhas.conta, x.linhas.passos), colunas = x.colunas && variar(x.colunas.conta, x.colunas.passos); return { ...x, ...(linhas ? { linhas } : {}), ...(colunas ? { colunas } : {}) } })}><Crosshair size={15} /></BotaoIcone>
        {e.colunas && <BotaoIcone rotulo={t("calc.swap")} onClick={() => mudar((x) => (x.colunas ? { ...x, linhas: x.colunas, colunas: x.linhas } : x))}><ArrowLeftRight size={15} /></BotaoIcone>}
        <BotaoIcone rotulo={t("calc.copyMatrix")} onClick={copiar}><ClipboardCopy size={15} /></BotaoIcone>
        <BotaoIcone rotulo={t("calc.removeStudy")} onClick={remover}><Trash2 size={15} /></BotaoIcone>
      </div>
    </header>
    <div className={cx("grid gap-x-5 gap-y-3 px-4 py-3", e.colunas ? "@[56rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" : "@[34rem]:grid-cols-[minmax(12rem,17rem)_minmax(0,1fr)]")}>
      <TabelaDaMatriz matriz={matriz} nomes={nomes} apontado={apontado} apontar={apontar} usar={levar} />
      <Grafico curvas={curvas} matriz={matriz} colunas={daMatriz} nomes={nomes} {...(limite ? { limite } : {})} apontado={apontado} apontar={apontar} usar={levar} altura={Math.max(270, Math.min(400, 62 + matriz.linhas.length * 31))} />
    </div>
    <footer className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line px-4 py-2 text-[13px]">
      <span className="min-w-0 flex-1" aria-live="polite" data-testid="lugar-do-estudo">
        {lugar ? (() => {
          const [i, j] = lugar, v = matriz.valores[i]?.[j] ?? null, passa = matriz.passa[i]?.[j] ?? null, c = matriz.colunas[j]
          return <span className="tabular-nums"><span className="text-muted">{t(apontado ? "calc.there" : "calc.now")} </span>
            <NomeBonito nome={nomeDeFormula(dadoL.nome ?? "")} /> = {escreverDado(dadoL, matriz.linhas[i]!)}{dadoC && c != null && <>, <NomeBonito nome={nomeDeFormula(dadoC.nome ?? "")} /> = {escreverDado(dadoC, c)}</>}
            <span className="text-muted"> → </span><strong>{v === null ? "—" : emTexto(v, matriz.u, matriz.tipo, escrita, casas)}</strong>
            {passa !== null && <span className={cx("ml-2 inline-flex items-center gap-1 font-semibold", passa ? "text-ok" : "text-err")}>{passa ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}{t(passa ? "area.passes" : "area.fails")}</span>}
            {apontado && !(matriz.agora?.[0] === i && matriz.agora[1] === j) && <span className="ml-3 text-[12px] text-muted">{t("calc.clickToUse")}</span>}</span>
        })() : <span className="text-warn">{t("calc.outsideRange")}</span>}
      </span>
      <LegendaDaMatriz matriz={matriz} />
    </footer>
  </section>
})

function CampoDoLimite({ valor, mudar, dica }: { valor: string; mudar: (v: string) => void; dica: string }) {
  const { t } = useTranslation(), [texto, escrever] = useState<string | null>(null)
  const guardar = () => { if (texto !== null && texto !== valor) mudar(texto); escrever(null) }
  return <input value={texto ?? valor} aria-label={t("calc.limitValue")} placeholder={`${dica}/300`} onChange={(e) => escrever(e.target.value)} onBlur={guardar} onKeyDown={(e) => { if (e.key === "Enter") guardar(); if (e.key === "Escape") escrever(null) }} className={cx(CAMPO, "w-24")} />
}
