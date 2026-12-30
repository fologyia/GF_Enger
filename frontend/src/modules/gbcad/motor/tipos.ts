/** A peça do GB CAD: a lista de operações que a refaz. É isto que fica gravado no projeto, em milímetros. */
export type Vetor = [number, number, number]
export type Ponto = [number, number]

/** O esboço do editor de Desenhar seção (`secao/prancheta/esboco.js`): cada curva tem um nome que não muda. */
export interface Curva { id: string; tipo: "linha" | "arco" | "circulo"; pontos: string[]; raio?: number; construcao?: boolean }
export interface Restricao { id: string; tipo: string; curvas?: string[]; pontos?: string[]; valores?: number[] }
export interface Esboco {
  versao: number
  pontos: Record<string, Ponto>
  curvas: Curva[]
  restricoes: Restricao[]
  cotas: { id: string; [campo: string]: unknown }[]
  variaveis: { nome: string; valor: number }[]
  [campo: string]: unknown
}

/** Uma face guardada pela origem dela: ver `nomes.ts`. */
export interface RefDeFace {
  nome: string
  origem: string[]
  quantas: number
  vizinhos: string
  lugar: (number | null)[]
  principal: number | null
}

export const PLANOS = ["frente", "topo", "direita"] as const
export type PlanoBase = (typeof PLANOS)[number]
export type Plano =
  | { tipo: "base"; base: PlanoBase; afastamento: number }
  | { tipo: "face"; face: RefDeFace; x: Vetor; afastamento: number }

/** Uma curva de construção do esboço que acompanha uma aresta da face: a que ela divide com `outra`. */
export interface Referencia { curva: string; outra: string; i: number; n: number }

export interface Extrusao {
  tipo: "extrusao"
  id: string
  nome: string
  suprimida: boolean
  corta: boolean
  plano: Plano
  esboco: Esboco
  referencias: Referencia[]
  /** Até onde vai: a distância para um lado, metade para cada lado, ou a peça inteira (só no corte). */
  fim: "distancia" | "meio" | "tudo"
  distancia: number
  inverter: boolean
}
export interface Importada { tipo: "step"; id: string; nome: string; suprimida: boolean; arquivo: string; nome_do_arquivo: string }
export type Operacao = Extrusao | Importada

/** Por que uma operação parou, ou o que ela pede para conferir. O texto sai da tela, nos dois idiomas. */
export interface Motivo { codigo: string; dados?: Record<string, string | number> }

export class Parada extends Error {
  constructor(readonly motivo: Motivo) { super(motivo.codigo) }
}
export const parar = (codigo: string, dados?: Motivo["dados"]): never => { throw new Parada({ codigo, dados }) }

/** Um plano no espaço: a origem, os dois eixos do esboço e a normal. */
export interface Quadro { o: Vetor; x: Vetor; y: Vetor; n: Vetor }

/** Uma aresta da face no plano dela, para servir de referência no esboço. */
export type Contorno = { outra: string; i: number; n: number } & (
  | { tipo: "linha"; a: Ponto; b: Ponto }
  | { tipo: "circulo"; c: Ponto; r: number }
  | { tipo: "arco"; c: Ponto; a: Ponto; b: Ponto }
)

export interface EstadoDaOperacao { id: string; falha: Motivo | null; aviso: Motivo | null }

export interface Malha {
  posicoes: Float32Array
  normais: Float32Array
  indices: Uint32Array
  /** Por trecho de triângulos: o primeiro, quantos são e a face deles. */
  trechos: Int32Array
  /** Pares de pontos dos riscos das arestas. */
  arestas: Float32Array
}

export interface Montada {
  operacoes: EstadoDaOperacao[]
  /** `null`: ainda não há peça. */
  peca: null | {
    malha: Malha
    faces: { nome: string; tipo: string }[]
    caixa: [Vetor, Vetor]
    volume: number
    corpos: number
  }
}

export interface FaceEscolhida { ref: RefDeFace; tipo: string; area: number; quadro: Quadro | null; contorno: Contorno[] }
export interface EsbocoAberto { esboco: Esboco; perdidas: string[] }
/** Num plano da peça, `face` é `null` e não há contorno. */
export interface EsbocoNaFace extends EsbocoAberto { contorno: Contorno[]; face: RefDeFace | null }
