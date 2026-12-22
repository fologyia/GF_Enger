/**
 * As funções de um caderno, com o nome que o Excel usa em português e em inglês. O que cada uma faz está em
 * `conta.ts` e `prontas/`; aqui ficam os nomes, a quantidade de argumentos e o jeito de escrever, para o
 * leitor, a lista de sugestões e a planilha exportada.
 */
import { semAcento } from "./texto"

export type GrupoDeFuncao = "soma" | "condicao" | "tabela" | "arredondar" | "matematica" | "dinheiro" | "data" | "texto"

export interface Funcao {
  /** Como fica guardada na fórmula: minúsculas, sem acento. */
  id: string
  /** Os nomes que se digitam: o primeiro é o que aparece em português. */
  nome: string
  ingles: string
  grupo: GrupoDeFuncao
  args: readonly [number, number]
  /** Os argumentos, para a dica: `condição; se sim; se não`. As chaves são traduzidas na tela. */
  uso: string
  outros?: readonly string[]
}

const MUITOS = 255
const f = (grupo: GrupoDeFuncao, nome: string, ingles: string, minimo: number, maximo: number, uso: string, ...outros: string[]): Funcao =>
  ({ id: semAcento(nome), nome, ingles, grupo, args: [minimo, maximo], uso, outros })

export const FUNCOES_DE_CADERNO: readonly Funcao[] = [
  f("soma", "soma", "SUM", 1, MUITOS, "coluna", "sum"),
  f("soma", "média", "AVERAGE", 1, MUITOS, "coluna", "average", "avg"),
  f("soma", "máximo", "MAX", 1, MUITOS, "coluna", "max", "máx"),
  f("soma", "mínimo", "MIN", 1, MUITOS, "coluna", "min", "mín"),
  f("soma", "cont.núm", "COUNT", 1, MUITOS, "coluna", "count", "contar"),
  f("soma", "cont.valores", "COUNTA", 1, MUITOS, "coluna", "counta"),
  f("soma", "contar.vazio", "COUNTBLANK", 1, 1, "coluna", "countblank"),
  f("soma", "med", "MEDIAN", 1, MUITOS, "coluna", "median", "mediana"),
  f("soma", "desvpad", "STDEV", 1, MUITOS, "coluna", "stdev", "stdev.s", "desvpad.a"),
  f("soma", "maior", "LARGE", 2, 2, "coluna; posição", "large"),
  f("soma", "menor", "SMALL", 2, 2, "coluna; posição", "small"),
  f("soma", "mult", "PRODUCT", 1, MUITOS, "coluna", "product"),
  f("soma", "somarproduto", "SUMPRODUCT", 1, 30, "coluna; coluna", "sumproduct"),
  f("soma", "acumulado", "", 1, 1, "coluna", "running"),
  f("soma", "anterior", "", 1, 2, "coluna; na primeira linha", "previous"),
  f("soma", "linha", "", 0, 0, "", "row"),

  f("condicao", "se", "IF", 2, 3, "condição; se sim; se não", "if"),
  f("condicao", "ses", "IFS", 2, MUITOS, "condição; valor; condição; valor", "ifs"),
  f("condicao", "seerro", "IFERROR", 2, 2, "conta; se der erro", "iferror", "senãodisp", "ifna"),
  f("condicao", "e", "AND", 1, MUITOS, "condição; condição", "and"),
  f("condicao", "ou", "OR", 1, MUITOS, "condição; condição", "or"),
  f("condicao", "não", "NOT", 1, 1, "condição", "not"),
  f("condicao", "somase", "SUMIF", 2, 3, "coluna; critério; somar", "sumif"),
  f("condicao", "somases", "SUMIFS", 3, MUITOS, "somar; coluna; critério", "sumifs"),
  f("condicao", "cont.se", "COUNTIF", 2, 2, "coluna; critério", "countif"),
  f("condicao", "cont.ses", "COUNTIFS", 2, MUITOS, "coluna; critério", "countifs"),
  f("condicao", "médiase", "AVERAGEIF", 2, 3, "coluna; critério; média de", "averageif"),
  f("condicao", "médiases", "AVERAGEIFS", 3, MUITOS, "média de; coluna; critério", "averageifs"),
  f("condicao", "máximoses", "MAXIFS", 3, MUITOS, "máximo de; coluna; critério", "maxifs"),
  f("condicao", "mínimoses", "MINIFS", 3, MUITOS, "mínimo de; coluna; critério", "minifs"),
  f("condicao", "écél.vazia", "ISBLANK", 1, 1, "valor", "isblank", "vazio"),
  f("condicao", "énúm", "ISNUMBER", 1, 1, "valor", "isnumber"),

  f("tabela", "procurar", "", 3, 4, "tabela; valor; coluna; se não achar", "lookup"),
  f("tabela", "interpolar", "", 3, 3, "tabela; valor; coluna", "interpolate"),
  f("tabela", "procv", "VLOOKUP", 3, 4, "valor; tabela; coluna; por faixa", "vlookup"),
  f("tabela", "procx", "XLOOKUP", 3, 4, "valor; procurar em; trazer; se não achar", "xlookup"),
  f("tabela", "índice", "INDEX", 2, 2, "coluna; posição", "index"),
  f("tabela", "corresp", "MATCH", 2, 3, "valor; coluna; por faixa", "match"),

  f("arredondar", "arred", "ROUND", 1, 2, "valor; casas", "round"),
  f("arredondar", "arredondar.para.cima", "ROUNDUP", 1, 2, "valor; casas", "roundup"),
  f("arredondar", "arredondar.para.baixo", "ROUNDDOWN", 1, 2, "valor; casas", "rounddown"),
  f("arredondar", "teto", "CEILING", 1, 2, "valor; múltiplo", "ceiling", "ceiling.math", "teto.mat"),
  f("arredondar", "arredmultb", "FLOOR", 1, 2, "valor; múltiplo", "floor", "floor.math", "arredmultb.mat"),
  f("arredondar", "marred", "MROUND", 2, 2, "valor; múltiplo", "mround"),
  f("arredondar", "int", "INT", 1, 1, "valor"),
  f("arredondar", "truncar", "TRUNC", 1, 2, "valor; casas", "trunc"),

  f("matematica", "raiz", "SQRT", 1, 1, "valor", "sqrt"),
  f("matematica", "abs", "ABS", 1, 1, "valor"),
  f("matematica", "potência", "POWER", 2, 2, "valor; expoente", "power"),
  f("matematica", "mod", "MOD", 2, 2, "valor; divisor"),
  f("matematica", "sinal", "SIGN", 1, 1, "valor", "sign"),
  f("matematica", "pi", "PI", 0, 0, ""),
  f("matematica", "sen", "SIN", 1, 1, "ângulo", "sin"),
  f("matematica", "cos", "COS", 1, 1, "ângulo"),
  f("matematica", "tan", "TAN", 1, 1, "ângulo", "tg"),
  f("matematica", "asen", "ASIN", 1, 1, "valor", "asin"),
  f("matematica", "acos", "ACOS", 1, 1, "valor"),
  f("matematica", "atan", "ATAN", 1, 1, "valor", "arctg"),
  f("matematica", "atan2", "ATAN2", 2, 2, "x; y"),
  f("matematica", "radianos", "RADIANS", 1, 1, "graus", "radians"),
  f("matematica", "graus", "DEGREES", 1, 1, "radianos", "degrees"),
  f("matematica", "exp", "EXP", 1, 1, "valor"),
  f("matematica", "ln", "LN", 1, 1, "valor"),
  f("matematica", "log", "LOG", 1, 2, "valor; base"),
  f("matematica", "log10", "LOG10", 1, 1, "valor"),

  f("dinheiro", "pgto", "PMT", 3, 5, "taxa; parcelas; valor; sobra; no começo", "pmt"),
  f("dinheiro", "vp", "PV", 3, 5, "taxa; parcelas; parcela; sobra; no começo", "pv"),
  f("dinheiro", "vf", "FV", 3, 5, "taxa; parcelas; parcela; valor; no começo", "fv"),
  f("dinheiro", "taxa", "RATE", 3, 6, "parcelas; parcela; valor; sobra; no começo; palpite", "rate"),
  f("dinheiro", "nper", "NPER", 3, 5, "taxa; parcela; valor; sobra; no começo"),
  f("dinheiro", "ipgto", "IPMT", 4, 6, "taxa; parcela nº; parcelas; valor; sobra; no começo", "ipmt"),
  f("dinheiro", "ppgto", "PPMT", 4, 6, "taxa; parcela nº; parcelas; valor; sobra; no começo", "ppmt"),
  f("dinheiro", "vpl", "NPV", 2, MUITOS, "taxa; coluna", "npv"),
  f("dinheiro", "tir", "IRR", 1, 2, "coluna; palpite", "irr"),

  f("data", "hoje", "TODAY", 0, 0, "", "today", "agora", "now"),
  f("data", "data", "DATE", 3, 3, "ano; mês; dia", "date"),
  f("data", "ano", "YEAR", 1, 1, "data", "year"),
  f("data", "mês", "MONTH", 1, 1, "data", "month"),
  f("data", "dia", "DAY", 1, 1, "data", "day"),
  f("data", "dia.da.semana", "WEEKDAY", 1, 2, "data; tipo", "weekday"),
  f("data", "fimmês", "EOMONTH", 2, 2, "data; meses", "eomonth"),
  f("data", "datam", "EDATE", 2, 2, "data; meses", "edate"),
  f("data", "dias", "DAYS", 2, 2, "fim; começo", "days"),
  f("data", "diatrabalho", "WORKDAY", 2, 3, "data; dias; feriados", "workday"),
  f("data", "diatrabalhototal", "NETWORKDAYS", 2, 3, "começo; fim; feriados", "networkdays"),
  f("data", "datadif", "DATEDIF", 3, 3, "começo; fim; \"d\", \"m\" ou \"y\"", "datedif"),

  f("texto", "concatenar", "CONCATENATE", 1, MUITOS, "texto; texto", "concatenate", "concat"),
  f("texto", "texto", "TEXT", 2, 2, "valor; formato", "text"),
  f("texto", "valor", "VALUE", 1, 1, "texto", "value"),
  f("texto", "esquerda", "LEFT", 1, 2, "texto; letras", "left"),
  f("texto", "direita", "RIGHT", 1, 2, "texto; letras", "right"),
  f("texto", "ext.texto", "MID", 3, 3, "texto; começo; letras", "mid"),
  f("texto", "núm.caract", "LEN", 1, 1, "texto", "len"),
  f("texto", "maiúscula", "UPPER", 1, 1, "texto", "upper"),
  f("texto", "minúscula", "LOWER", 1, 1, "texto", "lower"),
  f("texto", "arrumar", "TRIM", 1, 1, "texto", "trim"),
  f("texto", "localizar", "SEARCH", 2, 3, "texto; dentro de; começo", "search", "find"),
  f("texto", "substituir", "SUBSTITUTE", 3, 3, "texto; trocar; por", "substitute"),
]

const POR_NOME = new Map<string, Funcao>()
for (const funcao of FUNCOES_DE_CADERNO) {
  for (const nome of [funcao.id, funcao.ingles, ...(funcao.outros ?? [])]) if (nome) POR_NOME.set(semAcento(nome), funcao)
}

export const funcaoPeloNome = (nome: string): Funcao | undefined => POR_NOME.get(semAcento(nome))
/** Como a função se escreve na tela: `média` em português, `average` em inglês. */
export function nomeDaFuncao(id: string, ingles: boolean): string {
  const funcao = POR_NOME.get(id)
  if (!funcao) return id
  return ingles ? (funcao.ingles || funcao.outros?.[0] || funcao.id).toLowerCase() : funcao.nome
}
