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
