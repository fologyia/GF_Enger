import { lazy, Suspense, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { Caixa, ErroProjeto, Escolha, EsperaProjeto, PaginaProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao, baixarTrecho, registrarDocumento, type ResumoDeDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { Casos, Edificacao, Esqueleto, Plano, VentoAberto, type Catalogo, type Entrada } from "./Edicao"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))
type Cena = Parameters<typeof Cena3D>[0]["dados"]
type Ferramenta = "cargas_esqueleto" | "vento_estrutura_aberta" | "vento_nbr6123" | "plano_cargas" | "casos_carga"

type Resultado = {
  valores: Record<string, string | number>
  tabelas: { titulo: string; colunas: string[]; linhas: unknown[][] }[]
  avisos: string[]
  vistas: string[]
  cena: Cena | null
  imagens_2d: Record<string, string>
  acoes: string[]
  exportacoes: string[]
  edicao?: Entrada
}
type Documento = {
  documento: ResumoDeDocumento | null
  dados: Entrada
  resultado: Resultado | null
  base_versao: number
  versao_plano: number
  base_disponivel: boolean
  base_desatualizada: boolean
  usar_base: boolean
}

const url = "/api/v1/loads"

export function CentroDeCargas({ ferramenta }: { ferramenta: Ferramenta }) {
  const id = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["cargas-catalogo", ferramenta],
    queryFn: () => pedido<Catalogo>(`${url}/catalog/${ferramenta}`, "GET"),
  })
  const rota = id ? `${url}/projects/${id}/${ferramenta}` : ""
  const consulta = useQuery({
    queryKey: ["cargas", id, ferramenta],
    queryFn: () => pedido<Documento>(rota, "GET"),
    enabled: Boolean(id),
  })
  const pronto = catalogo.data && (!id || consulta.data)
  return <PaginaProjeto titulo={`loads.${ferramenta}`}>
    {pronto ? <Editor key={`${id}/${ferramenta}`} id={id} ferramenta={ferramenta} rota={rota}
      catalogo={catalogo.data!} inicial={consulta.data} /> : <EsperaProjeto erro={catalogo.error ?? consulta.error} />}
  </PaginaProjeto>
}

function Editor({ ferramenta, catalogo, id, inicial, rota }: {
  ferramenta: Ferramenta; catalogo: Catalogo; id: string | null; inicial: Documento | undefined; rota: string
}) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const [dados, setDados] = useState(inicial?.dados ?? catalogo.padrao)
  const [documento, setDocumento] = useState(inicial)
  const [resultado, setResultado] = useState(inicial?.resultado ?? null)
  const [sujo, setSujo] = useState(false)
  const [usarBase, setUsarBase] = useState(inicial?.usar_base ?? false)
  const [vista, setVista] = useState("")
  const [forma, setForma] = useState("")
  const [registro, setRegistro] = useState("")
  const [mensagem, setMensagem] = useState("")
  const [entradaCalculada, setEntradaCalculada] = useState<Entrada>(inicial?.dados ?? catalogo.padrao)
  const versao = documento?.documento?.versao ?? 0
  const formas = catalogo.opcoes[dados.metodo === "barras" ? "forma_plano_barras" : "forma_plano"] ?? []
  const formaAtiva = formas.includes(forma) ? forma : formas[0] ?? ""
  const muda = (d: Entrada) => {
    setDados(d)
    setSujo(true)
    setMensagem("")
  }
  const corpo = (opcao: string) => ({ dados, opcao, versao, usar_base: usarBase,
    base_versao: inicial?.base_versao ?? documento?.base_versao })
  const previo = useMutation({
    mutationFn: (opcao: string) => id
      ? pedido<Resultado>(`${rota}/preview`, "POST", corpo(opcao))
      : pedido<Resultado>(`${url}/preview/${ferramenta}`, "POST", { dados, opcao }),
    onSuccess: (r, opcao) => {
      setResultado(r)
      setVista(opcao || r.vistas[0] || "")
      setEntradaCalculada({ ...dados, ...r.edicao })
      if (r.edicao) setDados((atual) => ({ ...atual, ...r.edicao }))
    },
  })
  const guardar = useMutation({
    mutationFn: () => pedido<Documento>(rota, "PUT", corpo("")),
    onSuccess: (r) => {
      setDados({ ...r.dados, ...r.resultado?.edicao })
      setDocumento(r)
      setResultado(r.resultado)
      setEntradaCalculada({ ...r.dados, ...r.resultado?.edicao })
      setVista(r.resultado?.vistas[0] ?? "")
      setSujo(false)
      setRegistro("")
      setMensagem(t("loads.saved", { versao: r.documento?.versao }))
      void cliente.invalidateQueries({ queryKey: ["cargas", id] })
      void cliente.invalidateQueries({ queryKey: ["projeto", id] })
    },
  })
  const file = useMutation({
    mutationFn: async ({ arquivo, chave }: { arquivo: File; chave: string }) => {
      const corpo = new FormData()
      corpo.append("arquivo", arquivo)
      return { chave, geometria: await pedido<Entrada>(`${url}/model`, "POST", corpo) }
    },
    onSuccess: ({ chave, geometria }) => muda({ ...dados, [chave]: geometria }),
  })
  const salvarRegistro = useMutation({
    mutationFn: async () => {
      if (!documento?.documento) return []
      return registrarDocumento(documento.documento.id, versao)
    },
    onSuccess: (itens) => {
      setRegistro(itens[0]?.id ?? "")
      setMensagem(t("loads.registered"))
    },
  })
  const enviar = useMutation({
    mutationFn: () => pedido<Documento>(`${rota}/plan`, "POST", {
      versao, versao_plano: inicial?.versao_plano ?? documento?.versao_plano ?? 0, forma: formaAtiva,
    }),
    onSuccess: () => {
      setMensagem(t("loads.sent"))
      void cliente.invalidateQueries({ queryKey: ["cargas", id] })
    },
  })
  const baixar = useMutation({
    mutationFn: async (nome: string) => baixarArquivo(await baixarEmissao(
      `${url}/files/${ferramenta}/${encodeURIComponent(nome)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dados: entradaCalculada }),
      },
    ), nome),
  })
  const baixarWord = useMutation({
    mutationFn: async () => {
      if (id && registro) baixarArquivo(await baixarTrecho(id, registro), "memorial-cargas.docx")
    },
  })
  const solidworks = useMutation({
    mutationFn: async (salvo: File) => {
      const corpo = new FormData()
      corpo.append("arquivo", salvo)
      corpo.append("plano", JSON.stringify(entradaCalculada))
      return pedido<{ ligacoes: Entrada[]; avisos: string[]; conteudo: string }>(
        `${url}/solidworks/fill`, "POST", corpo,
      )
    },
  })
  const props = { dados, mudar: muda, catalogo,
    upload: (arquivo: File, chave: string) => file.mutate({ arquivo, chave }) }
  const pendente = previo.isPending || guardar.isPending || file.isPending
  const utilizavel = versao > 0 && !sujo && !documento?.base_desatualizada && !inicial?.base_desatualizada
  return <>
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      previo.mutate("")
    }}>
      <fieldset className="space-y-3" disabled={pendente}>
        {ferramenta === "cargas_esqueleto" && <Esqueleto {...props} />}
        {ferramenta === "vento_estrutura_aberta" && <VentoAberto {...props} />}
        {ferramenta === "vento_nbr6123" && <Edificacao {...props} />}
        {ferramenta === "plano_cargas" && <Plano {...props} />}
        {ferramenta === "casos_carga" && <Casos {...props} />}
      </fieldset>
      {inicial?.base_disponivel && ferramenta !== "casos_carga" && <label className="flex items-center gap-2">
        <input type="checkbox" checked={usarBase} onChange={(e) => {
          setUsarBase(e.currentTarget.checked)
          setSujo(true)
        }} />{t("loads.useBasis")}
      </label>}
      <div className="flex flex-wrap gap-2">
        <Botao type="submit" variante="primario" disabled={pendente}>{t("loads.calculate")}</Botao>
        {id && <Botao disabled={pendente} onClick={() => guardar.mutate()}>{t("loads.save")}</Botao>}
      </div>
    </form>
    {(inicial?.base_desatualizada || documento?.base_desatualizada) &&
      <p role="status" className="text-warn">{t("loads.stale")}</p>}
    {mensagem && <p role="status">{mensagem}</p>}
    <ErroProjeto erro={previo.error ?? guardar.error ?? file.error ?? salvarRegistro.error ?? enviar.error ?? baixar.error ?? baixarWord.error} />
    {resultado && <Resultados resultado={resultado} vista={vista} mudarVista={(v) => previo.mutate(v)}
      pendente={pendente} />}
    {resultado && <div className="flex flex-wrap items-end gap-2">
      {resultado.exportacoes.map((nome) => <Botao key={nome} onClick={() => baixar.mutate(nome)}
        disabled={baixar.isPending}>{t("loads.download", { nome })}</Botao>)}
      {id && <Botao disabled={!utilizavel || salvarRegistro.isPending}
        onClick={() => salvarRegistro.mutate()}>{t("loads.register")}</Botao>}
      {registro && <Botao disabled={baixarWord.isPending} onClick={() => baixarWord.mutate()}>{t("docs.separate")}</Botao>}
    </div>}
    {resultado && ferramenta === "plano_cargas" && <Caixa nome="loads.manager">
      <label className="grid max-w-sm gap-1">
        {t("loads.fillManager")}
        <input type="file" accept=".csv" onChange={(e) => {
          const arquivo = e.currentTarget.files?.[0]
          if (arquivo) solidworks.mutate(arquivo)
          e.currentTarget.value = ""
        }} disabled={solidworks.isPending} />
      </label>
      <ErroProjeto erro={solidworks.error} />
      {solidworks.data && <>
        <TabelaProjeto colunas={["loads.studyLoad", "loads.planLoad", "loads.component", "loads.status"]}
          linhas={solidworks.data.ligacoes.map((l) => ["carga_sw", "carga_plano", "componente", "situacao"].map((k) =>
            String(l[k] ?? ""),
          ))} />
        {solidworks.data.avisos.map((a, i) => <p key={i} className="text-warn">{a}</p>)}
        <Botao onClick={() => {
          if (!solidworks.data) return
          const arquivo = Uint8Array.from(atob(solidworks.data.conteudo), (c) => c.charCodeAt(0))
          baixarArquivo(new Blob([arquivo], { type: "text/csv" }), "solidworks-preenchido.csv")
        }}>{t("loads.download", { nome: "solidworks-preenchido.csv" })}</Botao>
      </>}
    </Caixa>}
    {id && resultado && ["cargas_esqueleto", "vento_estrutura_aberta"].includes(ferramenta) &&
      <div className="flex flex-wrap items-end gap-2">
        {ferramenta === "vento_estrutura_aberta" && <Escolha nome="loads.applyWind" valor={formaAtiva}
          mudar={setForma} opcoes={formas.map((f) => [f, f])} />}
        <Botao disabled={!utilizavel || enviar.isPending} onClick={() => enviar.mutate()}>{t("loads.send")}</Botao>
      </div>}
  </>
}

function Resultados({ resultado, vista, mudarVista, pendente }: {
  resultado: Resultado; vista: string; mudarVista: (v: string) => void; pendente: boolean
}) {
  const { t, i18n } = useTranslation()
  const [aba, selecionar] = useState("")
  const tabela = resultado.tabelas.find((x) => x.titulo === aba) ?? resultado.tabelas[0]
  const formato = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 4, useGrouping: false })
  const celula = (v: unknown) => typeof v === "number" ? formato.format(v)
    : typeof v === "boolean" ? t(v ? "loads.yes" : "loads.no")
    : Array.isArray(v) ? v.join(", ") : v == null ? "—" : String(v)
  return <>
    <Caixa nome="loads.results">
      <dl className="flex flex-wrap gap-3">
        {Object.entries(resultado.valores).map(([k, v]) => <div key={k} className="min-w-28 rounded border border-line bg-bg p-2">
          <dt className="text-muted">{t(`loads.result.${k}`, { defaultValue: k })}</dt>
          <dd className="text-lg font-semibold tabular-nums">{celula(v)}</dd>
        </div>)}
      </dl>
      {!!resultado.avisos.length && <details className="mt-2 text-warn">
        <summary>{t("loads.notes")}</summary>
        <ul className="list-disc pl-4">{resultado.avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>
      </details>}
    </Caixa>
    {!!resultado.vistas.length && <Caixa nome="loads.scene">
      <fieldset disabled={pendente} className="max-w-sm">
        <Escolha nome="loads.view" valor={vista || resultado.vistas[0]} mudar={mudarVista}
          opcoes={resultado.vistas.map((v) => [v, v])} />
        {!resultado.cena && <Botao className="mt-2" onClick={() => mudarVista(vista || resultado.vistas[0] || "")}>
          {t("loads.showScene")}
        </Botao>}
      </fieldset>
      {resultado.cena && <div className="mt-2 h-80">
        <Suspense fallback={<p role="status">{t("scene.exampleLoading")}</p>}>
          <Cena3D dados={resultado.cena} />
        </Suspense>
      </div>}
      {Object.entries(resultado.imagens_2d).map(([titulo, fonte]) => <details key={titulo}>
        <summary>{titulo}</summary><img alt={titulo} src={fonte} className="max-h-96 w-auto" />
      </details>)}
    </Caixa>}
    {tabela && <Caixa nome="loads.tables">
      <div className="flex flex-wrap gap-1 pb-2">
        {resultado.tabelas.map((x) => <Botao key={x.titulo} aria-pressed={tabela.titulo === x.titulo}
          onClick={() => selecionar(x.titulo)}>{x.titulo}</Botao>)}
      </div>
      <TabelaProjeto colunas={tabela.colunas} linhas={tabela.linhas.slice(0, 250).map((linha) => linha.map(celula))} />
      {tabela.linhas.length > 250 && <p className="text-muted">{t("loads.firstRows", { total: tabela.linhas.length })}</p>}
    </Caixa>}
  </>
}
