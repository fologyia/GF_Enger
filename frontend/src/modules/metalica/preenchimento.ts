/** Os valores que outra tela deixa prontos para esta (o `st.session_state` + `switch_page` do original). */
import { create } from "zustand"

type Entrada = Record<string, unknown>

export const usePreenchimento = create<{
  ferramenta: string | null; valores: Entrada; preencher: (ferramenta: string | null, valores?: Entrada) => void
}>()((set) => ({ ferramenta: null, valores: {}, preencher: (ferramenta, valores = {}) => set({ ferramenta, valores }) }))
