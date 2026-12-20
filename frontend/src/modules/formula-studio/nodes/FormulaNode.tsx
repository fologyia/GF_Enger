/** A fórmula de artigo na prancheta, no modo detalhado: uma bolinha para cada variável. */
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react"
import { memo, useEffect } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { cx } from "@/components/ui"

import type { DadosDoBloco, NoDoBloco } from "../lib/grafo"
import { latexDaComparacao } from "../lib/folha"

/** Erro, valor faltando ou pronta: a mesma cor nos dois modos. */
export function situacaoDaFormula({ formula, comparacao }: DadosDoBloco): "erro" | "falta" | "ok" {
  if (formula?.erro || comparacao?.erro || (formula?.uso ?? 0) > 1) return "erro"
  if (formula?.faltam.length || (comparacao && !comparacao.valor)) return "falta"
  return "ok"
}

export const BORDA = { erro: "border-err", falta: "border-warn", ok: "border-line" } as const

function Bolinha({ id, lado, rotulo }: { id: string; lado: "entrada" | "saida"; rotulo: string }) {
  return <Handle id={id} type={lado === "entrada" ? "target" : "source"}
    position={lado === "entrada" ? Position.Left : Position.Right}
    style={{ background: "var(--accent)", top: "50%" }} aria-label={rotulo} />
}

export const FormulaNode = memo(function FormulaNode({ id, data, selected }: NodeProps<NoDoBloco>) {
  const { t } = useTranslation()
  const { formula, comparacao } = data
  const atualizarPortas = useUpdateNodeInternals()
  const entradas = comparacao ? [] : (formula?.letras ?? []).filter((l) => l.nome !== formula?.nome)
  const chaveDasPortas = entradas.map((l) => l.nome).join("|")
  useEffect(() => atualizarPortas(id), [atualizarPortas, id, chaveDasPortas])
  const nome = formula?.nome ?? comparacao?.nome ?? ""
  const situacao = situacaoDaFormula(data)
  return (
    <div data-testid={`bloco-${id}`} data-situacao={situacao}
      className={cx("w-max max-w-[560px] min-w-[200px] rounded-md border bg-panel text-[11.5px] shadow-sm", BORDA[situacao],
        selected && "shadow-[0_0_0_2px_var(--accent)]")}>
      {(formula?.titulo || comparacao) && (
        <div className="truncate rounded-t-md border-b border-line bg-surface px-2.5 py-1 text-[11px] font-semibold">
          {comparacao ? t("sheet.compare") : formula?.titulo}
        </div>
      )}
      <div className="flex items-stretch">
        <div className="flex min-w-[64px] flex-col justify-center py-1.5">
          {comparacao ? (
            <div className="relative flex h-6 items-center pr-1 pl-3 text-muted">
              <Bolinha id="valores" lado="entrada" rotulo={t("sheet.portValues")} />
              {t("sheet.values")}
            </div>
          ) : entradas.map((l) => (
            <div key={l.nome} className="relative flex h-6 items-center gap-1.5 pr-1 pl-3"
              title={l.valor ? `${l.nome} = ${l.valor}` : t("sheet.noValue", { nome: l.nome })}>
              <Bolinha id={l.nome} lado="entrada" rotulo={t("sheet.portIn", { nome: l.nome })} />
              <Tex latex={l.latex} bloco={false} />
              {l.valor && <span className="font-mono text-[10px] text-muted">{l.valor}</span>}
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden border-x border-line px-3 py-2 text-[14px]">
          <Tex latex={comparacao ? latexDaComparacao(comparacao) : (formula?.latex ?? "")} bloco={false} />
        </div>
        <div className="flex min-w-[56px] items-center justify-end py-1.5">
          {nome && (
            <div className="relative flex h-6 items-center pr-3 pl-1.5">
              <Tex latex={formula?.letras.find((l) => l.nome === nome)?.latex ?? comparacao?.latex ?? nome} bloco={false} />
              <Bolinha id="saida" lado="saida" rotulo={t("sheet.portOut", { nome })} />
            </div>
          )}
        </div>
      </div>
      {comparacao && comparacao.linhas.length > 0 && (
        <table className="w-full border-t border-line text-[11px]">
          <tbody>{comparacao.linhas.map((l) => (
            <tr key={l.no} className={cx(l.escolhida && "bg-accent-soft")}>
              <td className="px-2.5 py-0.5"><Tex latex={l.latex} bloco={false} /></td>
              <td className="px-2 py-0.5 text-right font-mono">{l.valor || "—"}</td>
              <td className="px-2.5 py-0.5 text-right font-mono text-muted">{diferenca(l.diferenca)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <Rodape data={data} />
    </div>
  )
})

export const diferenca = (d: number | null) =>
  d === null ? "" : `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %`

function Rodape({ data: { formula, comparacao } }: { data: DadosDoBloco }) {
  const { t } = useTranslation()
  const erro = formula?.erro || comparacao?.erro
  const valor = formula?.valor || comparacao?.valor
  if (!erro && !valor && formula?.uso == null && !formula?.faltam.length) return null
  return (
    <div className="max-w-[560px] border-t border-line px-2.5 py-1">
      {erro ? <span className="text-err">{erro}</span>
        : valor ? <span className="font-mono text-[12px] font-semibold">{formula?.nome ?? comparacao?.nome} = {valor}</span>
          : formula?.uso != null ? <span className={cx("font-semibold", formula.uso <= 1 ? "text-ok" : "text-err")}>
            {t(formula.uso <= 1 ? "sheet.passes" : "sheet.fails", { uso: (formula.uso * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) })}
          </span>
            : <span className="text-warn">{t("sheet.missing", { letras: formula?.faltam.join(", ") })}</span>}
    </div>
  )
}
