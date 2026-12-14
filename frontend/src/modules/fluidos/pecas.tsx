/** Peças de tela das páginas de Fluidos e Térmica do original: célula de número que pode ficar
 * vazia, cabeçalho com "?", a tabela do motor como veio e o formato das métricas. */
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { Ajuda, useFormato } from "@/modules/metalica/comum"
import { campo } from "@/modules/plataforma/ProjetoUI"

/** Número que pode ficar vazio (o `value=None` do original): vazio vale o padrão do motor. */
export function NumeroOpcional({ rotulo, ajuda, valor, mudar }: {
  rotulo: string; ajuda?: string; valor: number | null; mudar: (v: number | null) => void
}) {
  return <div data-campo className="flex flex-col justify-end gap-1">
    <span className="flex items-center gap-1 text-muted">{rotulo}{ajuda && <Ajuda texto={ajuda} rotulo={rotulo} />}</span>
    <Celula valor={valor} mudar={mudar} rotulo={rotulo} />
  </div>
}

export function Celula({ valor, mudar, rotulo, minimo }: { valor: number | null; mudar: (v: number | null) => void; rotulo: string; minimo?: number }) {
  const [digitado, setDigitado] = useState(valor == null ? "" : String(valor))
  const [anterior, setAnterior] = useState(valor)
  if (valor !== anterior) {
    setAnterior(valor)
    if ((digitado === "" ? null : Number(digitado)) !== valor) setDigitado(valor == null ? "" : String(valor))
  }
  return <input aria-label={rotulo} type="number" inputMode="decimal" step="any" min={minimo} value={digitado}
    className={cx(campo, "min-w-20 py-1")} onChange={(e) => {
      const v = e.currentTarget.value
      setDigitado(v)
      if (v === "") mudar(null)
      else if (Number.isFinite(e.currentTarget.valueAsNumber)) mudar(e.currentTarget.valueAsNumber)
    }} />
}

export function Cabecalho({ rotulo, ajuda }: { rotulo: string; ajuda: string }) {
  return <th className="px-2 py-1 text-left font-medium text-muted">
    <span className="flex items-center gap-1">{rotulo}<Ajuda texto={ajuda} rotulo={rotulo} /></span>
  </th>
}

/** Uma tabela de resultado do motor, com os números nas casas de lá. */
export function TabelaDoMotor({ colunas, linhas, rotulo }: { colunas: string[]; linhas: unknown[][]; rotulo: string }) {
  const f = useFormato()
  return <div className="overflow-x-auto">
    <table aria-label={rotulo} className="w-full text-[12px]">
      <thead><tr>{colunas.map((c) => <th key={c} className="px-2 py-1 text-left font-medium text-muted">{c}</th>)}</tr></thead>
      <tbody>{linhas.map((linha, i) => <tr key={i} className="border-t border-line">
        {linha.map((v, j) => <td key={j} className="px-2 py-1 tabular-nums">
          {typeof v === "number" ? f(v, casas(v)) : v == null ? "—" : String(v)}
        </td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

/** As casas que o arredondamento do motor deixou (o `st.dataframe` mostra o número como veio). */
export function casas(v: number): number {
  if (Number.isInteger(v)) return 0
  const partes = String(v).split(".")
  return Math.min(partes[1]?.length ?? 0, 6)
}

export function useMetrica() {
  const { i18n } = useTranslation()
  const f = useFormato()
  const exp = (v: number) => {
    const s = v.toExponential(1)
    return i18n.language.startsWith("pt") ? s.replace(".", ",") : s
  }
  return { f, exp }
}

