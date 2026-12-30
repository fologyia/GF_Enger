/** Tipos do editor de esboço gerado de `components/esboco/*.js` do original. */
export interface MarcasDaSecao {
  xc: number
  yc: number
  xs: number
  ys: number
  angulo: number
  girado: boolean
  mostrar_cc: boolean
}

export interface DadosDoEsboco {
  esboco: Record<string, unknown>
  versao: number
  ajustar: number
  problemas: { mensagem: string; onde?: unknown }[]
  marcas: MarcasDaSecao | null
}

export type EventosDoEsboco = {
  edicao: { esboco: Record<string, unknown>; versao: number }
}

export default function atualizar(component: {
  data: DadosDoEsboco
  parentElement: ShadowRoot
  setTriggerValue: <K extends keyof EventosDoEsboco>(evento: K, dados: EventosDoEsboco[K]) => void
}): void

export function desmontar(raiz: ShadowRoot): void

/** As contas do editor, sem a tela: usadas também pelo desenho 3D do GB CAD. */
interface EsbocoDaConta {
  pontos: Record<string, [number, number]>
  curvas: { id: string; tipo: string; pontos: string[]; raio?: number; construcao?: boolean }[]
}
export interface SistemaDoEsboco {
  colunas: Map<string, number>
  raios: Map<string, number>
}
export function esContornos(esboco: EsbocoDaConta): {
  lacos: { curva: string; sentido: 1 | -1 }[][]
  circulos: string[]
  soltas: string[]
  bifurcacoes: string[]
}
export function esSistema(esboco: EsbocoDaConta): SistemaDoEsboco
export function esResolver(s: SistemaDoEsboco, valores?: Record<string, number>): { q: Float64Array; erro: number; convergiu: boolean }
