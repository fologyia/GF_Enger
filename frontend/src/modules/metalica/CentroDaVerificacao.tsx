import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { DesenhoEditavel } from "@/components/DesenhoEditavel"
import { Botao } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { Caixa, campo, ErroProjeto, Escolha, objeto, PaginaProjeto, TabelaProjeto, Texto } from "@/modules/plataforma/ProjetoUI"
import { pedido, useDocumentoPedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { useEstacao } from "@/stores/workspace"

import { edicoesDaFigura } from "./cotasEditaveis"
import { ResultadoDaPagina, usePreenchimento } from "./PaginaPadrao"
import { BuscaDaBaseMaisLeve, DispensasDaBase, lerDispensas, padronizadaInicial, PesDoModelo } from "./PlacaDeBase"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))

export type FerramentaAco = "ligacoes_estruturais" | "projeto_parafusos" | "emenda_pilar" | "ligacao_rigida"
  | "nos_tubulares" | "ligacao_contraventamento" | "placa_de_base" | "fadiga_estrutural" | "incendio"
  | "contraventamento_estrutura"
  | "degrau_escada"
  | "escada_marinheiro"
  | "estruturas_aco"
  | "forcas_localizadas"
  | "monovia"
  | "viga_mista"
  | "aberturas_alma"
  | "tercas"
type Configuracao = Projetos["ModoDaVerificacao"]
type Resultado = Projetos["ResultadoDaVerificacaoMetalica"]
type Pedido = Projetos["PedidoComFonte"]
type Documento = Projetos["VerificacaoMetalicaGravada"]
type ModeloVinculado = Projetos["FontesDaVerificacaoMetalica"]

type Esquema = {
  type?: string
  $ref?: string
  properties?: Record<string, Esquema>
  items?: Esquema
  prefixItems?: Esquema[]
  anyOf?: Esquema[]
  default?: unknown
  enum?: string[]
  $defs?: Record<string, Esquema>
}

function objetoEsquema(esquema: Esquema, raiz: Esquema): Esquema {
  const nulo = esquema.anyOf?.find((e) => e.type !== "null")
  if (nulo) return objetoEsquema(nulo, raiz)
  return esquema.$ref ? raiz.$defs?.[esquema.$ref.split("/").at(-1) ?? ""] ?? {} : esquema
}

function padraoDoCampo(esquema: Esquema, raiz: Esquema): unknown {
  if (esquema.default !== undefined) return esquema.default
  const e = objetoEsquema(esquema, raiz)
  if (e.type === "object") {
    return Object.fromEntries(Object.entries(e.properties ?? {}).map(([k, s]) => [k, padraoDoCampo(s, raiz)]))
  }
  if (e.type === "array") return e.prefixItems?.map((p) => padraoDoCampo(p, raiz)) ?? []
  if (e.type === "number" || e.type === "integer") return 0
  if (e.type === "boolean") return false
  return e.enum?.[0] ?? ""
}

function rotulo(campo: string) {
  return campo.replace(/_(kN|kNm|MPa|mm|mm2|mm3|mm4|Nm|N|m|graus|kg|Hz|pct)(?=$)/,
    (_match, unidade: string) => " (" + ({ kNm: "kN·m", Nm: "N·m", graus: "°", mm2: "mm²", mm3: "mm³", mm4: "mm⁴", pct: "%" }[unidade] ?? unidade) + ")")
    .replaceAll("_", " ").replace(/^\p{L}/u, (letra) => letra.toLocaleUpperCase(idiomaAtual()))
}

function CampoDaEntrada({ nome, esquema, raiz, valor, escolha, mudar, bloqueado, unidade, listasFechadas = false }: {
  nome: string; esquema: Esquema; raiz: Esquema; valor: unknown
  escolha: Record<string, string[]>; mudar: (v: unknown) => void; bloqueado?: boolean; unidade?: string; listasFechadas?: boolean
}) {
  const { t } = useTranslation()
  const listId = useId()
  const e = objetoEsquema(esquema, raiz)
  const titulo = t("steel.field." + nome, { defaultValue: rotulo(nome) }) + (unidade ? " (" + unidade + ")" : "")
  if (e.type === "object") {
    return <details className="rounded border border-line p-2">
      <summary className="cursor-pointer font-medium">{titulo}</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(e.properties ?? {}).map(([chave, filho]) => (
          <CampoDaEntrada key={chave} nome={chave} esquema={filho} raiz={raiz} valor={objeto(valor)[chave]}
            escolha={escolha} listasFechadas={listasFechadas} mudar={(v) => mudar({ ...objeto(valor), [chave]: v })} bloqueado={bloqueado} />
        ))}
      </div>
    </details>
  }
  if (e.type === "array") {
    const itens: unknown[] = Array.isArray(valor) ? valor : []
    const filho = e.items ?? {}
    return <details className="rounded border border-line p-2">
      <summary className="cursor-pointer font-medium">{titulo} ({itens.length})</summary>
      <div className="mt-2 grid gap-2">
        {itens.map((item, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2">
            <div className="min-w-32 flex-1">
              <CampoDaEntrada nome={String(i + 1)} esquema={e.prefixItems?.[i] ?? filho} raiz={raiz} valor={item}
                escolha={escolha} listasFechadas={listasFechadas} mudar={(v) => mudar(itens.map((a, j) => i === j ? v : a))} bloqueado={bloqueado} />
            </div>
            {!bloqueado && !e.prefixItems && <Botao type="button" onClick={() => mudar(itens.filter((_, j) => j !== i))}>
              {t("steel.remove")}
            </Botao>}
          </div>
        ))}
        {!bloqueado && !e.prefixItems && <Botao type="button" onClick={() => mudar([...itens, padraoDoCampo(filho, raiz)])}>
          {t("steel.add", { campo: titulo })}
        </Botao>}
      </div>
    </details>
  }
  if (e.type === "boolean" && !esquema.anyOf) {
    return <label className="flex items-center gap-2">
      <input type="checkbox" checked={Boolean(valor)} disabled={bloqueado} onChange={(a) => mudar(a.currentTarget.checked)} />
      {titulo}
    </label>
  }
  const opcoes = escolha[nome] ?? []
  const fechado = listasFechadas && e.type === "string" && opcoes.length > 0
  if (e.enum || fechado || (e.type === "boolean" && esquema.anyOf)) {
    const valores = e.enum ?? (fechado ? opcoes : ["true", "false"])
    const atual = String(valor ?? "")
    return <label className="grid gap-1">
      <span className="text-muted">{titulo}</span>
      <select className={campo} value={String(valor ?? "")} disabled={bloqueado}
        onChange={(a) => mudar(e.type === "boolean" ? a.currentTarget.value === "" ? null
          : a.currentTarget.value === "true" : a.currentTarget.value)}>
        {esquema.anyOf && <option value="">—</option>}
        {fechado && !valores.includes(atual) && <option value={atual}>{atual || "—"}</option>}
        {valores.map((v) => <option value={v} key={v}>{v === "true" ? t("steel.yes") : v === "false" ? t("steel.no") : v}</option>)}
      </select>
    </label>
  }
  const numerico = e.type === "number" || e.type === "integer"
  return <label className="grid gap-1">
    <span className="text-muted">{titulo}</span>
    <input className={campo} type={numerico ? "number" : "text"} step={e.type === "integer" ? 1 : "any"}
      list={opcoes.length ? listId : undefined} value={typeof valor === "number" || typeof valor === "string" ? valor : ""}
      disabled={bloqueado} onChange={(a) => mudar(numerico ? a.currentTarget.value === "" ? null
        : a.currentTarget.valueAsNumber : a.currentTarget.value)} />
    {!!opcoes.length && <datalist id={listId}>{opcoes.map((o) => <option value={o} key={o} />)}</datalist>}
  </label>
}

export function CentroDaVerificacao({ ferramenta }: { ferramenta: FerramentaAco }) {
  const { t } = useTranslation()
  const id = useEstacao((s) => s.projetoId)
  const irPara = useEstacao((s) => s.irPara)
  const rota = "/api/v1/steel/checks/" + ferramenta
  const opcoes = useQuery({ queryKey: ["metalica", ferramenta], queryFn: () => pedido<Configuracao[]>(rota + "/catalog", "GET") })
  const primeiro = opcoes.data?.[0]
  return <PaginaProjeto titulo={"steel." + ferramenta}>
    {ferramenta === "estruturas_aco" && <div className="flex flex-wrap gap-2">
      <Botao onClick={() => irPara("ferramenta:plataforma/catalogo_perfis")}>{t("steel.sectionCatalog")}</Botao>
      <Botao onClick={() => irPara("ferramenta:cargas/casos_carga")}>{t("steel.loadCombinations")}</Botao>
      <Botao onClick={() => irPara("ferramenta:metalica/ligacoes_estruturais")}>{t("steel.ligacoes_estruturais")}</Botao>
      <Botao onClick={() => irPara("ferramenta:metalica/placa_de_base")}>{t("steel.placa_de_base")}</Botao>
    </div>}
    <ErroProjeto erro={opcoes.error} />
    {opcoes.isPending && <p role="status" className="text-muted">{t("projects.loading")}</p>}
    {primeiro && <Bancada key={ferramenta + "/" + id} ferramenta={ferramenta} modos={opcoes.data ?? []}
      primeiro={primeiro} rota={rota} id={id} />}
  </PaginaProjeto>
}

function Bancada({ rota, id, modos, primeiro, ferramenta }: {
  rota: string; id: string | null; modos: Configuracao[]; primeiro: Configuracao; ferramenta: FerramentaAco
}) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const documentoPedido = useDocumentoPedido((s) => s.id)
  const pedirDocumento = useDocumentoPedido((s) => s.pedir)
  const [modo, trocarModo] = useState(primeiro.modo)
  const config = modos.find((m) => m.modo === modo) ?? primeiro
  const [entrada, editar] = useState(config.entrada)
  const [registro, selecionar] = useState<Documento | null>(null)
  const [repasse, selecionarRepasse] = useState("")
  const [nome, nomear] = useState("")
  const [alterado, marcarAlterado] = useState(false)
  const [desenhoAnterior, guardarDesenho] = useState<Resultado | null>(null)
  const [candidatas, guardarCandidatas] = useState<string[]>([])
  const [revisao, revisar] = useState(0)
  const origemEscolhida = useRef(false)
  const preenchimento = usePreenchimento()
  const base = ferramenta === "placa_de_base"
  const raiz = config.esquema as Esquema
  const listasFechadas = ferramenta in CAMPOS_DA_F1
  const rotaProjeto = rota + "/projects/" + id
  const documentos = useQuery({
    queryKey: ["steel-docs", rotaProjeto], queryFn: () => pedido<Documento[]>(rotaProjeto, "GET"), enabled: !!id,
  })
  const fontes = useQuery({
    queryKey: ["steel-sources", rotaProjeto],
    queryFn: () => pedido<ModeloVinculado>(rotaProjeto + "/sources", "GET"), enabled: !!id,
  })
  const repasses = fontes.data?.repasses.filter((r) => !r.motivo) ?? []
  const componente = repasses.find((r) => r.chave === repasse)
  const parametros: Pedido = {
    modo, entrada: { ...entrada, ...componente?.campos }, repasse, fontes: fontes.data?.fontes ?? {},
  }
  const usaBase = ferramenta === "contraventamento_estrutura" && ["base", "base-esqueleto"].includes(repasse)
  const usaVento = ferramenta === "contraventamento_estrutura" && ["esqueleto", "base-esqueleto"].includes(repasse)
  const usaRobot = ferramenta === "aberturas_alma" && !!componente
  const calcular = useMutation({
    mutationFn: (dados: Pedido) => pedido<Resultado>(
      dados.repasse ? rotaProjeto + "/source-preview" : rota + "/preview", "POST", dados,
    ),
  })
  const salvar = useMutation({
    mutationFn: () => pedido<Documento>(registro ? rotaProjeto + "/" + registro.documento.id : rotaProjeto,
      registro ? "PUT" : "POST", {
        ...calcular.variables, nome, versao: registro?.documento.versao ?? 0,
      }),
    onSuccess: (doc) => {
      selecionar(doc)
      marcarAlterado(false)
      void Promise.all([["steel-docs", rotaProjeto], ["projeto", id], ["painel-projeto", id], ["registros", id]]
        .map((queryKey) => cliente.invalidateQueries({ queryKey })))
    },
  })
  const baixar = useMutation({
    mutationFn: async (formato: string) => {
      const dados = calcular.variables
      const extra = formato !== "word" && formato !== "csv"
      const arquivo = encodeURIComponent(formato)
      const url = dados?.repasse ? rotaProjeto + "/source-files/" + arquivo
        : rota + (extra ? "/files/" : "/") + arquivo
      const r = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados),
      })
      if (!r.ok) throw new Error(t("steel.downloadError"))
      const extensao = formato === "word" ? "docx" : "csv"
      baixarArquivo(await r.blob(), extra ? formato : (rota.split("/").at(-1) || "verificacao") + "." + extensao)
    },
  })
  function alterar() {
    guardarDesenho(null)
    marcarAlterado(true)
    revisar((r) => r + 1)
    calcular.reset()
  }
  function adotar(campos: Record<string, unknown>) {
    const nova = { ...entrada, ...campos }
    editar(nova)
    marcarAlterado(true)
    revisar((r) => r + 1)
    calcular.mutate({ ...parametros, entrada: { ...nova, ...componente?.campos } })
  }

  function mudarPeloDesenho(chave: string, valor: unknown) {
    guardarDesenho(calcular.data ?? desenhoAnterior)
    editar((anterior) => ({ ...anterior, [chave]: valor }))
    marcarAlterado(true)
    calcular.reset()
  }
  function mudarEntrada(chave: string, valor: unknown) {
    editar((anterior) => ({ ...anterior, [chave]: valor }))
    alterar()
  }
  function carregar(salvo: Documento | undefined) {
    guardarDesenho(null)
    selecionar(salvo ?? null)
    nomear(salvo?.documento.nome ?? "")
    trocarModo(salvo?.pedido.modo ?? primeiro.modo)
    editar(salvo?.pedido.entrada ?? primeiro.entrada)
    selecionarRepasse(salvo?.repasse ?? "")
    guardarCandidatas([])
    marcarAlterado(false)
    calcular.reset()
  }
  // A placa de base abre com a placa padronizada dos pés do modelo, quando houver (a origem
  // escolhida depois, à mão ou por um documento gravado, fica).
  useEffect(() => {
    if (!base || origemEscolhida.current || !fontes.data) return
    origemEscolhida.current = true
    const inicial = padronizadaInicial(fontes.data.repasses)
    if (inicial && !repasse && !registro && !alterado) selecionarRepasse(inicial)
  }, [base, fontes.data, repasse, registro, alterado])
  useEffect(() => {
    if (base && calcular.data) guardarCandidatas(calcular.data.dispensaveis ?? [])
  }, [base, calcular.data])
  useEffect(() => {
    const salvo = documentos.data?.find((d) => d.documento.id === documentoPedido)
    if (!salvo) return
    carregar(salvo)
    pedirDocumento(null)
  }, [documentos.data, documentoPedido, pedirDocumento])
  useEffect(() => {
    if (preenchimento.ferramenta !== ferramenta) return
    carregar(undefined)
    editar({ ...primeiro.entrada, ...preenchimento.valores })
    marcarAlterado(true)
    preenchimento.preencher(null)
  }, [ferramenta, preenchimento, primeiro])
  const resultado = calcular.data
  const campos = raiz.properties ?? {}
  const grupos = gruposDaEntrada(ferramenta, parametros.entrada, campos)
  const perfis = config.opcoes["perfil:" + String(parametros.entrada.familia)]
  const escolhas = perfis ? { ...config.opcoes, perfil: perfis } : config.opcoes
  return <>
    <ErroProjeto erro={calcular.error || salvar.error || baixar.error || documentos.error || fontes.error} />
    {id && <Caixa nome="steel.projectChecks">
      <div className="grid gap-2 sm:grid-cols-2">
        <Escolha nome="steel.savedCheck" valor={registro?.documento.id ?? ""} mudar={(chave) => carregar(documentos.data?.find((d) => d.documento.id === chave))}
          opcoes={[["", t("steel.newCheck")], ...(documentos.data ?? []).map((d): [string, string] =>
            [d.documento.id, d.documento.nome])]} />
        <Texto nome="steel.documentName" valor={nome} mudar={(v) => { nomear(v); marcarAlterado(true) }} />
      </div>
    </Caixa>}
    <Caixa nome="steel.inputs">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); calcular.mutate(parametros) }}>
        {modos.length > 1 && <Escolha nome="steel.mode" opcoes={modos.map((m) => [m.modo, t(m.titulo)])}
          valor={modo} mudar={(v) => {
            trocarModo(v)
            editar(modos.find((m) => m.modo === v)?.entrada ?? {})
            selecionarRepasse("")
            alterar()
          }} />}
        {base && <PesDoModelo repasses={fontes.data?.repasses ?? []} repasse={repasse}
          selecionar={(v) => { origemEscolhida.current = true; selecionarRepasse(v); alterar() }} />}
        {!base && !!repasses.length && <Escolha nome="steel.modelSource" valor={repasse}
          opcoes={[["", t("steel.manual")], ...repasses.map((r): [string, string] => [r.chave, t(r.titulo)])]}
          mudar={(v) => { selecionarRepasse(v); mudarEntrada("confirmar_viga_robot", false) }} />}
        {usaBase && <p className="text-muted">{t("steel.baseLinkedValues")}</p>}
        {usaRobot && <label className="flex items-start gap-2">
          <input type="checkbox" checked={entrada.confirmar_viga_robot === true}
            onChange={(e) => mudarEntrada("confirmar_viga_robot", e.currentTarget.checked)} />
          {t("steel.confirmRobotBeam")}
        </label>}
        {usaVento && <OpcoesDoVento dados={objeto(entrada.opcoes_vento_modelo)}
          mudar={(v) => mudarEntrada("opcoes_vento_modelo", v)} />}
        {!base && fontes.data?.repasses.filter((r) => r.motivo).map((r) => <p key={r.chave} className="text-warn">
          {r.titulo} · {r.motivo}
        </p>)}
        {repasse && !componente && <p className="text-warn">{t("steel.sourceUnavailable")}</p>}
        {grupos.map(([grupo, chaves]) => <fieldset key={grupo} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {grupo && <legend className="mb-2 font-medium">{t(grupo)}</legend>}
          {chaves.map((chave) => {
            const esquema = campos[chave]
            if (!esquema || (usaBase && ["vento", "criterio_anglo", "tipo_de_estrutura"].includes(chave))
              || (base && ["pes", "dispensas"].includes(chave))) return null
            const esquemaVisivel = usaBase && chave === "cargas" ? objetoEsquema(esquema, raiz) : null
            const subcampos = Object.entries(esquemaVisivel?.properties ?? {}).filter(([k]) => k !== "sobrecarga_kN_m2")
            const visivel = esquemaVisivel ? { ...esquemaVisivel, properties: Object.fromEntries(subcampos) } : esquema
            const unidade = ferramenta === "incendio" && (chave === "G_k" || chave === "Q_k")
              ? parametros.entrada.elemento === "Viga (flexão)" ? "kN·m" : "kN" : undefined
            return <CampoDaEntrada key={modo + "/" + chave} nome={chave} esquema={visivel} raiz={raiz}
              valor={parametros.entrada[chave]} escolha={escolhas} listasFechadas={listasFechadas} unidade={unidade}
              bloqueado={componente && chave in componente.campos}
              mudar={(v) => {
                const extras = typeof v === "string" ? config.predefinicoes?.[chave]?.[v] : undefined
                const lista = chave === "familia" ? config.opcoes["perfil:" + String(v)] : undefined
                editar((anterior) => ({
                  ...anterior, [chave]: v, ...extras,
                  ...(ferramenta === "escada_marinheiro" && chave === "tipo_gaiola"
                    ? { arcos_mm: v === config.opcoes.tipo_gaiola?.[1] ? 300 : config.entrada.arcos_mm } : {}),
                  ...(ferramenta === "viga_mista" && chave === "s_esquerda" && v === 0 && !anterior.balanco_esquerda
                    ? { balanco_esquerda: 300 } : {}),
                  ...(ferramenta === "viga_mista" && chave === "s_direita" && v === 0 && !anterior.balanco_direita
                    ? { balanco_direita: 300 } : {}),
                  ...(lista?.length && !lista.includes(String(anterior.perfil)) ? { perfil: lista[0] } : {}),
                }))
                alterar()
              }} />
          })}
        </fieldset>)}
        {base && <DispensasDaBase candidatas={candidatas} dispensas={lerDispensas(entrada.dispensas)}
          mudar={(dispensas) => mudarEntrada("dispensas", dispensas)} />}
        <div className="flex flex-wrap gap-2">
          <Botao variante="primario" type="submit" disabled={calcular.isPending || (!!repasse && !componente) || (usaRobot && entrada.confirmar_viga_robot !== true)}>
            {t(calcular.isPending ? "steel.calculating" : "steel.calculate")}
          </Botao>
          {id && <Botao type="button" disabled={!resultado || !nome.trim() || salvar.isPending}
            onClick={() => salvar.mutate()}>{t("steel.save")}</Botao>}
          {id && registro && <RegistrarNoProjeto projetoId={id} documentoId={registro.documento.id}
            versao={registro.documento.versao} motivo={alterado || !registro.atual ? t("steel.refresh") : undefined} />}
        </div>
        {registro && !registro.atual && <p className="text-warn">{t("steel.refresh")}</p>}
      </form>
    </Caixa>
    {(resultado ?? desenhoAnterior) && <DesenhosDaVerificacao
      resultado={(resultado ?? desenhoAnterior)!} desatualizado={!resultado} ferramenta={ferramenta}
      entrada={parametros.entrada} mudar={mudarPeloDesenho} />}
    {resultado && usaVento && !!resultado.cotas_do_esqueleto?.length &&
      JSON.stringify(resultado.cotas_do_esqueleto) !== JSON.stringify(entrada.cotas_m) &&
      <Caixa nome="steel.modelFloorLevels">
        <p>{resultado.cotas_do_esqueleto.map((z) => z.toLocaleString(idiomaAtual())).join(" · ")} m</p>
        <Botao onClick={() => mudarEntrada("cotas_m", resultado.cotas_do_esqueleto)}>{t("steel.useModelFloorLevels")}</Botao>
      </Caixa>}
    {resultado && <Resultados resultado={resultado} baixar={baixar.mutate} ocupado={baixar.isPending} />}
    {base && resultado && <BuscaDaBaseMaisLeve key={revisao} adotar={adotar}
      buscar={() => pedido(repasse ? rotaProjeto + "/source-lightest" : rota + "/lightest", "POST", parametros)} />}
  </>
}

function OpcoesDoVento({ dados, mudar }: { dados: Record<string, unknown>; mudar: (dados: Record<string, unknown>) => void }) {
  const { t } = useTranslation()
  return <div className="grid gap-2 sm:grid-cols-2">
    <Escolha nome="steel.windAxis" valor={String(dados.eixo_vertical ?? "")}
      opcoes={[["", t("steel.windAxisFromModel")], ["Y", "Y"], ["Z", "Z"]]}
      mudar={(v) => mudar({ ...dados, eixo_vertical: v || null })} />
    <label className="grid gap-1">
      <span className="text-muted">{t("steel.windGround")}</span>
      <input className={campo} type="number" step="any" value={String(dados.cota_do_terreno_m ?? "")}
        onChange={(e) => mudar({ ...dados, cota_do_terreno_m: e.currentTarget.value ? e.currentTarget.valueAsNumber : null })} />
    </label>
    {(["diagonais", "protecao"] as const).map((chave) => <label key={chave} className="flex items-center gap-2">
      <input type="checkbox" checked={dados[chave] !== false}
        onChange={(e) => mudar({ ...dados, [chave]: e.currentTarget.checked })} />
      {t(chave === "diagonais" ? "steel.windDiagonals" : "steel.windShielding")}
    </label>)}
  </div>
}

type Grupos = [string, string[]][]

const PERFIL = ["familia", "perfil", "d", "bf", "tf", "tw", "filete", "aco", "gama_a1", "gama_a2"]
const CAMPOS_DA_F1: Partial<Record<FerramentaAco, Grupos>> = {
  contraventamento_estrutura: [
    ["steel.geometry", ["comprimento_x_m", "largura_y_m", "cotas_m", "vaos_x", "vaos_y", "largura_pilar_m", "altura_viga_m"]],
    ["steel.guardrail", ["guarda_corpo", "altura_guarda_corpo_m", "indice_guarda_corpo"]],
    ["steel.loads", ["cargas", "equipamentos", "vento", "vento_do_esqueleto"]],
    ["steel.bracingSystems", ["contraventamento_x", "contraventamento_y", "excentricidade", "ligadas_no_cruzamento",
      "combinacao_de_servico", "criterio_anglo", "tipo_de_estrutura", "area_de_piso_m2"]],
  ],
  degrau_escada: [
    ["steel.stairFlight", ["degrau", "patamares", "lances_em_u", "ajustar_ao_espelho"]],
    ["steel.stairStringer", ["verificar_longarina", "longarina"]],
    ["steel.stairDrawing", ["modo_3d"]],
  ],
  escada_marinheiro: [
    ["steel.geometry", ["altura_m", "lances", "afastamento_entre_lances_mm", "inclinacao_graus", "largura_mm", "passo_mm",
      "primeira_barra_mm", "afastamento_mm", "ultrapassa_mm"]],
    ["steel.ladderRungSection", ["forma_do_degrau", "degrau_mm", "antiderrapante"]],
    ["steel.ladderCage", ["gaiola", "tipo_gaiola", "inicio_gaiola_mm", "gaiola_ultrapassa_mm", "diametro_gaiola_mm",
      "verticais_mm", "arcos_mm", "arco_b_mm", "arco_t_mm", "vertical_b_mm", "vertical_t_mm"]],
    ["steel.ladderFixings", ["aco", "montante_b_mm", "montante_t_mm", "fixacoes_mm", "ambiente_agressivo", "protecao_contra_corrosao"]],
    ["steel.loads", ["carga_degrau_kN", "pessoas_por_lance"]],
  ],
  forcas_localizadas: [
    ["steel.section", [...PERFIL, "E"]],
    ["steel.loads", ["forcas"]],
    ["steel.webStiffener", ["comprimento_destravado", "rotacao_impedida", "deslocamento_lateral_impedido",
      "extremidade_livre", "usar_enrijecedor", "enrijecedor"]],
  ],
  monovia: [
    ["steel.section", PERFIL],
    ["steel.geometry", ["sistema", "L", "Lb"]],
    ["steel.monorailHoist", ["capacidade", "peso_talha", "rodas_por_eixo", "eixos", "entre_eixos", "n_roda"]],
    ["steel.loads", ["impacto_carga", "impacto_moveis", "lateral", "gama_g", "gama_q"]],
    ["steel.beamSupport", ["ponta_sem_enrijecedor", "flecha_vertical", "flecha_horizontal", "apoio", "ln_apoio", "largura_apoio"]],
  ],
  viga_mista: [
    ["steel.section", [...PERFIL, "L"]],
    ["steel.compositeSlab", ["s_esquerda", "s_direita", "balanco_esquerda", "balanco_direita", "tc", "hF", "fck", "brita"]],
    ["steel.compositeStuds", ["diametro_conector", "fu_conector", "posicao", "conectores", "por_linha"]],
    ["steel.loads", ["g1", "q_construcao", "g2", "q", "gama_g", "gama_q", "gama_construcao"]],
    ["steel.compositeConstruction", ["escorada", "Lb_construcao", "flecha_limite", "contraflecha"]],
  ],
  aberturas_alma: [
    ["steel.section", [...PERFIL, "L", "q", "Lb"]],
    ["steel.webOpenings", ["aberturas", "esforcos"]],
  ],
  tercas: [
    ["steel.section", ["uso", "bw", "bf", "D", "t", "aco"]],
    ["steel.geometry", ["L", "tirantes", "espacamento", "inclinacao"]],
    ["steel.loads", ["g", "q", "w_succao", "w_pressao", "gama_g", "gama_q", "gama_w"]],
    ["steel.beamSupport", ["telha_trava", "usar_anexo_f", "M_dist", "flecha_gravidade", "flecha_succao"]],
  ],
}

function gruposDaEntrada(ferramenta: FerramentaAco, entrada: Record<string, unknown>, campos: Record<string, Esquema>): Grupos {
  if (ferramenta === "fadiga_estrutural") return [
    ["steel.ciclos", Object.keys(campos).filter((chave) => chave !== "detalhes")], ["", ["detalhes"]],
  ]
  const grupos = CAMPOS_DA_F1[ferramenta]
  if (grupos) {
    const ocultos = new Set(["esforcos", "vento_do_esqueleto"])
    if (["forcas_localizadas", "monovia", "viga_mista", "aberturas_alma"].includes(ferramenta)) {
      const soldado = entrada.familia === "Soldado (informar)"
      for (const campo of soldado ? ["perfil"] : ["d", "bf", "tf", "tw", "filete"]) ocultos.add(campo)
    }
    if (ferramenta === "escada_marinheiro") {
      if (entrada.lances === 1) ocultos.add("afastamento_entre_lances_mm")
      if (!entrada.ambiente_agressivo) ocultos.add("protecao_contra_corrosao")
      if (!entrada.gaiola) grupos.find(([g]) => g === "steel.ladderCage")?.[1].slice(1).forEach((k) => ocultos.add(k))
    }
    if (ferramenta === "viga_mista") {
      if (entrada.s_esquerda !== 0) ocultos.add("balanco_esquerda")
      if (entrada.s_direita !== 0) ocultos.add("balanco_direita")
      if (entrada.escorada) ocultos.add("Lb_construcao")
    }
    if (ferramenta === "tercas" && entrada.uso === "Travessa de fechamento") {
      ocultos.add("inclinacao")
      ocultos.add("q")
    }
    if (ferramenta === "forcas_localizadas" && !entrada.usar_enrijecedor) ocultos.add("enrijecedor")
    if (ferramenta === "degrau_escada" && !entrada.verificar_longarina) ocultos.add("longarina")

    const incluidos = new Set(grupos.flatMap(([, chaves]) => chaves))
    const extras = Object.keys(campos).filter((chave) => !incluidos.has(chave))
    const disponiveis: Grupos = [...grupos, ["", extras]]
    return disponiveis.map(([titulo, chaves]): Grupos[number] => [
      titulo, chaves.filter((chave) => chave in campos && !ocultos.has(chave)),
    ]).filter(([, chaves]) => chaves.length > 0)
  }
  if (ferramenta !== "incendio") return [["", Object.keys(campos)]]
  const geometria = entrada.familia === "Soldado (informar)" ? ["d", "bf", "tf", "tw"] : ["perfil"]
  const elemento = entrada.elemento === "Pilar (compressão)" ? ["K"]
    : entrada.elemento === "Viga (flexão)" ? ["Cb", "viga_hiperestatica"] : []
  const protecao = entrada.protecao === "Sem proteção" ? [] : ["tm", "lambda_m", "rho_m", "c_m"]
  return [
    ["steel.elemento", ["elemento", "aco", "familia", ...geometria, "L", ...elemento]],
    ["steel.exposicao", ["trrf", "exposicao", "temperatura_informada"]],
    ["steel.protecao", ["protecao", ...protecao]],
    ["steel.esforcos", ["G_k", "Q_k", "gama_g", "ocupacao"]],
  ]
}

function celula(valor: unknown): ReactNode {
  if (typeof valor === "number") return valor.toLocaleString(idiomaAtual(), { maximumFractionDigits: 6 })
  if (typeof valor === "boolean") return valor ? "✓" : "—"
  if (Array.isArray(valor)) return valor.map((v) => celula(v)).join(", ")
  return typeof valor === "string" ? valor : ""
}

function DesenhosDaVerificacao({ resultado, ferramenta, entrada, mudar, desatualizado }: {
  resultado: Resultado; ferramenta: FerramentaAco; entrada: Record<string, unknown>
  mudar: (chave: string, valor: unknown) => void; desatualizado: boolean
}) {
  const { t } = useTranslation()
  const rotular = (chave: string) => t("steel.field." + chave, { defaultValue: rotulo(chave) })
  return <>
    {desatualizado && <p role="status" className="text-warn">{t("steel.drawingStale")}</p>}
    {resultado.cena && <div className="h-[28rem]">
      <Suspense fallback={<p role="status">{t("scene.widgetLoading")}</p>}>
        <Cena3D dados={resultado.cena} />
      </Suspense>
    </div>}
    {resultado.imagens?.map(([nome, url], i) => {
      const figura = resultado.desenhos?.[i]
      const edicoes = figura ? edicoesDaFigura({ ferramenta, indice: i, entrada, rotular, mudar }) : []
      return <Caixa key={i} nome={nome}>
        {figura && edicoes.length ? <DesenhoEditavel dados={figura} edicoes={edicoes} />
          : <img className="max-h-[34rem] max-w-full" src={url} alt={t(nome)} />}
      </Caixa>
    })}
  </>
}

function Resultados({ resultado, baixar, ocupado }: {
  resultado: Resultado; baixar: (f: string) => void; ocupado: boolean
}) {
  const { t } = useTranslation()
  return <>
    <Caixa nome="steel.results">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status">
          <strong>{resultado.status}</strong> <span>{resultado.resumo}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {!resultado.arquivos?.includes("escada_marinheiro_verificacoes.csv") &&
            <Botao disabled={ocupado} onClick={() => baixar("csv")}><Download size={14} />{t("steel.csv")}</Botao>}
          <Botao disabled={ocupado} onClick={() => baixar("word")}><Download size={14} />{t("steel.word")}</Botao>
          {resultado.arquivos?.map((arquivo) => <Botao key={arquivo} disabled={ocupado} onClick={() => baixar(arquivo)}>
            <Download size={14} />{arquivo.startsWith("memorial_") && arquivo.endsWith(".pdf")
              ? t("steel.reportPdf") : t("steel.file." + arquivo.replace(".", "_"), { defaultValue: arquivo })}
          </Botao>)}
        </div>
      </div>
    </Caixa>
    {!!resultado.indicadores?.length && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {resultado.indicadores.map(([chave, valor]) => <div key={chave} className="rounded border border-line p-2">
        <div className="text-muted">{t(chave)}</div>
        <strong className="tabular-nums">{valor}</strong>
      </div>)}
    </div>}
    {!resultado.resultado_padrao && (resultado.avisos?.length ?? 0) > 0 && <details className="rounded border border-line p-2">
      <summary className="cursor-pointer font-medium">{t("steel.alertas")}</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
        {resultado.avisos?.map((aviso, i) => <li key={i}>{aviso}</li>)}
      </ul>
    </details>}
    {resultado.forcas_para_chapa && <ForcasParaLigacao forcas={resultado.forcas_para_chapa} />}
    {resultado.resultado_padrao && <ResultadoDaPagina r={resultado.resultado_padrao} carregando={false} />}
    {resultado.tabelas?.filter((tb) => tb.linhas.length && (!resultado.resultado_padrao || tb.titulo !== "steel.verificacoes"))
      .map((tb, i) => (
      <Caixa key={tb.titulo + i} nome={tb.titulo}>
        <TabelaProjeto colunas={tb.colunas} linhas={tb.linhas.map((linha) => linha.map((v) =>
          typeof v === "string" && v.startsWith("steel.") ? t(v) : celula(v)))} />
      </Caixa>
    ))}
  </>
}

function ForcasParaLigacao({ forcas }: { forcas: Projetos["ForcasParaChapaDeNo"] }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const { direcao, andar, ...entrada } = forcas
  return <Caixa nome="steel.gussetForces">
    <TabelaProjeto colunas={[t("steel.gussetLocation"), t("steel.gussetTension"), t("steel.gussetCompression"), t("steel.gussetAngle")]}
      linhas={[[t("steel.gussetFloor", { direcao, andar }), celula(entrada.P_tracao_kN),
        celula(entrada.P_compressao_kN), celula(entrada.theta_graus)]]} />
    <p className="text-muted">{t("steel.gussetBasis")}</p>
    <Botao onClick={() => {
      usePreenchimento.getState().preencher("ligacao_contraventamento", { ...entrada, metodo: "LRFD" })
      irPara("ferramenta:metalica/ligacao_contraventamento")
    }}>{t("steel.gussetTransfer")}</Botao>
  </Caixa>
}
