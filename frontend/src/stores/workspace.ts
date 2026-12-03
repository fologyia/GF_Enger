/**
 * Estado da estação de trabalho: tema, módulo ativo, projeto aberto, documentos em abas e painéis.
 * Fica no navegador (localStorage) — é conveniência de quem usa, não dado de engenharia.
 */
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

export type Modulo = "overview" | "formula" | "drawing" | "section" | "library" | "settings"
export type Tema = "dark" | "light"

export interface Aba {
  documentoId: string
  projetoId: string
  tipo: "formula" | "drawing" | "section"
  nome: string
}

interface EstadoDaEstacao {
  tema: Tema
  modulo: Modulo
  projetoId: string | null
  abas: Aba[]
  abaAtiva: string | null
  paineis: { explorador: boolean; inspetor: boolean; inferior: boolean }
  maximizado: boolean
  definirTema: (tema: Tema) => void
  irPara: (modulo: Modulo) => void
  abrirProjeto: (id: string | null) => void
  abrirAba: (aba: Aba) => void
  fecharAba: (documentoId: string) => void
  ativarAba: (documentoId: string) => void
  renomearAba: (documentoId: string, nome: string) => void
  alternarPainel: (painel: keyof EstadoDaEstacao["paineis"], aberto?: boolean) => void
  alternarMaximizado: () => void
}

const moduloDaAba = (tipo: Aba["tipo"]): Modulo =>
  tipo === "formula" ? "formula" : tipo === "drawing" ? "drawing" : "section"

export const useEstacao = create<EstadoDaEstacao>()(
  persist(
    (set) => ({
      tema: "dark",
      modulo: "overview",
      projetoId: null,
      abas: [],
      abaAtiva: null,
      paineis: { explorador: true, inspetor: true, inferior: true },
      maximizado: false,
      definirTema: (tema) => set({ tema }),
      irPara: (modulo) => set({ modulo }),
      abrirProjeto: (projetoId) => set({ projetoId }),
      abrirAba: (aba) =>
        set((s) => ({
          abas: s.abas.some((a) => a.documentoId === aba.documentoId) ? s.abas : [...s.abas, aba],
          abaAtiva: aba.documentoId,
          modulo: moduloDaAba(aba.tipo),
          projetoId: aba.projetoId,
        })),
      fecharAba: (documentoId) =>
        set((s) => {
          const abas = s.abas.filter((a) => a.documentoId !== documentoId)
          const abaAtiva =
            s.abaAtiva === documentoId ? (abas[abas.length - 1]?.documentoId ?? null) : s.abaAtiva
          return { abas, abaAtiva }
        }),
      ativarAba: (documentoId) =>
        set((s) => {
          const aba = s.abas.find((a) => a.documentoId === documentoId)
          return aba ? { abaAtiva: documentoId, modulo: moduloDaAba(aba.tipo) } : {}
        }),
      renomearAba: (documentoId, nome) =>
        set((s) => ({ abas: s.abas.map((a) => (a.documentoId === documentoId ? { ...a, nome } : a)) })),
      alternarPainel: (painel, aberto) =>
        set((s) => ({ paineis: { ...s.paineis, [painel]: aberto ?? !s.paineis[painel] } })),
      alternarMaximizado: () => set((s) => ({ maximizado: !s.maximizado })),
    }),
    {
      name: "gbenger-studio:estacao",
      version: 1,
      storage: createJSONStorage(() => {
        try {
          return window.localStorage
        } catch {
          // Navegação privada ou armazenamento bloqueado: a estação funciona, só não lembra.
          const memoria = new Map<string, string>()
          return {
            getItem: (k: string) => memoria.get(k) ?? null,
            setItem: (k: string, v: string) => void memoria.set(k, v),
            removeItem: (k: string) => void memoria.delete(k),
          }
        }
      }),
    },
  ),
)
