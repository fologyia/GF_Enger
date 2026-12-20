/**
 * Tipos do Montador de fórmulas. Os nomes dos campos são os do núcleo do GBEnger (o mesmo
 * formato do arquivo `mecanica-toolkit/montagem/v1`): a API devolve o estado e o resultado como
 * JSON livre, e estes tipos descrevem o que o Studio usa deles.
 */

import type { components } from "./api"

export type TipoDePorta = "secao" | "valor" | "condicao" | "material" | "linha" | "corrente"

export interface Porta {
  chave: string
  rotulo: string
  tipo: TipoDePorta | string
  dimensao: string | null
  varias: boolean
}

export interface OpcaoDoBloco {
  chave: string
  rotulo: string
  ajuda: string
  escolhas: string[]
  padrao: string
}

export interface BlocoDoCatalogo {
  chave: string
  nome: string
  grupo: string
  classe: string
  categoria: string
  dica: string
  formula: string
  entradas: Porta[]
  saidas: Porta[]
  opcoes?: OpcaoDoBloco[]
  versao?: number
  conjunto?: { nome: string; grafo: Grafo; portas: PortasPublicas; opcoes?: Record<string, unknown> }
  /** Fórmula de artigo salva: o que ela verifica e as letras que entram na montagem. */
  artigo?: {
    assunto: string; subtitulo: string; fonte: string; limites: string
    letras: { nome: string; chave: string }[]
  }
}

export interface ModeloPronto {
  nome: string
  dica: string
  alvo: string
  pergunta: string
}

export interface Seletor {
  dimensao: string
  rotulo: string
  ajuda: string
  opcoes: string[]
  padrao: string
}

export interface Catalogo {
  parte: string
  dominio: string
  titulo: string
  subtitulo: string
  blocos: BlocoDoCatalogo[]
  grupos: string[]
  modelos: ModeloPronto[]
  seletores: Seletor[]
  dimensoes_de_formula: Record<string, string>
  lacos: string[]
  inicios: string[]
  maximo_de_casos: number
  aviso_da_base: string
}

export interface No {
  id: string
  tipo: string
  opcoes?: Record<string, unknown>
  x?: number
  y?: number
  portas?: { entradas: (Porta & Partial<ReferenciaDePorta>)[]; saidas: (Porta & Partial<ReferenciaDePorta>)[] }
  nome?: string
  grafo?: Grafo
  [extra: string]: unknown
}

export interface ReferenciaDePorta {
  no: string
  porta: string
}

export interface PortasPublicas {
  entradas: (Porta & ReferenciaDePorta)[]
  saidas: (Porta & ReferenciaDePorta)[]
}

export interface EditorDeConjunto {
  entradas: (ReferenciaDePorta & { rotulo: string })[]
  saidas: (ReferenciaDePorta & { rotulo: string })[]
}

export interface Fio {
  de: string
  saida: string
  para: string
  entrada: string
}

export interface Grafo {
  nos: No[]
  fios: Fio[]
}

export interface EstadoDaMontagem {
  grafo: Grafo
  valores: Record<string, number | null>
  origens: Record<string, string>
  padroes: Record<string, number>
  alvo: string | null
  adotado: number | null
  modelo_atual: string | null
  casos: unknown
  unidades: string[]
  titulo?: string
  letras_por_no?: Record<string, [string, number, string[]]> | null
  colagens?: string[]
  /** ``artigos``: a prancheta de fórmulas de artigos, e não uma montagem comum. */
  modo?: string
}

export interface Face {
  a?: string
  b?: string
  p?: [string, string][]
}

export type Luz = "ok" | "falta" | "erro" | "alerta"

export interface Campo {
  t: string
  n: string
  v: number | null
  u: string
  alvo: boolean
  copia: string
}

export interface Situacao {
  nivel: "ok" | "falta" | "erro" | "alerta"
  titulo: string
  detalhe: string
}

export interface Marcas {
  erros: Record<string, string>
  faces: Record<string, Face>
  luzes: Record<string, Luz>
  situacao: Situacao
  rastro: string[]
  campos: Record<string, Campo>
}

export interface BlocoDeResposta {
  tipo: "sucesso" | "latex" | "legenda" | "info" | "titulo"
  texto: string
}

export interface LinhaDoQuadro {
  Condição: string
  Pede: string
  Atua: string
  Limite: string
  "Uso (%)": number | null
  "Uso no adotado (%)"?: number | null
  Manda: string
  _no: string
}

export interface Etapa {
  condicao: string
  no: string
  latex: string[]
  formula?: string
  formula_texto?: string
  legenda?: string
}

export interface Resposta {
  texto: string
  valor: number | null
  valor_na_tela: number | null
  unidade: string
  sentido: string | null
  alvo: { chave: string; texto: string; nome: string; dimensao: string }
  adotado: number | null
  manda: { nome: string; no: string } | null
  quem_manda: string
  invalidos: string[]
  alertas: string[]
  materiais: string[]
  faltam: string[]
  principal: { com_numero: boolean; blocos: BlocoDeResposta[] }
  quadro: {
    linhas: LinhaDoQuadro[]
    legenda: string
    adotado: { tipo: "erro" | "legenda"; texto: string } | null
  }
  passo_a_passo: Etapa[]
}

export interface Resultado {
  editores_de_formula: Record<string, OpcoesDaFormula>
  editores_de_conjunto: Record<string, EditorDeConjunto>
  editores_de_eixo: Record<string, EditorDeEixo>
  editor_de_casos?: EditorDeCasos
  assinatura: string
  documento: Record<string, unknown>
  marcas: Marcas
  resposta_no_inspetor: { classe: string; valor: string; sub: string } | null
  alvo: string | null
  opcoes_de_alvo: { chave: string; texto: string; nome: string; dimensao: string }[]
  avisos: { tipo: "alerta" | "erro"; texto: string }[]
  avisos_dos_casos: string[]
  hipoteses: string[]
  de_onde_veio: Record<string, string>[]
  condicoes: number
  resposta: Resposta | null
  adotado_na_tela: number | null
  mensagem_do_historico?: string
  /** Só na folha de fórmulas de artigos. */
  folha?: PainelDaFolha
}

export interface LetraDaFormula {
  nome: string
  latex: string
  vem_de: string | null
  valor: string
  unidade_do_artigo: string | null
  unidades: string[]
}

export interface FormulaDaFolha {
  titulo: string
  texto: string
  latex: string
  nome: string
  sinal: string
  fixa: boolean
  duvidas: components["schemas"]["DuvidaDaLeitura"][]
  avisos: string[]
  erro: string
  faltam: string[]
  com_numeros: string
  valor: string
  /** Quanto do limite uma verificação usa: até 1, passa. */
  uso?: number | null
  letras: LetraDaFormula[]
}

export interface ComparacaoDaFolha {
  nome: string
  latex: string
  criterio: string
  valor: string
  erro: string
  linhas: {
    no: string; nome: string; latex: string; titulo: string; valor: string
    diferenca: number | null; escolhida: boolean
  }[]
}

export interface VariavelDaFolha {
  nome: string
  latex: string
  chave: string
  papel: "entrada" | "ligada" | "resultado"
  vem_de: string | null
  dimensao: string
  rotulo_da_dimensao: string
  proposta: boolean
  descricao: string
  sugestao: string
  sinal: boolean
  unidade: string
  valor: string
  digitado: number | null
  copia: string
  usada_em: string[]
  alvo: boolean
}

export interface LigacaoDaFolha {
  de: string
  para: string
  letras: { saida: string; entrada: string; latex: string; valor: string }[]
}

export interface PainelDaFolha {
  formulas: Record<string, FormulaDaFolha>
  comparacoes: Record<string, ComparacaoDaFolha>
  variaveis: VariavelDaFolha[]
  passos: { no: string; tipo: string }[]
  ligacoes: LigacaoDaFolha[]
  geral: { latex: string; texto: string } | null
  resposta: {
    nome: string; latex: string; chave: string; valor: string; sentido: string
    faltam: string[]; alertas: string[]
  } | null
  recados: string[]
}

/** Um caso da tabela: o valor de algumas letras, com a unidade em que foi escrito. */
export interface CasoDaFolha {
  nome: string
  valores: Record<string, { valor: number; unidade: string }>
}

export interface ValorComUnidade { valor: number; unidade: string }

/** A aba Testar faixa: o resultado que se quer e as incógnitas testadas. */
export interface FaixaDaFolha {
  /** O bloco do resultado; sem ele, o que a folha procura. */
  no?: string
  tipo: "igual" | "entre" | "max" | "min"
  de?: ValorComUnidade
  ate?: ValorComUnidade
  /** As que a pessoa tirou do teste. */
  fora: string[]
  limites: Record<string, { de?: ValorComUnidade; ate?: ValorComUnidade }>
  par?: [string, string]
}

export interface IdentificacaoDaFolha { assunto: string; subtitulo: string; fonte: string; limites: string }

/** O que a folha guarda no documento além do desenho: a tabela de casos e a identificação. */
export interface ExtrasDaFolha {
  casos?: CasoDaFolha[]
  faixa?: FaixaDaFolha
  /** Os blocos foram arrastados: fórmula nova não muda mais o lugar dos outros. */
  posicionada?: boolean
  identificacao?: IdentificacaoDaFolha
  /** Para onde a fórmula foi enviada na última vez que se salvou. */
  areas?: string[]
}

export interface EditorDeCasos {
  ligado: boolean
  base: string
  letras: string[]
  lista: components["schemas"]["LinhaDeCaso"][]
  opcoes: { chave: string; texto: string; nome: string; unidade: string; valor_base: number | null }[]
  resumo: { Caso: string; Pede: string; "Quem manda no caso": string; Manda: string }[]
  limite: number
  tamanho_do_nome: number
}

export type TrechoDeEixo = components["schemas"]["TrechoDeEixo"]
export type ElementoDeEixo = components["schemas"]["ElementoDeEixo"]

export interface EditorDeEixo {
  trechos: TrechoDeEixo[]
  elementos: ElementoDeEixo[]
  novo_trecho: TrechoDeEixo
  novo_elemento: ElementoDeEixo
  unidades: { comprimento: string; medida: string; momento: string }
  opcoes: { entalhes: string[]; funcoes: string[]; sentidos: string[]; torques: string[]; binarios: string[] }
  problemas: string[]
  secoes: {
    secao: string
    trecho: string
    x: number
    entalhe: string
    kt: number
    diametro: number | null
    momento: number | null
    torque: number | null
    fadiga: number | null
    escoamento: number | null
  }[]
  figura: { png: string; legenda: string } | null
  manda: string | null
  chave_d: string
}

export type OpcoesDaFormula =
  | { erro: string }
  | {
      letras: { nome: string; dimensao: string }[]
      problemas: string[]
      saida?: { dimensao: string; opcoes: string[] }
    }

export interface Motor {
  repositorio: string
  commit_nucleo: string
  sha_manifesto: string
  versao_app: string
}

export interface Avaliacao {
  estado: EstadoDaMontagem
  resultado: Resultado
  motor: Motor
  milissegundos: number
  assinatura_salva?: string | null
}

export type Acao =
  | { acao: "modelo"; nome: string }
  | { acao: "limpar" }
  | { acao: "grafo"; grafo: Grafo; so_posicao?: boolean; colados?: Record<string, Record<string, string>> }
  | { acao: "valor"; chave: string; valor: number | null; unidade: string; conferir?: boolean }
  | { acao: "alvo"; chave: string }
  | { acao: "adotado"; valor: number | null }
  | { acao: "unidades"; escolhas: Record<string, string> }
  | { acao: "opcao"; no: string; chave: string; texto: string }
  | { acao: "abrir_com_valores"; nome: string; valores: Record<string, number>; chave: string; valor: number | null }
  | { acao: "formula"; no: string; texto?: string; dimensoes?: Record<string, string>; saida?: string }
  | { acao: "eixo"; no: string; trechos?: TrechoDeEixo[]; elementos?: ElementoDeEixo[] }
  | { acao: "casos"; casos: components["schemas"]["AlteracaoDeCasos"] }
  | { acao: "catalogo"; no: string; nome: string }
  | { acao: "artigo"; no: string; letras: string[] }
  | ({ acao: "folha" } & (
    | { operacao: "nova" }
    | { operacao: "incluir"; formulas: { texto: string; titulo?: string; fixa?: boolean }[]; x?: number; y?: number }
    | { operacao: "juntar"; grafo: Grafo }
    | { operacao: "editar"; no: string; texto?: string; titulo?: string; fixa?: boolean }
    | { operacao: "letra"; letra: string; no?: string; dimensao?: string; descricao?: string; sinal?: boolean; unidade?: string }
    | { operacao: "preencher"; letra: string; valor: number | null; unidade: string }
    | { operacao: "renomear"; letra: string; para: string }
    | { operacao: "separar"; no: string; letra: string }
    | { operacao: "ligar"; de: string; para: string; letra?: string }
    | { operacao: "comparar"; ids?: string[]; no?: string; criterio?: string; de?: string }
  ))
  | ({ acao: "conjunto"; caminho: string[] } & (
    | { operacao: "agrupar"; ids: string[] }
    | { operacao: "desagrupar"; no: string }
    | { operacao: "renomear"; no: string; nome: string }
    | { operacao: "portas"; no: string; entradas_publicas: [string, string][]; saidas_publicas: [string, string][] }
  ))

/** O conteúdo de um documento do tipo `formula` salvo pelo Studio. */
/** De qual documento de seção, com que nome no catálogo e em que versão veio a seção de um bloco. */
export interface ReferenciaDeSecao {
  documento: string
  nome: string
  versao: number
}

export interface ConteudoDeFormula {
  formato: "gbenger-studio/documento-formula/v1"
  parte: string
  estado: EstadoDaMontagem
  assinatura: string
  /** Vínculos dos blocos Seção desenhada (chave: id do bloco). Fica fora do ``montagem/v1``. */
  referencias?: Record<string, ReferenciaDeSecao>
  /** A marca da Análise sobre desenho que abriu esta montagem ("Abrir no Montador"). */
  origem?: OrigemNaAnalise
  /** Letras que recebem variável do projeto ("=F_pino"), pela chave da letra. */
  variaveis?: Record<string, import("@/lib/variaveis").VinculoDeVariavel>
  /** Documento criado como folha de fórmulas de artigos, antes da primeira gravação. */
  modo?: string
  folha?: ExtrasDaFolha
}

export interface OrigemNaAnalise {
  analise: string
  marca: string
  nome: string
}
