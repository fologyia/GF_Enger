/** Do resultado para as incógnitas: quanto cada uma pode valer, sozinha ou em par. */
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Copy } from "lucide-react"
import { lazy, Suspense, useMemo, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { Botao, cx } from "@/components/ui"
import { fazerNaFolha } from "@/modules/formula-studio/contexto"
import type { Destaques } from "@/modules/formula-studio/GraficoDeExploracao"
import { testarFaixa } from "@/services/api"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import type { FaixaDaFolha, ValorComUnidade } from "@/types/montador"

import { limitesDoPedido, regioesDoPar, resultadosDaFolha, type Trecho } from "./lib/faixa"
import { CampoDeNumero, CELULA, comUnidade, copiar, numero, type Folha } from "./partes"

const Grafico = lazy(() => import("@/modules/formula-studio/GraficoDeExploracao"))
const ESCOLHA = "h-7 rounded border border-line bg-surface px-1.5"
const TIPOS = ["igual", "entre", "max", "min"] as const
const MAXIMO = 8

type Testado = Awaited<ReturnType<typeof testarFaixa>>
type Testada = Testado["incognitas"][number]

export function TestarFaixa({ folha }: { folha: Folha }) {
  const { t } = useTranslation()
  const { id, doc, estado, painel } = folha
  const pedido: FaixaDaFolha = doc.folha.faixa ?? { tipo: "igual", fora: [], limites: {} }
  const guardar = (novo: Partial<FaixaDaFolha>) =>
    useFormulas.getState().guardarNaFolha(id, { faixa: { ...pedido, ...novo } })

  const resultados = resultadosDaFolha(painel)
  const alvo = resultados.find((r) => r.no === pedido.no)
    ?? resultados.find((r) => r.nome && r.nome === painel.resposta?.nome) ?? resultados.at(-1)
  // Toda entrada, até a que a folha procura: aqui quem manda é o resultado.
  const letras = painel.variaveis.filter((v) => v.papel === "entrada")
  const marcadas = letras.filter((v) => !pedido.fora.includes(v.nome)).slice(0, MAXIMO)
  const nomes = marcadas.map((v) => v.nome)
  const par = pedido.par && nomes.includes(pedido.par[0]) && nomes.includes(pedido.par[1]) ? pedido.par : null
  const limites = limitesDoPedido(pedido)
  const corpo = limites && alvo && {
    ...limites, no: alvo.no, par,
    incognitas: marcadas.map((v) => ({
      nome: v.nome, de: pedido.limites[v.nome]?.de ?? null, ate: pedido.limites[v.nome]?.ate ?? null,
    })),
  }
  const consulta = useQuery({
    queryKey: ["faixa-da-folha", id, doc.avaliacao?.resultado.assinatura, estado.unidades, corpo],
    queryFn: ({ signal }) => testarFaixa({ parte: doc.parte, estado, ...corpo! }, signal),
    enabled: !!corpo && marcadas.length > 0, retry: false, staleTime: 60_000, placeholderData: keepPreviousData,
  })
  const dados = corpo && marcadas.length && !consulta.isError ? consulta.data : undefined
  const testadas = new Map(dados?.incognitas.map((x) => [x.nome, x]))
  const doResultado = (ponta: "de" | "ate", rotulo: string) => alvo && (
    <CampoDeNumero rotulo={rotulo} guardado={pedido[ponta]} unidade={alvo.unidade} marcador=""
      aoMudar={(valor) => guardar({ [ponta]: valor === null ? undefined : { valor, unidade: alvo.unidade } })} />
  )
  const limitar = (nome: string, ponta: "de" | "ate", valor: ValorComUnidade | undefined) =>
    guardar({ limites: { ...pedido.limites, [nome]: { ...pedido.limites[nome], [ponta]: valor } } })

  return (
    <div className="space-y-3">
      <p className="text-muted">{t("sheet.target.help")}</p>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5">{t("sheet.target.result")}
              <select value={alvo?.no ?? ""} className={cx(ESCOLHA, "max-w-60")} data-testid="resultado-desejado"
                onChange={(e) => guardar({ no: e.target.value, de: undefined, ate: undefined })}>
                {resultados.map((r) => <option key={r.no} value={r.no}>
                  {r.nome || t("sheet.target.useOf", { verificacao: r.verificacao })}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">{t("sheet.target.kind")}
              <select value={pedido.tipo} className={ESCOLHA} data-testid="tipo-da-faixa"
                onChange={(e) => {
                  const tipo = e.target.value as FaixaDaFolha["tipo"]
                  // O número já digitado continua valendo, no campo que o tipo novo mostra.
                  const unico = pedido.tipo === "max" ? pedido.ate : pedido.de
                  guardar({ tipo, ...(tipo === "max" ? { ate: pedido.ate ?? unico } : { de: pedido.de ?? unico }) })
                }}>
                {TIPOS.map((x) => <option key={x} value={x}>{t(`sheet.target.kind.${x}`)}</option>)}
              </select>
            </label>
            {pedido.tipo !== "max" && doResultado("de", t(pedido.tipo === "entre" ? "sheet.target.lowest" : "sheet.target.value"))}
            {pedido.tipo === "entre" && <span>{t("sheet.target.and")}</span>}
            {(pedido.tipo === "entre" || pedido.tipo === "max")
              && doResultado("ate", t(pedido.tipo === "entre" ? "sheet.target.highest" : "sheet.target.value"))}
            <span className="text-muted">{alvo?.unidade}</span>
          </div>

          <table aria-label={t("sheet.tab.target")}>
            <thead><tr className="text-left text-[11px] text-muted">
              <th className="px-2 font-medium">{t("sheet.target.unknown")}</th>
              <th className="px-2 text-right font-medium">{t("sheet.target.now")}</th>
              <th className="px-2 font-medium">{t("sheet.target.searchFrom")}</th>
              <th className="px-2 font-medium">{t("sheet.target.searchTo")}</th>
              <th className="px-2 font-medium">{t("sheet.target.canBe")}</th>
            </tr></thead>
            <tbody>{letras.map((v) => {
              const dentro = nomes.includes(v.nome)
              const campo = (ponta: "de" | "ate") => <td className={CELULA}>
                <CampoDeNumero rotulo={t(ponta === "de" ? "sheet.target.fromOf" : "sheet.target.toOf", { nome: v.nome })}
                  guardado={pedido.limites[v.nome]?.[ponta]} unidade={v.unidade} marcador={t("sheet.target.free")}
                  aoMudar={(valor) => limitar(v.nome, ponta, valor === null ? undefined : { valor, unidade: v.unidade })} />
              </td>
              const testada = dentro ? testadas.get(v.nome) : undefined
              return <tr key={v.nome} data-testid={`faixa-${v.nome}`}>
                <td className={CELULA}>
                  <label className="flex items-center gap-2" title={v.descricao || v.sugestao}>
                    <input type="checkbox" checked={dentro} aria-label={v.nome} disabled={!dentro && marcadas.length >= MAXIMO}
                      onChange={() => guardar({
                        fora: dentro ? [...pedido.fora, v.nome] : pedido.fora.filter((n) => n !== v.nome),
                      })} />
                    <Tex latex={v.latex} bloco={false} />{v.unidade && <span className="text-muted">({v.unidade})</span>}
                  </label>
                </td>
                <td className={cx(CELULA, "text-right font-mono")}>{v.valor || "—"}</td>
                {campo("de")}{campo("ate")}
                <td className={CELULA}>{testada && dados && <PodeValer folha={folha} x={testada} unidade={dados.unidade} />}</td>
              </tr>
            })}</tbody>
          </table>

          {!limites && <p className="text-muted">{t("sheet.target.fill")}</p>}
          {limites && !marcadas.length && <p className="text-warn">{t("sheet.target.noUnknowns")}</p>}
          {corpo && consulta.isError && <p role="alert" className="text-err">{consulta.error.message}</p>}
          {corpo && consulta.isFetching && !dados && <p role="status" className="text-muted">{t("sheet.loading")}</p>}
        </div>
        {dados && <Curvas dados={dados} nome={alvo?.nome || t("sheet.target.useOf", { verificacao: alvo?.verificacao })} />}
      </div>
      {dados && dados.niveis.length > 0 && <Niveis dados={dados} />}
      {limites && marcadas.length > 1 && <div className="space-y-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          {([["x", "sheet.target.together", 0], ["y", "sheet.target.togetherOther", 1]] as const).map(([eixo, texto, i]) =>
            <label key={eixo} className="flex items-center gap-1.5">{t(texto)}
              <select value={pedido.par?.[i] ?? ""} className={ESCOLHA} data-testid={`par-${eixo}`}
                onChange={(e) => {
                  const novo: [string, string] = [pedido.par?.[0] ?? "", pedido.par?.[1] ?? ""]
                  // Escolher a mesma letra nos dois lados troca uma pela outra.
                  if (e.target.value && novo[1 - i] === e.target.value) novo[1 - i] = novo[i]!
                  novo[i] = e.target.value
                  guardar({ par: novo })
                }}>
                <option value="">{t("sheet.target.pick")}</option>
                {marcadas.map((v) => <option key={v.nome} value={v.nome}>{v.nome}</option>)}
              </select>
            </label>)}
        </div>
        {dados?.par && <Par dados={dados} />}
      </div>}
    </div>
  )
}

/** Os valores achados; clicar num deles põe o número na folha. */
function PodeValer({ folha, x, unidade }: { folha: Folha; x: Testada; unidade: string }) {
  const { t } = useTranslation()
  if (x.faltam.length) return <span className="text-warn">{t("sheet.target.missing", { letras: x.faltam.join(", ") })}</span>
  if (!x.muda) return <span className="text-muted">{t("sheet.target.noEffect")}</span>
  if (!x.trechos.length) {
    const visivel = x.alcance?.every((v) => Math.abs(v) < 1e9)
    return <span className="text-warn">{t("sheet.target.none")}{visivel && ` ${t("sheet.target.reach", {
      de: numero(x.alcance![0]), ate: `${numero(x.alcance![1])} ${unidade}`.trim(),
    })}`}</span>
  }
  const valor = (v: number) => {
    const escrito = `${numero(v)} ${x.unidade}`.trim()
    const rotulo = t("sheet.target.use", { nome: x.nome, valor: escrito })
    return <button type="button" className="font-mono font-semibold text-accent hover:underline" title={rotulo} aria-label={rotulo}
      onClick={() => {
        void fazerNaFolha(folha.id, {
          acao: "folha", operacao: "preencher", letra: x.nome, valor: Number(v.toPrecision(10)), unidade: x.unidade,
        })
        useMensagens.getState().avisar("ok", t("sheet.target.used", { nome: x.nome, valor: escrito }))
      }}>{numero(v)}</button>
  }
  const trecho = ({ de, ate, aberto_de, aberto_ate }: Trecho): ReactNode =>
    de === ate ? valor(de)
      : aberto_de && aberto_ate ? t("sheet.target.any")
        : aberto_de ? <>{t("sheet.target.upTo")} {valor(ate)}</>
          : aberto_ate ? <>{t("sheet.target.atLeast")} {valor(de)}</>
            : <>{valor(de)} {t("sheet.target.rangeTo")} {valor(ate)}</>
  return <span>
    {x.trechos.map((tr, i) => <span key={i}>{i > 0 && ` ${t("sheet.target.or")} `}{trecho(tr)}</span>)}
    {x.mais && ` ${t("sheet.target.more")}`}{x.unidade && ` ${x.unidade}`}
  </span>
}

function Curvas({ dados, nome }: { dados: Testado; nome: string }) {
  const { t } = useTranslation()
  const comCurva = dados.incognitas.filter((x) => x.curva.some(([, y]) => y !== null))
  if (!comCurva.length) return null
  return <div className="min-w-[22rem] flex-1 space-y-1.5">
    <p className="text-[11.5px] text-muted">{t("sheet.target.legend")}</p>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-3">
      {comCurva.map((x) => <Curva key={x.nome} x={x} dados={dados} nome={nome} />)}
    </div>
  </div>
}

function Curva({ x, dados, nome }: { x: Testada; dados: Testado; nome: string }) {
  const { t } = useTranslation()
  const { serie, destaques } = useMemo(() => {
    const pontos = x.curva.filter((p): p is [number, number] => p[1] != null)
    const ys = pontos.map(([, y]) => y)
    const [inicio, fim] = [x.curva[0]![0]!, x.curva.at(-1)![0]!]
    return {
      serie: { x: comUnidade(x.nome, x.unidade), y: comUnidade(nome, dados.unidade), series: [{ nome, pontos }] },
      destaques: {
        faixas: [
          // Sem fim, a faixa vai só até a borda da curva: assim o eixo não se estica atrás dela.
          {
            eixo: "y" as const,
            de: dados.minimo ?? Math.min(...ys, dados.maximo ?? Infinity),
            ate: dados.maximo ?? Math.max(...ys, dados.minimo ?? -Infinity),
          },
          ...x.trechos.filter((tr) => tr.de <= fim && tr.ate >= inicio)
            .map((tr) => ({ eixo: "x" as const, de: Math.max(tr.de, inicio), ate: Math.min(tr.ate, fim) })),
        ],
      } satisfies Destaques,
    }
  }, [x, dados, nome])
  return <Suspense fallback={<p role="status">{t("sheet.loading")}</p>}>
    <Grafico titulo={t("sheet.target.chart", { resultado: nome, nome: x.nome })} dados={serie} destaques={destaques} />
  </Suspense>
}

function Niveis({ dados }: { dados: Testado }) {
  const { t } = useTranslation()
  const colunas = dados.incognitas.map((x, i) => ({ x, i })).filter(({ x }) => x.trechos.length)
  if (!colunas.length) return null
  const titulos = [dados.resultado ? comUnidade(dados.resultado, dados.unidade) : dados.unidade,
    ...colunas.map(({ x }) => comUnidade(x.nome, x.unidade))]
  const linhas = dados.niveis.map((n) => [numero(n.resultado),
    ...colunas.map(({ i }) => n.valores[i]!.map(numero).join(` ${t("sheet.target.or")} `) || "—")])
  return <div className="space-y-1.5">
    <h3 className="font-semibold">{t("sheet.target.levels")}</h3>
    <table className="text-right font-mono" data-testid="niveis-da-faixa">
      <thead><tr>{titulos.map((c) => <th key={c} className="px-3 font-medium text-muted">{c}</th>)}</tr></thead>
      <tbody>{linhas.map((l, i) => <tr key={i}>{l.map((v, j) =>
        <td key={j} className={cx("border-t border-line px-3 py-0.5", !j && "font-semibold")}>{v}</td>)}</tr>)}</tbody>
    </table>
    <Botao onClick={() => copiar([titulos, ...linhas].map((l) => l.join("\t")).join("\n"), t("sheet.copied"))}>
      <Copy size={13} />{t("sheet.copyTable")}
    </Botao>
  </div>
}

function Par({ dados }: { dados: Testado }) {
  const { t } = useTranslation()
  const par = dados.par!
  const x = dados.incognitas.find((i) => i.nome === par.x)!
  const y = dados.incognitas.find((i) => i.nome === par.y)!
  const { eixos, destaques } = useMemo(() => {
    const desenho = regioesDoPar(par.colunas)
    const visivel = par.colunas.length > 0 && x.agora !== null && y.agora !== null
      && x.agora >= par.colunas[0]!.x && x.agora <= par.colunas.at(-1)!.x
      && y.agora >= desenho.y[0] && y.agora <= desenho.y[1]
    return {
      eixos: { x: comUnidade(x.nome, x.unidade), y: comUnidade(y.nome, y.unidade), series: [] },
      destaques: { ...desenho, ...(visivel && { ponto: [x.agora!, y.agora!] as [number, number] }) } satisfies Destaques,
    }
  }, [par, x, y])
  if (par.faltam.length) return <p className="text-warn">{t("sheet.missing", { letras: par.faltam.join(", ") })}</p>
  if (par.aviso) return <p className="text-warn">{par.aviso}</p>
  if (!destaques.regioes.length) return <p className="text-warn">{t("sheet.target.pairNone")}</p>
  return <div className="max-w-3xl space-y-1.5">
    <p className="text-[11.5px] text-muted">{t("sheet.target.pairLegend")}</p>
    <Suspense fallback={<p role="status">{t("sheet.loading")}</p>}>
      <Grafico titulo={t("sheet.target.pairChart", { x: x.nome, y: y.nome })} dados={eixos} destaques={destaques} />
    </Suspense>
  </div>
}
