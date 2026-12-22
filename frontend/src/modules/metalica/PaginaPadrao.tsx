/**
 * O molde `components/pagina_padrao.py` do original, para as páginas da Estrutura metálica que o
 * seguem (Contenção lateral, Forças localizadas, Monovia, Viga mista, Aberturas na alma e Terças):
 * os campos de cada página (o `Campos` de cada tela), o desenho, o resultado (situação, maior
 * aproveitamento, governante, frase, avisos, tabelas por grupo, fórmulas e gráfico), o memorial
 * em Word e, com projeto, os cálculos gravados e o registro.
 *
 * A conta refaz a cada mudança. A tela guarda o valor de todos os campos, mesmo os que o caso
 * escolhido esconde (como a sessão do original); o servidor usa o padrão nos escondidos.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileText, Plus, Save, Trash2 } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { create } from "zustand"

import { Desenho2D } from "@/components/Desenho2D"
import { DesenhoEditavel } from "@/components/DesenhoEditavel"
import { TextoMarcado } from "@/components/Tex"
import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { Ajuda, Bloco, Metrica, useStatus } from "@/modules/metalica/comum"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { api, baixarEmissao, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import { edicoesDaFigura } from "./cotasEditaveis"

type S = components["schemas"]
export type Entrada = Record<string, unknown>
export type Catalogo = Omit<S["CatalogoPadrao"], "padrao"> & { padrao: Entrada }
type Resultado = Required<S["ResultadoPadrao"]>
type Gravado = Omit<S["CalculoPadraoGravado"], "entrada"> & { entrada: Entrada }
type Calculos = { calculos: Gravado[] }
type Atual = { id: string | null; nome: string; versao: number; registroIds: string[]; entrada: Entrada }

/** Os valores que outra tela deixa prontos para esta (o `st.session_state` + `switch_page` do original). */
export const usePreenchimento = create<{
  ferramenta: string | null; valores: Entrada; preencher: (ferramenta: string | null, valores?: Entrada) => void
}>()((set) => ({ ferramenta: null, valores: {}, preencher: (ferramenta, valores = {}) => set({ ferramenta, valores }) }))

/** Os textos de uma página: `c` os dela, `ajuda` o "?" de cada campo e `opcao` o nome de cada escolha. */
export function useTextos(K: string, catalogo: Catalogo) {
  const { t } = useTranslation()
  return {
    c: (chave: string, vars?: Record<string, unknown>) => t(`${K}.${chave}`, vars ?? {}),
    ajuda: (nome: string) => t(`${K}.help.${nome}`),
    /** O nome de uma opção da lista `campo` do catálogo, pela posição (o valor do motor, se faltar). */
    opcao: (lista: string, valor: string) => {
      const i = catalogo.opcoes[lista]?.indexOf(valor) ?? -1
      return i < 0 ? valor : t(`${K}.opt.${lista}.${i}`, { defaultValue: valor })
    },
  }
}
export type Textos = ReturnType<typeof useTextos>

export type CamposDaPagina = (p: {
  e: Entrada; mudar: (parte: Entrada) => void; catalogo: Catalogo; x: Textos
}) => ReactNode

const SITUACAO: Record<string, string> = { "ATENDE": "ok", "ATENDE COM RESSALVAS": "warning", "NÃO ATENDE": "fail" }
const COR_DA_FRASE: Record<string, string> = {
  "ATENDE": "border-ok/50 text-ok", "ATENDE COM RESSALVAS": "border-warn/50 text-warn", "NÃO ATENDE": "border-err/50 text-err",
}
const FUNDO: Record<string, string> = {
  "OK": "rgba(34, 197, 94, 0.28)", "NÃO OK": "rgba(239, 68, 68, 0.34)", "ALERTA": "rgba(245, 158, 11, 0.34)",
  "INFO": "rgba(59, 130, 246, 0.22)", "N/A": "rgba(148, 163, 184, 0.25)",
}

export function PaginaPadrao({ ferramenta, caminho, K, arquivo, Campos, figuraDoCaso }: {
  /** O nome da ferramenta no catálogo (`contencao_lateral`). */
  ferramenta: string
  /** O prefixo das rotas, sem `/api/v1` (`/steel/lateral-restraint`). */
  caminho: string
  /** O prefixo dos textos (`steel.restraint`). */
  K: string
  /** O nome do Word, como o `arquivo` do original. */
  arquivo: string
  Campos: CamposDaPagina
  /** O título e o "?" do bloco do desenho; sem ele, o desenho fica sem bloco próprio. */
  figuraDoCaso?: { titulo: string; ajuda: string }
}) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const base = `/api/v1${caminho}`
  const catalogo = useQuery({
    queryKey: [ferramenta, "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET(`${base}/catalog` as never), "project.readError") as Promise<Catalogo>,
  })
  const calculos = useQuery({
    queryKey: [ferramenta, projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET(`${base}/projects/{projeto_id}` as never, {
      params: { path: { projeto_id: projetoId! } },
    } as never), "project.readError") as Promise<Calculos>,
  })
  const pronto = catalogo.data && (!projetoId || calculos.data)
  return <PaginaProjeto titulo={`${K}.title`}>
    <p className="max-w-4xl text-muted">{t(`${K}.subtitle`)}</p>
    {pronto
      ? <Tela key={projetoId ?? "sem-projeto"} {...{ ferramenta, base, K, arquivo, Campos, figuraDoCaso, projetoId }}
        catalogo={catalogo.data!} calculos={calculos.data} />
      : <EsperaProjeto erro={catalogo.error ?? calculos.error} />}
  </PaginaProjeto>
}

const daGravado = (r: Gravado): Atual => ({
  id: r.documento.id, nome: r.documento.nome, versao: r.documento.versao, registroIds: r.registro_ids ?? [], entrada: r.entrada,
})

function Tela({ ferramenta, base, K, arquivo, Campos, figuraDoCaso, projetoId, catalogo, calculos }: {
  ferramenta: string; base: string; K: string; arquivo: string; Campos: CamposDaPagina
  figuraDoCaso?: { titulo: string; ajuda: string }; projetoId: string | null; catalogo: Catalogo; calculos: Calculos | undefined
}) {
  const { t } = useTranslation()
  const P = "steel.page"
  const x = useTextos(K, catalogo)
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = calculos?.calculos ?? []
  const novo = (quantos: number, valores: Entrada = {}): Atual => ({
    id: null, nome: x.c("newName", { numero: quantos + 1 }), versao: 0, registroIds: [], entrada: { ...catalogo.padrao, ...valores },
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const preenchido = usePreenchimento.getState()
    if (preenchido.ferramenta === ferramenta) {
      preenchido.preencher(null)
      return novo(lista.length, preenchido.valores)
    }
    const c = lista.find((g) => g.documento.id === pedido) ?? lista[0]
    return c ? daGravado(c) : novo(lista.length)
  })
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const trocar = (proximo: Atual) => {
    setAtual(proximo)
    setSujo(false)
    setMensagem("")
  }
  const podeSair = () => !sujo || window.confirm(t(`${P}.discard`, { nome: atual.nome }))
  useEffect(() => {
    const c = pedido ? lista.find((g) => g.documento.id === pedido) : undefined
    if (!c) return
    pedir(null)
    if (c.documento.id !== atual.id && podeSair()) trocar(daGravado(c))
  }, [pedido])

  const mudar = (parte: Entrada) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  const e = atual.entrada
  const [calculada, setCalculada] = useState(e)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(e), 300)
    return () => window.clearTimeout(espera)
  }, [e])
  const conta = useQuery({
    queryKey: [ferramenta, "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST(`${base}/calculate` as never, { body: calculada } as never), "project.readError") as Promise<Resultado>,
  })
  const r = conta.data

  const atualizar = () => Promise.all([[ferramenta, projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: e, versao: atual.versao }
      return (atual.id
        ? dados(api.PUT(`${base}/projects/{projeto_id}/{documento_id}` as never, {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        } as never), "project.writeError")
        : dados(api.POST(`${base}/projects/{projeto_id}` as never, {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        } as never), "project.writeError")) as Promise<Gravado>
    },
    onSuccess: (c) => {
      setAtual(daGravado(c))
      setSujo(false)
      setMensagem(t(`${P}.saved`, { versao: c.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE(`${base}/projects/{projeto_id}/{documento_id}` as never, {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    } as never), "project.writeError") as Promise<Calculos>,
    onSuccess: (restantes) => {
      trocar(restantes.calculos[0] ? daGravado(restantes.calculos[0]) : novo(0))
      setMensagem(t(`${P}.deleted`))
      void atualizar()
    },
  })
  const registrar = useMutation({
    mutationFn: () => registrarDocumento(atual.id!, atual.versao),
    onSuccess: (itens) => {
      setAtual((a) => ({ ...a, registroIds: itens.map((i) => i.id) }))
      void atualizar()
    },
  })
  const word = useMutation({
    mutationFn: async (formato: "docx" | "pdf") => baixarArquivo(await baixarEmissao(`${base}/report/${formato}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(e),
    }), `${arquivo}.${formato}`),
  })
  const wordDoRegistro = useMutation({
    mutationFn: async (registroId: string) => {
      if (projetoId) baixarArquivo(await baixarTrecho(projetoId, registroId), `${arquivo}.docx`)
    },
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending

  return <>
    {projetoId
      ? <section aria-label={t(`${P}.items`)} className="flex flex-wrap items-end gap-2 rounded border border-line p-3">
        <div className="grid gap-1">
          <label htmlFor={`${ferramenta}-escolhido`} className="text-muted">{t(`${P}.item`)}</label>
          <select id={`${ferramenta}-escolhido`} className={cx(campo, "min-w-48")} value={atual.id ?? ""} disabled={ocupado}
            onChange={(ev) => {
              const c = lista.find((g) => g.documento.id === ev.currentTarget.value)
              if (c && podeSair()) trocar(daGravado(c))
            }}>
            {!atual.id && <option value="">{t(`${P}.unsavedOption`, { nome: atual.nome })}</option>}
            {lista.map((g) => <option key={g.documento.id} value={g.documento.id}>
              {g.documento.nome}{g.resumo ? ` — ${t(`${P}.situation.${SITUACAO[g.resumo.situacao] ?? "ok"}`)}` : ""}
            </option>)}
          </select>
        </div>
        <div className="grid gap-1">
          <label htmlFor={`${ferramenta}-nome`} className="text-muted">{t(`${P}.name`)}</label>
          <input id={`${ferramenta}-nome`} className={cx(campo, "min-w-48")} value={atual.nome} maxLength={120} onChange={(ev) => {
            const nome = ev.currentTarget.value
            setAtual((a) => ({ ...a, nome }))
            setSujo(true)
          }} />
        </div>
        <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(novo(lista.length)) }}>
          <Plus size={13} />{t(`${P}.newItem`)}
        </Botao>
        <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
          <Save size={13} />{t(`${P}.save`)}
        </Botao>
        {atual.id && <Botao disabled={ocupado} onClick={() => {
          if (window.confirm(t(`${P}.deleteConfirm`, { nome: atual.nome }))) apagar.mutate()
        }}><Trash2 size={13} />{t(`${P}.delete`)}</Botao>}
        <p role="status" className="basis-full text-muted">
          {mensagem || (atual.id
            ? t(sujo ? `${P}.versionDirty` : `${P}.version`, { versao: atual.versao })
            : t(`${P}.notSaved`))}
        </p>
        <ErroProjeto erro={gravar.error ?? apagar.error} />
      </section>
      : <p className="text-muted">{t(`${P}.noProject`)}</p>}

    <Campos e={e} mudar={mudar} catalogo={catalogo} x={x} />

    {conta.isError && <p role="alert" className="text-err">{mensagemDoErro(conta.error)}</p>}
    {r && r.erros.length > 0 && <div role="alert" className="space-y-1">
      {r.erros.map((erro, i) => <p key={i} className="rounded border border-err/50 p-2 text-err">{erro}</p>)}
    </div>}
    {r?.calculado && <>
      {r.figuras.map((f, i) => {
        const edicoes = ferramenta === "contencao_lateral" ? edicoesDaFigura({
          ferramenta, indice: i, entrada: e, rotular: (chave) => x.c("field." + chave),
          mudar: (chave, valor) => mudar({ [chave]: valor }),
        }) : []
        const desenho = f.dados && edicoes.length > 0
          ? <DesenhoEditavel dados={f.dados} edicoes={edicoes} />
          : f.dados ? <div className="mx-auto max-w-3xl"><Desenho2D dados={f.dados} ampliar /></div>
          : <img src={f.svg} alt={f.titulo} className="desenho-no-tema mx-auto w-full max-w-3xl rounded bg-white" />
        return figuraDoCaso ? <Bloco key={i} titulo={figuraDoCaso.titulo} ajuda={figuraDoCaso.ajuda}>
          {desenho}
        </Bloco> : <div key={i}>{desenho}</div>
      })}
      <ResultadoDaPagina r={r} carregando={conta.isFetching} />
      <Bloco titulo={t(`${P}.memorial`)} ajuda={t(`${P}.help.sec_memorial`)}>
        <div className="flex flex-wrap items-center gap-2">
          <Botao disabled={word.isPending} title={t(`${P}.help.btn_word`)} onClick={() => word.mutate("docx")}>
            <Download size={13} />{t(`${P}.word`)}
          </Botao>
          <Botao disabled={word.isPending} onClick={() => word.mutate("pdf")}>
            <Download size={13} />{t("steel.reportPdf")}
          </Botao>
          {projetoId && <>
            <Botao disabled={!atual.id || sujo || ocupado} title={t(`${P}.help.sec_registrar`)} onClick={() => registrar.mutate()}>
              <FileText size={13} />{x.c("registerThis")}
            </Botao>
            {atual.registroIds.length > 0 && <>
              <span className="text-muted">{t(`${P}.registered`, { versao: atual.versao })}</span>
              <Botao disabled={wordDoRegistro.isPending} onClick={() => wordDoRegistro.mutate(atual.registroIds[0]!)}>
                <Download size={13} />{t(`${P}.wordRegistered`)}
              </Botao>
            </>}
            {(!atual.id || sujo) && <span className="text-muted">{t(`${P}.saveFirst`)}</span>}
          </>}
          {!projetoId && <span className="text-muted">{t(`${P}.noProjectRegister`)}</span>}
        </div>
        <ErroProjeto erro={registrar.error ?? word.error ?? wordDoRegistro.error} />
      </Bloco>
    </>}
  </>
}

/** O `mostrar_resultado` do original. */
export function ResultadoDaPagina({ r, carregando }: { r: S["ResultadoPadrao"]; carregando: boolean }) {
  const { t } = useTranslation()
  const P = "steel.page"
  const status = useStatus()
  const [detalhes, setDetalhes] = useState(false)
  const [grafico, setGrafico] = useState(false)
  const colunas = ["verificacao", "solicitante", "resistente", "aproveitamento", "status"] as const
  const ajudaDaColuna: Record<string, string> = {
    solicitante: "solicitante", resistente: "resistente", aproveitamento: "aproveitamento", status: "status",
  }
  return <section aria-label={t(`${P}.result`)} aria-busy={carregando || undefined} className="space-y-2.5 rounded border border-line p-3">
    <div className="flex items-center gap-1.5">
      <h2 className="text-[13px] font-semibold">{t(`${P}.result`)}</h2>
      <Ajuda texto={t(`${P}.help.sec_resultado`)} rotulo={t(`${P}.result`)} />
    </div>
    <div className="flex flex-wrap gap-2">
      <Metrica rotulo={t(`${P}.situationLabel`)} ajuda={t(`${P}.help.res_situacao`)}
        valor={t(`${P}.situation.${SITUACAO[r.situacao] ?? "ok"}`)} />
      <Metrica rotulo={t(`${P}.maxUtil`)} ajuda={t(`${P}.help.res_utilizacao`)} valor={typeof r.aproveitamento === "number" ? `${Math.round(100 * r.aproveitamento)} %` : r.aproveitamento} />
      <Metrica rotulo={t(`${P}.governs`)} ajuda={t(`${P}.help.res_governa`)} valor={r.governa ?? "—"} className="text-[13px]" />
    </div>
    <p role="status" className={cx("rounded border p-2", COR_DA_FRASE[r.situacao])}>{r.frase}</p>
    {(r.avisos?.length ?? 0) > 0 && <ul className="list-disc pl-5">{r.avisos?.map((a, i) => <li key={i}><TextoMarcado texto={a} /></li>)}</ul>}
    {r.grupos?.map((g) => <div key={g.nome} className="space-y-1">
      <h3 className="font-semibold">{g.nome}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr>{colunas.map((c) => <th key={c} scope="col" className="px-2 py-1 align-bottom font-medium text-muted">
            <span className="inline-flex items-center gap-1">
              {t(`${P}.column.${c}`)}
              {ajudaDaColuna[c] && <Ajuda texto={t(`steel.checks.help.${ajudaDaColuna[c]}`)} rotulo={t(`${P}.column.${c}`)} />}
            </span>
          </th>)}</tr></thead>
          <tbody>{g.linhas.map((v, i) => <tr key={i} className="border-t border-line">
            <td className="min-w-56 px-2 py-1.5 align-top">{v.verificacao}</td>
            <td className="px-2 py-1.5 align-top tabular-nums whitespace-nowrap">{v.solicitante}</td>
            <td className="px-2 py-1.5 align-top tabular-nums whitespace-nowrap">{v.resistente}</td>
            <td className="px-2 py-1.5 align-top tabular-nums">{v.aproveitamento}</td>
            <td className="px-2 py-1.5 align-top whitespace-nowrap" style={{ backgroundColor: FUNDO[v.status] }}>{status(v.status)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>)}
    <details open={detalhes} onToggle={(ev) => setDetalhes(ev.currentTarget.open)} className="rounded border border-line">
      <summary className="cursor-pointer px-2 py-1.5">{t(`${P}.details`)}</summary>
      {detalhes && <div className="space-y-3 p-2">{r.grupos?.map((g) => <div key={g.nome} className="space-y-1.5">
        <h4 className="font-semibold">{g.nome}</h4>
        {g.linhas.map((v, i) => <p key={i}>
          <strong>{v.verificacao}</strong> — {status(v.status)} ({v.solicitante} / {v.resistente})
          {v.formula && <><br />{t(`${P}.formula`)}: <span className="font-mono text-[11px]">{v.formula}</span></>}
          {v.referencia && <><br />{t(`${P}.reference`)}: {v.referencia}</>}
        </p>)}
      </div>)}</div>}
    </details>
    {r.grafico && r.grafico.length > 0 && <details open={grafico} onToggle={(ev) => setGrafico(ev.currentTarget.open)} className="rounded border border-line">
      <summary className="cursor-pointer px-2 py-1.5">{t(`${P}.chart`)}</summary>
      {grafico && <GraficoDoAproveitamento barras={r.grafico} />}
    </details>}
  </section>
}

/** As barras de `core.graficos_memorial.grafico_das_verificacoes`: cinza passa, vermelho reprova, 100 % marcado. */
function GraficoDoAproveitamento({ barras }: { barras: Resultado["grafico"] }) {
  const { t } = useTranslation()
  const maior = Math.max(110, ...barras.map((b) => Math.min(b.valor, 400)))
  return <figure className="space-y-1 p-2" aria-label={t("steel.page.chartTitle")}>
    <figcaption className="font-semibold">{t("steel.page.chartTitle")}</figcaption>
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
