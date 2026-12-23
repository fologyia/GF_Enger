/** O resultado de uma conta e o que se faz com ele: ler noutra unidade, achar o dado que dá o valor pedido, estudar. */
import { ArrowRight, Copy, Grid3x3, Minus, Plus } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { numeroDe, type ContaCalculada, type LinhaDeConta } from "@/lib/calculo/caderno"
import { casasDe, comNumeros, emTexto, escreverNumero, escreverValor } from "@/lib/calculo/escrever"
import { oQueMaisPesa, quantoPrecisaSer } from "@/lib/calculo/estudo"
import { chaveDoNome, lerNumero, nomeDeFormula } from "@/lib/calculo/ler"
import { comporLinha, lerLinha, trocarNumero } from "@/lib/calculo/linha"
import { parentes, textoDaUnidade } from "@/lib/calculo/unidades"
import { useMensagens } from "@/stores/mensagens"

import { Balao, NomeBonito, useEscrita } from "./comum"
import { ContaBonita, semCor } from "./ContaBonita"
import type { Conteudo } from "./dados"

type Mudar = (f: (c: Conteudo) => Conteudo, junta?: string) => void
type Fonte = Parameters<typeof oQueMaisPesa>[1]

const campo = "h-7 rounded border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent"

/** "Quanto L precisa ser para a flecha dar 10 mm?" */
function QuantoPrecisaSer({ conta, mudar, fonte, fechar }: { conta: ContaCalculada; mudar: Mudar; fonte: Fonte; fechar: () => void }) {
  const { t } = useTranslation(), escrita = useEscrita()
  const pesos = useMemo(() => oQueMaisPesa(conta.id, fonte), [conta.id, fonte]), [dado, escolher] = useState(pesos[0]?.conta ?? ""), [meta, pedir] = useState("")
  const alvo = lerNumero(meta, escrita), d = fonte.base.contas.get(dado)
  const achado = useMemo(() => (alvo === null || !dado ? null : quantoPrecisaSer(conta.id, dado, alvo, fonte)), [alvo, dado, conta.id, fonte])
  if (!pesos.length || !d) return null
  const u = textoDaUnidade(conta.u)
  return <form className="border-t border-line pt-2.5" onSubmit={(e) => { e.preventDefault(); if (achado === null) return; mudar((c) => ({ ...c, contas: c.contas.map((l) => (l.id === dado ? { ...l, texto: trocarNumero(l.texto, achado, textoDaUnidade(d.u)) } : l)) })); fechar() }}>
    <p className="mb-1.5 font-semibold">{t("calc.goal")}</p>
    <div className="flex flex-wrap items-center gap-1.5">
      <select aria-label={t("calc.goalWhich")} value={dado} onChange={(e) => escolher(e.target.value)} className={cx(campo, "max-w-32")}>{pesos.map((p) => <option key={p.conta} value={p.conta}>{p.nome}</option>)}</select>
      <span className="text-muted">{t("calc.goalFor")}</span>
      <input aria-label={t("calc.goalValue")} value={meta} inputMode="decimal" onChange={(e) => pedir(e.target.value)} placeholder={escreverNumero(numeroDe(conta) ?? 0, escrita)} className={cx(campo, "w-24")} />{u && <span className="text-muted">{u}</span>}
    </div>
    {alvo !== null && <div className="mt-2 flex items-center gap-2" role="status">
      {achado === null ? <span className="text-err">{t("calc.goalNone", { nome: d.nome })}</span> : <><span><NomeBonito nome={nomeDeFormula(d.nome!)} /> = <strong>{emTexto(achado, d.u, "numero", escrita)}</strong></span>
        <Botao type="submit" variante="primario" className="ml-auto">{t("calc.use")}</Botao></>}
    </div>}
  </form>
}

/** A conta com os valores no lugar dos nomes, para conferir de onde saiu o resultado. */
function ComOsNumeros({ linha, fonte }: { linha: LinhaDeConta; fonte: Fonte }) {
  const { t } = useTranslation(), escrita = useEscrita(), lida = lerLinha(linha.texto)
  const texto = useMemo(() => {
    if (lida.tipo !== "conta" || !/\p{L}/u.test(lida.expressao)) return ""
    const porNome = new Map([...fonte.base.contas.values()].flatMap((c) => (c.nome ? [[chaveDoNome(c.nome), c] as const] : [])))
    return comNumeros(lida.expressao, (n) => { const c = porNome.get(chaveDoNome(n)); return c && !c.erro ? emTexto(c.valor, c.u, c.tipo, escrita) : null }, escrita)
  }, [lida, fonte, escrita])
  return texto ? <div><p className="mb-1 font-semibold">{t("calc.withNumbers")}</p><div className="overflow-x-auto pb-1"><ContaBonita texto={texto} cor={semCor} className="!text-[15px]" /></div></div> : null
}

export function MenuDoResultado({ conta, linha, mudar, estudar, fonte }: { conta: ContaCalculada; linha: LinhaDeConta; mudar: Mudar; estudar: () => void; fonte: Fonte }) {
  const { t } = useTranslation(), escrita = useEscrita(), avisar = useMensagens((s) => s.avisar)
  const { antes, numero, depois } = escreverValor(conta.valor, conta.u, conta.tipo, escrita, linha.casas), v = numeroDe(conta), unidade = textoDaUnidade(conta.u)
  const trocar = (f: (l: LinhaDeConta) => LinhaDeConta) => mudar((c) => ({ ...c, contas: c.contas.map((l) => (l.id === linha.id ? f(l) : l)) }))
  const pedirUnidade = (em: string) => trocar((l) => { const lida = lerLinha(l.texto); return lida.tipo === "conta" ? { ...l, texto: comporLinha({ ...lida, em: em || undefined }) } : l })
  const casas = linha.casas ?? (v === null ? 0 : casasDe(v, !!antes)), outras = parentes(conta.u)
  return <Balao rotulo={t("calc.resultMenu")} className="w-80" botao={({ aberto, alternar }) =>
    <button type="button" aria-expanded={aberto} onClick={alternar} data-testid={`valor-${conta.nome ? nomeDeFormula(conta.nome) : conta.id}`} title={t("calc.resultMenu")}
      className={cx("flex items-baseline gap-1 rounded-md px-2 py-0.5 whitespace-nowrap tabular-nums hover:bg-surface-2", aberto && "bg-surface-2", conta.tipo === "logico" && (conta.valor ? "text-ok" : "text-err"))}>
      {antes && <span className="text-[12px] text-muted">{antes}</span>}<span className="text-[15px] font-semibold">{numero}</span>{depois && <span className="text-[12px] text-muted">{depois}</span>}
    </button>}>
    {(fechar) => <div className="space-y-2.5">
      <ComOsNumeros linha={linha} fonte={fonte} />
      {outras.length > 1 && <div><p className="mb-1.5 font-semibold">{t("calc.showIn")}</p>
        <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">{outras.map((o) => <button key={o || "puro"} type="button" aria-pressed={o === unidade} onClick={() => pedirUnidade(o)}
          className={cx("h-6 rounded border px-1.5 text-[12px]", o === unidade ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-surface-2")}>{o || t("calc.plainNumber")}</button>)}</div></div>}
      {v !== null && conta.tipo === "numero" && <div className="flex items-center gap-1.5"><span className="font-semibold">{t("calc.decimals")}</span>
        <span className="ml-auto flex items-center gap-1"><Botao aria-label={t("calc.fewer")} disabled={casas === 0} onClick={() => trocar((l) => ({ ...l, casas: Math.max(0, casas - 1) }))}><Minus size={13} aria-hidden /></Botao>
          <span className="w-5 text-center tabular-nums">{casas}</span><Botao aria-label={t("calc.more")} disabled={casas >= 10} onClick={() => trocar((l) => ({ ...l, casas: casas + 1 }))}><Plus size={13} aria-hidden /></Botao></span></div>}
      <div className="flex gap-1.5">
        {conta.tipo === "numero" && <Botao onClick={() => { estudar(); fechar() }}><Grid3x3 size={14} aria-hidden />{t("calc.study")}<ArrowRight size={13} aria-hidden /></Botao>}
        <Botao onClick={() => { void navigator.clipboard?.writeText(numero).then(() => avisar("ok", t("calc.copied", { valor: numero })), () => undefined); fechar() }}><Copy size={13} aria-hidden />{t("calc.copy")}</Botao>
      </div>
      {conta.tipo === "numero" && <QuantoPrecisaSer conta={conta} mudar={mudar} fonte={fonte} fechar={fechar} />}
    </div>}
  </Balao>
}
