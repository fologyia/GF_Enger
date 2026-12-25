/**
 * Cliente da API do Studio. Os caminhos e os corpos são tipados pelo contrato OpenAPI do backend
 * (`src/types/api.d.ts`, gerado por `pnpm api:tipos`).
 */
import createClient from "openapi-fetch"

import { idiomaAtual, traduzir } from "@/idioma"
import type { components, paths } from "@/types/api"
import type { Acao, Avaliacao, Catalogo, EstadoDaMontagem, Grafo, ExtrasDaFolha, Motor } from "@/types/montador"

export const api = createClient<paths>({ baseUrl: "" })

export type Projeto = components["schemas"]["Projeto"]
export type Documento = components["schemas"]["Documento"]
export type ResumoDeDocumento = components["schemas"]["ResumoDeDocumento"]
export type ResumoDeRegistro = components["schemas"]["ResumoDeRegistro"]
export type ModuloDoCatalogo = components["schemas"]["ModuloDoCatalogo"]
export type FerramentaDoModulo = components["schemas"]["FerramentaDoModulo"]

export class ErroDaApi extends Error {
  readonly codigo?: string

  constructor(
    private readonly corpo: unknown,
    readonly status: number,
    private readonly padrao: string,
  ) {
    super(detalhe(corpo, padrao))
    if (corpo && typeof corpo === "object" && "codigo" in corpo && typeof corpo.codigo === "string") {
      this.codigo = corpo.codigo
    }
  }

  noIdioma(): string {
    return detalhe(this.corpo, this.padrao)
  }
}

/** O pedido não teve resposta: a rede caiu ou o servidor está reiniciando. Cada navegador diz de um jeito. */
const semResposta = (erro: unknown) =>
  erro instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(erro.message)

/** Consultas e contas não gravam nada: sem resposta, vale pedir de novo. O que o servidor recusou não muda na segunda vez. */
export const tentarDeNovo = (vezes: number, erro: unknown) =>
  semResposta(erro) ? vezes < 2 : erro instanceof ErroDaApi && erro.status >= 500 && vezes < 1

export function mensagemDoErro(erro: unknown): string {
  if (erro instanceof ErroDaApi) return erro.noIdioma()
  if (semResposta(erro)) return traduzir("api.noAnswer")
  return erro instanceof Error ? erro.message : String(erro)
}

function detalhe(erro: unknown, padrao: string): string {
  if (erro && typeof erro === "object") {
    if ("codigo" in erro && typeof erro.codigo === "string" && "mensagem" in erro && typeof erro.mensagem === "string") {
      if (idiomaAtual() === "pt-BR") return erro.mensagem
      const parametros = "parametros" in erro && erro.parametros && typeof erro.parametros === "object"
        ? erro.parametros as Record<string, string | number> : {}
      return traduzir(`api.${erro.codigo}`, {
        ...parametros,
        modulo: parametros.titulo_en ?? parametros.modulo,
        defaultValue: erro.mensagem,
      })
    }
    if ("detail" in erro) {
      const d = erro.detail
      if (typeof d === "string") return d
      if (Array.isArray(d)) return d.map((x) => (x as { msg?: string }).msg ?? String(x)).join("; ")
    }
  }
  return traduzir(`api.fallback.${padrao}`, { defaultValue: padrao })
}

export async function dados<T>(
  pedido: Promise<{ data?: T; error?: unknown; response: Response }>,
  padrao: string,
): Promise<T> {
  const { data, error, response } = await pedido
  if (error !== undefined || data === undefined) {
    throw new ErroDaApi(error, response.status, padrao)
  }
  return data
}

// ---------------------------------------------------------------- sistema

export const obterMotor = () =>
  dados(api.GET("/api/v1/system/engine"), "Não foi possível ler o motor.") as unknown as Promise<Motor>

export type DocumentoRecente = components["schemas"]["DocumentoRecente"]
export type AreaDeTrabalho = components["schemas"]["AreaDeTrabalho"]

/** Os últimos documentos em que a conta mexeu, de tudo ou de uma área. */
export const listarRecentes = (filtro: { area?: AreaDeTrabalho; project?: string; limit?: number } = {}) =>
  dados(api.GET("/api/v1/platform/recent", { params: { query: filtro } }), "project.readError")

export const listarModulos = () =>
  dados(api.GET("/api/v1/platform/modules"), "Não foi possível listar os módulos.")

// ---------------------------------------------------------------- cena 3D

export type CenaEmJson = components["schemas"]["CenaEmJson-Input"]
type PedidoDeFigura3D = components["schemas"]["PedidoDeFigura3D"]

// openapi-fetch alarga as tuplas aninhadas na resposta. O servidor devolve as tuplas do contrato.
export const exemploDeCena = () =>
  dados(api.GET("/api/v1/modelo/scenes/example"), "Não foi possível obter o exemplo 3D.") as
    Promise<components["schemas"]["CenaParaVisualizar"]>

export const prepararCena = (cena: CenaEmJson) =>
  dados(api.POST("/api/v1/modelo/scenes", { body: cena }), "Não foi possível preparar a cena 3D.") as
    Promise<components["schemas"]["CenaParaVisualizar"]>

export const baixarWordDaCena = (pedido: PedidoDeFigura3D) =>
  baixarEmissao("/api/v1/modelo/scenes/report/docx", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido),
  })

// ---------------------------------------------------------------- contas

export type SessaoPublica = components["schemas"]["SessaoPublica"]
export type ContaNova = components["schemas"]["ContaNova"]
export type ContaAdministrada = components["schemas"]["ContaAdministrada"]
export type QuadroDeContas = components["schemas"]["QuadroDeContas"]

export const obterSessao = () =>
  dados(api.GET("/api/v1/auth/session"), "Não foi possível consultar a sessão.")

export const entrar = (credenciais: components["schemas"]["Credenciais"]) =>
  dados(api.POST("/api/v1/auth/login", { body: credenciais }), "Não foi possível entrar.")

export async function sair() {
  const { response, error } = await api.POST("/api/v1/auth/logout")
  if (!response.ok && response.status !== 401) throw new ErroDaApi(error, response.status, "Não foi possível sair.")
}

export const definirIdiomaDaConta = (idioma: SessaoPublica["conta"]["idioma"]) =>
  dados(api.PUT("/api/v1/auth/language", { body: { idioma } }), "Não foi possível salvar o idioma.")

export const listarContas = () =>
  dados(api.GET("/api/v1/admin/accounts"), "Não foi possível listar as contas.")

export const criarConta = (conta: ContaNova) =>
  dados(api.POST("/api/v1/admin/accounts", { body: conta }), "Não foi possível criar a conta.")

export const definirModulosDaConta = (usuarioId: string, modulos: string[]) =>
  dados(api.PUT("/api/v1/admin/accounts/{usuario_id}/modules", {
    params: { path: { usuario_id: usuarioId } }, body: { modulos },
  }), "Não foi possível salvar as liberações.")

export const definirPoliticaDeModulos = (politica: QuadroDeContas["politica"]) =>
  dados(api.PUT("/api/v1/admin/module-policy", { body: { politica } }), "Não foi possível salvar a política de liberação.")

// ---------------------------------------------------------------- projetos

/** Os arquivos e os modelos de escopo do SolidWorks ficam no projeto para viajar com ele, mas não são documentos que se abrem. */
const semArquivosInternos = <P extends { documentos: { tipo: string }[] }>(projeto: P): P =>
  ({ ...projeto, documentos: projeto.documentos.filter((d) => d.tipo !== "fea_file" && d.tipo !== "fea_template") })

export const listarProjetos = async () =>
  (await dados(api.GET("/api/v1/projects"), "Não foi possível listar os projetos.")).map(semArquivosInternos)

export const listarRegistros = (projetoId: string) =>
  dados(api.GET("/api/v1/projects/{projeto_id}/records", { params: { path: { projeto_id: projetoId } } }),
    "Não foi possível listar os registros.")

export const registrarDocumento = (documentoId: string, versao: number) =>
  dados(api.POST("/api/v1/documents/{documento_id}/records", {
    params: { path: { documento_id: documentoId } }, body: { versao_documento: versao },
  }), "Não foi possível registrar o cálculo.")

export async function baixarEmissao(caminho: string, opcoes?: RequestInit): Promise<Blob> {
  const resposta = await fetch(caminho, opcoes)
  if (!resposta.ok) {
    throw new ErroDaApi(await resposta.json(), resposta.status, "O memorial não pôde ser emitido.")
  }
  return resposta.blob()
}

export type PedidoDoMemorial = components["schemas"]["PedidoDoMemorial"]
export type OpcoesDoMemorial = components["schemas"]["OpcoesDoMemorial"]

export const opcoesDoMemorial = (projetoId: string) =>
  dados(
    api.GET("/api/v1/projects/{projeto_id}/report-options", { params: { path: { projeto_id: projetoId } } }),
    "O memorial não pôde ser gerado.",
  )

export const emitirMemorialGeral = (projetoId: string, formato: "docx" | "pdf", pedido: PedidoDoMemorial) =>
  baixarEmissao(`/api/v1/projects/${projetoId}/report/${formato}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido),
  })

export type ConteudoDaEntrega = components["schemas"]["ConteudoDaEntrega"]

export const conteudoDaEntrega = (projetoId: string) =>
  dados(
    api.GET("/api/v1/projects/{projeto_id}/delivery-package", { params: { path: { projeto_id: projetoId } } }),
    "Não foi possível conferir o pacote de entrega.",
  )

export const baixarPacoteDeEntrega = (projetoId: string, pedido: PedidoDoMemorial) =>
  baixarEmissao(`/api/v1/projects/${projetoId}/delivery-package`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido),
  })

export const baixarTrecho = (projetoId: string, registroId: string) =>
  baixarEmissao(`/api/v1/projects/${projetoId}/records/${registroId}/report/docx`)

export const obterProjeto = async (id: string) =>
  semArquivosInternos(await dados(
    api.GET("/api/v1/projects/{projeto_id}", { params: { path: { projeto_id: id } } }),
    "Projeto não encontrado.",
  ))

export const criarProjeto = (nome: string, descricao = "") =>
  dados(api.POST("/api/v1/projects", { body: { nome, descricao, responsavel: "" } }), "Não foi possível criar.")

/** Troca só o nome do projeto. */
export const renomearProjeto = (id: string, nome: string) =>
  dados(api.PATCH("/api/v1/projects/{projeto_id}", { params: { path: { projeto_id: id } }, body: { nome } }), "O projeto não foi renomeado.")

/** O projeto inteiro num arquivo (backup): documentos com versão e revisões e as seções salvas que usam. */
export const exportarProjeto = (id: string) =>
  dados(api.GET("/api/v1/projects/{projeto_id}/export", { params: { path: { projeto_id: id } } }), "O projeto não foi exportado.")

/** Restaura um arquivo de projeto como projeto novo. */
export const importarProjeto = (pacote: components["schemas"]["PacoteDeProjeto"]) =>
  dados(api.POST("/api/v1/projects/import", { body: pacote }), "O arquivo não é um projeto do GBEnger Studio.")

export const criarDocumento = (
  projetoId: string,
  tipo: "formula" | "drawing" | "section" | "assembly" | "beam" | "variables",
  nome: string,
  conteudo: Record<string, unknown> = {},
) =>
  dados(
    api.POST("/api/v1/projects/{projeto_id}/documents", {
      params: { path: { projeto_id: projetoId } },
      body: { tipo, nome, conteudo },
    }),
    "Não foi possível criar o documento.",
  )

/** Onde cada variável do projeto é usada e se o campo está em dia. */
export const usosDasVariaveis = (projetoId: string) =>
  dados(
    api.GET("/api/v1/projects/{projeto_id}/variables/usage", { params: { path: { projeto_id: projetoId } } }),
    "Não foi possível ler onde as variáveis são usadas.",
  )

export const obterDocumento = (id: string) =>
  dados(
    api.GET("/api/v1/documents/{documento_id}", { params: { path: { documento_id: id } } }),
    "Documento não encontrado.",
  )

export const gravarDocumento = (
  id: string,
  versao: number,
  conteudo: Record<string, unknown>,
  revisao?: string,
) =>
  dados(
    api.PUT("/api/v1/documents/{documento_id}", {
      params: { path: { documento_id: id } },
      body: { versao, conteudo, revisao: revisao ?? null },
    }),
    "Nada foi gravado.",
  )

/** Pedido que responde 204: só confere se deu certo. */
async function semConteudo(pedido: Promise<{ error?: unknown; response: Response }>, padrao: string): Promise<void> {
  const { error, response } = await pedido
  if (error !== undefined || !response.ok) throw new ErroDaApi(error, response.status, padrao)
}

/** Exclui o projeto com todos os documentos, registros e vínculos dele. Não tem volta. */
export const apagarProjeto = (id: string) =>
  semConteudo(api.DELETE("/api/v1/projects/{projeto_id}", { params: { path: { projeto_id: id } } }),
    "O projeto não foi excluído.")

/** Exclui um documento do projeto (montagem, desenho, seção...). Não tem volta. */
export const apagarDocumento = (id: string) =>
  semConteudo(api.DELETE("/api/v1/documents/{documento_id}", { params: { path: { documento_id: id } } }),
    "O documento não foi excluído.")

/** Troca só o nome do documento; a versão não muda (o editor aberto continua gravando). */
export const renomearDocumento = (id: string, nome: string) =>
  dados(
    api.PATCH("/api/v1/documents/{documento_id}", { params: { path: { documento_id: id } }, body: { nome } }),
    "O documento não foi renomeado.",
  )

// ---------------------------------------------------------------- montador

export const obterCatalogo = (parte = "solidos") =>
  dados(
    api.GET("/api/v1/components", { params: { query: { parte } } }),
    "Não foi possível ler a biblioteca.",
  ) as unknown as Promise<Catalogo>

export type LeituraDeFormulas = components["schemas"]["LeituraDeFormulas"]
export type FormulaSalva = components["schemas"]["FormulaSalva"]
export type ResultadoDeCasos = components["schemas"]["ResultadoDeCasos"]
type ParteDoMontador = components["schemas"]["FormulaSalva"]["parte"]

/** O que foi digitado ou colado (texto, LaTeX, MathML ou equação do Word) em fórmulas da folha. */
export const lerFormulas = (colado: string, signal?: AbortSignal) =>
  dados(api.POST("/api/v1/formulas/articles/read", { body: { colado }, signal }), "Não foi possível ler a fórmula.")

export const calcularCasos = (
  parte: string, estado: EstadoDaMontagem, casos: Record<string, { valor: number; unidade: string }>[], signal?: AbortSignal,
) =>
  dados(api.POST("/api/v1/formulas/articles/cases", {
    body: { parte: parte as ParteDoMontador, estado: estado as unknown as Record<string, unknown>, casos }, signal,
  }), "Não foi possível calcular os casos.")

export const testarFaixa = (
  pedido: { parte: string; estado: EstadoDaMontagem } & Omit<components["schemas"]["PedidoDeFaixaDoResultado"], "parte" | "estado">,
  signal?: AbortSignal,
) =>
  dados(api.POST("/api/v1/formulas/articles/range", {
    body: { ...pedido, parte: pedido.parte as ParteDoMontador, estado: pedido.estado as unknown as Record<string, unknown> }, signal,
  }), "Não foi possível testar a faixa.")

/** As letras que a fórmula salva, recém-posta na montagem, tem em comum com o resto dela. */
export const letrasRepetidas = (parte: string, estado: EstadoDaMontagem, no: string) =>
  dados(api.POST("/api/v1/formulas/articles/repeated-letters", {
    body: { parte: parte as ParteDoMontador, estado: estado as unknown as Record<string, unknown>, no },
  }), "Não foi possível conferir as letras da fórmula.")

export const listarFormulasSalvas = (parte: string) =>
  dados(api.GET("/api/v1/formulas/articles", { params: { query: { parte: parte as ParteDoMontador } } }), "Não foi possível ler as fórmulas salvas.")

/** As fórmulas de todas as partes, para a tela do módulo. */
export const listarTodasAsFormulas = () =>
  dados(api.GET("/api/v1/formulas/articles", { params: { query: { all: true } } }), "Não foi possível ler a biblioteca de fórmulas.")

export const obterFormulaSalva = (id: string) =>
  dados(api.GET("/api/v1/formulas/articles/{id_}", { params: { path: { id_: id } } }), "Não foi possível abrir a fórmula.")

export const salvarFormula = (
  parte: string, estado: EstadoDaMontagem, quem: { assunto: string; subtitulo: string; fonte: string; limites: string },
  areas: string[] = [],
) =>
  dados(api.POST("/api/v1/formulas/articles", {
    body: { ...quem, areas, parte: parte as ParteDoMontador, estado: estado as unknown as Record<string, unknown> },
  }), "Não foi possível salvar a fórmula.")

export type AreaDeDestino = components["schemas"]["AreaDeDestino"]

/** Para onde uma fórmula pode ir: o Montador, os módulos, a Geral e as áreas escritas à mão. */
export const listarAreasDeFormulas = () =>
  dados(api.GET("/api/v1/formulas/articles/areas"), "Não foi possível ler as áreas das fórmulas.")

/** As fórmulas enviadas a uma área, de todas as partes. */
export const listarRecebidas = (area: string) =>
  dados(api.GET("/api/v1/formulas/received", { params: { query: { area } } }), "Não foi possível ler as fórmulas recebidas.")

export const obterRecebida = (id: string, area: string) =>
  dados(api.GET("/api/v1/formulas/received/{id_}", { params: { path: { id_: id }, query: { area } } }),
    "Não foi possível abrir a fórmula.")

export const apagarFormulaSalva = (id: string) =>
  dados(api.DELETE("/api/v1/formulas/articles/{id_}", { params: { path: { id_: id } } }), "Não foi possível apagar a fórmula.")

export const salvarConjunto = (grafo: Grafo, no: string, parte = "solidos") =>
  dados(api.POST("/api/v1/formulas/groups", {
    body: { parte, grafo: grafo as unknown as Record<string, unknown>, no },
  }), "Não foi possível salvar o conjunto na biblioteca.")

export function avaliar(
  estado: EstadoDaMontagem | Record<string, never>,
  acoes: Acao[],
  assinaturaSalva: string | null,
  sinal?: AbortSignal,
  restauracao?: components["schemas"]["RestauracaoDoHistorico"],
  parte = "solidos",
): Promise<Avaliacao> {
  return dados(
    api.POST("/api/v1/formulas/solve", {
      body: {
        parte,
        estado: estado as Record<string, unknown>,
        acoes: acoes as never,
        assinatura_salva: assinaturaSalva,
        restauracao,
      },
      signal: sinal,
    }),
    "A conta não pôde ser feita.",
  ) as unknown as Promise<Avaliacao>
}

export async function importarMontagem(arquivo: File, parte = "solidos"): Promise<Avaliacao> {
  const corpo = new FormData()
  corpo.append("arquivo", arquivo)
  const resposta = await fetch(`/api/v1/formulas/import?parte=${encodeURIComponent(parte)}`, { method: "POST", body: corpo })
  const json = await resposta.json()
  if (!resposta.ok) throw new ErroDaApi(json, resposta.status, "Arquivo não aberto.")
  return json as Avaliacao
}

export function explorarResposta(estado: EstadoDaMontagem, letra: string | null, signal?: AbortSignal, parte = "solidos") {
  return dados(api.POST("/api/v1/formulas/explore", {
    body: { parte, estado: estado as unknown as Record<string, unknown>, letra },
    signal,
  }), "Não foi possível explorar a resposta.") as Promise<components["schemas"]["Exploracao"]>
}

export const compararMontagens = (pedido: components["schemas"]["PedidoDeComparacao"], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/formulas/compare", { body: pedido, signal }), "Não foi possível comparar as montagens.")

export const obterOpcoesDeBusca = (estado: EstadoDaMontagem, letras: string[], signal?: AbortSignal, parte = "solidos") =>
  dados(api.POST("/api/v1/formulas/search/options", {
    body: { parte, estado: estado as unknown as Record<string, unknown>, letras },
    signal,
  }), "Não foi possível preparar a busca.")

export const iniciarBusca = (pedido:
  | components["schemas"]["PedidoDeFaixas"]
  | components["schemas"]["PedidoDeCatalogo"]) =>
  dados(api.POST("/api/v1/formulas/search", { body: pedido }), "Não foi possível iniciar a busca.")

export const consultarBusca = (id: string, signal?: AbortSignal) =>
  dados(api.GET("/api/v1/formulas/search/{busca_id}", { params: { path: { busca_id: id } }, signal }),
    "Não foi possível verificar a busca.")

export const cancelarBusca = (id: string) =>
  dados(api.DELETE("/api/v1/formulas/search/{busca_id}", { params: { path: { busca_id: id } } }),
    "Não foi possível cancelar a busca.")

async function baixarMontagem(
  caminho: string, estado: EstadoDaMontagem, parte = "solidos", folha?: ExtrasDaFolha,
): Promise<Blob> {
  const resposta = await fetch(caminho, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parte, estado, identificacao: folha?.identificacao, faixa: folha?.faixa }),
  })
  if (!resposta.ok) throw new ErroDaApi(await resposta.json(), resposta.status, "Falha ao exportar.")
  return resposta.blob()
}

export const exportarMontagem = (estado: EstadoDaMontagem, parte = "solidos") =>
  baixarMontagem("/api/v1/formulas/export", estado, parte)

export const baixarRelatorio = (
  estado: EstadoDaMontagem, formato: "docx" | "xlsx", parte = "solidos", folha?: ExtrasDaFolha,
) => baixarMontagem(`/api/v1/formulas/report/${formato}`, estado, parte, folha)

// ---------------------------------------------------------------- análise sobre desenho

export const fontesDaAnalise = () =>
  dados(api.GET("/api/v1/drawing-analysis/sources"), "Não foi possível abrir as análises disponíveis.")

export const avaliarDesenho = (pedido: components["schemas"]["PedidoDeAnalise"], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/drawing-analysis/evaluate", { body: pedido, signal }), "Não foi possível calcular as marcas.")

export async function importarFundo(arquivo: File, pagina = 1, camadas?: string[]): Promise<components["schemas"]["FundoImportado"]> {
  const corpo = new FormData()
  corpo.append("arquivo", arquivo)
  const busca = new URLSearchParams({ pagina: String(pagina) })
  for (const camada of camadas ?? []) busca.append("camadas", camada)
  const resposta = await fetch(`/api/v1/drawing-analysis/background/import?${busca}`, { method: "POST", body: corpo })
  const json = await resposta.json()
  if (!resposta.ok) throw new ErroDaApi(json, resposta.status, "O desenho não abriu.")
  return json
}

/** As camadas de um DXF (defeito 7, parte 3: escolher as da peça quando passa de 600 curvas). */
export async function camadasDoDxfNaAnalise(arquivo: File): Promise<components["schemas"]["CamadasDoDxf"]> {
  const corpo = new FormData()
  corpo.append("arquivo", arquivo)
  const resposta = await fetch("/api/v1/drawing-analysis/background/layers", { method: "POST", body: corpo })
  const json = await resposta.json()
  if (!resposta.ok) throw new ErroDaApi(json, resposta.status, "As camadas do DXF não abriram.")
  return json
}

export const colarFundo = (imagem: string) =>
  dados(api.POST("/api/v1/drawing-analysis/background/paste", { body: { imagem } }), "A imagem não abriu.")

export const abrirFundoDeEsboco = (nome: string, letras: Record<string, number> = {}) =>
  dados(api.POST("/api/v1/drawing-analysis/background/sketch", { body: { nome, letras } }), "A seção salva não abriu.")

export const limiteDoEsboco = (pedido: components["schemas"]["PedidoDeLimiteDoEsboco"]) =>
  dados(api.POST("/api/v1/drawing-analysis/sketch/limit", { body: pedido }), "Não foi possível achar o limite da letra.")

export const marcaNoMontador = (pedido: components["schemas"]["PedidoParaOMontador"]) =>
  dados(api.POST("/api/v1/drawing-analysis/to-assembly", { body: pedido }), "A marca não pôde ir ao Montador.")

export const esforcosDaEstrutura = (pedido: components["schemas"]["PedidoDeEsforcos"]) =>
  dados(api.POST("/api/v1/drawing-analysis/frame-forces", { body: pedido }), "Não foi possível ler os esforços da estrutura.")

/** O Word da análise; `figuras` traz a figura de cada peça, com as cotas (PNG em base64). */
export async function baixarRelatorioDoDesenho(estado: components["schemas"]["PedidoDeRelatorio"]): Promise<Blob> {
  const resposta = await fetch("/api/v1/drawing-analysis/report", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(estado),
  })
  if (!resposta.ok) throw new ErroDaApi(await resposta.json(), resposta.status, "O relatório não pôde ser gerado.")
  return resposta.blob()
}

// ---------------------------------------------------------------- desenhar seção

export type SecaoAvaliada = components["schemas"]["SecaoAvaliada"]

export const fontesDaSecao = () =>
  dados(api.GET("/api/v1/sections/sources"), "Não foi possível abrir os modelos de seção.")

export const esbocoDoModelo = (id: string, medidas: Record<string, number>) =>
  dados(api.POST("/api/v1/sections/model", { body: { id, medidas } }), "O modelo não abriu.")

export const avaliarSecao = (esboco: Record<string, unknown>, signal?: AbortSignal) =>
  dados(api.POST("/api/v1/sections/evaluate", { body: { esboco }, signal }), "Não foi possível calcular a seção.")

export const perfilNaSecao = (nome: string, lado: string, esboco: Record<string, unknown> | null) =>
  dados(api.POST("/api/v1/sections/profile", { body: { nome, lado, esboco } }), "O perfil não entrou.")

export const abrirSecaoSalva = (nome: string) =>
  dados(api.POST("/api/v1/sections/saved/open", { body: { nome } }), "A seção salva não abriu.")

export const salvarSecaoNoCatalogo = (nome: string, esboco: Record<string, unknown>, configuracoes: unknown[] = []) =>
  dados(api.POST("/api/v1/sections/catalog", { body: { nome, esboco, configuracoes } }), "A seção não foi salva.")

async function enviarDxf<T>(caminho: string, arquivo: File, extra: (c: FormData) => void, padrao: string): Promise<T> {
  const corpo = new FormData()
  corpo.append("arquivo", arquivo)
  extra(corpo)
  const resposta = await fetch(caminho, { method: "POST", body: corpo })
  const json = await resposta.json()
  if (!resposta.ok) throw new ErroDaApi(json, resposta.status, padrao)
  return json as T
}

export const camadasDoDxf = (arquivo: File) =>
  enviarDxf<string[]>("/api/v1/sections/dxf/layers", arquivo, () => {}, "O DXF não abriu.")

export const abrirDxfNaSecao = (arquivo: File, camadas: string[], origem: boolean) =>
  enviarDxf<components["schemas"]["EsbocoComAviso"]>(
    "/api/v1/sections/dxf/open",
    arquivo,
    (c) => {
      for (const camada of camadas) c.append("camadas", camada)
      c.append("origem", String(origem))
    },
    "O DXF não abriu.",
  )

export type TensoesDaSecao = components["schemas"]["TensoesDaSecao"]
export type EsforcosDaSecao = components["schemas"]["Esforcos"]

export const tensoesDaSecao = (esboco: Record<string, unknown>, esforcos: EsforcosDaSecao, signal?: AbortSignal) =>
  dados(api.POST("/api/v1/sections/stresses", { body: { esboco, esforcos }, signal }), "Não foi possível calcular as tensões.")

type Esb = Record<string, unknown>
export const testarSecao = (esboco: Esb, configuracoes: Record<string, unknown>[], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/sections/test", { body: { esboco, configuracoes }, signal }), "Não foi possível testar o desenho.") as Promise<Record<string, any>>

export const varrerSecao = (esboco: Esb, letra: string, signal?: AbortSignal) =>
  dados(api.POST("/api/v1/sections/sweep", { body: { esboco, letra }, signal }), "Não foi possível varrer a letra.") as Promise<{
    letra: string; agora: number; pontos: Record<string, (number | null)[]>
  }>

export const faixaDaLetra = (esboco: Esb, letra: string, de: number, ate: number, passo: number) =>
  dados(api.POST("/api/v1/sections/range", { body: { esboco, letra, de, ate, passo } }), "A faixa não mudou.")

export const regrasDaSecao = (esboco: Esb, texto: string) =>
  dados(api.POST("/api/v1/sections/rules", { body: { esboco, texto } }), "As regras não foram aplicadas.")

export async function baixarMemorialDaSecao(esboco: Record<string, unknown>, formato: "docx" | "png"): Promise<Blob> {
  const resposta = await fetch(`/api/v1/sections/report/${formato}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ esboco }),
  })
  if (!resposta.ok) throw new ErroDaApi(await resposta.json(), resposta.status, "O memorial não pôde ser gerado.")
  return resposta.blob()
}

export async function baixarMemorialConsolidado(projetoId: string): Promise<Blob> {
  const resposta = await fetch(`/api/v1/projects/${projetoId}/memorial`, { method: "POST" })
  if (!resposta.ok) {
    const corpo: unknown = await resposta.json().catch(() => null)
    throw new ErroDaApi(corpo, resposta.status, "O memorial não pôde ser emitido.")
  }
  return resposta.blob()
}

// ---------------------------------------------------------------- conjuntos (Adendo A)

export async function baixarMemorialDoConjunto(pedido: components["schemas"]["PedidoDeMemorial"]): Promise<Blob> {
  const resposta = await fetch("/api/v1/assemblies/report/docx", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido),
  })
  if (!resposta.ok) {
    const corpo: unknown = await resposta.json().catch(() => null)
    throw new ErroDaApi(corpo, resposta.status, "O memorial não pôde ser gerado.")
  }
  return resposta.blob()
}

export type Conjunto = components["schemas"]["Conjunto"]
export type ResultadoDoConjunto = components["schemas"]["ResultadoDoConjunto"]
export type ConferenciaDoConjunto = components["schemas"]["ConferenciaDoConjunto"]

export const exemplosDeConjunto = () =>
  dados(api.GET("/api/v1/assemblies/examples"), "Não foi possível ler os exemplos.")

export const unidadesDoConjunto = () =>
  dados(api.GET("/api/v1/assemblies/units"), "Não foi possível ler as unidades.")

export const conferirConjunto = (conjunto: Conjunto, signal?: AbortSignal) =>
  dados(api.POST("/api/v1/assemblies/validate", { body: conjunto, signal }), "Não foi possível conferir o conjunto.")

export type Trajetoria = components["schemas"]["Trajetoria"]
export const resolverConjunto = (conjunto: Conjunto, signal?: AbortSignal, trajetoria: Trajetoria | null = null) =>
  dados(
    api.POST("/api/v1/assemblies/solve", { body: { conjunto, revisao_de_entrada: conjunto.revisao, casos: [], metodo: "equilibrio", tolerancia: 1e-9, trajetoria }, signal }),
    "Não foi possível resolver a estrutura.",
  )

// ---------------------------------------------------------------- conjunto desenhado (v2)

export const resolverPortico = (portico: components["schemas"]["Portico"], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/assemblies/frame/solve", { body: portico, signal }), "Não foi possível resolver o conjunto.")

export const dimensionarGrupos = (body: components["schemas"]["PedidoDeDimensionamento"]) =>
  dados(api.POST("/api/v1/assemblies/frame/size-groups", { body }), "Não foi possível dimensionar os grupos.")

export const esqueletoParaPortico = (projeto_id: string, query?: paths["/api/v1/modelo/projects/{projeto_id}/frame-skeleton"]["get"]["parameters"]["query"]) =>
  dados(api.GET("/api/v1/modelo/projects/{projeto_id}/frame-skeleton", { params: { path: { projeto_id }, query } }),
    "Não foi possível consultar o esqueleto.")

export const estruturaDaViga = (modelo: components["schemas"]["ModeloDaViga"]) =>
  dados(api.POST("/api/v1/assemblies/frame/from-beam", { body: modelo }), "Não foi possível abrir a viga em Estruturas.")

export const detalheDaBarra = (portico: components["schemas"]["Portico"], selecao: string | null, signal?: AbortSignal) =>
  dados(api.POST("/api/v1/assemblies/frame/detail", { body: { portico, selecao }, signal }), "Não foi possível detalhar a barra.")

export const secaoDaPeca = (nome: string) =>
  dados(api.GET("/api/v1/assemblies/frame/section", { params: { query: { nome } } }), "A seção não foi encontrada.")

export const verificacoesNoMontador = (pedido: components["schemas"]["PedidoDeVerificacao"]) =>
  dados(api.POST("/api/v1/assemblies/frame/verify", { body: pedido }), "Não foi possível montar a verificação.")

/** Que seção faz a peça passar: da mesma família, conferida com a estrutura resolvida de novo. */
export const sugerirSecao = (pedido: components["schemas"]["PedidoDeSugestao"], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/assemblies/frame/suggest", { body: pedido, signal }), "Não foi possível procurar uma seção.")

// ---------------------------------------------------------------- barra reta (núcleo de vigas do original)

/** Uma seção de qualquer peça da estrutura: esforços, tensões, fadiga e as contas do Montador. */
export const consultaNaPeca = (pedido: components["schemas"]["PedidoDeSecaoDaPeca"], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/assemblies/frame/bar-section", { body: pedido, signal }), "Não foi possível consultar a seção da peça.")

/** A estrutura na linguagem do original, se for uma barra reta (senão, o motivo). */
export const textoDaEstrutura = (portico: components["schemas"]["Portico"], signal?: AbortSignal) =>
  dados(api.POST("/api/v1/assemblies/frame/text", { body: portico, signal }), "Não foi possível escrever a estrutura em texto.")

export const vigaDoTexto = (texto: string) =>
  dados(api.POST("/api/v1/beams/from-text", { body: { texto } }), "O texto não virou uma barra.")

export const exemplosDeViga = () =>
  dados(api.GET("/api/v1/beams/examples"), "Não foi possível ler os modelos prontos.")

export const opcoesDaViga = () =>
  dados(api.GET("/api/v1/beams/options"), "Não foi possível ler os materiais e perfis.")
