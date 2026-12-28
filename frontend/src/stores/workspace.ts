/**
 * Estado da estação de trabalho: tema, módulo ativo, projeto aberto, documentos em abas e painéis.
 * Fica no navegador (localStorage) — é conveniência de quem usa, não dado de engenharia.
 */
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

export type Modulo = "overview" | "formula" | "drawing" | "section" | "assembly" | "beam" | "variables" | "library" | "documentation" | "settings"
  | "inicio" | `area:${string}` | `modulo:${string}` | `ferramenta:${string}`
/** Os módulos que abrem documentos em abas. */
export const MODULOS_DE_DOCUMENTO = ["formula", "drawing", "section", "assembly", "beam", "variables"] as const
export const deDocumento = (m: Modulo): m is Aba["tipo"] => (MODULOS_DE_DOCUMENTO as readonly string[]).includes(m)
export type Tema = "dark" | "light"
export const MODOS_DA_FORMULA = ["Modelo", "Resultados", "Exploração", "Memorial"] as const
export type ModoDaFormula = (typeof MODOS_DA_FORMULA)[number]
export const MODOS_DA_SECAO = ["Geometria", "Propriedades", "Análise", "Memorial"] as const
export type ModoDaSecao = (typeof MODOS_DA_SECAO)[number]
export const MODOS_DO_CONJUNTO = ["Montar", "Forças", "Avançado"] as const
export type ModoDoConjunto = (typeof MODOS_DO_CONJUNTO)[number]
/** Quanto cada cota foi arrastada na tela, para fora da peça (n) e ao longo dela (t), em pixels. */
export type CotasMovidas = Record<string, { n: number; t: number }>
type Vista = { modo?: ModoDaFormula; modoDaSecao?: ModoDaSecao; modoDoConjunto?: ModoDoConjunto; cotas?: CotasMovidas; abasDoPainel?: Partial<Record<ModoDaFormula, string>> }

/** Quem pediu a seção que está sendo desenhada (``volta_da_secao`` do original). */
export interface VoltaDaSecao {
  secao: string
  montagem: string
  no: string
  rotulo: string
  /** De onde veio o pedido: um bloco do Montador (padrão) ou uma peça de um conjunto. */
  origem?: "montador" | "conjunto"
}

export interface Aba {
  documentoId: string
  projetoId: string
  tipo: (typeof MODULOS_DE_DOCUMENTO)[number]
  nome: string
}

interface EstadoDaEstacao {
  tema: Tema
  modulo: Modulo
  /** O retângulo da tela de entrada em que se está: vale para o módulo que aparece em mais de um. */
  area: string | null
  /** Quantas vezes cada ferramenta (ou cálculo dela) foi aberta, para a lista das mais usadas. */
  usos: Record<string, number>
  projetoId: string | null
  abas: Aba[]
  abaAtiva: string | null
  /** O caderno de cálculo aberto. Ele não é de um projeto: por isso não é uma aba. */
  caderno: string | null
  paineis: { explorador: boolean; inspetor: boolean; inferior: boolean }
  maximizado: boolean
  /** A estrutura metálica passo a passo: o painel da esquerda mostra as etapas em vez das ferramentas do módulo. */
  passoAPasso: boolean
  vistas: Record<string, Vista>
  volta: VoltaDaSecao | null
  definirVolta: (volta: VoltaDaSecao | null) => void
  definirModo: (id: string, modo: ModoDaFormula) => void
  definirModoDaSecao: (id: string, modo: ModoDaSecao) => void
  definirModoDoConjunto: (id: string, modo: ModoDoConjunto) => void
  guardarCotas: (id: string, cotas: CotasMovidas) => void
  definirAbaDoPainel: (id: string, modo: ModoDaFormula, aba: string) => void
  definirTema: (tema: Tema) => void
  irPara: (modulo: Modulo) => void
  definirArea: (area: string) => void
  contarUso: (chave: string) => void
  abrirProjeto: (id: string | null) => void
  abrirCaderno: (id: string) => void
  abrirAba: (aba: Aba) => void
  fecharAba: (documentoId: string) => void
  ativarAba: (documentoId: string) => void
  renomearAba: (documentoId: string, nome: string) => void
  alternarPainel: (painel: keyof EstadoDaEstacao["paineis"], aberto?: boolean) => void
  alternarMaximizado: () => void
  definirPassoAPasso: (passoAPasso: boolean) => void
}

/** A viga (``beam``) abre em Estruturas, junto com o conjunto (``assembly``): uma ferramenta só. */
export const moduloDaAba = (tipo: Aba["tipo"]): Modulo => (tipo === "beam" ? "assembly" : tipo)
/** As abas que o módulo mostra. */
export const abasDoModulo = (modulo: Modulo): readonly string[] => (modulo === "assembly" ? ["assembly", "beam"] : [modulo])

/** A tela de um caderno de cálculo. */
export const VISTA_DO_CADERNO: Modulo = "ferramenta:calculos/cadernos"

/** Ferramentas que mudaram de módulo: a tela guardada e o favorito antigo abrem no lugar novo. */
export const MUDARAM: Readonly<Record<string, Modulo>> = {
  "ferramenta:calculo/formulas_de_artigos": "ferramenta:formulas/formulas_de_artigos",
  "ferramenta:analises/resultados_solidworks": "ferramenta:pecas/resultados_solidworks",
}

const CHAVE_DA_ESTACAO = "gbenger-studio:estacao"

export const useEstacao = create<EstadoDaEstacao>()(
  persist(
    (set) => ({
      tema: "dark",
      modulo: "inicio",
      area: null,
      usos: {},
      projetoId: null,
      abas: [],
      abaAtiva: null,
      caderno: null,
      paineis: { explorador: true, inspetor: true, inferior: true },
      maximizado: false,
      passoAPasso: false,
      definirTema: (tema) => set({ tema }),
      vistas: {},
      volta: null,
      definirVolta: (volta) => set({ volta }),
      definirModo: (id, modo) => set((s) => ({ vistas: { ...s.vistas, [id]: { ...s.vistas[id], modo } } })),
      definirModoDaSecao: (id, modoDaSecao) =>
        set((s) => ({ vistas: { ...s.vistas, [id]: { ...s.vistas[id], modoDaSecao } } })),
      definirModoDoConjunto: (id, modoDoConjunto) =>
        set((s) => ({ vistas: { ...s.vistas, [id]: { ...s.vistas[id], modoDoConjunto } } })),
      guardarCotas: (id, cotas) => set((s) => ({ vistas: { ...s.vistas, [id]: { ...s.vistas[id], cotas } } })),
      definirAbaDoPainel: (id, modo, aba) => set((s) => ({
        vistas: { ...s.vistas, [id]: { ...s.vistas[id], abasDoPainel: { ...s.vistas[id]?.abasDoPainel, [modo]: aba } } },
      })),
      irPara: (pedido) => set((s) => {
        // A tela de entrada, a dos projetos e a da área mostram tudo: o passo a passo só volta quando for pedido de novo.
        if (pedido === "inicio" || pedido === "overview") return { modulo: pedido, passoAPasso: false }
        if (pedido.startsWith("area:")) return { modulo: pedido, area: pedido.slice("area:".length), passoAPasso: false }
        if (!deDocumento(pedido)) return { modulo: pedido }
        const modulo = moduloDaAba(pedido)
        const tipos = abasDoModulo(modulo)
        const atual = s.abas.find((a) => a.documentoId === s.abaAtiva && tipos.includes(a.tipo) && a.projetoId === s.projetoId)
        const aba = atual ?? s.abas.findLast((a) => tipos.includes(a.tipo) && a.projetoId === s.projetoId)
        return { modulo, abaAtiva: aba?.documentoId ?? null }
      }),
      definirArea: (area) => set({ area }),
      contarUso: (chave) => set((s) => ({ usos: { ...s.usos, [chave]: (s.usos[chave] ?? 0) + 1 } })),
      abrirProjeto: (projetoId) => set({ projetoId }),
      abrirCaderno: (caderno) => set({ caderno, modulo: VISTA_DO_CADERNO, area: "calculos", passoAPasso: false }),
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
          if (s.abaAtiva !== documentoId) return { abas }
          const proxima = abas.at(-1)
          return {
            abas, abaAtiva: proxima?.documentoId ?? null,
            ...(proxima && deDocumento(s.modulo)
              ? { modulo: moduloDaAba(proxima.tipo), projetoId: proxima.projetoId } : {}),
          }
        }),
      ativarAba: (documentoId) =>
        set((s) => {
          const aba = s.abas.find((a) => a.documentoId === documentoId)
          return aba ? { abaAtiva: documentoId, modulo: moduloDaAba(aba.tipo), projetoId: aba.projetoId } : {}
        }),
      renomearAba: (documentoId, nome) =>
        set((s) => ({ abas: s.abas.map((a) => (a.documentoId === documentoId ? { ...a, nome } : a)) })),
      alternarPainel: (painel, aberto) =>
        set((s) => ({ paineis: { ...s.paineis, [painel]: aberto ?? !s.paineis[painel] } })),
      alternarMaximizado: () => set((s) => ({ maximizado: !s.maximizado })),
      definirPassoAPasso: (passoAPasso) => set({ passoAPasso }),
    }),
    {
      name: CHAVE_DA_ESTACAO,
      skipHydration: true,
      version: 4,
      // v2: Vigas e eixos entrou em Estruturas (o módulo "beam" não existe mais no trilho).
      // v3 e v4: Fórmulas de artigos e Resultados do SolidWorks ganharam módulo próprio (MUDARAM).
      migrate: (salvo, versao) => {
        const s = salvo as { modulo?: Modulo; usos?: Record<string, number> }
        if (versao < 2 && s?.modulo === "beam") s.modulo = "assembly"
        if (versao < 4 && s) {
          if (s.modulo) s.modulo = MUDARAM[s.modulo] ?? s.modulo
          if (s.usos) s.usos = Object.fromEntries(Object.entries(s.usos).map(([vista, vezes]) => [MUDARAM[vista] ?? vista, vezes]))
        }
        return s as EstadoDaEstacao
      },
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

let estacaoCarregada: string | undefined

export async function carregarEstacao(contaId?: string): Promise<boolean> {
  const nome = contaId ? `${CHAVE_DA_ESTACAO}:${contaId}` : CHAVE_DA_ESTACAO
  if (estacaoCarregada && estacaoCarregada !== nome) {
    window.location.reload()
    return false
  }
  estacaoCarregada = nome
  useEstacao.persist.setOptions({ name: nome })
  await useEstacao.persist.rehydrate()
  return true
}
