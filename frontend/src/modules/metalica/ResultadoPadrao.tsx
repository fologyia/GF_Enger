/**
 * O resultado das páginas que seguem o molde `components/pagina_padrao.py` do original (Contenção lateral, Forças
 * localizadas, Monovia, Viga mista, Aberturas na alma e Terças), em abas do painel de baixo: as verificações por
 * grupo, já com a fórmula e o item da norma, o gráfico do memorial e os avisos. A situação e o que governa ficam na
 * resposta do painel da direita.
 */
import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { TextoMarcado } from "@/components/Tex"
import { cx } from "@/components/ui"
import type { AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import type { components } from "@/types/api"

import { Ajuda, useStatus } from "./comum"

type Resultado = components["schemas"]["ResultadoPadrao"]

const P = "steel.page"
const FUNDO: Record<string, string> = {
  "OK": "rgba(34, 197, 94, 0.28)", "NÃO OK": "rgba(239, 68, 68, 0.34)", "ALERTA": "rgba(245, 158, 11, 0.34)",
  "INFO": "rgba(59, 130, 246, 0.22)", "N/A": "rgba(148, 163, 184, 0.25)",
}

export function abasDoResultadoPadrao(r: Resultado, t: TFunction): AbaDaTela[] {
  const linhas = r.grupos?.reduce((soma, g) => soma + g.linhas.length, 0) ?? 0
  return [
    { id: "verificacoes", titulo: t("steel.verificacoes"), contagem: linhas, conteudo: <Verificacoes grupos={r.grupos ?? []} /> },
    ...(r.grafico?.length ? [{ id: "grafico", titulo: t(`${P}.chartTitle`), conteudo: <GraficoDoAproveitamento barras={r.grafico} /> }] : []),
    ...(r.avisos?.length ? [{ id: "avisos", titulo: t("steel.alertas"), contagem: r.avisos.length, conteudo:
      <ul className="max-w-4xl list-disc space-y-1 pl-5 text-muted">{r.avisos.map((a, i) => <li key={i}><TextoMarcado texto={a} /></li>)}</ul> }] : []),
  ]
}

const COLUNAS = ["verificacao", "solicitante", "resistente", "aproveitamento", "status", "formula", "reference"] as const
const COM_AJUDA = new Set<string>(["solicitante", "resistente", "aproveitamento", "status"])

function Verificacoes({ grupos }: { grupos: NonNullable<Resultado["grupos"]> }) {
  const { t } = useTranslation()
  const status = useStatus()
  const nome = (c: string) => t(c === "formula" || c === "reference" ? `${P}.${c}` : `${P}.column.${c}`)
  return <div className="overflow-x-auto rounded-lg border border-line bg-panel shadow-sm">
    <table className="w-full text-left text-[11.5px]">
      <thead><tr>{COLUNAS.map((c) => <th key={c} scope="col" className="px-2 py-1.5 align-bottom font-medium text-muted">
        <span className="inline-flex items-center gap-1">
          {nome(c)}{COM_AJUDA.has(c) && <Ajuda texto={t(`steel.checks.help.${c}`)} rotulo={nome(c)} />}
        </span>
      </th>)}</tr></thead>
      {grupos.map((g) => <tbody key={g.nome}>
        <tr className="border-t border-line bg-bg"><th scope="rowgroup" colSpan={COLUNAS.length} className="px-2 py-1 font-semibold">{g.nome}</th></tr>
        {g.linhas.map((v, i) => <tr key={i} className="border-t border-line">
          <td className="min-w-48 px-2 py-1.5 align-top">{v.verificacao}</td>
          <td className="px-2 py-1.5 align-top whitespace-nowrap tabular-nums">{v.solicitante}</td>
          <td className="px-2 py-1.5 align-top whitespace-nowrap tabular-nums">{v.resistente}</td>
          <td className="px-2 py-1.5 align-top whitespace-nowrap tabular-nums">{v.aproveitamento}</td>
          <td className="px-2 py-1.5 align-top whitespace-nowrap" style={{ backgroundColor: FUNDO[v.status] }}>{status(v.status)}</td>
          <td className="min-w-64 px-2 py-1.5 align-top font-mono text-[11px] [overflow-wrap:anywhere]">{v.formula || "—"}</td>
          <td className="min-w-40 px-2 py-1.5 align-top text-muted">{v.referencia}</td>
        </tr>)}
      </tbody>)}
    </table>
  </div>
}

/** As barras de `core.graficos_memorial.grafico_das_verificacoes`: cinza passa, vermelho reprova, 100 % marcado. */
function GraficoDoAproveitamento({ barras }: { barras: NonNullable<Resultado["grafico"]> }) {
  const { t } = useTranslation()
  const maior = Math.max(110, ...barras.map((b) => Math.min(b.valor, 400)))
  return <figure className="max-w-5xl space-y-1" aria-label={t(`${P}.chartTitle`)}>
    {barras.map((b, i) => <div key={`${b.nome}-${i}`} className="grid grid-cols-[minmax(10rem,18rem)_1fr_4rem] items-center gap-2">
      <span className="truncate" title={b.nome}>{b.nome}</span>
      <div className="relative h-4 rounded bg-bg">
        <div className={cx("h-4 rounded", b.status === "NÃO OK" ? "bg-err/70" : "bg-muted/40")}
          style={{ width: `${(100 * Math.min(b.valor, maior)) / maior}%` }} />
        <div className="absolute inset-y-0 border-l border-dashed border-text/60" style={{ left: `${(100 * 100) / maior}%` }} />
      </div>
      <span className="tabular-nums">{Math.round(b.valor)} %</span>
    </div>)}
  </figure>
}
