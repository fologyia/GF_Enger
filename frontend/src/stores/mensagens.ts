/** Mensagens da sessão: avisos rápidos na tela e o histórico do painel "Mensagens". */
import { create } from "zustand"

export interface Mensagem {
  id: number
  tipo: "info" | "alerta" | "erro" | "ok"
  texto: string
  quando: Date
}

interface EstadoDasMensagens {
  historico: Mensagem[]
  visiveis: Mensagem[]
  avisar: (tipo: Mensagem["tipo"], texto: string) => void
  dispensar: (id: number) => void
}

let contador = 0

export const useMensagens = create<EstadoDasMensagens>()((set) => ({
  historico: [],
  visiveis: [],
  avisar(tipo, texto) {
    const mensagem = { id: ++contador, tipo, texto, quando: new Date() }
    set((s) => ({ historico: [mensagem, ...s.historico].slice(0, 200), visiveis: [...s.visiveis, mensagem].slice(-4) }))
    window.setTimeout(() => set((s) => ({ visiveis: s.visiveis.filter((m) => m.id !== mensagem.id) })), 5000)
  },
  dispensar: (id) => set((s) => ({ visiveis: s.visiveis.filter((m) => m.id !== id) })),
}))
