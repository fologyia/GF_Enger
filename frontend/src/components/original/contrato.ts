/** O contrato do `st.components.v2` que os componentes copiados do original esperam. */
export interface ChamadaDoComponente {
  data: unknown
  parentElement: ShadowRoot
  setTriggerValue: (evento: string, valor: unknown) => void
}

export interface ComponenteDoOriginal {
  default: (chamada: ChamadaDoComponente) => void
  desmontar: (raiz: ShadowRoot) => void
}
