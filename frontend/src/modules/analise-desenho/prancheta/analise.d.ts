export interface DadosDaPrancheta {
  fundo: { tipo: string; nome: string; imagem?: string; largura?: number; altura?: number } | null
  versao: number
  ajustar: number
  escala: number | null
  selecionada: string | null
  marcas: { id: string; x: number; y: number; rotulo: string; numero: number; situacao: string }[]
  pedido: { n: number; id: string; chave: string; texto: string } | null
}

export type EventosDaPrancheta = {
  edicao: {
    versao: number
    escala: number | null
    selecionada: string | null
    marcas: { id: string; x: number; y: number }[]
  }
  medida: { n: number; cancelar?: boolean; id?: string; chave?: string; valor?: number }
  colar: { imagem: string }
}

export default function atualizar(component: {
  data: DadosDaPrancheta
  parentElement: ShadowRoot
  setTriggerValue: <K extends keyof EventosDaPrancheta>(evento: K, dados: EventosDaPrancheta[K]) => void
}): void

export function desmontar(raiz: ShadowRoot): void
