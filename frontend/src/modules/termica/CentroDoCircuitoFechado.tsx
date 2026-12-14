/**
 * Circuito fechado (TE-003): a página `app_pages/circuito_fechado.py` do original. A prancheta é a
 * do original (`components/prancheta_circuito`); o painel do item selecionado mostra os campos de
 * cada peça (`CAMPOS` da página) e as tabelas completam pontos e tubos. A conta (hidráulica, regime
 * e o tempo) refaz a cada mudança, e o tempo toca no tocador do original. Com projeto, cada
 * circuito é um documento.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Eraser, FileText, Plus, RotateCcw, Save, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { ComponenteOriginal } from "@/components/original/ComponenteOriginal"
import { PRANCHETA_DO_CIRCUITO, TOCADOR } from "@/components/original/componentes"
import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { Cabecalho, Celula, TabelaDoMotor } from "@/modules/fluidos/pecas"
import {
  Ajuda, CampoEscolha, CampoNumero, CampoTexto, GrupoComAjuda, Interruptor, Metrica, Opcoes, TabelaDeVerificacoes, linhaQueGoverna, useFormato, useVeredito, usoDaLinha,
} from "@/modules/metalica/comum"
import { CaixaNoClique } from "@/modules/plataforma/CaixaNoClique"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { Grupo, Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { api, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

type S = components["schemas"]
type Entrada = S["EntradaDoCircuito"]
type Catalogo = S["CatalogoDoCircuito"]
type Circuitos = S["CircuitosDoProjeto"]
type Gravado = S["CircuitoGravado"]
type Resultado = S["ResultadoDoCircuito"]
type CampoDoCircuito = S["CampoDoCircuito"]
type Item = Record<string, unknown>
type Desenho = { nos: Item[]; trechos: Item[] }
type Selecao = { tipo: "no" | "trecho"; id: string } | null
type Atual = { id: string | null; nome: string; versao: number; registroIds: string[]; entrada: Entrada }
type Mudar = (parte: Partial<Entrada>) => void

const K = "thermal.circuit"
/** A prancheta do original tem 470 px fixos; aqui ela ocupa o que sobra da tela, em FHD ou QHD. */
const PRANCHETA = { ...PRANCHETA_DO_CIRCUITO, css: `${PRANCHETA_DO_CIRCUITO.css}\n.area { height: max(330px, calc(100vh - 34vh - 290px)); }` }
const daGravado = (r: Gravado): Atual => ({
  id: r.documento.id, nome: r.documento.nome, versao: r.documento.versao, registroIds: r.registro_ids ?? [], entrada: r.entrada,
})
const desenhoDe = (e: Entrada): Desenho => ({ nos: e.desenho.nos ?? [], trechos: e.desenho.trechos ?? [] })
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const texto = (v: unknown): string => (v == null ? "" : String(v))
/** As casas do `format` do original (`%.2f` → 2). */
const casasDe = (formato: string) => Number(/%\.(\d)f/.exec(formato)?.[1] ?? 2)

export function CentroDoCircuitoFechado() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["circuito-fechado", "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/thermal/closed-circuit/catalog"), "project.readError"),
  })
  const circuitos = useQuery({
    queryKey: ["circuito-fechado", projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/thermal/closed-circuit/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  const pronto = catalogo.data && (!projetoId || circuitos.data)
  if (pronto) return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data!} circuitos={circuitos.data} />
  return <PaginaProjeto titulo={`${K}.title`}>
    <p className="max-w-4xl text-muted">{t(`${K}.subtitle`)}</p>
    <EsperaProjeto erro={catalogo.error ?? circuitos.error} />
  </PaginaProjeto>
}

function Tela({ projetoId, catalogo, circuitos }: { projetoId: string | null; catalogo: Catalogo; circuitos: Circuitos | undefined }) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = circuitos?.circuitos ?? []
  const novo = (quantos: number): Atual => ({
    id: null, nome: t(`${K}.newName`, { numero: quantos + 1 }), versao: 0, registroIds: [], entrada: catalogo.padrao,
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const c = lista.find((x) => x.documento.id === pedido) ?? lista[0]
    return c ? daGravado(c) : novo(lista.length)
  })
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const [versao, setVersao] = useState(0)
  const [ajuste, setAjuste] = useState(0)
  const [selecao, setSelecao] = useState<Selecao>(null)
  const trocar = (proximo: Atual) => {
    setAtual(proximo)
    setSujo(false)
    setMensagem("")
    setSelecao(null)
    setVersao((v) => v + 1)
    setAjuste((a) => a + 1)
  }
  const podeSair = () => !sujo || window.confirm(t(`${K}.discard`, { nome: atual.nome }))
  useEffect(() => {
    const c = pedido ? lista.find((x) => x.documento.id === pedido) : undefined
    if (!c) return
    pedir(null)
    if (c.documento.id !== atual.id && podeSair()) trocar(daGravado(c))
  }, [pedido])

  const mudar: Mudar = (parte) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  const mudarDesenho = (desenho: Desenho, { ajustar = false } = {}) => {
    mudar({ desenho })
    setVersao((v) => v + 1)
    if (ajustar) setAjuste((a) => a + 1)
  }
  const [calculada, setCalculada] = useState(atual.entrada)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(atual.entrada), 300)
    return () => window.clearTimeout(espera)
  }, [atual.entrada])
  const conta = useQuery({
    queryKey: ["circuito-fechado", "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/thermal/closed-circuit/calculate", { body: calculada }), "project.readError"),
  })
  const r = conta.data

  const atualizar = () => Promise.all([["circuito-fechado", projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: atual.entrada, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/thermal/closed-circuit/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/thermal/closed-circuit/projects/{projeto_id}", {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        }), "project.writeError")
    },
    onSuccess: (c) => {
      setAtual(daGravado(c))
      setSujo(false)
      setMensagem(t(`${K}.saved`, { versao: c.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE("/api/v1/thermal/closed-circuit/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.circuitos[0] ? daGravado(restantes.circuitos[0]) : novo(0))
      setMensagem(t(`${K}.deleted`))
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
  const memorial = useMutation({
    mutationFn: async (registroId: string) => {
      if (projetoId) baixarArquivo(await baixarTrecho(projetoId, registroId), "memorial-circuito-fechado.docx")
    },
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const desenho = desenhoDe(atual.entrada)
  const naPrancheta = useMemo(() => ({ dados: desenho, versao, ajustar: ajuste, marcas: r?.marcas ?? null }),
    [atual.entrada.desenho, versao, ajuste, r?.marcas])
  const f = useFormato()
  const veredito = useVeredito()
  const [vista, setVista] = useState<"prancheta" | "tempo">("prancheta")

  const barra = projetoId ? <section aria-label={t(`${K}.circuits`)} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <label htmlFor="circuito-escolhido" className="sr-only">{t(`${K}.circuit`)}</label>
    <select id="circuito-escolhido" className={cx(campo, "!w-56")} value={atual.id ?? ""} disabled={ocupado}
      onChange={(e) => {
        const c = lista.find((x) => x.documento.id === e.currentTarget.value)
        if (c && podeSair()) trocar(daGravado(c))
      }}>
      {!atual.id && <option value="">{t(`${K}.unsavedOption`, { nome: atual.nome })}</option>}
      {lista.map((x) => <option key={x.documento.id} value={x.documento.id}>
        {x.documento.nome} — {t(`${K}.summary`, { pontos: x.resumo.pontos, trechos: x.resumo.trechos })}
        {x.resumo.status ? ` · ${x.resumo.status}` : ""}
      </option>)}
    </select>
    <label htmlFor="circuito-nome" className="sr-only">{t(`${K}.name`)}</label>
    <input id="circuito-nome" className={cx(campo, "!w-44")} value={atual.nome} maxLength={120} onChange={(e) => {
      const nome = e.currentTarget.value
      setAtual((a) => ({ ...a, nome }))
      setSujo(true)
    }} />
    <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(novo(lista.length)) }}>
      <Plus size={13} />{t(`${K}.newCircuit`)}
    </Botao>
    {atual.id && <Botao disabled={ocupado} onClick={() => {
      if (window.confirm(t(`${K}.deleteConfirm`, { nome: atual.nome }))) apagar.mutate()
    }}><Trash2 size={13} />{t(`${K}.delete`)}</Botao>}
    <p role="status" className="text-muted">
      {mensagem || (atual.id
        ? t(sujo ? `${K}.versionDirty` : `${K}.version`, { versao: atual.versao })
        : t(`${K}.notSaved`))}
    </p>
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {r?.status != null && <Botao disabled={!atual.id || sujo || ocupado} onClick={() => registrar.mutate()}
        title={t(`${K}.help.registrar`)}>
        <FileText size={13} />{t(`${K}.registerCircuit`)}
      </Botao>}
      {atual.registroIds.length > 0 && <Botao disabled={memorial.isPending} onClick={() => memorial.mutate(atual.registroIds[0]!)}>
        <Download size={13} />{t(`${K}.word`)}
      </Botao>}
      <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
        <Save size={13} />{t(`${K}.save`)}
      </Botao>
    </div>
    {atual.registroIds.length > 0 && <p className="w-full text-ok">{t(`${K}.registered`, { versao: atual.versao })}</p>}
    <ErroProjeto erro={gravar.error ?? apagar.error ?? registrar.error ?? memorial.error} />
  </section> : <p className="min-w-0 flex-1 text-muted">{t(`${K}.noProject`)}</p>

  const linhas = r?.verificacoes ?? []
  const pior = linhas.length ? linhaQueGoverna(linhas) : undefined
  const uso = pior ? usoDaLinha(pior) : -1
  const resposta = r?.status != null && <Resposta rotulo={t("screen.results")} desatualizada={conta.isPlaceholderData}
    {...veredito(String(r.status))}
    aproveitamento={uso >= 0 ? uso : undefined} percentual={uso >= 0 ? `${Math.round(uso * 100)}%` : undefined}
    governa={pior && uso >= 0 ? t("screen.governsText", { nome: String(pior.nome) }) : undefined}
    metricas={[
      { rotulo: t(`${K}.pumpFlow`), valor: `${f(r.vazao_bomba_m3h ?? 0, 2)} m³/h` },
      ...(r.saida_mais_quente ? [{ rotulo: t(`${K}.hottest`),
        valor: `${f(Number(r.saida_mais_quente.valor), 1)} °C (${String(r.saida_mais_quente.nome)})` }] : []),
      ...(r.tem_vaso ? [
        { rotulo: t(`${K}.vesselMetric`), valor: t(`${K}.upTo`, { valor: f(r.vaso_bar ?? 0, 2) }) },
        { rotulo: t(`${K}.stabilises`), valor: r.estabiliza ?? "—" },
      ] : []),
    ]} />

  const dadosDaTela = <>
    <Grupo titulo={t("screen.selectedItem")}>
      <Selecionado desenho={desenho} selecao={selecao} catalogo={catalogo} r={r} mudar={mudarDesenho} />
    </Grupo>
    <Condicoes e={atual.entrada} mudar={mudar} catalogo={catalogo} />
    <Tempo e={atual.entrada} mudar={mudar} />
  </>

  const abas: AbaDaTela[] = [
    { id: "resultados", titulo: t("screen.results"), conteudo:
      <ResultadoDoCircuito r={r} erro={conta.isError ? conta.error : null} carregando={conta.isFetching} /> },
    { id: "tabelas", titulo: t(`${K}.secTables`), contagem: desenho.nos.length + desenho.trechos.length,
      conteudo: <Tabelas desenho={desenho} catalogo={catalogo} r={r} mudar={mudarDesenho} /> },
    ...(r?.status != null ? [{ id: "premissas", titulo: t(`${K}.assumptions`), conteudo:
      <ul className="max-w-4xl list-disc space-y-1 pl-5">{r.premissas?.map((p) => <li key={p}>{p}</li>)}</ul> }] : []),
  ]
  const mostrar = r?.cena ? vista : "prancheta"

  return <TelaDeCalculo
    titulo={<><h1>{t(`${K}.title`)}</h1><Ajuda texto={t(`${K}.subtitle`)} rotulo={t(`${K}.title`)} /></>}
    barra={barra} resposta={resposta} dados={dadosDaTela} abas={abas}>
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {r?.cena && <>
          <Botao aria-pressed={mostrar === "prancheta"} variante={mostrar === "prancheta" ? "primario" : "normal"}
            onClick={() => setVista("prancheta")}>{t("screen.drawing")}</Botao>
          <Botao aria-pressed={mostrar === "tempo"} variante={mostrar === "tempo" ? "primario" : "normal"}
            onClick={() => setVista("tempo")}>{t("screen.overTime")}</Botao>
        </>}
        {mostrar === "prancheta" && <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1">
            <Botao onClick={() => { setSelecao(null); mudarDesenho(catalogo.exemplo as Desenho, { ajustar: true }) }}>
              <RotateCcw size={13} />{t(`${K}.example`)}
            </Botao>
            <Ajuda texto={t(`${K}.help.exemplo`)} rotulo={t(`${K}.example`)} />
          </span>
          <span className="flex items-center gap-1">
            <Botao onClick={() => { setSelecao(null); mudarDesenho({ nos: [], trechos: [] }, { ajustar: true }) }}>
              <Eraser size={13} />{t(`${K}.clear`)}
            </Botao>
            <Ajuda texto={t(`${K}.help.limpar`)} rotulo={t(`${K}.clear`)} />
          </span>
        </div>}
      </div>
      <div hidden={mostrar !== "prancheta"} className="space-y-1">
        <CaixaNoClique caixa={selecao && desenho[selecao.tipo === "no" ? "nos" : "trechos"].some((x) => x.id === selecao.id)
          ? <Selecionado desenho={desenho} selecao={selecao} catalogo={catalogo} r={r} mudar={mudarDesenho} marca="item-no-desenho" />
          : null}>
          <ComponenteOriginal {...PRANCHETA} rotulo="prancheta-do-circuito" dados={naPrancheta}
            aoEvento={(evento, valor) => {
              const v = valor as { dados?: Desenho; versao?: number; tipo?: string; id?: string } | null
              if (evento === "edicao" && v?.dados && Array.isArray(v.dados.nos) && Array.isArray(v.dados.trechos)) {
                mudar({ desenho: { nos: v.dados.nos, trechos: v.dados.trechos } })
                setVersao(Number(v.versao ?? 0))
              } else if (evento === "selecao") {
                setSelecao(v && (v.tipo === "no" || v.tipo === "trecho") && v.id ? { tipo: v.tipo, id: v.id } : null)
              }
            }} />
        </CaixaNoClique>
        <p className="text-[11px] text-muted">{t(`${K}.drawingNote`)}</p>
      </div>
      {mostrar === "tempo" && r?.cena && <ComponenteOriginal {...TOCADOR} rotulo="tocador-do-circuito" dados={r.cena} />}
    </div>
  </TelaDeCalculo>
}

function Condicoes({ e, mudar, catalogo }: { e: Entrada; mudar: Mudar; catalogo: Catalogo }) {
  const { t } = useTranslation()
  return <GrupoComAjuda titulo={t(`${K}.secConditions`)} ajuda={t(`${K}.help.sec_condicoes`)}>
    <div className="grid gap-3">
      <CampoEscolha rotulo={t(`${K}.fluid`)} ajuda={t(`${K}.help.fluido`)} valor={e.fluido ?? catalogo.fluidos[0]!}
        mudar={(fluido) => mudar({ fluido })} opcoes={catalogo.fluidos.map((f): [string, string] => [f, f])} />
      <CampoNumero rotulo={t(`${K}.tAir`)} ajuda={t(`${K}.help.t_ar`)} valor={e.t_ar ?? 30} passo={1} mudar={(t_ar) => mudar({ t_ar })} />
      <CampoNumero rotulo={t(`${K}.tStart`)} ajuda={t(`${K}.help.t_inicial`)} valor={e.t_inicial ?? 25} passo={1}
        mudar={(t_inicial) => mudar({ t_inicial })} />
      <CampoNumero rotulo={t(`${K}.pMin`)} ajuda={t(`${K}.help.p_min`)} valor={e.p_min ?? 0} passo={0.1} mudar={(p_min) => mudar({ p_min })} />
      <CampoNumero rotulo={t(`${K}.vMax`)} ajuda={t(`${K}.help.v_max`)} valor={e.v_max ?? 3} minimo={0.1} passo={0.1}
        mudar={(v_max) => mudar({ v_max })} />
    </div>
  </GrupoComAjuda>
}

function Tempo({ e, mudar }: { e: Entrada; mudar: Mudar }) {
  const { t } = useTranslation()
  const ar = e.perfil_ar ?? []
  const carga = e.perfil_carga ?? []
  return <GrupoComAjuda titulo={t(`${K}.secTime`)} ajuda={t(`${K}.help.sec_tempo`)}>
    <div className="grid gap-3">
      <Opcoes rotulo={t(`${K}.duration`)} ajuda={t(`${K}.help.duracao_modo`)} valor={e.automatico === false ? "informar" : "auto"}
        mudar={(v) => mudar({ automatico: v === "auto" })} opcoes={["auto", "informar"]}
        nomeDe={(v) => t(v === "auto" ? `${K}.auto` : `${K}.enter`)} />
      {e.automatico === false
        ? <CampoNumero rotulo={t(`${K}.hours`)} ajuda={t(`${K}.help.duracao`)} valor={e.horas ?? 2} minimo={0.01} passo={0.5}
          mudar={(horas) => mudar({ horas })} />
        : null}
      <Interruptor rotulo={t(`${K}.day`)} ajuda={t(`${K}.help.dia`)} ligado={e.dia ?? false} mudar={(dia) => mudar({ dia })} />
    </div>
    {e.dia && <div className="max-h-64 overflow-y-auto">
      <table aria-label={t(`${K}.day`)} className="w-full text-[12px]">
        <thead><tr>
          <Cabecalho rotulo={t(`${K}.hour`)} ajuda={t(`${K}.help.perfil`)} />
          <Cabecalho rotulo={t(`${K}.air`)} ajuda={t(`${K}.help.perfil`)} />
          <Cabecalho rotulo={t(`${K}.load`)} ajuda={t(`${K}.help.perfil`)} />
        </tr></thead>
        <tbody>{Array.from({ length: 24 }, (_, h) => <tr key={h} className="border-t border-line">
          <td className="px-2">{String(h).padStart(2, "0")}h</td>
          {/* Vazio, a hora segue o ar de projeto: a tabela da página nasce com ele em toda hora. */}
          <td className="px-1 py-0.5"><Celula rotulo={`${t(`${K}.air`)} ${h}`} valor={ar[h] ?? e.t_ar ?? 30}
            mudar={(v) => mudar({ perfil_ar: ar.map((x, i) => (i === h ? v : x)) })} /></td>
          <td className="px-1 py-0.5"><Celula rotulo={`${t(`${K}.load`)} ${h}`} minimo={0} valor={carga[h] ?? null}
            mudar={(v) => mudar({ perfil_carga: carga.map((x, i) => (i === h ? v : x)) })} /></td>
        </tr>)}</tbody>
      </table>
    </div>}
  </GrupoComAjuda>
}

function comCampo(desenho: Desenho, lista: "nos" | "trechos", id: string, campo_: string, valor: unknown): Desenho {
  return { ...desenho, [lista]: desenho[lista].map((x) => (x.id === id ? { ...x, [campo_]: valor } : x)) }
}

function Selecionado({ desenho, selecao, catalogo, r, mudar, marca = "item-selecionado" }: {
  desenho: Desenho; selecao: Selecao; catalogo: Catalogo; r: Resultado | undefined; mudar: (d: Desenho) => void
  /** Para distinguir o do painel do que abre sobre o desenho. */
  marca?: string
}) {
  const { t } = useTranslation()
  const f = useFormato()
  const lista = selecao?.tipo === "no" ? "nos" : "trechos"
  const item = selecao ? desenho[lista].find((x) => x.id === selecao.id) : undefined
  if (!selecao || !item) {
    return <div data-testid={marca} className="space-y-1">
      <p className="font-semibold">{t(`${K}.nothingSelected`)}</p>
      <p className="text-[11px] text-muted">{t(`${K}.help.sel_nada`)}</p>
    </div>
  }
  const id = String(item.id)
  const muda = (campo_: string, valor: unknown) => mudar(comCampo(desenho, lista, id, campo_, valor))
  const campos = lista === "nos"
    ? [{ campo: "cota", rotulo: "Cota (m)", formato: "%.2f" }, ...(item.vaso ? catalogo.campos_do_vaso : [])]
    : catalogo.campos[texto(item.tipo) || catalogo.tubo] ?? []
  const tipo = texto(item.tipo) || catalogo.tubo
  const titulo = lista === "nos"
    ? `${t(`${K}.point`)} ${texto(item.nome)}${item.vaso ? ` · ${t(`${K}.vessel`)}` : ""}`
    : `${t(`${K}.type.${tipo}`, { defaultValue: catalogo.tipos[tipo] ?? tipo })} ${texto(item.nome)}`
  const ponto = lista === "nos" ? r?.por_ponto?.[id] : undefined
  const elemento = lista === "trechos" ? r?.por_elemento?.[id] : undefined
  return <div data-testid={marca} key={id} className="grid content-start gap-2">
    <p className="font-semibold">{titulo}</p>
    <CampoTexto rotulo={t(`${K}.name`)} ajuda={t(`${K}.help.c_nome`)} valor={texto(item.nome)} mudar={(v) => muda("nome", v)} />
    {campos.map((c) => <CampoDoItem key={c.campo} c={c} item={item} catalogo={catalogo} desenho={desenho} mudar={muda} />)}
    {ponto && <p className="text-[11px] text-muted">
      {t(`${K}.pointResult`, { pressao: f(ponto.pressao_bar, 2) })}
      {ponto.temperatura != null && t(`${K}.pointTemp`, { temperatura: f(ponto.temperatura, 1) })}
    </p>}
    {elemento && <p className="text-[11px] text-muted">
      {t(`${K}.elementResult`, { vazao: f(elemento.vazao_m3h, 2) })}
      {elemento.saida != null && elemento.entrada != null
        && t(`${K}.elementTemps`, { entrada: f(elemento.entrada, 1), saida: f(elemento.saida, 1) })}
    </p>}
  </div>
}

function CampoDoItem({ c, item, catalogo, desenho, mudar }: {
  c: CampoDoCircuito; item: Item; catalogo: Catalogo; desenho: Desenho; mudar: (campo: string, valor: unknown) => void
}) {
  const { t } = useTranslation()
  const f = useFormato()
  const rotulo = c.campo === "cota" ? t(`${K}.elevation`) : t(`${K}.field.${c.rotulo}`, { defaultValue: c.rotulo })
  const ajuda = t(`${K}.help.c_${c.campo}`, { defaultValue: t(`${K}.help.c_nome`) })
  const valor = item[c.campo] ?? catalogo.padroes[c.campo]
  if (c.formato === "liga") {
    return <Interruptor rotulo={rotulo} ajuda={ajuda} ligado={Boolean(valor)} mudar={(v) => mudar(c.campo, v)} />
  }
  if (c.formato === "material") {
    const atual = catalogo.materiais.includes(texto(item.material)) ? texto(item.material) : catalogo.materiais[0]!
    return <CampoEscolha rotulo={rotulo} ajuda={ajuda} valor={atual} mudar={(v) => mudar(c.campo, v)}
      opcoes={catalogo.materiais.map((m): [string, string] => [m, m])} />
  }
  if (c.formato === "controle") {
    const nomes = Object.keys(catalogo.controles)
    const atual = nomes.find((n) => catalogo.controles[n] === item.controle) ?? nomes[0]!
    return <CampoEscolha rotulo={rotulo} ajuda={ajuda} valor={atual} mudar={(v) => mudar(c.campo, catalogo.controles[v])}
      opcoes={nomes.map((n): [string, string] => [n, t(`${K}.control.${n}`, { defaultValue: n })])} />
  }
  if (c.formato === "comprimento") {
    // O comprimento desenhado, como o `placeholder` da página, quando o real está vazio.
    return <div className="flex flex-col justify-end gap-1">
      <span className="flex items-center gap-1 text-muted">{rotulo}<Ajuda texto={ajuda} rotulo={rotulo} /></span>
      <Celula rotulo={rotulo} minimo={0} valor={numero(item.comprimento)} mudar={(v) => mudar(c.campo, v)} />
      {numero(item.comprimento) == null && <span className="text-[11px] text-muted">
        {t(`${K}.drawnPlaceholder`, { comprimento: f(comprimentoDesenhado(desenho, item), 2) })}
      </span>}
    </div>
  }
  const passo = 10 ** -casasDe(c.formato)
  return <CampoNumero rotulo={rotulo} ajuda={ajuda} valor={numero(valor) ?? 0} passo={passo} mudar={(v) => mudar(c.campo, v)} />
}

/** A distância entre os dois pontos do trecho, como `circuito.comprimento_desenhado`. */
function comprimentoDesenhado(desenho: Desenho, trecho: Item): number {
  const a = desenho.nos.find((n) => n.id === trecho.de)
  const b = desenho.nos.find((n) => n.id === trecho.para)
  if (!a || !b) return 0
  return Math.hypot((numero(b.x) ?? 0) - (numero(a.x) ?? 0), (numero(b.y) ?? 0) - (numero(a.y) ?? 0))
}

function Tabelas({ desenho, catalogo, r, mudar }: { desenho: Desenho; catalogo: Catalogo; r: Resultado | undefined; mudar: (d: Desenho) => void }) {
  const { t } = useTranslation()
  const f = useFormato()
  const muda = (lista: "nos" | "trechos", id: unknown, campo_: string, valor: unknown) =>
    mudar({ ...desenho, [lista]: desenho[lista].map((x) => (x.id === id ? { ...x, [campo_]: valor } : x)) })
  const tubos = desenho.trechos.filter((x) => (texto(x.tipo) || catalogo.tubo) === catalogo.tubo)
  return <div className="space-y-3">
    {!desenho.nos.length ? <p className="text-muted">{t(`${K}.emptyTables`)}</p> : <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(22rem,1fr))]">
      <div className="overflow-x-auto">
        <table aria-label={t(`${K}.point`)} className="w-full text-[12px]">
          <thead><tr>
            <Cabecalho rotulo={t(`${K}.point`)} ajuda={t(`${K}.help.c_nome`)} />
            <Cabecalho rotulo={t(`${K}.elevation`)} ajuda={t(`${K}.help.c_cota`)} />
          </tr></thead>
          <tbody>{desenho.nos.map((n) => <tr key={String(n.id)} className="border-t border-line">
            <td className="px-1 py-0.5"><input aria-label={t(`${K}.point`)} className={cx(campo, "py-1")} value={texto(n.nome)}
              onChange={(e) => muda("nos", n.id, "nome", e.currentTarget.value)} /></td>
            <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.elevation`)} valor={numero(n.cota) ?? 0} mudar={(v) => muda("nos", n.id, "cota", v)} /></td>
          </tr>)}</tbody>
        </table>
      </div>
      {tubos.length > 0 && <div className="overflow-x-auto">
        <table aria-label={t(`${K}.pipe`)} className="w-full text-[12px]">
          <thead><tr>
            <Cabecalho rotulo={t(`${K}.pipe`)} ajuda={t(`${K}.help.c_nome`)} />
            <Cabecalho rotulo={t(`${K}.field.Diâmetro interno (mm)`)} ajuda={t(`${K}.help.c_diametro_mm`)} />
            <Cabecalho rotulo={t(`${K}.field.Material`)} ajuda={t(`${K}.help.c_material`)} />
            <Cabecalho rotulo={t(`${K}.drawn`)} ajuda={t(`${K}.help.c_comprimento`)} />
            <Cabecalho rotulo={t(`${K}.field.Comprimento real (m)`)} ajuda={t(`${K}.help.c_comprimento`)} />
            <Cabecalho rotulo={t(`${K}.sumK`)} ajuda={t(`${K}.help.c_k_local`)} />
          </tr></thead>
          <tbody>{tubos.map((x) => {
            const desenhado = r?.comprimentos?.[String(x.id)] ?? comprimentoDesenhado(desenho, x)
            return <tr key={String(x.id)} className="border-t border-line">
              <td className="px-1 py-0.5"><input aria-label={t(`${K}.pipe`)} className={cx(campo, "min-w-14 py-1")} value={texto(x.nome)}
                onChange={(e) => muda("trechos", x.id, "nome", e.currentTarget.value)} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.field.Diâmetro interno (mm)`)} minimo={0} valor={numero(x.diametro_mm) ?? 0}
                mudar={(v) => muda("trechos", x.id, "diametro_mm", v)} /></td>
              <td className="px-1 py-0.5"><select aria-label={t(`${K}.field.Material`)} className={cx(campo, "py-1")}
                value={catalogo.materiais.includes(texto(x.material)) ? texto(x.material) : catalogo.materiais[0]}
                onChange={(e) => muda("trechos", x.id, "material", e.currentTarget.value)}>
                {catalogo.materiais.map((m) => <option key={m} value={m}>{m}</option>)}
              </select></td>
              <td className="px-2 text-muted tabular-nums">{f(desenhado, 2)}</td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.field.Comprimento real (m)`)} minimo={0} valor={numero(x.comprimento)}
                mudar={(v) => muda("trechos", x.id, "comprimento", v)} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.sumK`)} minimo={0} valor={numero(x.k_local) ?? 0}
                mudar={(v) => muda("trechos", x.id, "k_local", v)} /></td>
            </tr>
          })}</tbody>
        </table>
      </div>}
    </div>}
  </div>
}

function ResultadoDoCircuito({ r, erro, carregando }: { r: Resultado | undefined; erro: unknown; carregando: boolean }) {
  const { t } = useTranslation()
  const f = useFormato()
  const estado = r?.status === "OK" ? "ok" : r?.status === "ALERTA" ? "alert" : "notOk"
  return <div className="space-y-3">
    {erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : !r
      ? <p className="text-muted">{t(`${K}.calculating`)}</p>
      : <div className={cx("space-y-3", carregando && "opacity-60")} data-testid="resultado-do-circuito">
        {[...r.erros, ...(r.falha ? [r.falha] : [])].map((e) => <p key={e} role="alert" className="rounded border border-err/50 p-2 text-err">{e}</p>)}
        {r.status != null && <>
          <p role="status" className={cx("rounded border p-2", estado === "ok" ? "border-ok/50 text-ok"
            : estado === "alert" ? "border-warn/50 text-warn" : "border-err/50 text-err")}>{t(`${K}.${estado}`)}</p>
          <div className="flex flex-wrap gap-2">
            <Metrica rotulo={t(`${K}.pumpFlow`)} ajuda={t(`${K}.help.res_vazao`)} valor={`${f(r.vazao_bomba_m3h ?? 0, 2)} m³/h`} />
            {r.saida_mais_quente && <Metrica rotulo={t(`${K}.hottest`)} ajuda={t(`${K}.help.res_fonte`)}
              valor={`${f(Number(r.saida_mais_quente.valor), 1)} °C (${String(r.saida_mais_quente.nome)})`} />}
            {r.tem_vaso && <>
              <Metrica rotulo={t(`${K}.vesselMetric`)} ajuda={t(`${K}.help.res_vaso`)} valor={t(`${K}.upTo`, { valor: f(r.vaso_bar ?? 0, 2) })} />
              <Metrica rotulo={t(`${K}.stabilises`)} ajuda={t(`${K}.help.res_estabiliza`)} valor={r.estabiliza ?? "—"} />
            </>}
          </div>
          {r.avisos?.map((a) => <p key={a} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
          {r.elementos && <TabelaDoMotor rotulo="elementos" colunas={r.elementos.colunas} linhas={r.elementos.linhas} />}
          {r.pontos && <TabelaDoMotor rotulo="pontos" colunas={r.pontos.colunas} linhas={r.pontos.linhas} />}
          <TabelaDeVerificacoes linhas={r.verificacoes ?? []} />
        </>}
      </div>}
  </div>
}
