import { lazy, Suspense, useEffect, useId, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"

import { dadoDoCampo, DadosNoDesenho, type DadoNoDesenho } from "@/components/DadosNoDesenho"
import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { campo, ErroProjeto, EsperaProjeto, linhas, objeto, PaginaProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { pedido } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao, baixarTrecho, registrarDocumento, type ResumoDeDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { BarrasDoModelo } from "./BarrasDoModelo"
import { Casos, CasosOpcoes, Edificacao, Esqueleto, PlanoAcoes, PlanoOpcoes, VentoAberto, type Catalogo, type Entrada } from "./Edicao"
import { PreencherGerenciador, registrarPlano } from "./Gerenciador"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))
type Cena = Parameters<typeof Cena3D>[0]["dados"]
type Ferramenta = "cargas_esqueleto" | "vento_estrutura_aberta" | "vento_nbr6123" | "plano_cargas" | "casos_carga"

type Tabela = { titulo: string; colunas: string[]; linhas: unknown[][]; chave?: string }
type Resultado = {
  valores: Record<string, string | number>
  tabelas: Tabela[]
  avisos: string[]
  memoria?: string[]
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
  /** Os campos que trazem o esqueleto atual do projeto, quando o cálculo gravado usou outro (ou nenhum). */
  esqueleto?: Entrada | null
}

const url = "/api/v1/loads"

// Os títulos das tabelas do núcleo são frases; a aba leva só o começo e o resto fica dentro dela.
const curto = (titulo: string) => titulo.split(/\s*[:(,;—]|\.\s/)[0] || titulo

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
  // O editor guarda a própria cópia: só abre com o que o servidor tem agora, não com a lida antes do último envio.
  const pronto = catalogo.data && (!id || (consulta.data && consulta.isFetchedAfterMount))
  return pronto
    ? <Editor key={`${id}/${ferramenta}`} id={id} ferramenta={ferramenta} rota={rota}
      catalogo={catalogo.data!} inicial={consulta.data} />
    : <PaginaProjeto titulo={`loads.${ferramenta}`}><EsperaProjeto erro={catalogo.error ?? consulta.error} /></PaginaProjeto>
}

function Editor({ ferramenta, catalogo, id, inicial, rota }: {
  ferramenta: Ferramenta; catalogo: Catalogo; id: string | null; inicial: Documento | undefined; rota: string
}) {
  const { t, i18n } = useTranslation()
  const cliente = useQueryClient()
  const formulario = useId()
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
  const ventoAberto = ferramenta === "vento_estrutura_aberta"
  const metodoMudou = ventoAberto && dados.metodo !== entradaCalculada.metodo
  const versao = documento?.documento?.versao ?? 0
  // Nestas duas as listas são o conteúdo da tela e ficam no centro; nas outras o centro é a cena.
  const noCentro = ferramenta === "plano_cargas" || ferramenta === "casos_carga"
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
  // Um valor mudado sobre o desenho refaz a conta sozinho, na mesma vista.
  const [toques, setToques] = useState(0)
  useEffect(() => {
    if (!toques) return
    const espera = window.setTimeout(() => previo.mutate(vista), 600)
    return () => window.clearTimeout(espera)
  }, [toques])
  // A tela já abre calculada quando não falta dado: com o esqueleto do projeto (a cena e as bordas do piso) ou com os
  // valores iniciais da edificação e da grade. O que foi salvo aparece como estava.
  useEffect(() => {
    const comEsqueleto = !!id && !!inicial?.dados.modelo && inicial.dados.metodo !== "grade"
    const comExemplo = !inicial?.resultado && (ferramenta === "vento_nbr6123" || (ventoAberto && dados.metodo === "grade"))
    if (!noCentro && (comEsqueleto || comExemplo)) previo.mutate("")
  }, [])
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
      void cliente.invalidateQueries({ queryKey: ["registros", id] })
      void cliente.invalidateQueries({ queryKey: ["projeto", id, "sequencia"] })
    },
  })
  const enviar = useMutation({
    // Um clique só: o que ainda não foi salvo (ou ficou velho) é calculado e salvo antes de ir ao plano.
    mutationFn: async () => {
      const gravado = utilizavel ? documento : await guardar.mutateAsync()
      const fonte = gravado?.documento
      await pedido<Documento>(`${rota}/plan`, "POST", {
        versao: fonte?.versao ?? 0, forma: formaAtiva,
        versao_plano: (utilizavel ? inicial : gravado)?.versao_plano ?? 0,
      })
      // O memorial só leva cálculo registrado. Se o registro falhar, as ações já foram: a etapa avisa que falta.
      return fonte ? registrarDocumento(fonte.id, fonte.versao).catch(() => []) : []
    },
    onSuccess: (registros) => {
      setRegistro(registros[0]?.id ?? "")
      setMensagem([t("loads.sent"), registros.length ? t("loads.inReport") : ""].join(" ").trim())
      void cliente.invalidateQueries({ queryKey: ["registros", id] })
      void cliente.invalidateQueries({ queryKey: ["cargas", id] })
      void cliente.invalidateQueries({ queryKey: ["projeto", id] })
    },
  })
  const baixar = useMutation({
    mutationFn: async (nome: string) => {
      baixarArquivo(await baixarEmissao(`${url}/files/${ferramenta}/${encodeURIComponent(nome)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dados: entradaCalculada }),
      }), nome)
      // O plano que vai ao SolidWorks é o que o memorial tem de levar.
      if (nome === "solidworks-casos.csv" && utilizavel) await registrarPlano(cliente, id, documento?.documento)
    },
  })
  const baixarWord = useMutation({
    mutationFn: async () => {
      if (id && registro) baixarArquivo(await baixarTrecho(id, registro), "memorial-cargas.docx")
    },
  })
  const props = { dados, mudar: muda, catalogo,
    upload: (arquivo: File, chave: string) => file.mutate({ arquivo, chave }) }
  const deExemplo = versao === 0 && !sujo && !dados.modelo
  const pendente = previo.isPending || guardar.isPending || file.isPending || enviar.isPending
  const utilizavel = versao > 0 && !sujo && !documento?.base_desatualizada && !inicial?.base_desatualizada
  const formato = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 4, useGrouping: false })
  const celula = (v: unknown) => typeof v === "number" ? formato.format(v)
    : typeof v === "boolean" ? t(v ? "loads.yes" : "loads.no")
    : Array.isArray(v) ? v.map((x: unknown) => typeof x === "number" ? formato.format(x) : String(x)).join(v.some((x) => typeof x === "number") ? "; " : ", ") : v == null ? "—" : String(v)
  // Sem nenhum caso de carga não há o que combinar: a conta e os arquivos sairiam vazios.
  const semCasos = ferramenta === "casos_carga" && !(Array.isArray(dados.casos_carga) && dados.casos_carga.length)
  const rotuloResultado = (chave: string) => t(
    ventoAberto ? `loads.openWind.result.${chave}` : `loads.result.${chave}`, { defaultValue: chave },
  )
  const avisosVento = resultado?.avisos.filter((aviso) => !resultado.memoria?.includes(aviso)) ?? []
  const totalAvisos = ventoAberto ? avisosVento.length : resultado?.avisos.length ?? 0
  const calcular = (e: React.FormEvent) => {
    e.preventDefault()
    if (!semCasos) previo.mutate("")
  }
  // O esqueleto não diz se há guarda-corpo: o programa supõe um em cada borda livre, e isso é peso no plano.
  const guarda = objeto(dados.guarda_do_modelo)
  const supostas = ferramenta === "cargas_esqueleto" && dados.metodo === "modelo"
    ? linhas(dados.bordas_modelo).filter((b) => !b.a_mao && (objeto(guarda.trocados)[String(b.chave)] ?? b.usado)) : []
  const tirarGuardaCorpo = () => {
    muda({ ...dados, guarda_do_modelo: { ...guarda,
      trocados: { ...objeto(guarda.trocados), ...Object.fromEntries(supostas.map((b) => [String(b.chave), false])) } } })
    setToques((n) => n + 1)
  }
  const doProjeto = (documento ?? inicial)?.esqueleto
  const outroEsqueleto = doProjeto && Object.entries(doProjeto).some(([k, v]) => dados[k] !== v) ? doProjeto : null
  const noDesenho = metodoMudou ? [] : dadosDoDesenho(ferramenta, dados, (proximos) => {
    muda(proximos)
    setToques((n) => n + 1)
  }, (chave) => t(`loads.field.${chave}`, { defaultValue: chave }), i18n.language)

  const usarDadosDeBase = inicial?.base_disponivel && ferramenta !== "casos_carga" &&
    <label className="flex items-center gap-2 px-3 py-2">
      <input type="checkbox" checked={usarBase} onChange={(e) => {
        setUsarBase(e.currentTarget.checked)
        setSujo(true)
      }} />{t("loads.useBasis")}
    </label>

  const dadosDaTela = <form id={formulario} onSubmit={calcular}>
    <fieldset disabled={pendente}>
      {usarDadosDeBase}
      {ferramenta === "cargas_esqueleto" && <Esqueleto {...props} />}
      {ventoAberto && <VentoAberto {...props} />}
      {ferramenta === "vento_nbr6123" && <Edificacao {...props} />}
      {ferramenta === "plano_cargas" && <PlanoOpcoes {...props} />}
      {ferramenta === "casos_carga" && <CasosOpcoes {...props} />}
    </fieldset>
  </form>

  const barra = <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {id && <Botao disabled={pendente} onClick={() => guardar.mutate()}>{t("loads.save")}</Botao>}
    {id && resultado && <Botao disabled={!utilizavel || salvarRegistro.isPending}
      onClick={() => salvarRegistro.mutate()}>{t("loads.register")}</Botao>}
    {registro && <Botao disabled={baixarWord.isPending} onClick={() => baixarWord.mutate()}>{t("docs.separate")}</Botao>}
    {id && ["cargas_esqueleto", "vento_estrutura_aberta"].includes(ferramenta) && <>
      {ferramenta === "vento_estrutura_aberta" && <select aria-label={t("loads.applyWind")} title={t("loads.applyWind")}
        className={campo + " !w-56"} value={formaAtiva} onChange={(e) => setForma(e.currentTarget.value)}>
        {formas.map((f) => <option key={f} value={f}>{f}</option>)}
      </select>}
      <Botao variante="primario" disabled={pendente} title={t("loads.sendHint")} onClick={() => enviar.mutate()}>{t("loads.send")}</Botao>
    </>}
    {resultado && <div className="ml-auto flex flex-wrap gap-2">
      {resultado.exportacoes.map((nome) => <Botao key={nome} onClick={() => baixar.mutate(nome)}
        variante={nome === "solidworks-casos.csv" ? "primario" : "normal"} disabled={baixar.isPending || semCasos}
        title={semCasos ? t("loads.noCases") : nome === "solidworks-casos.csv" ? t("model.run.downloadCases") : undefined}>
        {t("loads.download", { nome })}</Botao>)}
    </div>}
  </div>

  const resposta = <>
    {resultado && <Resposta rotulo={t("screen.results")} tom="neutro" veredito={t("loads.calculated")} desatualizada={sujo || pendente}
      governa={totalAvisos ? t("loads.notesCount", { total: totalAvisos }) : undefined}
      metricas={Object.entries(resultado.valores).slice(0, 6).map(([k, v]) =>
        ({ rotulo: rotuloResultado(k), valor: celula(v) }))}>
      {deExemplo && <p className="text-muted">{t("screen.exampleValues")}</p>}
    </Resposta>}
    <div className="p-2">
      <Botao type="submit" form={formulario} variante="primario" className="w-full justify-center"
        disabled={pendente || semCasos}>{t("loads.calculate")}</Botao>
      {semCasos && <p className="mt-1.5 text-[11.5px] text-warn">{t("loads.noCases")}</p>}
    </div>
  </>

  // As barras são do modelo que foi calculado: com outro arquivo, só depois da próxima conta.
  const barrasDoModelo = ventoAberto && !metodoMudou && dados.origem_barras !== "digitadas" && dados.modelo === entradaCalculada.modelo
    ? linhas(resultado?.edicao?.barras_modelo) : []
  const abaDasBarras: AbaDaTela[] = barrasDoModelo.length ? [{ id: "modelo", titulo: t("loads.openWind.tab.model"), conteudo:
    <BarrasDoModelo barras={barrasDoModelo} ajustes={objeto(dados.ajustes_barras)} catalogo={catalogo} formulario={formulario}
      sujo={sujo} pendente={pendente} mudar={(ajustes_barras) => muda({ ...dados, ajustes_barras })} /> }] : []

  const abas: AbaDaTela[] = ventoAberto && resultado?.tabelas.some((tab) => tab.chave)
    ? abasVentoAberto(resultado, avisosVento, t, celula, rotuloResultado, abaDasBarras)
    : !resultado
    ? [{ id: "valores", titulo: t("loads.results"), conteudo: <p className="text-muted">{t("loads.notCalculated")}</p> }]
    : [
      ...resultado.tabelas.map((tabela): AbaDaTela => ({ id: "tabela:" + tabela.titulo, titulo: curto(tabela.titulo), conteudo: <>
        {curto(tabela.titulo) !== tabela.titulo && <p className="pb-2 text-muted">{tabela.titulo}</p>}
        <TabelaProjeto colunas={tabela.colunas} linhas={tabela.linhas.slice(0, 250).map((linha) => linha.map(celula))} />
        {tabela.linhas.length > 250 && <p className="text-muted">{t("loads.firstRows", { total: tabela.linhas.length })}</p>}
      </> })),
      { id: "valores", titulo: t("loads.results"), conteudo: <div className="space-y-3">
        <dl className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(11rem,1fr))]">
          {Object.entries(resultado.valores).map(([k, v]) => <div key={k} className="rounded border border-line bg-bg p-2">
            <dt className="text-[11px] text-muted">{t(`loads.result.${k}`, { defaultValue: k })}</dt>
            <dd className="font-semibold tabular-nums">{celula(v)}</dd>
          </div>)}
        </dl>
        {!!resultado.avisos.length && <div className="text-warn">
          <p className="font-medium">{t("loads.notes")}</p>
          <ul className="list-disc pl-4">{resultado.avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>
        </div>}
      </div> },
      ...(ferramenta === "plano_cargas" ? [{ id: "gerenciador", titulo: t("loads.manager"), conteudo:
        <PreencherGerenciador plano={entradaCalculada} /> }] : []),
    ]

  return <TelaDeCalculo titulo={<h1>{t(`loads.${ferramenta}`)}</h1>} barra={barra} resposta={resposta}
    dados={dadosDaTela} abas={abas}>
    <div className="space-y-3">
      {(inicial?.base_desatualizada || documento?.base_desatualizada) &&
        <p role="status" className="text-warn">{t("loads.stale")}</p>}
      {outroEsqueleto && <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-accent/50 bg-accent-soft px-3 py-2">
        <span>{t("loads.projectSkeleton")}</span>
        <Botao disabled={pendente} onClick={() => muda({ ...dados, ...outroEsqueleto })}>{t("loads.useProjectSkeleton")}</Botao>
      </div>}
      {supostas.length > 0 && <div role="note" className="flex flex-wrap items-center gap-3 rounded-md border border-warn/50 bg-warn/10 px-3 py-2">
        <span>{t("loads.assumedGuard", { count: supostas.length,
          total: (supostas.reduce((soma, b) => soma + Number(b.comprimento_m), 0) * Number(guarda.peso_kN_m ?? 0))
            .toLocaleString(i18n.language, { maximumFractionDigits: 2 }) })}</span>
        <Botao disabled={pendente} onClick={tirarGuardaCorpo}>{t("loads.noGuard")}</Botao>
      </div>}
      {mensagem && <p role="status">{mensagem}</p>}
      <ErroProjeto erro={previo.error ?? guardar.error ?? file.error ?? salvarRegistro.error ?? enviar.error ?? baixar.error ?? baixarWord.error} />
      {resultado && !!resultado.vistas.length && <Vistas resultado={resultado} vista={vista} dados={noDesenho}
        mudarVista={(v) => previo.mutate(v)} pendente={pendente || metodoMudou} imagensNoCentro={!ventoAberto}
        nomeVista={ventoAberto ? t("loads.openWind.view") : undefined} />}
      {!resultado && !noCentro && <p className="text-muted">{t("loads.notCalculated")}</p>}
      {noCentro && <form onSubmit={calcular}>
        <fieldset disabled={pendente} className="rounded border border-line bg-panel">
          {ferramenta === "plano_cargas" ? <PlanoAcoes {...props} /> : <Casos {...props} />}
        </fieldset>
      </form>}
    </div>
  </TelaDeCalculo>
}

/** Os valores que desenham a geometria de cada ferramenta: os números soltos dos grupos dela. */
const NO_DESENHO: Partial<Record<Ferramenta, { grupo?: string; chaves?: string[] }[]>> = {
  vento_nbr6123: [{ chaves: ["v0_m_s", "comprimento_a_m", "largura_b_m", "altura_h_m", "theta_graus",
    "espacamento_porticos_m", "beiral_m"] }],
  vento_estrutura_aberta: [{ grupo: "vento", chaves: ["v0_m_s"] }, { grupo: "geometria", chaves: ["comprimento_x_m",
    "largura_y_m", "vaos_x", "vaos_y", "largura_pilar_m", "altura_viga_m", "altura_guarda_corpo_m"] }],
  cargas_esqueleto: [{ chaves: ["guarda_corpo_kN_m", "acrescimo_ligacoes_pct"] }],
}

function dadosDoDesenho(ferramenta: Ferramenta, dados: Entrada, mudar: (d: Entrada) => void,
  rotulo: (chave: string) => string, idioma: string): DadoNoDesenho[] {
  return (NO_DESENHO[ferramenta] ?? []).flatMap(({ grupo, chaves }) => {
    // Com o modelo importado a geometria vem do arquivo, não dos campos.
    if (dados.metodo === "modelo" && grupo !== "vento" && ferramenta !== "vento_nbr6123") return []
    if (ferramenta === "vento_estrutura_aberta" && grupo === "geometria" && dados.metodo !== "grade") return []
    const fonte = (grupo ? dados[grupo] ?? {} : dados) as Entrada
    return (chaves ?? Object.keys(fonte)).flatMap((chave) => {
      if ((chave === "largura_pilar_m" && dados.perfil_pilares) ||
          (chave === "altura_viga_m" && dados.perfil_vigas) ||
          (chave === "altura_guarda_corpo_m" && !objeto(dados.geometria).guarda_corpo)) return []
      const valor = fonte[chave]
      if (typeof valor !== "number") return []
      return [dadoDoCampo(`${grupo ?? ""}.${chave}`, rotulo(chave), valor,
        (v) => mudar(grupo ? { ...dados, [grupo]: { ...fonte, [chave]: v } } : { ...dados, [chave]: v }), idioma)]
    })
  })
}

function Vistas({ resultado, vista, mudarVista, pendente, dados, imagensNoCentro, nomeVista }: {
  dados: DadoNoDesenho[]
  resultado: Resultado; vista: string; mudarVista: (v: string) => void; pendente: boolean
  imagensNoCentro: boolean; nomeVista?: string
}) {
  const { t } = useTranslation()
  const [deFrente, setDeFrente] = useState(false)
  const frente = resultado.imagens_2d["O que o vento vê"]
  const mostraFrente = deFrente && Boolean(frente)
  return <section aria-label={t("loads.scene")} className="space-y-2">
    <fieldset disabled={pendente} className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2">
        <span className="text-muted">{nomeVista ?? t("loads.view")}</span>
        <select className={campo + " !w-36"} value={vista || resultado.vistas[0]} onChange={(e) => mudarVista(e.currentTarget.value)}>
          {resultado.vistas.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </label>
      {!resultado.cena && <Botao onClick={() => mudarVista(vista || resultado.vistas[0] || "")}>
        {t("loads.showScene")}
      </Botao>}
      {frente && [false, true].map((modo) => <Botao key={String(modo)} aria-pressed={mostraFrente === modo}
        variante={mostraFrente === modo ? "primario" : "normal"} onClick={() => setDeFrente(modo)}>
        {t(modo ? "loads.openWind.front" : "loads.openWind.scene3d")}</Botao>)}
    </fieldset>
    <DadosNoDesenho dados={dados} />
    {mostraFrente && <img src={frente} alt={t("loads.openWind.front")}
      className="mx-auto h-[max(18rem,calc(66vh-260px))] max-w-full rounded border border-line bg-white object-contain" />}
    {resultado.cena && !mostraFrente && <div className="h-[max(18rem,calc(66vh-260px))]">
      <Suspense fallback={<p role="status">{t("scene.exampleLoading")}</p>}>
        <Cena3D dados={resultado.cena} />
      </Suspense>
    </div>}
    {imagensNoCentro && Object.entries(resultado.imagens_2d).map(([titulo, fonte]) => <details key={titulo}>
      <summary>{titulo}</summary><img alt={titulo} src={fonte} className="max-h-96 w-auto" />
    </details>)}
  </section>
}

function abasVentoAberto(
  resultado: Resultado, avisos: string[], t: (chave: string) => string, celula: (v: unknown) => string,
  rotulo: (chave: string) => string, doModelo: AbaDaTela[],
): AbaDaTela[] {
  const grupos = ["directions", "levels", "nodes", "members", "elements", "coefficients", "simplified"]
  const planta = resultado.imagens_2d["Planta"]
  const nivel = resultado.imagens_2d["Forças por nível"]
  const imagem = (fonte: string, chave: string) => <img src={fonte} alt={t(chave)}
    className="max-h-96 max-w-full rounded border border-line object-contain" />
  return [
    { id: "valores", titulo: t("loads.results"), conteudo: <div className="space-y-3">
      <dl className="flex flex-wrap gap-3">
        {Object.entries(resultado.valores).map(([chave, valor]) => <div key={chave} className="rounded border border-line px-3 py-2">
          <dt className="text-muted">{rotulo(chave)}</dt><dd className="font-semibold tabular-nums">{celula(valor)}</dd>
        </div>)}
      </dl>
      {!!avisos.length && <ul className="list-disc space-y-1 pl-4 text-warn">
        {avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}
      </ul>}
    </div> },
    ...doModelo,
    ...(planta ? [{ id: "desenhos", titulo: t("loads.openWind.drawings"), conteudo: imagem(planta, "loads.openWind.planView") }] : []),
    ...grupos.flatMap((chave): AbaDaTela[] => {
      const tabela = resultado.tabelas.find((tab) => tab.chave === chave)
      if (!tabela) return []
      return [{ id: chave, titulo: t(`loads.openWind.tab.${chave}`), conteudo: <div className="space-y-3">
        <p className="max-w-[110ch] text-muted">{t(`loads.openWind.about.${chave}`)}</p>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-[min(44rem,100%)] flex-1"><TabelaVento key={chave} tabela={tabela} celula={celula} /></div>
          {chave === "levels" && nivel && imagem(nivel, "loads.openWind.levelDiagram")}
        </div>
        {chave === "coefficients" && !!resultado.memoria?.length && <ul className="list-disc space-y-1 pl-4 text-muted">
          {resultado.memoria.map((linha, i) => <li key={i}>{linha}</li>)}
        </ul>}
      </div> }]
    }),
  ]
}

function TabelaVento({ tabela, celula }: { tabela: Tabela; celula: (v: unknown) => string }) {
  const { t } = useTranslation()
  const [pagina, setPagina] = useState(0)
  const tamanho = 250
  const nPaginas = Math.ceil(tabela.linhas.length / tamanho)
  const ativa = Math.max(0, Math.min(pagina, nPaginas - 1))
  const parcelas = tabela.colunas.indexOf("parcelas")
  return <>
    <TabelaProjeto colunas={tabela.colunas.map((c) => t(`loads.openWind.column.${c}`, { defaultValue: c }))}
      linhas={tabela.linhas.slice(ativa * tamanho, (ativa + 1) * tamanho).map((linha) => linha.map((valor, i) =>
        i === parcelas && Array.isArray(valor) ? valor.map((item: unknown) => {
          const p = objeto(item)
          return `${p.rotulo} · Fx ${celula(p.fx)} · Fy ${celula(p.fy)} ${p.unidade}`
        }).join("; ") || "—" : celula(valor)))} />
    {nPaginas > 1 && <nav className="flex items-center gap-2" aria-label={t("loads.openWind.pagination")}>
      <Botao disabled={ativa === 0} onClick={() => setPagina(ativa - 1)}>{t("loads.openWind.previous")}</Botao>
      <span>{t("loads.openWind.page", { atual: ativa + 1, total: nPaginas })}</span>
      <Botao disabled={ativa === nPaginas - 1} onClick={() => setPagina(ativa + 1)}>{t("loads.openWind.next")}</Botao>
    </nav>}
  </>
}
