import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { lazy, Suspense, useEffect, useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { rotulosDoDesenho } from "@/components/Desenho2D"
import { dadoDoCampo, DadosNoDesenho } from "@/components/DadosNoDesenho"
import { DesenhoEditavel } from "@/components/DesenhoEditavel"
import { Botao, cx } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { campo, ErroProjeto, Escolha, objeto, PaginaProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { Grupo, ListaDeValores, Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { useEstacao } from "@/stores/workspace"

import { linhaQueGoverna, TabelaDeVerificacoes, useVeredito, type LinhaDeVerificacao } from "./comum"
import { comValor, edicoesDoDesenho, medidasDaImagem } from "./cotasDaVerificacao"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))

export type FerramentaAco = "ligacoes_estruturais" | "projeto_parafusos" | "emenda_pilar" | "ligacao_rigida"
  | "nos_tubulares" | "ligacao_contraventamento" | "placa_de_base" | "fadiga_estrutural" | "incendio"
type Configuracao = Projetos["ModoDaVerificacao"]
type Resultado = Projetos["ResultadoDaVerificacaoMetalica"]
type Pedido = Projetos["PedidoDaVerificacaoMetalica"]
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

function CampoDaEntrada({ nome, esquema, raiz, valor, escolha, mudar, bloqueado, unidade }: {
  nome: string; esquema: Esquema; raiz: Esquema; valor: unknown
  escolha: Record<string, string[]>; mudar: (v: unknown) => void; bloqueado?: boolean; unidade?: string
}) {
  const { t } = useTranslation()
  const listId = useId()
  const e = objetoEsquema(esquema, raiz)
  const titulo = t("steel.field." + nome, { defaultValue: rotulo(nome) }) + (unidade ? " (" + unidade + ")" : "")
  if (e.type === "object") {
    return <details className="rounded border border-line p-2">
      <summary className="cursor-pointer font-medium">{titulo}</summary>
      <div className="mt-2 grid gap-2">
        {Object.entries(e.properties ?? {}).map(([chave, filho]) => (
          <CampoDaEntrada key={chave} nome={chave} esquema={filho} raiz={raiz} valor={objeto(valor)[chave]}
            escolha={escolha} mudar={(v) => mudar({ ...objeto(valor), [chave]: v })} bloqueado={bloqueado} />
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
                escolha={escolha} mudar={(v) => mudar(itens.map((a, j) => i === j ? v : a))} bloqueado={bloqueado} />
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
  if (e.enum || (e.type === "boolean" && esquema.anyOf)) {
    const valores = e.enum ?? ["true", "false"]
    return <label data-campo className="grid gap-1">
      <span className="text-muted">{titulo}</span>
      <select className={campo} value={String(valor ?? "")} disabled={bloqueado}
        onChange={(a) => mudar(e.type === "boolean" ? a.currentTarget.value === "" ? null
          : a.currentTarget.value === "true" : a.currentTarget.value)}>
        {esquema.anyOf && <option value="">—</option>}
        {valores.map((v) => <option value={v} key={v}>{v === "true" ? t("steel.yes") : v === "false" ? t("steel.no") : v}</option>)}
      </select>
    </label>
  }
  const numerico = e.type === "number" || e.type === "integer"
  const opcoes = escolha[nome] ?? []
  return <label data-campo className="grid gap-1">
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
  const rota = "/api/v1/steel/checks/" + ferramenta
  const opcoes = useQuery({ queryKey: ["metalica", ferramenta], queryFn: () => pedido<Configuracao[]>(rota + "/catalog", "GET") })
  const primeiro = opcoes.data?.[0]
  if (primeiro) return <Bancada key={ferramenta + "/" + id} ferramenta={ferramenta} modos={opcoes.data ?? []}
    primeiro={primeiro} rota={rota} id={id} />
  return <PaginaProjeto titulo={"steel." + ferramenta}>
    <ErroProjeto erro={opcoes.error} />
    {opcoes.isPending && <p role="status" className="text-muted">{t("projects.loading")}</p>}
  </PaginaProjeto>
}

function Bancada({ rota, id, modos, primeiro, ferramenta }: {
  rota: string; id: string | null; modos: Configuracao[]; primeiro: Configuracao; ferramenta: FerramentaAco
}) {
  const { t, i18n } = useTranslation()
  const cliente = useQueryClient()
  const [modo, trocarModo] = useState(primeiro.modo)
  const config = modos.find((m) => m.modo === modo) ?? primeiro
  const [entrada, editar] = useState(config.entrada)
  const [registro, selecionar] = useState<Documento | null>(null)
  const [repasse, selecionarRepasse] = useState("")
  const [nome, nomear] = useState("")
  const [alterado, marcarAlterado] = useState(false)
  const formulario = useId()
  const veredito = useVeredito()
  const raiz = config.esquema as Esquema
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
  const parametros: Pedido = { modo, entrada: { ...entrada, ...componente?.campos } }
  // Mudar uma cota no desenho refaz a conta sozinha, com o resultado anterior na tela até chegar o novo.
  const [toques, tocar] = useState(0)
  const [ultimo, guardarUltimo] = useState<Resultado>()
  const calcular = useMutation({
    mutationFn: (dados: Pedido) => pedido<Resultado>(rota + "/preview", "POST", dados),
    onSuccess: guardarUltimo,
  })
  useEffect(() => {
    if (!toques) return
    const espera = window.setTimeout(() => calcular.mutate(parametros), 500)
    return () => window.clearTimeout(espera)
  }, [toques])
  const salvar = useMutation({
    mutationFn: () => pedido<Documento>(registro ? rotaProjeto + "/" + registro.documento.id : rotaProjeto,
      registro ? "PUT" : "POST", {
        ...parametros, nome, repasse, fontes: fontes.data?.fontes ?? {}, versao: registro?.documento.versao ?? 0,
      }),
    onSuccess: (doc) => {
      selecionar(doc)
      marcarAlterado(false)
      void Promise.all([["steel-docs", rotaProjeto], ["projeto", id], ["painel-projeto", id], ["registros", id]]
        .map((queryKey) => cliente.invalidateQueries({ queryKey })))
    },
  })
  const baixar = useMutation({
    mutationFn: async (formato: "word" | "csv") => {
      const r = await fetch(rota + "/" + formato, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parametros),
      })
      if (!r.ok) throw new Error(t("steel.downloadError"))
      const extensao = formato === "word" ? "docx" : "csv"
      baixarArquivo(await r.blob(), (rota.split("/").at(-1) || "verificacao") + "." + extensao)
    },
  })
  function alterar() {
    marcarAlterado(true)
    tocar(0)
    calcular.reset()
  }
  function mudarNoDesenho(caminho: string, valor: number) {
    editar((anterior) => comValor(anterior, caminho, valor))
    marcarAlterado(true)
    tocar((n) => n + 1)
  }
  function carregar(chave: string) {
    const salvo = documentos.data?.find((d) => d.documento.id === chave)
    selecionar(salvo ?? null)
    nomear(salvo?.documento.nome ?? "")
    trocarModo(salvo?.pedido.modo ?? primeiro.modo)
    editar(salvo?.pedido.entrada ?? primeiro.entrada)
    selecionarRepasse(salvo?.repasse ?? "")
    marcarAlterado(false)
    tocar(0)
    calcular.reset()
  }
  const resultado = calcular.data ?? (toques ? ultimo : undefined)
  const campos = raiz.properties ?? {}
  const grupos = gruposDaEntrada(ferramenta, parametros.entrada, campos)
  const verificacoes = linhasDaVerificacao(resultado)
  const uso = typeof resultado?.aproveitamento === "number" ? resultado.aproveitamento : undefined
  const governa = linhaQueGoverna(verificacoes, uso)
  const tituloDoCampo = (chave: string) => t("steel.field." + chave, { defaultValue: rotulo(chave) })

  const barra = <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {id && <>
      <select aria-label={t("steel.savedCheck")} className={cx(campo, "!w-52")} value={registro?.documento.id ?? ""}
        onChange={(e) => carregar(e.currentTarget.value)}>
        <option value="">{t("steel.newCheck")}</option>
        {(documentos.data ?? []).map((d) => <option key={d.documento.id} value={d.documento.id}>{d.documento.nome}</option>)}
      </select>
      <input aria-label={t("steel.documentName")} placeholder={t("steel.documentName")} className={cx(campo, "!w-44")}
        value={nome} onChange={(e) => { nomear(e.currentTarget.value); marcarAlterado(true) }} />
      <Botao disabled={!calcular.data || !nome.trim() || salvar.isPending} onClick={() => salvar.mutate()}>{t("steel.save")}</Botao>
      {registro && <RegistrarNoProjeto projetoId={id} documentoId={registro.documento.id}
        versao={registro.documento.versao} motivo={alterado || !registro.atual ? t("steel.refresh") : undefined} />}
    </>}
    {resultado && <div className="ml-auto flex flex-wrap gap-2">
      <Botao disabled={baixar.isPending} onClick={() => baixar.mutate("csv")}><Download size={14} />{t("steel.csv")}</Botao>
      <Botao disabled={baixar.isPending} onClick={() => baixar.mutate("word")}><Download size={14} />{t("steel.word")}</Botao>
    </div>}
    {registro && !registro.atual && <p className="w-full text-warn">{t("steel.refresh")}</p>}
  </div>

  const calcularAgora = <Botao variante="primario" type="submit" form={formulario} className="w-full justify-center"
    disabled={calcular.isPending || (!!repasse && !componente)}>
    {t(calcular.isPending ? "steel.calculating" : "steel.calculate")}
  </Botao>
  const resposta = <>
    {resultado && <Resposta rotulo={t("steel.results")} {...veredito(resultado.status)} desatualizada={!calcular.data}
      aproveitamento={uso} percentual={uso == null ? undefined
        : `${(100 * uso).toLocaleString(idiomaAtual(), { maximumFractionDigits: 0 })} %`}
      governa={governa && t("screen.governsText", { nome: governa.nome })}>
      {resultado.resumo && <p role="status">{resultado.resumo}</p>}
    </Resposta>}
    <div className="px-2 py-1.5">{calcularAgora}</div>
  </>

  const dados = <form id={formulario} onSubmit={(e) => { e.preventDefault(); calcular.mutate(parametros) }}>
    {grupos.map(([grupo, chaves], indice) => <Grupo key={grupo} titulo={t(grupo || "steel.inputs")}>
      {indice === 0 && <>
        {modos.length > 1 && <Escolha nome="steel.mode" opcoes={modos.map((m) => [m.modo, t(m.titulo)])}
          valor={modo} mudar={(v) => {
            trocarModo(v)
            editar(modos.find((m) => m.modo === v)?.entrada ?? {})
            selecionarRepasse("")
            alterar()
          }} />}
        {!!repasses.length && <Escolha nome="steel.modelSource" valor={repasse}
          opcoes={[["", t("steel.manual")], ...repasses.map((r): [string, string] => [r.chave, r.titulo])]}
          mudar={(v) => { selecionarRepasse(v); alterar() }} />}
        {fontes.data?.repasses.filter((r) => r.motivo).map((r) => <p key={r.chave} className="text-warn">
          {r.titulo} · {r.motivo}
        </p>)}
        {repasse && !componente && <p className="text-warn">{t("steel.sourceUnavailable")}</p>}
      </>}
      {chaves.map((chave) => {
        const esquema = campos[chave]
        if (!esquema) return null
        const unidade = ferramenta === "incendio" && (chave === "G_k" || chave === "Q_k")
          ? parametros.entrada.elemento === "Viga (flexão)" ? "kN·m" : "kN" : undefined
        return <CampoDaEntrada key={modo + "/" + chave} nome={chave} esquema={esquema} raiz={raiz}
          valor={parametros.entrada[chave]} escolha={config.opcoes} unidade={unidade}
          bloqueado={componente && chave in componente.campos}
          mudar={(v) => {
            const extras = typeof v === "string" ? config.predefinicoes?.[chave]?.[v] : undefined
            editar((anterior) => ({ ...anterior, [chave]: v, ...extras }))
            alterar()
          }} />
      })}
    </Grupo>)}
  </form>

  const tabela = (tb: NonNullable<Resultado["tabelas"]>[number], i: number) => <section key={tb.titulo + i} aria-label={t(tb.titulo)}
    className="space-y-1">
    <h3 className="text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{t(tb.titulo)}</h3>
    <TabelaProjeto colunas={tb.colunas} linhas={tb.linhas.map((linha) => linha.map((v) =>
      typeof v === "string" && v.startsWith("steel.") ? t(v) : celula(v)))} />
  </section>
  const outras = (resultado?.tabelas ?? []).filter((tb) => tb.linhas.length && tb.titulo !== "steel.verificacoes")
  const abas: AbaDaTela[] = !resultado
    ? [{ id: "vazio", titulo: t("steel.results"), conteudo: <p className="text-muted">{t("screen.notCalculated")}</p> }]
    : [
      ...(verificacoes.length ? [{ id: "verificacoes", titulo: t("steel.verificacoes"), contagem: verificacoes.length,
        conteudo: <TabelaDeVerificacoes linhas={verificacoes} maximo={uso} /> }] : []),
      ...(outras.length ? [{ id: "tabelas", titulo: t("screen.tables"), contagem: outras.length,
        conteudo: <div className="space-y-4">{outras.map(tabela)}</div> }] : []),
      { id: "dados", titulo: t("screen.usedData"), conteudo: <ListaDeValores titulo={t("screen.inputs")}
        itens={Object.keys(campos).map((chave): [string, ReactNode] => [tituloDoCampo(chave), celula(parametros.entrada[chave]) || "—"])} /> },
      ...((resultado.avisos?.length ?? 0) > 0 ? [{ id: "avisos", titulo: t("steel.alertas"), contagem: resultado.avisos!.length,
        conteudo: <ul className="max-w-4xl list-disc space-y-1 pl-5 text-muted">
          {resultado.avisos!.map((aviso, i) => <li key={i}>{aviso}</li>)}
        </ul> }] : []),
    ]

  return <TelaDeCalculo titulo={<h1>{t("steel." + ferramenta)}</h1>} barra={barra} resposta={resposta} dados={dados} abas={abas}>
    <div className="flex h-full min-h-72 flex-col gap-3">
      <ErroProjeto erro={calcular.error || salvar.error || baixar.error || documentos.error || fontes.error} />
      {!resultado && <p className="m-auto max-w-md text-center text-muted">{t("screen.notCalculated")}</p>}
      {!!resultado?.desenhos?.length && <div
        className="grid shrink-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(28rem,100%),1fr))]">
        {resultado.desenhos.map(({ titulo, desenho }, i) => <figure key={titulo + i}
          className={cx("flex min-w-0 flex-col rounded-lg border border-line bg-panel p-2", resultado.desenhos!.length > 1
            ? "h-[max(26rem,calc(66vh-230px))]" : "h-[max(28rem,calc(66vh-140px))]")}>
          <figcaption className="mb-1 font-medium">{t(titulo)}</figcaption>
          <div className="min-h-0 flex-1">
            <DesenhoEditavel caber dica={i === 0} dados={{ ...desenho, nome: t(titulo) }}
              edicoes={edicoesDoDesenho({ chave: ferramenta + "/" + modo, rotulos: rotulosDoDesenho(desenho),
                entrada: parametros.entrada, bloqueados: Object.keys(componente?.campos ?? {}), mudar: mudarNoDesenho,
                nomeDoCampo: tituloDoCampo, t })} />
          </div>
        </figure>)}
      </div>}
      {resultado?.cena && <div className="min-h-72 flex-1">
        <Suspense fallback={<p role="status">{t("scene.widgetLoading")}</p>}>
          <Cena3D dados={resultado.cena} />
        </Suspense>
      </div>}
      {!!resultado?.imagens?.length && <DadosNoDesenho dados={medidasDaImagem(ferramenta, parametros.entrada)
        .filter((k) => !(k in (componente?.campos ?? {})))
        .map((k) => dadoDoCampo(k, tituloDoCampo(k), parametros.entrada[k] as number,
          (v) => mudarNoDesenho(k, v), i18n.language))} />}
      {!!resultado?.imagens?.length && <div
        className="grid min-h-80 flex-1 auto-rows-fr gap-3 [grid-template-columns:repeat(auto-fit,minmax(28rem,1fr))]">
        {resultado.imagens.map(([nome, url], i) => <figure key={nome + i}
          className="flex min-h-0 flex-col rounded-lg border border-line bg-panel p-2">
          <figcaption className="mb-1 font-medium">{t(nome)}</figcaption>
          <img className="min-h-0 w-full flex-1 object-contain" src={url} alt={t(nome)} />
        </figure>)}
      </div>}
    </div>
  </TelaDeCalculo>
}

/** A tabela de verificações do resultado, nas mesmas linhas que as outras telas mostram. */
function linhasDaVerificacao(resultado: Resultado | undefined): LinhaDeVerificacao[] {
  const tabela = resultado?.tabelas?.find((tb) => tb.titulo === "steel.verificacoes")
  if (!tabela) return []
  return tabela.linhas.map((linha) => {
    const v = Object.fromEntries(tabela.colunas.map((coluna, i) => [coluna, linha[i]])) as Record<string, unknown>
    const texto = (chave: string) => typeof v[chave] === "string" ? v[chave] : ""
    const valor = (chave: string) => typeof v[chave] === "number" || typeof v[chave] === "string" ? v[chave] : null
    const pct = valor("aproveitamento_pct")
    return {
      nome: texto("verificação"), solicitante: valor("solicitante"), resistente: valor("resistente"), unidade: texto("unidade"),
      aproveitamento: typeof pct === "number" ? pct / 100 : pct, status: texto("status"), formula: texto("fórmula"),
      referencia: texto("referência"), tipo: "", obrigatoria: true,
    }
  })
}

function gruposDaEntrada(ferramenta: FerramentaAco, entrada: Record<string, unknown>, campos: Record<string, Esquema>):
  [string, string[]][] {
  if (ferramenta === "fadiga_estrutural") return [
    ["steel.ciclos", Object.keys(campos).filter((chave) => chave !== "detalhes")], ["", ["detalhes"]],
  ]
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
