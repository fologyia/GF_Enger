/** Se o diálogo "Nova montagem" está aberto (ver `modules/formula-studio/NovaMontagem.tsx`). */
import { create } from "zustand"

export const useNovaMontagem = create<{ aberto: boolean; abrir: () => void; fechar: () => void }>()((set) => ({
  aberto: false,
  abrir: () => set({ aberto: true }),
  fechar: () => set({ aberto: false }),
}))
