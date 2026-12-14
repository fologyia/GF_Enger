/**
 * Rede de tubos (FL-002): a página `app_pages/rede_de_tubos.py` do original. A prancheta é a do
 * original (`components/prancheta_rede`), com o mesmo contrato; o desenho, o painel do item
 * selecionado e as tabelas mudam os mesmos dados, e a versão conta as mudanças (a prancheta ignora
 * um desenho mais velho que o dela). A conta refaz a cada mudança; "Ao longo do dia" simula a mesma
 * rede hora a hora e toca a cena no tocador do original. Com projeto, cada rede é um documento.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Droplets, Eraser, FileText, Plus, RotateCcw, Save, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { ComponenteOriginal } from "@/components/original/ComponenteOriginal"
import { PRANCHETA_DA_REDE, TOCADOR } from "@/components/original/componentes"
import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import {
  Ajuda, CampoEscolha, CampoNumero, CampoTexto, Metrica, TabelaDeVerificacoes, TituloComAjuda, useFormato,
} from "@/modules/metalica/comum"
import { CaixaNoClique } from "@/modules/plataforma/CaixaNoClique"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { Grupo, Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { api, baixarEmissao, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao, type Modulo } from "@/stores/workspace"
import type { components } from "@/types/api"

import { Cabecalho, Celula, NumeroOpcional, TabelaDoMotor, useMetrica } from "./pecas"

type S = components["schemas"]
type Entrada = S["EntradaDaRede"]
type Catalogo = S["CatalogoDaRede"]
type Redes = S["RedesDoProjeto"]
type Gravada = S["RedeGravada"]
type Resultado = S["ResultadoDaRede"]
type Tanque = S["TanqueDoDia"]
type Item = Record<string, unknown>
type Desenho = { nos: Item[]; trechos: Item[] }
type Selecao = { tipo: "no" | "trecho"; id: string } | null
type Atual = { id: string | null; nome: string; versao: number; registroIds: string[]; entrada: Entrada }
type Mudar = (parte: Partial<Entrada>) => void

const URL = "/api/v1/fluids/pipe-network"
/** A prancheta do original tem 470 px fixos; aqui ela ocupa o que sobra da tela, em FHD ou QHD. */
const PRANCHETA = { ...PRANCHETA_DA_REDE, css: `${PRANCHETA_DA_REDE.css}\n.area { height: max(330px, calc(100vh - 34vh - 290px)); }` }
const K = "fluids.network"

const daGravada = (r: Gravada): Atual => ({
  id: r.documento.id, nome: r.documento.nome, versao: r.documento.versao, registroIds: r.registro_ids ?? [], entrada: r.entrada,
})
const desenhoDe = (e: Entrada): Desenho => ({ nos: e.desenho.nos ?? [], trechos: e.desenho.trechos ?? [] })
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const texto = (v: unknown): string => (v == null ? "" : String(v))

export function CentroDaRedeDeTubos() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["rede-de-tubos", "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/fluids/pipe-network/catalog"), "project.readError"),
  })
  const redes = useQuery({
    queryKey: ["rede-de-tubos", projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/fluids/pipe-network/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  const pronto = catalogo.data && (!projetoId || redes.data)
  if (pronto) return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data!} redes={redes.data} />
  return <PaginaProjeto titulo={`${K}.title`}>
    <p className="max-w-4xl text-muted">{t(`${K}.subtitle`)}</p>
    <EsperaProjeto erro={catalogo.error ?? redes.error} />
  </PaginaProjeto>
}

function Tela({ projetoId, catalogo, redes }: { projetoId: string | null; catalogo: Catalogo; redes: Redes | undefined }) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = redes?.redes ?? []
  const nova = (quantas: number): Atual => ({
    id: null, nome: t(`${K}.newName`, { numero: quantas + 1 }), versao: 0, registroIds: [], entrada: catalogo.padrao,
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const rede = lista.find((r) => r.documento.id === pedido) ?? lista[0]
    return rede ? daGravada(rede) : nova(lista.length)
  })
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  // A versão do desenho (a prancheta ignora um mais velho que o dela), o "Ver tudo" e o selecionado.
  const [versao, setVersao] = useState(0)
  const [ajuste, setAjuste] = useState(0)
  const [selecao, setSelecao] = useState<Selecao>(null)
  const trocar = (proxima: Atual) => {
    setAtual(proxima)
    setSujo(false)
    setMensagem("")
    setSelecao(null)
    setVersao((v) => v + 1)
    setAjuste((a) => a + 1)
  }
  const podeSair = () => !sujo || window.confirm(t(`${K}.discard`, { nome: atual.nome }))

  useEffect(() => {
    const rede = pedido ? lista.find((r) => r.documento.id === pedido) : undefined
    if (!rede) return
    pedir(null)
    if (rede.documento.id !== atual.id && podeSair()) trocar(daGravada(rede))
  }, [pedido])

  const mudar: Mudar = (parte) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  /** Uma mudança no desenho feita fora da prancheta (painel, tabelas, botões): a versão sobe. */
  const mudarDesenho = (desenho: Desenho, { ajustar = false } = {}) => {
    mudar({ desenho })
    setVersao((v) => v + 1)
    if (ajustar) setAjuste((a) => a + 1)
  }
  const [calculada, setCalculada] = useState(atual.entrada)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(atual.entrada), 250)
    return () => window.clearTimeout(espera)
  }, [atual.entrada])
  const conta = useQuery({
    queryKey: ["rede-de-tubos", "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/fluids/pipe-network/calculate", { body: calculada }), "project.readError"),
  })
  const r = conta.data
  const dia = useQuery({
    queryKey: ["rede-de-tubos", "dia", calculada], enabled: r?.status != null, placeholderData: keepPreviousData,
    retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/fluids/pipe-network/day", { body: calculada }), "project.readError"),
  })

  const atualizar = () => Promise.all([["rede-de-tubos", projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: atual.entrada, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/fluids/pipe-network/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/fluids/pipe-network/projects/{projeto_id}", {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        }), "project.writeError")
    },
    onSuccess: (rede) => {
      setAtual(daGravada(rede))
      setSujo(false)
      setMensagem(t(`${K}.saved`, { versao: rede.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE("/api/v1/fluids/pipe-network/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.redes[0] ? daGravada(restantes.redes[0]) : nova(0))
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
      if (projetoId) baixarArquivo(await baixarTrecho(projetoId, registroId), "memorial-rede-de-tubos.docx")
    },
  })
  const csv = useMutation({
    mutationFn: async () => baixarArquivo(await baixarEmissao(`${URL}/csv`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calculada),
    }), "rede_de_tubos.csv"),
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const desenho = desenhoDe(atual.entrada)
  const props = { e: atual.entrada, mudar, catalogo }
  const naPrancheta = useMemo(() => ({ dados: desenho, versao, ajustar: ajuste, marcas: r?.marcas ?? null }),
    [atual.entrada.desenho, versao, ajuste, r?.marcas])
  const irPara = useEstacao((s) => s.irPara)
  const { f } = useMetrica()
  const [vista, setVista] = useState<"prancheta" | "dia">("prancheta")

  const paraOMontador = <Botao variante="fantasma" title={t(`${K}.toBuilder`)} onClick={() => irPara("ferramenta:fluidos/montador_fluidos" as Modulo)}>
    <Droplets size={13} />{t(`${K}.builderShort`)}
  </Botao>
  const barra = projetoId ? <section aria-label={t(`${K}.networks`)} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <label htmlFor="rede-escolhida" className="sr-only">{t(`${K}.network`)}</label>
    <select id="rede-escolhida" className={cx(campo, "!w-56")} value={atual.id ?? ""} disabled={ocupado}
      onChange={(e) => {
        const rede = lista.find((x) => x.documento.id === e.currentTarget.value)
        if (rede && podeSair()) trocar(daGravada(rede))
      }}>
      {!atual.id && <option value="">{t(`${K}.unsavedOption`, { nome: atual.nome })}</option>}
      {lista.map((x) => <option key={x.documento.id} value={x.documento.id}>
        {x.documento.nome} — {t(`${K}.summary`, { nos: x.resumo.nos, trechos: x.resumo.trechos })}
        {x.resumo.status ? ` · ${x.resumo.status}` : ""}
      </option>)}
    </select>
    <label htmlFor="rede-nome" className="sr-only">{t(`${K}.name`)}</label>
    <input id="rede-nome" className={cx(campo, "!w-44")} value={atual.nome} maxLength={120} onChange={(e) => {
      const nome = e.currentTarget.value
      setAtual((a) => ({ ...a, nome }))
      setSujo(true)
    }} />
    <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(nova(lista.length)) }}>
      <Plus size={13} />{t(`${K}.newNetwork`)}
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
      {paraOMontador}
      {r?.status != null && <Botao disabled={!atual.id || sujo || ocupado} onClick={() => registrar.mutate()} title={t(`${K}.help.registrar`)}>
        <FileText size={13} />{t(`${K}.registerNetwork`)}
      </Botao>}
      <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
        <Save size={13} />{t(`${K}.save`)}
      </Botao>
    </div>
    {atual.registroIds.length > 0 && <div className="flex w-full flex-wrap items-center gap-2">
      <span className="text-ok">{t(`${K}.registered`, { quantos: atual.registroIds.length })}</span>
      {atual.registroIds.map((id, i) => <Botao key={id} disabled={memorial.isPending} onClick={() => memorial.mutate(id)}>
        <Download size={13} />{t(`${K}.word`)} {i + 1}
      </Botao>)}
    </div>}
    <ErroProjeto erro={gravar.error ?? apagar.error ?? registrar.error ?? memorial.error} />
  </section> : <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <p className="text-muted">{t(`${K}.noProject`)}</p>
    <div className="ml-auto">{paraOMontador}</div>
  </div>

  const pronta = r && !r.vazia && r.status != null
  const resposta = pronta && <Resposta rotulo={t("screen.results")} desatualizada={conta.isPlaceholderData}
    tom={r.status === "OK" ? "ok" : "erro"}
    veredito={t(r.status === "OK" ? "screen.verdict.ok" : "screen.verdict.notOk")}
    metricas={[
      { rotulo: t(`${K}.consumoTotal`), valor: `${f(r.consumo_L_s ?? 0, 2)} L/s` },
      { rotulo: t(`${K}.lowestPressure`), valor: r.menor_pressao ? `${f(r.menor_pressao.valor, 1)} m (${r.menor_pressao.nome})` : "—" },
      { rotulo: t(`${K}.highestVelocity`), valor: r.maior_velocidade ? `${f(r.maior_velocidade.valor, 2)} m/s (${r.maior_velocidade.nome})` : "—" },
    ]} />

  const dadosDaTela = <>
    <Grupo titulo={t("screen.selectedItem")}>
      <Selecionado desenho={desenho} selecao={selecao} catalogo={catalogo} r={r} mudar={mudarDesenho} />
    </Grupo>
    <SecaoFluido {...props} />
  </>

  const temDia = r?.status != null
  const abas: AbaDaTela[] = [
    { id: "resultados", titulo: t("screen.results"), conteudo: <div className="space-y-2">
      <ResultadoDaRede r={r} erro={conta.isError ? conta.error : null} desatualizado={conta.isPlaceholderData}
        baixarCsv={() => csv.mutate()} baixandoCsv={csv.isPending} />
      <ErroProjeto erro={csv.error} />
    </div> },
    { id: "tabelas", titulo: t(`${K}.secTables`), contagem: desenho.nos.length + desenho.trechos.length,
      conteudo: <Tabelas desenho={desenho} catalogo={catalogo} r={r} mudar={mudarDesenho} /> },
    ...(temDia ? [{ id: "dia", titulo: t(`${K}.secDay`), conteudo:
      <Dia {...props} r={r} dia={dia.data} carregando={dia.isFetching} erro={dia.isError ? dia.error : null} /> }] : []),
  ]
  const mostrar = temDia && dia.data?.cena ? vista : "prancheta"

  return <TelaDeCalculo
    titulo={<><h1>{t(`${K}.title`)}</h1><Ajuda texto={t(`${K}.subtitle`)} rotulo={t(`${K}.title`)} /></>}
    barra={barra} resposta={resposta} dados={dadosDaTela} abas={abas}>
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {temDia && dia.data?.cena && <>
          <Botao aria-pressed={mostrar === "prancheta"} variante={mostrar === "prancheta" ? "primario" : "normal"}
            onClick={() => setVista("prancheta")}>{t("screen.drawing")}</Botao>
          <Botao aria-pressed={mostrar === "dia"} variante={mostrar === "dia" ? "primario" : "normal"}
            onClick={() => setVista("dia")}>{t(`${K}.secDay`)}</Botao>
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
          <ComponenteOriginal {...PRANCHETA} rotulo="prancheta-da-rede"
            dados={naPrancheta}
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
      {mostrar === "dia" && dia.data?.cena && <ComponenteOriginal {...TOCADOR} rotulo="tocador-da-rede" dados={dia.data.cena} />}
    </div>
  </TelaDeCalculo>
}

function SecaoFluido({ e, mudar, catalogo }: { e: Entrada; mudar: Mudar; catalogo: Catalogo }) {
  const { t, i18n } = useTranslation()
  const g = (v: number) => new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 4, useGrouping: false }).format(v)
  const informar = e.fluido === catalogo.informar
  const tipico = catalogo.fluidos.find((x) => x.nome === e.fluido)
  return <Grupo titulo={t(`${K}.secFluid`)} ajuda={<Ajuda texto={t(`${K}.help.sec_fluido`)} rotulo={t(`${K}.secFluid`)} />}>
      <CampoEscolha rotulo={t(`${K}.fluid`)} ajuda={t(`${K}.help.fluido`)} valor={e.fluido ?? ""}
        mudar={(fluido) => mudar({ fluido })}
        opcoes={[...catalogo.fluidos.map((x): [string, string] => [x.nome, x.nome]), [catalogo.informar, catalogo.informar]]} />
      {informar
        ? <div className="grid gap-2">
          <CampoNumero rotulo={t(`${K}.rho`)} ajuda={t(`${K}.help.rho`)} valor={e.rho ?? 998.2} minimo={0.01}
            mudar={(rho) => mudar({ rho })} />
          <CampoNumero rotulo={t(`${K}.mu`)} ajuda={t(`${K}.help.mu`)} valor={e.mu ?? 1.0016e-3} minimo={1e-7}
            mudar={(mu) => mudar({ mu })} />
        </div>
        : <p className="self-end pb-1 text-[11px] text-muted whitespace-pre-line">
          {tipico && `ρ = ${g(tipico.rho)} kg/m³\nμ = ${g(tipico.mu)} Pa·s`}
        </p>}
      <CampoNumero rotulo={t(`${K}.pMin`)} ajuda={t(`${K}.help.p_min`)} valor={e.p_min ?? 10} minimo={0} passo={1}
        mudar={(p_min) => mudar({ p_min })} />
      <CampoNumero rotulo={t(`${K}.pMax`)} ajuda={t(`${K}.help.p_max`)} valor={e.p_max ?? 40} minimo={0} passo={1}
        mudar={(p_max) => mudar({ p_max })} />
      <CampoNumero rotulo={t(`${K}.vMax`)} ajuda={t(`${K}.help.v_max`)} valor={e.v_max ?? 3} minimo={0.1} passo={0.1}
        mudar={(v_max) => mudar({ v_max })} />
      <CampoNumero rotulo={t(`${K}.vMin`)} ajuda={t(`${K}.help.v_min`)} valor={e.v_min ?? 0} minimo={0} passo={0.1}
        mudar={(v_min) => mudar({ v_min })} />
  </Grupo>
}

/** Muda um campo de um nó ou de um tubo, como o `_ao_mudar_campo` da página. */
function comCampo(desenho: Desenho, lista: "nos" | "trechos", id: string, campo_: string, valor: unknown, catalogo: Catalogo): Desenho {
  return {
    ...desenho,
    [lista]: desenho[lista].map((item) => {
      if (item.id !== id) return item
      const novo: Item = { ...item, [campo_]: valor }
      // Virar reservatório põe um nível da água: o de antes ou a cota mais 20 m.
      if (campo_ === "tipo" && valor === catalogo.reservatorio) {
        novo.nivel = numero(item.nivel) || (numero(item.cota) ?? 0) + 20
      }
      return novo
    }),
  }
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
  const muda = (campo_: string, valor: unknown) => mudar(comCampo(desenho, lista, id, campo_, valor, catalogo))
  const nome = texto(item.nome)
  if (lista === "nos") {
    const reservatorio = item.tipo === catalogo.reservatorio
    const calculado = r?.por_no?.[nome]
    return <div data-testid={marca} key={id} className="grid content-start gap-2">
      <CampoTexto rotulo={t(`${K}.name`)} ajuda={t(`${K}.help.no_nome`)} valor={nome} mudar={(v) => muda("nome", v)} />
      <CampoEscolha rotulo={t(`${K}.type`)} ajuda={t(`${K}.help.no_tipo`)} valor={reservatorio ? catalogo.reservatorio : catalogo.consumo}
        mudar={(v) => muda("tipo", v)}
        opcoes={[[catalogo.reservatorio, t(`${K}.reservoir`)], [catalogo.consumo, t(`${K}.consumption`)]]} />
      <CampoNumero rotulo={t(`${K}.elevation`)} ajuda={t(`${K}.help.no_cota`)} valor={numero(item.cota) ?? 0} passo={0.5}
        mudar={(v) => muda("cota", v)} />
      {reservatorio
        ? <CampoNumero rotulo={t(`${K}.level`)} ajuda={t(`${K}.help.no_nivel`)} valor={numero(item.nivel) ?? 0} passo={0.5}
          mudar={(v) => muda("nivel", v)} />
        : <CampoNumero rotulo={t(`${K}.withdrawal`)} ajuda={t(`${K}.help.no_retirada`)} valor={numero(item.retirada) ?? 0}
          passo={0.5} mudar={(v) => muda("retirada", v)} />}
      {calculado && <p className="text-[11px] text-muted">{t(`${K}.nodeResult`, {
        carga: f(calculado.carga_m, 2), pressao: f(calculado.pressao_m, 2), kpa: f(calculado.pressao_kPa, 1),
      })}</p>}
    </div>
  }
  const calculado = r?.por_trecho?.[nome]
  return <div data-testid={marca} key={id} className="grid content-start gap-2">
    <CampoTexto rotulo={t(`${K}.name`)} ajuda={t(`${K}.help.tr_nome`)} valor={nome} mudar={(v) => muda("nome", v)} />
    <CampoNumero rotulo={t(`${K}.diameter`)} ajuda={t(`${K}.help.tr_diametro`)} valor={numero(item.diametro) ?? 0} minimo={0}
      passo={1} mudar={(v) => muda("diametro", v)} />
    <CampoEscolha rotulo={t(`${K}.material`)} ajuda={t(`${K}.help.tr_material`)}
      valor={catalogo.materiais.includes(texto(item.material)) ? texto(item.material) : catalogo.materiais[0]!}
      mudar={(v) => muda("material", v)} opcoes={catalogo.materiais.map((m): [string, string] => [m, m])} />
    {item.material === catalogo.outro_material && <NumeroOpcional rotulo={t(`${K}.roughness`)}
      ajuda={t(`${K}.help.tr_rugosidade`)} valor={numero(item.rugosidade)} mudar={(v) => muda("rugosidade", v)} />}
    <NumeroOpcional rotulo={t(`${K}.realLength`)} ajuda={t(`${K}.help.tr_comprimento`)} valor={numero(item.comprimento)}
      mudar={(v) => muda("comprimento", v)} />
    <CampoNumero rotulo={t(`${K}.k`)} ajuda={t(`${K}.help.tr_k`)} valor={numero(item.k) ?? 0} minimo={0} passo={0.1}
      mudar={(v) => muda("k", v)} />
    <CampoNumero rotulo={t(`${K}.pump`)} ajuda={t(`${K}.help.tr_bomba`)} valor={numero(item.bomba) ?? 0} passo={1}
      mudar={(v) => muda("bomba", v)} />
    {calculado && <p className="text-[11px] text-muted">{t(`${K}.pipeResult`, {
      sentido: calculado.sentido, vazao: f(Math.abs(calculado.vazao_L_s), 2), velocidade: f(calculado.velocidade, 2),
      perda: f(calculado.perda_m, 3), regime: calculado.regime,
    })}</p>}
  </div>
}

function Tabelas({ desenho, catalogo, r, mudar }: { desenho: Desenho; catalogo: Catalogo; r: Resultado | undefined; mudar: (d: Desenho) => void }) {
  const { t } = useTranslation()
  const f = useFormato()
  const nomes = new Map(desenho.nos.map((n) => [String(n.id), texto(n.nome) || String(n.id)]))
  const muda = (lista: "nos" | "trechos", id: unknown, campo_: string, valor: unknown) =>
    mudar({ ...desenho, [lista]: desenho[lista].map((x) => (x.id === id ? { ...x, [campo_]: valor } : x)) })
  return <div className="space-y-3">
    {!desenho.nos.length ? <p className="text-muted">{t(`${K}.emptyTables`)}</p> : <>
      <div className="overflow-x-auto">
        <table aria-label={t(`${K}.node`)} className="w-full text-[12px]">
          <thead><tr>
            <Cabecalho rotulo={t(`${K}.node`)} ajuda={t(`${K}.help.no_nome`)} />
            <Cabecalho rotulo={t(`${K}.type`)} ajuda={t(`${K}.help.no_tipo`)} />
            <Cabecalho rotulo={t(`${K}.elevation`)} ajuda={t(`${K}.help.no_cota`)} />
            <Cabecalho rotulo={t(`${K}.level`)} ajuda={t(`${K}.help.no_nivel`)} />
            <Cabecalho rotulo={t(`${K}.withdrawal`)} ajuda={t(`${K}.help.no_retirada`)} />
          </tr></thead>
          <tbody>{desenho.nos.map((n) => <tr key={String(n.id)} className="border-t border-line">
            <td className="px-1 py-0.5"><input aria-label={t(`${K}.node`)} className={cx(campo, "py-1")} value={texto(n.nome)}
              onChange={(e) => muda("nos", n.id, "nome", e.currentTarget.value)} /></td>
            <td className="px-1 py-0.5"><select aria-label={t(`${K}.type`)} className={cx(campo, "py-1")}
              value={n.tipo === catalogo.reservatorio ? catalogo.reservatorio : catalogo.consumo}
              onChange={(e) => muda("nos", n.id, "tipo", e.currentTarget.value)}>
              <option value={catalogo.reservatorio}>{t(`${K}.reservoir`)}</option>
              <option value={catalogo.consumo}>{t(`${K}.consumption`)}</option>
            </select></td>
            <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.elevation`)} valor={numero(n.cota)} mudar={(v) => muda("nos", n.id, "cota", v)} /></td>
            <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.level`)} valor={numero(n.nivel)} mudar={(v) => muda("nos", n.id, "nivel", v)} /></td>
            <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.withdrawal`)} valor={numero(n.retirada)} mudar={(v) => muda("nos", n.id, "retirada", v)} /></td>
          </tr>)}</tbody>
        </table>
      </div>
      {desenho.trechos.length > 0 && <div className="overflow-x-auto">
        <table aria-label={t(`${K}.pipe`)} className="w-full text-[12px]">
          <thead><tr>
            <Cabecalho rotulo={t(`${K}.pipe`)} ajuda={t(`${K}.help.tr_nome`)} />
            <Cabecalho rotulo={t(`${K}.from`)} ajuda={t(`${K}.help.tr_de`)} />
            <Cabecalho rotulo={t(`${K}.to`)} ajuda={t(`${K}.help.tr_para`)} />
            <Cabecalho rotulo={t(`${K}.drawn`)} ajuda={t(`${K}.help.tr_desenhado`)} />
            <Cabecalho rotulo={t(`${K}.realLength`)} ajuda={t(`${K}.help.tr_comprimento`)} />
            <Cabecalho rotulo={t(`${K}.diameter`)} ajuda={t(`${K}.help.tr_diametro`)} />
            <Cabecalho rotulo={t(`${K}.material`)} ajuda={t(`${K}.help.tr_material`)} />
            <Cabecalho rotulo={t(`${K}.roughness`)} ajuda={t(`${K}.help.tr_rugosidade`)} />
            <Cabecalho rotulo={t(`${K}.k`)} ajuda={t(`${K}.help.tr_k`)} />
            <Cabecalho rotulo={t(`${K}.pump`)} ajuda={t(`${K}.help.tr_bomba`)} />
          </tr></thead>
          <tbody>{desenho.trechos.map((x) => {
            const desenhado = r?.comprimentos?.[String(x.id)]
            return <tr key={String(x.id)} className="border-t border-line">
              <td className="px-1 py-0.5"><input aria-label={t(`${K}.pipe`)} className={cx(campo, "min-w-14 py-1")} value={texto(x.nome)}
                onChange={(e) => muda("trechos", x.id, "nome", e.currentTarget.value)} /></td>
              <td className="px-2 text-muted">{nomes.get(String(x.de)) ?? "?"}</td>
              <td className="px-2 text-muted">{nomes.get(String(x.para)) ?? "?"}</td>
              <td className="px-2 text-muted tabular-nums">{desenhado == null ? "—" : f(desenhado, 2)}</td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.realLength`)} minimo={0} valor={numero(x.comprimento)} mudar={(v) => muda("trechos", x.id, "comprimento", v)} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.diameter`)} minimo={0} valor={numero(x.diametro)} mudar={(v) => muda("trechos", x.id, "diametro", v)} /></td>
              <td className="px-1 py-0.5"><select aria-label={t(`${K}.material`)} className={cx(campo, "py-1")}
                value={catalogo.materiais.includes(texto(x.material)) ? texto(x.material) : catalogo.materiais[0]}
                onChange={(e) => muda("trechos", x.id, "material", e.currentTarget.value)}>
                {catalogo.materiais.map((m) => <option key={m} value={m}>{m}</option>)}
              </select></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.roughness`)} minimo={0} valor={numero(x.rugosidade)} mudar={(v) => muda("trechos", x.id, "rugosidade", v)} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.k`)} minimo={0} valor={numero(x.k)} mudar={(v) => muda("trechos", x.id, "k", v)} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.pump`)} valor={numero(x.bomba)} mudar={(v) => muda("trechos", x.id, "bomba", v)} /></td>
            </tr>
          })}</tbody>
        </table>
      </div>}
    </>}
  </div>
}

function ResultadoDaRede({ r, erro, desatualizado, baixarCsv, baixandoCsv }: {
  r: Resultado | undefined; erro: unknown; desatualizado: boolean; baixarCsv: () => void; baixandoCsv: boolean
}) {
  const { t } = useTranslation()
  const { f, exp } = useMetrica()
  return <div className="space-y-3">
    {erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : !r ? null : r.vazia
      ? <p role="note" className="rounded border border-line bg-surface p-2">{t(`${K}.empty`)}</p>
      : <div className={cx("space-y-3", desatualizado && "opacity-60")} data-testid="resultado-da-rede">
        {[...r.erros, ...(r.falha ? [r.falha] : [])].map((e) => <p key={e} role="alert" className="rounded border border-err/50 p-2 text-err">{e}</p>)}
        {r.status != null && <>
          <p role="status" className={cx("rounded border p-2", r.status === "OK" ? "border-ok/50 text-ok" : "border-err/50 text-err")}>
            {t(r.status === "OK" ? `${K}.ok` : `${K}.notOk`)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Metrica rotulo={t(`${K}.consumoTotal`)} ajuda={t(`${K}.help.res_consumo`)} valor={`${f(r.consumo_L_s ?? 0, 2)} L/s`} />
            <Metrica rotulo={t(`${K}.lowestPressure`)} ajuda={t(`${K}.help.res_pressao`)}
              valor={r.menor_pressao ? `${f(r.menor_pressao.valor, 1)} m (${r.menor_pressao.nome})` : "—"} />
            <Metrica rotulo={t(`${K}.highestVelocity`)} ajuda={t(`${K}.help.res_velocidade`)}
              valor={r.maior_velocidade ? `${f(r.maior_velocidade.valor, 2)} m/s (${r.maior_velocidade.nome})` : "—"} />
            <Metrica rotulo={t(`${K}.loops`)} ajuda={t(`${K}.help.res_malhas`)} valor={`${exp(r.malhas_m ?? 0)} m`} />
          </div>
          {r.avisos?.map((a) => <p key={a} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
          {r.trechos && <TabelaDoMotor rotulo={t(`${K}.pipe`)} colunas={r.trechos.colunas} linhas={r.trechos.linhas} />}
          {r.nos && <TabelaDoMotor rotulo={t(`${K}.node`)} colunas={r.nos.colunas} linhas={r.nos.linhas} />}
          <p className="text-[11px] text-muted">{t(`${K}.pressureNote`)}</p>
          <TabelaDeVerificacoes linhas={r.verificacoes ?? []} />
          <span className="flex items-center gap-1">
            <Botao disabled={baixandoCsv} onClick={baixarCsv}><Download size={13} />{t(`${K}.csv`)}</Botao>
            <Ajuda texto={t(`${K}.help.csv`)} rotulo={t(`${K}.csv`)} />
          </span>
        </>}
      </div>}
  </div>
}

function Dia({ e, mudar, catalogo, r, dia, carregando, erro }: {
  e: Entrada; mudar: Mudar; catalogo: Catalogo; r: Resultado; dia: S["ResultadoDoDia"] | undefined; carregando: boolean; erro: unknown
}) {
  const { t } = useTranslation()
  const { f } = useMetrica()
  // As linhas vêm da conta (um reservatório por linha, com os padrões da página); o que foi mudado
  // aqui vale por cima, já antes de a conta voltar.
  const mudados = new Map((e.tanques ?? []).map((x) => [x.reservatorio, x]))
  const tanques = (r.tanques ?? []).map((x) => mudados.get(x.reservatorio) ?? x)
  const padrao = e.padrao ?? []
  const mudarTanque = (nome: string, parte: Partial<Tanque>) => {
    const linhas = tanques.map((x) => (x.reservatorio === nome ? { ...x, ...parte } : x))
    mudar({ tanques: linhas })
  }
  return <div className="space-y-3">
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(24rem,1fr))]">
      <div className="space-y-3">
        <TituloComAjuda titulo={t(`${K}.tanks`)} ajuda={t(`${K}.help.dia_tanques`)} nivel={3} />
        {!tanques.length ? <p className="text-muted">{t(`${K}.noReservoirs`)}</p> : <div className="overflow-x-auto">
          <table aria-label={t(`${K}.tanks`)} className="w-full text-[12px]">
            <thead><tr>
              <Cabecalho rotulo={t(`${K}.reservoir`)} ajuda={t(`${K}.help.dia_tanques`)} />
              <Cabecalho rotulo={t(`${K}.variable`)} ajuda={t(`${K}.help.dia_tanques`)} />
              <Cabecalho rotulo={t(`${K}.area`)} ajuda={t(`${K}.help.dia_area`)} />
              <Cabecalho rotulo={t(`${K}.minLevel`)} ajuda={t(`${K}.help.dia_min`)} />
              <Cabecalho rotulo={t(`${K}.maxLevel`)} ajuda={t(`${K}.help.dia_max`)} />
            </tr></thead>
            <tbody>{tanques.map((x) => <tr key={x.reservatorio} className="border-t border-line">
              <td className="px-2">{x.reservatorio}</td>
              <td className="px-2"><input type="checkbox" aria-label={`${t(`${K}.variable`)} ${x.reservatorio}`} className="accent-accent"
                checked={x.variavel ?? false} onChange={(ev) => mudarTanque(x.reservatorio, { variavel: ev.currentTarget.checked })} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.area`)} minimo={0} valor={x.area ?? null} mudar={(v) => mudarTanque(x.reservatorio, { area: v })} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.minLevel`)} valor={x.minimo ?? null} mudar={(v) => mudarTanque(x.reservatorio, { minimo: v })} /></td>
              <td className="px-1 py-0.5"><Celula rotulo={t(`${K}.maxLevel`)} valor={x.maximo ?? null} mudar={(v) => mudarTanque(x.reservatorio, { maximo: v })} /></td>
            </tr>)}</tbody>
          </table>
        </div>}
        <div className="grid grid-cols-2 gap-3">
          <CampoNumero rotulo={t(`${K}.hours`)} ajuda={t(`${K}.help.dia_horas`)} valor={e.horas ?? 24} minimo={1} maximo={168} passo={1}
            mudar={(horas) => mudar({ horas })} />
          <CampoEscolha rotulo={t(`${K}.step`)} ajuda={t(`${K}.help.dia_passo`)} valor={String(e.passo ?? 10)}
            mudar={(v) => mudar({ passo: Number(v) as Entrada["passo"] })}
            opcoes={catalogo.passos.map((p): [string, string] => [String(p), String(p)])} />
        </div>
      </div>
      <div className="space-y-2">
        <TituloComAjuda titulo={t(`${K}.pattern`)} ajuda={t(`${K}.help.dia_padrao`)} nivel={3} />
        <div className="flex flex-wrap gap-2">
          <span className="flex items-center gap-1">
            <Botao onClick={() => mudar({ padrao: catalogo.padrao_de_exemplo })}>{t(`${K}.examplePattern`)}</Botao>
            <Ajuda texto={t(`${K}.help.dia_exemplo`)} rotulo={t(`${K}.examplePattern`)} />
          </span>
          <span className="flex items-center gap-1">
            <Botao onClick={() => mudar({ padrao: catalogo.padrao_plano })}>{t(`${K}.flatPattern`)}</Botao>
            <Ajuda texto={t(`${K}.help.dia_plano`)} rotulo={t(`${K}.flatPattern`)} />
          </span>
        </div>
        <div className="max-h-64 overflow-y-auto">
          <table aria-label={t(`${K}.pattern`)} className="w-full text-[12px]">
            <thead><tr>
              <th className="px-2 py-1 text-left font-medium text-muted">{t(`${K}.hour`)}</th>
              <th className="px-2 py-1 text-left font-medium text-muted">{t(`${K}.multiplier`)}</th>
            </tr></thead>
            <tbody>{padrao.map((v, h) => <tr key={h} className="border-t border-line">
              <td className="px-2">{String(h).padStart(2, "0")}h</td>
              <td className="px-1 py-0.5"><Celula rotulo={`${t(`${K}.multiplier`)} ${h}`} minimo={0} valor={v ?? null}
                mudar={(novo) => mudar({ padrao: padrao.map((x, i) => (i === h ? novo : x)) })} /></td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
    {erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : !dia
      ? <p className="text-muted">{t(`${K}.simulating`)}</p>
      : <div className={cx("space-y-3", carregando && "opacity-60")} data-testid="resultado-do-dia">
        {[...dia.erros, ...(dia.falha ? [dia.falha] : [])].map((x) => <p key={x} role="alert" className="rounded border border-err/50 p-2 text-err">{x}</p>)}
        {dia.status != null && <>
          {dia.evento
            ? <p role="alert" className="rounded border border-err/50 p-2 text-err">{dia.evento}</p>
            : <p role="status" className={cx("rounded border p-2", dia.status === "OK" ? "border-ok/50 text-ok" : "border-err/50 text-err")}>
              {t(dia.status === "OK" ? `${K}.dayOk` : `${K}.dayNotOk`)}
            </p>}
          <div className="flex flex-wrap gap-2">
            <Metrica rotulo={t(`${K}.dayPressure`)} ajuda={t(`${K}.help.dia_pressao`)} valor={dia.menor_pressao
              ? `${f(dia.menor_pressao.valor, 1)} m (${dia.menor_pressao.nome}, ${dia.menor_pressao.hora})` : "—"} />
            <Metrica rotulo={t(`${K}.dayVelocity`)} ajuda={t(`${K}.help.dia_velocidade`)} valor={dia.maior_velocidade
              ? `${f(dia.maior_velocidade.valor, 2)} m/s (${dia.maior_velocidade.nome}, ${dia.maior_velocidade.hora})` : "—"} />
            {dia.tanque_no_fim && <Metrica rotulo={t(`${K}.tankAtEnd`, { nome: dia.tanque_no_fim.nome })}
              ajuda={t(`${K}.help.dia_tanque`)} valor={`NA ${f(dia.tanque_no_fim.valor, 2)} m`} />}
          </div>
          <TabelaDeVerificacoes linhas={dia.verificacoes ?? []} />
        </>}
      </div>}
  </div>
}
