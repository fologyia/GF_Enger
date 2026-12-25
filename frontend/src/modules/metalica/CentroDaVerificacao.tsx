import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Desenho2D, rotulosDoDesenho } from "@/components/Desenho2D"
import { dadoDoCampo, DadosNoDesenho } from "@/components/DadosNoDesenho"
import { DesenhoEditavel } from "@/components/DesenhoEditavel"
import { Botao, cx, NomeComAjuda } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { Caixa, campo, ErroProjeto, Escolha, objeto, PaginaProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { Grupo, ListaDeValores, Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { pedido, useDocumentoPedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { useEstacao } from "@/stores/workspace"

import { linhaQueGoverna, TabelaDeVerificacoes, useVeredito, type LinhaDeVerificacao } from "./comum"
import { comValor, edicoesDoDesenho, medidasDaImagem } from "./cotasDaVerificacao"
import { edicoesDaFigura } from "./cotasEditaveis"
import { GRUPOS_DAS_LIGACOES } from "./gruposDasLigacoes"
import { usePreenchimento } from "./preenchimento"
import { abasDoResultadoPadrao } from "./ResultadoPadrao"
import { TalasSugeridas, tituloDoRepasse } from "./EmendaPadronizada"
import { JuntaMecanica } from "./JuntaMecanica"
import { BuscaDaBaseMaisLeve, DispensasDaBase, lerDispensas, OrigemDaBase, padronizadaInicial, QuadroDosPes } from "./PlacaDeBase"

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

/**
 * O nome do campo: o geral do Studio (escrito por extenso, "Altura da alma b_w (mm)"), senão o da
 * ferramenta (tirado da página original, que às vezes é curto por estar ao lado de outro), senão o
 * próprio nome. Só o `nome` de um perfil ou caso fica com o da ferramenta: o geral é só "Nome".
 */
function useNomeDoCampo(ferramenta: string) {
  const { t } = useTranslation()
  return (caminho: string) => {
    const nome = caminho.split(".").at(-1) ?? caminho
    const proprio = "steel.f." + ferramenta + "." + caminho
    const geral = "steel.field." + nome
    return t(nome === "nome" ? [proprio, geral] : [geral, proprio], { defaultValue: rotulo(nome) })
  }
}

/** A lista de um campo que depende de outro (o perfil pela forma, o nome pela família). */
function listaDoCampo(escolha: Record<string, string[]>, nome: string, irmaos: Record<string, unknown>) {
  for (const outro of ["familia", "forma"]) {
    const lista = irmaos[outro] == null ? undefined : escolha[nome + ":" + String(irmaos[outro])]
    if (lista) return lista
  }
  return escolha[nome] ?? []
}

/** O texto de ajuda da página original: **negrito** e itens " - " viram linhas. */

function CampoDaEntrada({ ferramenta, caminho, titulo: tituloFixo, nome, esquema, raiz, valor, irmaos = {}, escolha, mudar, bloqueado,
  unidade, listasFechadas = false }: {
  ferramenta: string; caminho: string; titulo?: string; nome: string; esquema: Esquema; raiz: Esquema; valor: unknown
  irmaos?: Record<string, unknown>
  escolha: Record<string, string[]>; mudar: (v: unknown) => void; bloqueado?: boolean; unidade?: string; listasFechadas?: boolean
}) {
  const { t, i18n } = useTranslation()
  const nomeDoCampo = useNomeDoCampo(ferramenta)
  const listId = useId()
  const e = objetoEsquema(esquema, raiz)
  const titulo = (tituloFixo ?? nomeDoCampo(caminho)) + (unidade ? " (" + unidade + ")" : "")
  const chaveDaAjuda = "steel.h." + ferramenta + "." + caminho
  const ajuda = !tituloFixo && i18n.exists(chaveDaAjuda) ? t(chaveDaAjuda) : undefined
  // Para o leitor de tela, a ajuda é a descrição do campo (o ícone fica fora do nome).
  const descricao = ajuda?.replaceAll("**", "")
  const nomeDaOpcao = (v: string) => v === "true" ? t("steel.yes") : v === "false" ? t("steel.no")
    : t(["steel.o." + nome + "." + v, "steel.o.*." + v], { defaultValue: v })
  if (e.type === "object") {
    const atual = objeto(valor)
    return <details className="rounded border border-line p-2" open>
      <summary className="cursor-pointer font-medium">{titulo}</summary>
      <div className="mt-2 grid gap-2">
        {Object.entries(e.properties ?? {}).map(([chave, filho]) => (
          <CampoDaEntrada key={chave} ferramenta={ferramenta} caminho={caminho + "." + chave} nome={chave} esquema={filho} raiz={raiz}
            valor={atual[chave]} irmaos={atual} escolha={escolha} listasFechadas={listasFechadas} bloqueado={bloqueado}
            mudar={(v) => {
              // Trocar a família troca a lista dos nomes: o nome que não existe na nova lista vira o primeiro dela.
              const lista = chave === "familia" ? escolha["nome:" + String(v)] : undefined
              mudar({ ...atual, [chave]: v, ...(lista?.length && !lista.includes(String(atual.nome)) ? { nome: lista[0] } : {}) })
            }} />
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
              <CampoDaEntrada ferramenta={ferramenta} caminho={caminho} titulo={String(i + 1)} nome={nome} esquema={e.prefixItems?.[i] ?? filho}
                raiz={raiz} valor={item} escolha={escolha} listasFechadas={listasFechadas}
                mudar={(v) => mudar(itens.map((a, j) => i === j ? v : a))} bloqueado={bloqueado} />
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
      <input type="checkbox" checked={Boolean(valor)} disabled={bloqueado} aria-description={descricao} onChange={(a) => mudar(a.currentTarget.checked)} />
      <NomeComAjuda titulo={titulo} ajuda={ajuda} />
    </label>
  }
  const opcoes = listaDoCampo(escolha, nome, irmaos)
  const fechado = listasFechadas && e.type === "string" && opcoes.length > 0
  if (e.enum || fechado || (e.type === "boolean" && esquema.anyOf)) {
    const valores = e.enum ?? (fechado ? opcoes : ["true", "false"])
    const atual = String(valor ?? "")
    return <label data-campo className="grid gap-1">
      <span className="text-muted"><NomeComAjuda titulo={titulo} ajuda={ajuda} /></span>
      <select className={campo} value={String(valor ?? "")} disabled={bloqueado} aria-description={descricao}
        onChange={(a) => mudar(e.type === "boolean" ? a.currentTarget.value === "" ? null
          : a.currentTarget.value === "true" : a.currentTarget.value)}>
        {esquema.anyOf && <option value="">—</option>}
        {fechado && !valores.includes(atual) && <option value={atual}>{atual ? nomeDaOpcao(atual) : "—"}</option>}
        {valores.map((v) => <option value={v} key={v}>{nomeDaOpcao(v)}</option>)}
      </select>
    </label>
  }
  const numerico = e.type === "number" || e.type === "integer"
  return <label data-campo className="grid gap-1">
    <span className="text-muted"><NomeComAjuda titulo={titulo} ajuda={ajuda} /></span>
    <input className={campo} type={numerico ? "number" : "text"} step={e.type === "integer" ? 1 : "any"} aria-description={descricao}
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
  const irPara = useEstacao((s) => s.irPara)
  const documentoPedido = useDocumentoPedido((s) => s.id)
  const pedirDocumento = useDocumentoPedido((s) => s.pedir)
  const preenchimento = usePreenchimento()
  const [modo, trocarModo] = useState(primeiro.modo)
  const config = modos.find((m) => m.modo === modo) ?? primeiro
  const [entrada, editar] = useState(config.entrada)
  const [registro, selecionar] = useState<Documento | null>(null)
  const [repasse, selecionarRepasse] = useState("")
  const [nome, nomear] = useState("")
  const [alterado, marcarAlterado] = useState(false)
  const formulario = useId()
  const veredito = useVeredito()
  const [candidatas, guardarCandidatas] = useState<string[]>([])
  const [revisao, revisar] = useState(0)
  const origemEscolhida = useRef(false)
  const base = ferramenta === "placa_de_base"
  const raiz = config.esquema as Esquema
  // Todas as ferramentas usam listas fechadas onde o núcleo tem a lista (o valor fora dela continua aparecendo).
  const listasFechadas = true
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
  const [ultimo, guardarUltimo] = useState<Resultado>()
  const calcular = useMutation({
    mutationFn: (dados: Pedido) => pedido<Resultado>(
      dados.repasse ? rotaProjeto + "/source-preview" : rota + "/preview", "POST", dados,
    ),
  })
  useEffect(() => {
    if (calcular.data) guardarUltimo(calcular.data)
  }, [calcular.data])
  // A tela abre calculada e refaz a conta a cada mudança, com o resultado anterior à vista até chegar o novo.
  // Espera o que ainda vai mudar os dados: o modelo do projeto e os valores que outra tela mandou.
  const chave = JSON.stringify(parametros)
  const calculada = calcular.isIdle ? "" : JSON.stringify(calcular.variables)
  const emDia = calcular.data !== undefined && calculada === chave
  const faltaConfirmar = (!!repasse && !componente) || (usaRobot && entrada.confirmar_viga_robot !== true)
  const chegando = preenchimento.ferramenta === ferramenta || (!!id && fontes.isPending)
  const calculavel = !faltaConfirmar && !chegando
  useEffect(() => {
    if (!calculavel || calculada === chave) return
    const espera = window.setTimeout(() => calcular.mutate(parametros), calculada ? 500 : 80)
    return () => window.clearTimeout(espera)
  }, [chave, calculada, calculavel])
  const salvar = useMutation({
    mutationFn: () => pedido<Documento>(registro ? rotaProjeto + "/" + registro.documento.id : rotaProjeto,
      registro ? "PUT" : "POST", {
        ...(calcular.variables ?? parametros), nome, versao: registro?.documento.versao ?? 0,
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
      const dados = calcular.variables ?? parametros
      const extra = formato !== "word" && formato !== "csv"
      const arquivo = encodeURIComponent(formato)
      const url = dados.repasse ? rotaProjeto + "/source-files/" + arquivo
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
    marcarAlterado(true)
    revisar((r) => r + 1)
  }
  /** Outro cálculo na tela: o resultado do anterior não serve nem de lembrança. */
  function limparResultado() {
    calcular.reset()
    guardarUltimo(undefined)
  }
  function adotar(campos: Record<string, unknown>) {
    const nova = { ...entrada, ...campos }
    editar(nova)
    alterar()
    calcular.mutate({ ...parametros, entrada: { ...nova, ...componente?.campos } })
  }
  function mudarNoDesenho(caminho: string, valor: number) {
    editar((anterior) => comValor(anterior, caminho, valor))
    alterar()
  }
  function mudarEntrada(chave: string, valor: unknown) {
    editar((anterior) => ({ ...anterior, [chave]: valor }))
    alterar()
  }
  function carregar(salvo: Documento | undefined) {
    selecionar(salvo ?? null)
    nomear(salvo?.documento.nome ?? "")
    trocarModo(salvo?.pedido.modo ?? primeiro.modo)
    editar(salvo?.pedido.entrada ?? primeiro.entrada)
    selecionarRepasse(salvo?.repasse ?? "")
    guardarCandidatas([])
    marcarAlterado(false)
    limparResultado()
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
  const resultado = calcular.data ?? ultimo
  const deExemplo = !registro && !repasse && JSON.stringify(entrada) === JSON.stringify(config.entrada)
  const campos = raiz.properties ?? {}
  const grupos = gruposDaEntrada(ferramenta, modo, parametros.entrada, campos)
  const escolhas = config.opcoes
  const verificacoes = linhasDaVerificacao(resultado)
  const uso = typeof resultado?.aproveitamento === "number" ? resultado.aproveitamento : undefined
  const governa = linhaQueGoverna(verificacoes, uso)
  const tituloDoCampo = useNomeDoCampo(ferramenta)

  const barra = <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {ferramenta === "estruturas_aco" && <>
      <Botao onClick={() => irPara("ferramenta:plataforma/catalogo_perfis")}>{t("steel.sectionCatalog")}</Botao>
      <Botao onClick={() => irPara("ferramenta:cargas/casos_carga")}>{t("steel.loadCombinations")}</Botao>
      <Botao onClick={() => irPara("ferramenta:metalica/ligacoes_estruturais")}>{t("steel.ligacoes_estruturais")}</Botao>
      <Botao onClick={() => irPara("ferramenta:metalica/placa_de_base")}>{t("steel.placa_de_base")}</Botao>
    </>}
    {id && <>
      <select aria-label={t("steel.savedCheck")} className={cx(campo, "!w-52")} value={registro?.documento.id ?? ""}
        onChange={(e) => { const chave = e.currentTarget.value; carregar(documentos.data?.find((d) => d.documento.id === chave)) }}>
        <option value="">{t("steel.newCheck")}</option>
        {(documentos.data ?? []).map((d) => <option key={d.documento.id} value={d.documento.id}>{d.documento.nome}</option>)}
      </select>
      <input aria-label={t("steel.documentName")} placeholder={t("steel.documentName")} className={cx(campo, "!w-44")}
        value={nome} onChange={(e) => { nomear(e.currentTarget.value); marcarAlterado(true) }} />
      <Botao disabled={!emDia || !nome.trim() || salvar.isPending} onClick={() => salvar.mutate()}>{t("steel.save")}</Botao>
      {registro && <RegistrarNoProjeto projetoId={id} documentoId={registro.documento.id}
        versao={registro.documento.versao} motivo={alterado || !registro.atual ? t("steel.refresh") : undefined} />}
    </>}
    {resultado && <div className="ml-auto flex flex-wrap gap-2">
      {!resultado.arquivos?.includes("escada_marinheiro_verificacoes.csv") &&
        <Botao disabled={!emDia || baixar.isPending} onClick={() => baixar.mutate("csv")}><Download size={14} />{t("steel.csv")}</Botao>}
      <Botao disabled={!emDia || baixar.isPending} onClick={() => baixar.mutate("word")}><Download size={14} />{t("steel.word")}</Botao>
      {resultado.arquivos?.map((arquivo) => <Botao key={arquivo} disabled={!emDia || baixar.isPending} onClick={() => baixar.mutate(arquivo)}>
        <Download size={14} />{arquivo.startsWith("memorial_") && arquivo.endsWith(".pdf")
          ? t("steel.reportPdf") : t("steel.file." + arquivo.replace(".", "_"), { defaultValue: arquivo })}
      </Botao>)}
    </div>}
    {registro && !registro.atual && <p className="w-full text-warn">{t("steel.refresh")}</p>}
  </div>

  const calcularAgora = <Botao variante="primario" type="submit" form={formulario} className="w-full justify-center"
    disabled={calcular.isPending || faltaConfirmar}>
    {t(calcular.isPending ? "steel.calculating" : "steel.calculate")}
  </Botao>
  const resposta = <>
    {resultado && <Resposta rotulo={t("steel.results")} {...(uso === 0 ? { tom: "neutro" as const, veredito: t("screen.noLoad") } : veredito(resultado.status))} desatualizada={!emDia}
      aproveitamento={uso} percentual={uso == null ? undefined
        : `${(100 * uso).toLocaleString(idiomaAtual(), { maximumFractionDigits: 0 })} %`}
      governa={governa && uso !== 0 && t("screen.governsText", { nome: governa.nome })}>
      {uso === 0 ? <p role="status">{t("screen.noLoadHelp")}</p> : resultado.resumo && <p role="status">{resultado.resumo}</p>}
      {deExemplo && <p className="text-muted">{t("screen.exampleValues")}</p>}
    </Resposta>}
    {!!resultado?.indicadores?.length && <div className="grid gap-1.5 px-2 py-1.5">
      {resultado.indicadores.map(([chave, valor]) => <div key={chave} className="flex justify-between gap-2">
        <span className="text-muted">{t(chave)}</span>
        <strong className="tabular-nums">{valor}</strong>
      </div>)}
    </div>}
    <div className="px-2 py-1.5">{calcularAgora}</div>
  </>

  const dados = <form id={formulario} onSubmit={(e) => { e.preventDefault(); calcular.mutate(parametros) }}>
    {grupos.map(([grupo, chaves], indice) => <Grupo key={grupo || indice} titulo={t(grupo || "steel.inputs")}>
      {indice === 0 && <>
        {modos.length > 1 && <Escolha nome="steel.mode" opcoes={modos.map((m) => [m.modo, t(m.titulo)])}
          valor={modo} mudar={(v) => {
            trocarModo(v)
            editar(modos.find((m) => m.modo === v)?.entrada ?? {})
            selecionarRepasse("")
            alterar()
            limparResultado()
          }} />}
        {base && <OrigemDaBase repasses={fontes.data?.repasses ?? []} repasse={repasse}
          selecionar={(v) => { origemEscolhida.current = true; selecionarRepasse(v); alterar() }} />}
        {!base && !!repasses.length && <Escolha nome="steel.modelSource" valor={repasse}
          opcoes={[["", t("steel.manual")], ...repasses.map((r): [string, string] => [r.chave, tituloDoRepasse(r, t)])]}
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
      </>}
      {chaves.map((chave) => {
        const esquema = campos[chave]
        if (!esquema || (usaBase && ["vento", "criterio_anglo", "tipo_de_estrutura"].includes(chave))
          || (base && ["pes", "dispensas"].includes(chave)) || OCULTOS_DA_ENTRADA.has(chave)) return null
        const esquemaVisivel = usaBase && chave === "cargas" ? objetoEsquema(esquema, raiz) : null
        const subcampos = Object.entries(esquemaVisivel?.properties ?? {}).filter(([k]) => k !== "sobrecarga_kN_m2")
        const visivel = esquemaVisivel ? { ...esquemaVisivel, properties: Object.fromEntries(subcampos) } : esquema
        const unidade = ferramenta === "incendio" && (chave === "G_k" || chave === "Q_k")
          ? parametros.entrada.elemento === "Viga (flexão)" ? "kN·m" : "kN" : undefined
        return <CampoDaEntrada key={modo + "/" + chave} ferramenta={ferramenta} caminho={chave} nome={chave} esquema={visivel} raiz={raiz}
          valor={parametros.entrada[chave]} irmaos={parametros.entrada} escolha={escolhas} listasFechadas={listasFechadas} unidade={unidade}
          bloqueado={componente && chave in componente.campos}
          mudar={(v) => {
            const extras = typeof v === "string" ? config.predefinicoes?.[chave]?.[v] : undefined
            const lista = chave === "familia" || chave === "forma" ? config.opcoes["perfil:" + String(v)] : undefined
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
    </Grupo>)}
    {base && <DispensasDaBase candidatas={candidatas} dispensas={lerDispensas(entrada.dispensas)}
      mudar={(dispensas) => mudarEntrada("dispensas", dispensas)} />}
  </form>

  const juntaMecanica = ferramenta === "projeto_parafusos" && modo === "mecanico"
  const semResultado = t(faltaConfirmar || calcular.isError ? "screen.notCalculated" : "steel.calculating")
  const tituloDaTabela = (titulo: string) => t(titulo.startsWith("steel.") ? titulo : "steel.tab." + titulo, { defaultValue: titulo })
  const tabela = (tb: NonNullable<Resultado["tabelas"]>[number], i: number) => {
    const resumo = tb.titulo === "steel.resumo"
    const linhas = resumo ? tb.linhas.filter(([chave]) => !OCULTOS_DO_RESUMO.has(String(chave))) : tb.linhas
    return <section key={tb.titulo + i} aria-label={tituloDaTabela(tb.titulo)} className="space-y-1">
      <h3 className="text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{tituloDaTabela(tb.titulo)}</h3>
      <TabelaProjeto colunas={tb.colunas.map((c) => t(c.startsWith("steel.") ? c : "steel.col." + c, { defaultValue: c }))}
        linhas={linhas.map((linha) => linha.map((v, j) =>
          resumo && j === 0 ? t("steel.r." + String(v), { defaultValue: rotulo(String(v)) })
            : typeof v === "string" && v.startsWith("steel.") ? t(v) : celula(v)))} />
    </section>
  }
  const outras = (resultado?.tabelas ?? []).filter((tb) => tb.linhas.length && tb.titulo !== "steel.verificacoes")
  const abas: AbaDaTela[] = !resultado
    ? [{ id: "vazio", titulo: t("steel.results"), conteudo: <p className="text-muted">{semResultado}</p> }]
    : [
      ...(resultado.resultado_padrao ? abasDoResultadoPadrao(resultado.resultado_padrao, t) : []),
      ...(verificacoes.length && !resultado.resultado_padrao ? [{ id: "verificacoes", titulo: t("steel.verificacoes"), contagem: verificacoes.length,
        conteudo: <TabelaDeVerificacoes linhas={verificacoes} maximo={uso} /> }] : []),
      ...(outras.length ? [{ id: "tabelas", titulo: t("screen.tables"), contagem: outras.length,
        conteudo: <div className="space-y-4">{outras.map(tabela)}</div> }] : []),
      { id: "dados", titulo: t("screen.usedData"), conteudo: <ListaDeValores titulo={t("screen.inputs")}
        itens={Object.keys(campos).filter((chave) => !OCULTOS_DA_ENTRADA.has(chave)).map((chave): [string, ReactNode] => [tituloDoCampo(chave), celula(parametros.entrada[chave]) || "—"])} /> },
      ...(!resultado.resultado_padrao && (resultado.avisos?.length ?? 0) > 0 ? [{ id: "avisos", titulo: t("steel.alertas"), contagem: resultado.avisos!.length,
        conteudo: <ul className="max-w-4xl list-disc space-y-1 pl-5 text-muted">
          {resultado.avisos!.map((aviso, i) => <li key={i}>{aviso}</li>)}
        </ul> }] : []),
    ]

  return <TelaDeCalculo titulo={<h1>{t("steel." + ferramenta)}</h1>} barra={barra} resposta={resposta} dados={dados} abas={abas}>
    <div className="flex h-full min-h-72 flex-col gap-3">
      <ErroProjeto erro={calcular.error || salvar.error || baixar.error || documentos.error || fontes.error} />
      {base && <QuadroDosPes repasses={fontes.data?.repasses ?? []} repasse={repasse} />}
      {componente && <TalasSugeridas repasse={componente} entrada={entrada} adotar={adotar} />}
      {!resultado && !calcular.error && <p role="status" className="m-auto max-w-md text-center text-muted">{semResultado}</p>}
      {resultado && !emDia && (calcular.isError || faltaConfirmar) && <p role="status" className="text-warn">{t("steel.drawingStale")}</p>}
      {!!resultado?.vistas?.length && <div
        className="grid shrink-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(28rem,100%),1fr))]">
        {resultado.vistas.map(({ titulo, desenho }, i) => <figure key={titulo + i}
          className={cx("flex min-w-0 flex-col rounded-lg border border-line bg-panel p-2", resultado.vistas!.length > 1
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
      {(!!resultado?.imagens?.length || (resultado && juntaMecanica)) && <DadosNoDesenho dados={medidasDaImagem(ferramenta, parametros.entrada)
        .filter((k) => !(k in (componente?.campos ?? {})))
        .map((k) => dadoDoCampo(k, tituloDoCampo(k), parametros.entrada[k] as number,
          (v) => mudarNoDesenho(k, v), i18n.language))} />}
      {/* Um desenho cabe na altura da tela; vários dividem linhas que não ficam baixas demais. */}
      {!!resultado?.imagens?.length && <div style={{ minHeight: `${20 * Math.ceil(resultado.imagens.length / 2)}rem` }}
        className="grid flex-1 auto-rows-fr gap-3 [grid-template-columns:repeat(auto-fit,minmax(28rem,1fr))]">
        {resultado.imagens.map(([nome, url], i) => {
          const figura = resultado.desenhos?.[i]
          const edicoes = figura ? edicoesDaFigura({ ferramenta, indice: i, entrada: parametros.entrada, rotular: tituloDoCampo,
            mudar: mudarEntrada }) : []
          return <figure key={nome + i} className="flex min-h-0 flex-col rounded-lg border border-line bg-panel p-2">
            <figcaption className="mb-1 font-medium">{t(nome)}</figcaption>
            {figura && edicoes.length ? <div className="min-h-0 flex-1"><DesenhoEditavel caber dados={figura} edicoes={edicoes} /></div>
              : figura ? <Desenho2D dados={{ ...figura, nome: t(nome) }} caber className="min-h-0 w-full flex-1" />
              : <img className="desenho-no-tema min-h-0 w-full flex-1 object-contain" src={url} alt={t(nome)} />}
          </figure>
        })}
      </div>}
      {resultado && juntaMecanica && <JuntaMecanica entrada={parametros.entrada} />}
      {resultado?.forcas_para_chapa && <ForcasParaLigacao forcas={resultado.forcas_para_chapa} />}
      {base && emDia && <BuscaDaBaseMaisLeve key={revisao} adotar={adotar}
        buscar={() => pedido(repasse ? rotaProjeto + "/source-lightest" : rota + "/lightest", "POST", parametros)} />}
      {resultado && usaVento && !!resultado.cotas_do_esqueleto?.length &&
        JSON.stringify(resultado.cotas_do_esqueleto) !== JSON.stringify(entrada.cotas_m) &&
        <Caixa nome="steel.modelFloorLevels">
          <p>{resultado.cotas_do_esqueleto.map((z) => z.toLocaleString(idiomaAtual())).join(" · ")} m</p>
          <Botao onClick={() => mudarEntrada("cotas_m", resultado.cotas_do_esqueleto)}>{t("steel.useModelFloorLevels")}</Botao>
        </Caixa>}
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

/** Chaves do resumo que são do memorial (formatação), não resultado. */
/** Campos que vêm do modelo para a conta e não são digitados (as emendas da emenda padronizada). */
const OCULTOS_DA_ENTRADA = new Set(["emendas_do_grupo"])
const OCULTOS_DO_RESUMO = new Set(["casas_decimais_da_tabela", "destaque_memorial"])

/** Campos que só valem quando outro está ligado, ou tem o valor depois do "=" (como na página original, que os esconde). */
const SO_COM: Record<string, Record<string, string>> = {
  ligacoes_estruturais: { recorte_altura_mm: "recorte", recorte_comprimento_mm: "recorte", n_rd_barra_kN: "barra_axial",
    segmento_mm: "intermitente", n_segmentos: "intermitente", l_apoio_mm: "com_apoio", perna_apoio_mm: "com_apoio",
    perfil_apoio: "apoio=perfil", orientacao: "apoio=perfil", perto_da_extremidade: "apoio=perfil" },
  projeto_parafusos: { carga_axial_min_kN: "fadiga_axial", carga_axial_max_kN: "fadiga_axial", momento_min_Nm: "fadiga_axial",
    momento_max_Nm: "fadiga_axial", fator_concentracao_fadiga_Kf: "fadiga_axial", limite_fadiga_parafuso_MPa: "fadiga_axial",
    alav_a: "alavanca", alav_b: "alavanca", alav_p: "alavanca", alav_d_f: "alavanca", alav_t: "alavanca", alav_plastico: "alavanca",
    F_t_com_alavanca: "alavanca" },
  emenda_pilar: { superficie: "verificar_deslizamento", fator_servico: "verificar_deslizamento", bi: "talas_internas", ti: "talas_internas" },
  ligacao_rigida: { M2: "outro_lado", ts: "enrijecedores", bs: "enrijecedores", corte: "enrijecedores" },
  ligacao_contraventamento: { delta_Vb_kN: "anular_Vb", area_do_contraventamento_mm2: "considerar_distorcao",
    b_viga_mm: "considerar_distorcao", c_coluna_mm: "considerar_distorcao" },
  placa_de_base: { h_ef_mm: "verificar_concreto", armadura_de_ancoragem: "verificar_concreto", aco_ductil: "verificar_concreto",
    armadura_suplementar: "verificar_concreto", concreto_nao_fissurado: "verificar_concreto", armadura_de_borda: "verificar_concreto",
    dispensas: "verificar_concreto" },
  estruturas_aco: { carga_nocional_pct: "segunda_ordem", sentido_nocional: "segunda_ordem", reducao_rigidez: "segunda_ordem" },
}

function gruposDaEntrada(ferramenta: FerramentaAco, modo: string, entrada: Record<string, unknown>,
  campos: Record<string, Esquema>): Grupos {
  const doOriginal = GRUPOS_DAS_LIGACOES[ferramenta]?.[modo]
  if (doOriginal) {
    const depende = SO_COM[ferramenta] ?? {}
    const visivel = (chave: string) => {
      const liga = depende[chave]
      if (!(chave in campos)) return false
      if (liga === undefined) return true
      const [outro = "", valor] = liga.split("=")
      return valor === undefined ? entrada[outro] === true : String(entrada[outro]) === valor
    }
    const incluidos = new Set(doOriginal.flatMap(([, chaves]) => chaves))
    const extras = Object.keys(campos).filter((chave) => !incluidos.has(chave))
    return [...doOriginal, ["steel.sec.others", extras] as Grupos[number]]
      .map(([titulo, chaves]): Grupos[number] => [titulo, chaves.filter(visivel)])
      .filter(([, chaves]) => chaves.length > 0)
  }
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
