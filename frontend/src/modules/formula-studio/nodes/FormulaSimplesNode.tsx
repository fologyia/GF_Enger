/** A fórmula no modo simples: só ela, num retângulo. */
import { Handle, Position, useConnection, type NodeProps } from "@xyflow/react"
import { memo } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { cx } from "@/components/ui"

import { latexDaComparacao } from "../lib/folha"
import type { NoDoBloco } from "../lib/grafo"
import { BORDA, situacaoDaFormula } from "./FormulaNode"

export const FormulaSimplesNode = memo(function FormulaSimplesNode({ id, data, selected }: NodeProps<NoDoBloco>) {
  const { t } = useTranslation()
  const ligando = useConnection((c) => c.inProgress && c.fromNode.id !== id)
  const { formula, comparacao } = data
  const situacao = situacaoDaFormula(data)
  const nome = formula?.nome || comparacao?.nome
  return (
    <div data-testid={`bloco-${id}`} data-situacao={situacao}
      title={formula?.erro || comparacao?.erro
        || (formula?.faltam.length ? t("sheet.missing", { letras: formula.faltam.join(", ") }) : undefined)}
      className={cx("relative rounded border bg-panel px-5 py-3 text-[15px]", BORDA[situacao],
        selected && "shadow-[0_0_0_2px_var(--accent)]")}>
      {/* Sem bolinha à vista: puxa-se pela borda direita e solta-se em qualquer ponto do outro retângulo. */}
      <Handle id="entrada" type="target" position={Position.Left} className="folha-alca"
        style={{ inset: 0, width: "100%", height: "100%", transform: "none", pointerEvents: ligando ? "all" : "none" }} />
      <Tex latex={comparacao ? latexDaComparacao(comparacao) : (formula?.latex ?? "")} bloco={false} />
      {nome && <Handle id="saida" type="source" position={Position.Right} className="folha-alca"
        title={t("sheet.pullToLink")} aria-label={t("sheet.portOut", { nome })}
        style={{ top: 0, right: 0, width: 14, height: "100%", transform: "none" }} />}
    </div>
  )
})
