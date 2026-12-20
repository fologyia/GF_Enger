/** Embaixo da folha: passo a passo, fórmula geral, comparação, gráfico, tabela de casos e memorial. */
import { useQuery } from "@tanstack/react-query"
import { Copy, Plus, Trash2 } from "lucide-react"
import { lazy, Suspense, useState } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { Botao, BotaoIcone, cx, Vazio } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { useFolha } from "@/modules/formula-studio/contexto"
import { latexDaComparacao, temConta } from "@/modules/formula-studio/lib/folha"
import { diferenca } from "@/modules/formula-studio/nodes/FormulaNode"
import { calcularCasos } from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { precisaGravar, useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import type { CasoDaFolha, VariavelDaFolha } from "@/types/montador"

import { lerNumero, passos } from "./lib/digitar"

const Grafico = lazy(() => import("@/modules/formula-studio/GraficoDeExploracao"))
const CELULA = "border-t border-line px-2 py-1"
const CAMPO = "h-7 w-24 rounded border border-line bg-surface px-1.5 text-right font-mono text-[12px]"
const PONTOS = 61
type Folha = NonNullable<ReturnType<typeof useFolha>>
type Aba = "steps" | "general" | "comparison" | "chart" | "cases" | "report"

const numero = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { maximumSignificantDigits: 5, useGrouping: false })
const comUnidade = (nome: string, unidade: string) => unidade ? `${nome} (${unidade})` : nome

export function ResultadoDaFolha() {
  const { t } = useTranslation()
  const folha = useFolha()
  const [pedida, escolher] = useState<Aba>("steps")
  if (!folha) return null
  const { painel } = folha
  const abas: Aba[] = ["steps", "general", ...(Object.keys(painel.comparacoes).length ? ["comparison" as const] : []),
    "chart", "cases", "report"]
  const aba = abas.includes(pedida) ? pedida : "steps"
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="resultado-da-folha">
      <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 whitespace-nowrap" role="tablist">
        {abas.map((a) => (
          <button key={a} type="button" role="tab" aria-selected={a === aba} onClick={() => escolher(a)}
            className={cx("h-6 rounded px-2.5 text-[11.5px]", a === aba ? "bg-surface-2 font-semibold text-text" : "text-muted hover:text-text")}>
            {t(`sheet.tab.${a}`)}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3 text-[12.5px]">
        {!painel.passos.length ? <Vazio titulo={t("sheet.empty")}>{t("sheet.emptyHelp")}</Vazio>
          : aba === "steps" ? <Passos folha={folha} />
            : aba === "general" ? <Geral folha={folha} />
              : aba === "comparison" ? <Comparacoes folha={folha} />
                : aba === "chart" ? <Curva key={folha.id} folha={folha} />
                  : aba === "cases" ? <Casos folha={folha} />
                    : <Memorial folha={folha} />}
      </div>
    </div>
  )
}

function Passos({ folha: { painel } }: { folha: Folha }) {
  const { t } = useTranslation()
  return (
    <ol className="space-y-3">{painel.passos.map(({ no }, i) => {
      const f = painel.formulas[no]
      const c = painel.comparacoes[no]
      if (!f && !c) return null
      const erro = f?.erro || c?.erro
      const valor = f?.valor || c?.valor
      return <li key={no} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2" data-testid={`passo-${i + 1}`}>
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-2 text-[11.5px] font-semibold">{i + 1}</span>
        <div className="min-w-0 overflow-x-auto">
          {(f?.titulo || c) && <div className="text-[12px] font-semibold">{c ? t("sheet.compare") : f?.titulo}</div>}
          <div className="flex flex-wrap items-center gap-x-8 gap-y-1 text-[15px]">
            <Tex latex={f ? f.latex : latexDaComparacao(c!)} bloco={false} />
            {f?.com_numeros && <Tex latex={f.com_numeros} bloco={false} />}
            {valor && <strong className="font-mono text-[13px]">{f?.nome ?? c?.nome} = {valor}</strong>}
            {f?.uso != null && <strong className={cx("text-[13px]", f.uso <= 1 ? "text-ok" : "text-err")}>
              {t(f.uso <= 1 ? "sheet.passes" : "sheet.fails", { uso: numero(f.uso * 100) })}</strong>}
          </div>
          {erro ? <p className="text-err">{erro}</p>
            : !!f?.faltam.length && <p className="text-warn">{t("sheet.missing", { letras: f.faltam.join(", ") })}</p>}
        </div>
      </li>
    })}</ol>
  )
}

function Geral({ folha: { painel } }: { folha: Folha }) {
  const { t } = useTranslation()
  const { geral, resposta } = painel
  if (!geral) return <Vazio titulo={t("sheet.noGeneral")}>{t("sheet.noGeneralHelp")}</Vazio>
  return (
    <div className="space-y-3">
      <p className="text-muted">{t("sheet.generalHelp")}</p>
      <div className="overflow-x-auto py-1 text-[18px]" data-testid="formula-geral"><Tex latex={geral.latex} bloco={false} /></div>
      {resposta?.valor && <p className="text-[14px] font-semibold">
        {resposta.nome} {resposta.sentido} <span className="font-mono">{resposta.valor}</span></p>}
      <Botao onClick={() => copiar(geral.latex, t("sheet.copied"))}><Copy size={13} />{t("sheet.copyLatex")}</Botao>
    </div>
  )
}

function copiar(texto: string, aviso: string) {
  const { avisar } = useMensagens.getState()
  navigator.clipboard?.writeText(texto).then(() => avisar("ok", aviso), (erro: Error) => avisar("erro", erro.message))
}

function Comparacoes({ folha: { painel } }: { folha: Folha }) {
  const { t } = useTranslation()
  return <div className="space-y-4">{Object.entries(painel.comparacoes).map(([no, c]) => (
    <table key={no} className="w-full max-w-3xl text-left" aria-label={t("sheet.compare")}>
      <thead><tr className="text-[11px] text-muted">
        <th className="px-2 font-medium">{t("sheet.formula")}</th>
        <th className="px-2 font-medium">{t("sheet.formulaTitle")}</th>
        <th className="px-2 text-right font-medium">{t("sheet.value")}</th>
        <th className="px-2 text-right font-medium">{t("sheet.difference")}</th>
      </tr></thead>
      <tbody>
        {c.linhas.map((l) => <tr key={l.no} className={cx(l.escolhida && "bg-accent-soft")}>
          <td className={CELULA}><Tex latex={painel.formulas[l.no]?.latex ?? l.latex} bloco={false} /></td>
          <td className={CELULA}>{l.titulo}</td>
          <td className={cx(CELULA, "text-right font-mono")}>{l.valor || "—"}</td>
          <td className={cx(CELULA, "text-right font-mono")}>{diferenca(l.diferenca)}</td>
        </tr>)}
        <tr className="font-semibold">
          <td className={CELULA} colSpan={2}><Tex latex={latexDaComparacao(c)} bloco={false} /></td>
          <td className={cx(CELULA, "text-right font-mono")}>{c.valor || "—"}</td>
          <td className={CELULA} />
        </tr>
      </tbody>
    </table>
  ))}</div>
}

/** As letras que se digitam e não são o que a folha procura. */
const entradas = (variaveis: VariavelDaFolha[]) =>
  variaveis.filter((v) => !v.alvo && (v.papel === "entrada" || (v.papel === "resultado" && v.digitado !== null)))

function Curva({ folha }: { folha: Folha }) {
  const { t } = useTranslation()
  const { doc, estado, painel } = folha
  const livres = entradas(painel.variaveis).filter((v) => v.digitado)
  const [nome, escolher] = useState("")
  const [faixa, definirFaixa] = useState<{ letra: string; de: string; ate: string } | null>(null)
  const [tabela, mostrarTabela] = useState(false)
  const letra = livres.find((v) => v.nome === nome) ?? livres[0]
  const valor = letra?.digitado ?? 0
  const desta = letra && faixa?.letra === letra.nome ? faixa : null
  const de = (desta && lerNumero(desta.de)) ?? valor / 2
  const ate = (desta && lerNumero(desta.ate)) ?? valor * 2
  const valores = letra && de !== ate ? passos(de, ate, PONTOS) : []
  const chave = [folha.id, doc.avaliacao?.resultado.assinatura, estado.unidades, letra?.nome, letra?.unidade, de, ate]
  const consulta = useQuery({
    queryKey: ["curva-da-folha", ...chave],
    queryFn: async ({ signal }) => ({
      x: valores,
      ...await calcularCasos(doc.parte, estado,
        valores.map((v) => ({ [letra!.nome]: { valor: v, unidade: letra!.unidade } })), signal),
    }),
    enabled: !!letra && !!painel.resposta?.valor && valores.length > 0, retry: false, staleTime: 60_000,
  })
  if (!painel.resposta?.valor || !letra) return <Vazio titulo={t("sheet.chartEmpty")}>{t("sheet.chartEmptyHelp")}</Vazio>
  const dados = consulta.data
  const eixo = comUnidade(letra.nome, letra.unidade)
  const muda = (ponta: "de" | "ate") => (e: { target: { value: string } }) => definirFaixa({
    letra: letra.nome, de: desta?.de ?? numero(valor / 2), ate: desta?.ate ?? numero(valor * 2), [ponta]: e.target.value,
  })
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label>{t("sheet.against")}
          <select value={letra.nome} onChange={(e) => escolher(e.target.value)} data-testid="variavel-do-grafico"
            className="block h-7 rounded border border-line bg-surface px-1.5">
            {livres.map((v) => <option key={v.nome} value={v.nome}>{v.nome}{v.descricao && `: ${v.descricao}`}</option>)}
          </select>
        </label>
        <label>{t("sheet.from")}
          <input value={desta?.de ?? numero(valor / 2)} onChange={muda("de")} className={cx(CAMPO, "block")} /></label>
        <label>{t("sheet.to")}
          <input value={desta?.ate ?? numero(valor * 2)} onChange={muda("ate")} className={cx(CAMPO, "block")} /></label>
        <span className="pb-1.5 text-muted">{letra.unidade}</span>
        <label className="flex items-center gap-1.5 pb-1.5">
          <input type="checkbox" checked={tabela} onChange={(e) => mostrarTabela(e.target.checked)} />{t("sheet.asTable")}
        </label>
      </div>
      {consulta.isError && <p role="alert" className="text-err">{consulta.error.message}</p>}
      {consulta.isFetching && !dados && <p role="status" className="text-muted">{t("sheet.loading")}</p>}
      {dados && (tabela
        ? <table className="text-right font-mono" data-testid="tabela-do-grafico">
          <thead><tr>{[eixo, ...dados.colunas.map((c) => comUnidade(c.nome, c.unidade))].map((c) =>
            <th key={c} className="px-3 font-medium text-muted">{c}</th>)}</tr></thead>
          <tbody>{dados.x.map((x, i) => i % 5 ? null : <tr key={i}>{[x, ...dados.linhas[i]!].map((v, j) =>
            <td key={j} className="border-t border-line px-3 py-0.5">{numero(v)}</td>)}</tr>)}</tbody>
        </table>
        : <Suspense fallback={<p role="status">{t("sheet.loading")}</p>}>
          <GraficoDaCurva dados={dados} eixo={eixo} titulo={t("sheet.tab.chart")} />
        </Suspense>)}
    </div>
  )
}

function GraficoDaCurva({ dados, eixo, titulo }: {
  dados: Awaited<ReturnType<typeof calcularCasos>> & { x: number[] }; eixo: string; titulo: string
}) {
  const principal = dados.colunas[0]
  return <Grafico titulo={titulo} dados={{
    x: eixo, y: principal ? comUnidade(principal.nome, principal.unidade) : "",
    series: dados.colunas.map((c, j) => ({
      nome: c.nome,
      pontos: dados.x.flatMap((x, i) => {
        const y = dados.linhas[i]?.[j]
        return y == null ? [] : [[x, y] as [number, number]]
      }),
    })),
  }} />
}

function Casos({ folha }: { folha: Folha }) {
  const { t } = useTranslation()
  const { id, doc, estado, painel } = folha
  const livres = entradas(painel.variaveis)
  const casos = doc.folha.casos ?? []
  const guardar = (novos: CasoDaFolha[]) => useFormulas.getState().guardarNaFolha(id, { casos: novos })
  const nomes = new Set(livres.map((v) => v.nome))
  // Uma letra que saiu da folha, ou virou o que se procura, deixa de contar nos casos guardados.
  const pedidos = casos.map((c) => Object.fromEntries(Object.entries(c.valores).filter(([n]) => nomes.has(n))))
  const consulta = useQuery({
    queryKey: ["casos-da-folha", id, doc.avaliacao?.resultado.assinatura, estado.unidades, pedidos],
    queryFn: ({ signal }) => calcularCasos(doc.parte, estado, pedidos, signal),
    enabled: casos.length > 0, retry: false, staleTime: 60_000, placeholderData: (antes) => antes,
  })
  const colunas = consulta.data?.colunas ?? []
  const trocar = (i: number, caso: CasoDaFolha) => guardar(casos.map((c, j) => j === i ? caso : c))
  const paraPlanilha = () => copiar([
    [t("sheet.case"), ...[...livres, ...colunas].map((c) => comUnidade(c.nome, c.unidade))],
    ...casos.map((c, i) => [c.nome,
      ...livres.map((v) => {
        const g = c.valores[v.nome]
        return g && g.unidade !== v.unidade ? `${inteiro(g.valor)} ${g.unidade}` : numero(g?.valor ?? v.digitado)
      }),
      ...(consulta.data?.linhas[i] ?? []).map(numero)]),
  ].map((l) => l.join("\t")).join("\n"), t("sheet.copied"))
  return (
    <div className="space-y-2">
      <p className="text-muted">{t("sheet.casesHelp")}</p>
      {casos.length > 0 && <table aria-label={t("sheet.tab.cases")} data-testid="tabela-de-casos">
        <thead><tr className="text-left text-[11px] text-muted">
          <th className="px-2 font-medium">{t("sheet.case")}</th>
          {livres.map((v) => <th key={v.nome} className="px-2 font-medium" title={v.descricao || v.sugestao}>
            {comUnidade(v.nome, v.unidade)}</th>)}
          {colunas.map((c) => <th key={c.nome} className="px-2 text-right font-medium text-text">{comUnidade(c.nome, c.unidade)}</th>)}
          <th />
        </tr></thead>
        <tbody>{casos.map((c, i) => <tr key={i}>
          <td className={CELULA}>
            <input value={c.nome} aria-label={t("sheet.caseName", { numero: i + 1 })} maxLength={60}
              onChange={(e) => trocar(i, { ...c, nome: e.target.value })}
              className="h-7 w-32 rounded border border-line bg-surface px-1.5" />
          </td>
          {livres.map((v) => <td key={v.nome} className={CELULA}>
            <CampoDoCaso rotulo={`${c.nome}: ${v.nome}`} guardado={c.valores[v.nome]} variavel={v} aoMudar={(valor) => {
              const valores = { ...c.valores }
              if (valor === null) delete valores[v.nome]
              else valores[v.nome] = { valor, unidade: v.unidade }
              trocar(i, { ...c, valores })
            }} />
          </td>)}
          {colunas.map((col, j) => <td key={col.nome} className={cx(CELULA, "text-right font-mono font-semibold")}>
            {numero(consulta.data?.linhas[i]?.[j])}</td>)}
          <td className={CELULA}>
            <BotaoIcone rotulo={t("sheet.removeCase", { nome: c.nome })} onClick={() => guardar(casos.filter((_, j) => j !== i))}>
              <Trash2 size={13} />
            </BotaoIcone>
          </td>
        </tr>)}</tbody>
      </table>}
      {consulta.isError && casos.length > 0 && <p role="alert" className="text-err">{consulta.error.message}</p>}
      <div className="flex gap-2">
        <Botao disabled={casos.length >= 50 || !livres.length} onClick={() => guardar([...casos, {
          nome: t("sheet.caseNumber", { numero: casos.length + 1 }), valores: { ...casos.at(-1)?.valores },
        }])}><Plus size={13} />{t("sheet.addCase")}</Botao>
        {casos.length > 0 && <Botao onClick={paraPlanilha}><Copy size={13} />{t("sheet.copyTable")}</Botao>}
      </div>
    </div>
  )
}

const inteiro = (v: number) => String(v).replace(".", ",")

/** O número do caso; em branco, vale o da folha, que aparece apagado. Só muda a conta ao sair. */
function CampoDoCaso({ rotulo, guardado, variavel, aoMudar }: {
  rotulo: string; guardado: { valor: number; unidade: string } | undefined
  variavel: VariavelDaFolha; aoMudar: (v: number | null) => void
}) {
  // Escrito antes de trocar a unidade da tela: mostra a unidade dele, para não enganar.
  const outra = guardado && guardado.unidade !== variavel.unidade ? ` ${guardado.unidade}` : ""
  const escrito = guardado ? inteiro(guardado.valor) + outra : ""
  return <input key={escrito} defaultValue={escrito} placeholder={numero(variavel.digitado)} aria-label={rotulo} className={CAMPO}
    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    onBlur={(e) => {
      const texto = e.target.value.trim()
      if (texto === escrito) return
      const valor = lerNumero(texto)
      if (texto && valor === null) e.target.value = escrito
      else aoMudar(valor)
    }} />
}

function Memorial({ folha: { aba, doc, painel } }: { folha: Folha }) {
  const { t } = useTranslation()
  const baixarWord = useComandos((s) => s.comandos.baixarWord)
  const baixarExcel = useComandos((s) => s.comandos.baixarExcel)
  const quem = doc.folha.identificacao
  const motivo = doc.calculando || doc.gravando || precisaGravar(doc) ? t("sheet.waitSave")
    : !temConta(painel) ? t("sheet.chartEmptyHelp") : undefined
  return (
    <div className="max-w-2xl space-y-3">
      <p className="text-muted">{t("sheet.reportHelp")}</p>
      {quem && <p>
        <strong>{quem.assunto}: {quem.subtitulo}</strong><br />
        <span className="text-muted">{quem.fonte ? t("sheet.source", { fonte: quem.fonte }) : t("sheet.noSource")}</span>
      </p>}
      <div className="flex flex-wrap gap-2">
        <Botao disabled={!baixarWord || doc.calculando} onClick={baixarWord}>{t("sheet.word")}</Botao>
        <Botao disabled={!baixarExcel || doc.calculando} onClick={baixarExcel}>{t("sheet.excel")}</Botao>
        <RegistrarNoProjeto projetoId={aba.projetoId} documentoId={aba.documentoId} versao={doc.versao} motivo={motivo} />
      </div>
    </div>
  )
}
