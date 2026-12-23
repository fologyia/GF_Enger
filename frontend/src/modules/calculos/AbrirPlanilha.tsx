/**
 * Abrir uma planilha do Excel: as tabelas, as contas e as fórmulas viram um caderno. Antes de abrir, mostra
 * quanto do que foi lido bate com o Excel e os erros que a planilha já tinha.
 */
import { CircleAlert, CircleCheck, FileSpreadsheet, Loader2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { escreverNumero } from "@/lib/calculo/escrever"
import { importar, type Importada, type Problema } from "@/lib/calculo/excel/importar"
import { mensagemDoErro } from "@/services/api"
import { useMensagens } from "@/stores/mensagens"

import { useEscrita } from "./comum"
import { lerDoExcel, novoId, type Conteudo } from "./dados"

const MOSTRAR = 6

export function AbrirPlanilha({ criar, className }: { criar: (nome: string, conteudo: Conteudo) => Promise<void>; className?: string }) {
  const { t } = useTranslation(), escrita = useEscrita(), avisar = useMensagens((s) => s.avisar), arquivo = useRef<HTMLInputElement>(null), janela = useRef<HTMLDialogElement>(null)
  const [lendo, marcar] = useState(false), [lida, guardar] = useState<{ nome: string; r: Importada } | null>(null)
  useEffect(() => { if (lida && !janela.current?.open) janela.current?.showModal() }, [lida])
  async function abrir(f: File | undefined) {
    if (!f) return
    marcar(true)
    try {
      const planilha = await lerDoExcel(f), r = importar(planilha, novoId)
      if (!r.contas.length && !r.tabelas.length) avisar("alerta", t("calc.xlsx.empty"))
      else guardar({ nome: planilha.nome, r })
    } catch (erro) {
      avisar("erro", mensagemDoErro(erro))
    } finally {
      marcar(false)
      if (arquivo.current) arquivo.current.value = ""
    }
  }
  const n = (v: number | null) => (v === null ? "—" : escreverNumero(v, escrita)), fechar = () => janela.current?.close()
  const escrever = (p: Problema) => t(`calc.xlsx.${p.tipo}`, { ...p.dados, onde: p.onde, linhas: p.linhas.slice(0, 8).join(", "), count: p.linhas.length || 1, ...(typeof p.dados.valor === "number" ? { valor: n(p.dados.valor) } : {}) })
  const r = lida?.r, tudo = !!r && r.iguais === r.conferidas
  return <>
    <input ref={arquivo} type="file" accept=".xlsx,.xlsm" className="hidden" data-testid="arquivo-do-excel" onChange={(e) => void abrir(e.target.files?.[0])} />
    <Botao className={className} disabled={lendo} onClick={() => arquivo.current?.click()}>{lendo ? <Loader2 size={14} aria-hidden className="animate-spin" /> : <FileSpreadsheet size={14} aria-hidden />}{t("calc.xlsx.open")}</Botao>
    <dialog ref={janela} aria-label={t("calc.xlsx.open")} onClose={() => guardar(null)} className="m-auto w-[min(46rem,94vw)] rounded-xl border border-line bg-panel p-0 text-text shadow-2xl backdrop:bg-black/55">
      {r && <div className="flex max-h-[86vh] flex-col">
        <header className="border-b border-line px-6 pt-5 pb-4">
          <h2 className="flex items-center gap-2.5 text-[17px] font-semibold"><FileSpreadsheet size={19} aria-hidden className="text-ok" />{lida.nome}</h2>
          <p className="mt-1 text-[13px] text-muted">{t("calc.xlsx.found", { contas: r.contas.filter((c) => !c.texto.startsWith("#")).length, tabelas: r.tabelas.map((x) => `${x.nome} (${t("calc.rows", { count: x.linhas.length })})`).join(", ") || t("calc.xlsx.noTables") })}</p>
        </header>
        <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-4 text-[13.5px]">
          {r.conferidas > 0 && <p className="flex items-center gap-2.5 text-[15px] font-semibold" data-testid="conferencia-do-excel">{tudo ? <CircleCheck size={19} aria-hidden className="shrink-0 text-ok" /> : <CircleAlert size={19} aria-hidden className="shrink-0 text-warn" />}
            {t(tudo ? "calc.xlsx.allEqual" : "calc.xlsx.someEqual", { iguais: r.iguais, count: r.conferidas })}</p>}
          {r.problemas.length > 0 && <section><h3 className="mb-1.5 font-semibold">{t("calc.xlsx.problems")}</h3><ul className="space-y-1.5" data-testid="problemas-da-planilha">{r.problemas.map((p, i) => <li key={i} className="flex gap-2.5"><i aria-hidden className={cx("mt-[7px] size-1.5 shrink-0 rounded-full bg-warn")} /><span>{escrever(p)}</span></li>)}</ul></section>}
          {r.diferentes.length > 0 && <section><h3 className="mb-1.5 font-semibold">{t("calc.xlsx.different")}</h3>
            <table className="w-full tabular-nums"><thead className="text-left text-[12px] text-muted"><tr><th className="font-normal" /><th className="text-right font-normal">{t("calc.xlsx.here")}</th><th className="text-right font-normal">Excel</th></tr></thead>
              <tbody>{r.diferentes.slice(0, MOSTRAR).map((d) => <tr key={d.onde} className="border-t border-line/60"><td className="py-1">{d.onde}</td><td className="text-right font-semibold">{n(d.aqui)}</td><td className="text-right text-muted">{n(d.excel)}</td></tr>)}</tbody></table>
            {r.diferentes.length > MOSTRAR && <p className="mt-1 text-[12.5px] text-muted">{t("calc.xlsx.andMore", { count: r.diferentes.length - MOSTRAR })}</p>}</section>}
          {r.comoValor.length > 0 && <section><h3 className="mb-1 font-semibold">{t("calc.xlsx.asValue", { count: r.comoValor.length })}</h3><ul className="text-[12.5px] text-muted">{r.comoValor.slice(0, MOSTRAR).map((x) => <li key={x.onde} className="truncate">{x.onde}: <code>{x.formula}</code></li>)}</ul></section>}
          {r.semNome > 0 && <p className="text-[12.5px] text-muted">{t("calc.xlsx.unnamed", { count: r.semNome })}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-6 py-3.5"><Botao className="h-8 px-3" onClick={fechar}>{t("calc.cancel")}</Botao>
          <Botao variante="primario" className="h-8 px-3.5 text-[13px]" onClick={() => { fechar(); void criar(lida.nome, { contas: r.contas, blocos: r.tabelas }) }}>{t("calc.openNotebook")}</Botao></footer>
      </div>}
    </dialog>
  </>
}
