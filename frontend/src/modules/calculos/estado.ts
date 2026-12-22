/**
 * O caderno aberto. Cada mudança guarda o passo para desfazer e, parado um instante, vai para o servidor.
 * O salvamento é um de cada vez, com a versão que o servidor devolveu: duas janelas não se atropelam.
 */
import { create } from "zustand"

import { ErroDaApi } from "@/services/api"

import { abrirCaderno, lerConteudo, salvarCaderno, type CadernoGuardado, type Conteudo, type Resumo } from "./dados"

export type Situacao = "salvo" | "mudou" | "salvando" | "falhou" | "conflito"
interface Aberto { id: string; nome: string; pasta: string; versao: number }
interface Estado {
  aberto: Aberto | null
  conteudo: Conteudo
  /** Como estava ao abrir, para mostrar o que cada resultado mudou. */
  referencia: Conteudo
  passado: Conteudo[]
  futuro: Conteudo[]
  situacao: Situacao
  carregar: (c: CadernoGuardado) => void
  abrir: (id: string) => Promise<void>
  fechar: () => void
  /** `junta`: mudanças seguidas com o mesmo nome (arrastar um valor) são um passo só de desfazer. */
  mudar: (f: (c: Conteudo) => Conteudo, junta?: string) => void
  identificar: (m: Partial<Pick<Aberto, "nome" | "pasta">>) => void
  desfazer: () => void
  refazer: () => void
  compararDaqui: () => void
}

const VAZIO: Conteudo = { contas: [], blocos: [] }
const PASSOS = 200, ESPERA = 700
let relogio: number | undefined, enviando = false, ultimaJunta: { nome: string; quando: number } | undefined
/** Quem escreve o resumo que aparece na lista: a tela, que tem as contas feitas. */
let resumir: { id: string; f: () => Resumo | null } | undefined
export const definirResumo = (id: string, f: () => Resumo | null) => { resumir = { id, f } }

export const useCaderno = create<Estado>()((set, get) => {
  const agendar = (espera = ESPERA) => { window.clearTimeout(relogio); relogio = window.setTimeout(() => void salvarAgora(), espera) }
  const mudou = (parcial: Partial<Estado>) => { set({ ...parcial, situacao: "mudou" }); agendar() }
  return {
    aberto: null, conteudo: VAZIO, referencia: VAZIO, passado: [], futuro: [], situacao: "salvo",
    carregar(c) {
      window.clearTimeout(relogio)
      const conteudo = lerConteudo(c.conteudo)
      ultimaJunta = undefined
      set({ aberto: { id: c.id, nome: c.nome, pasta: c.pasta, versao: c.versao }, conteudo, referencia: conteudo, passado: [], futuro: [], situacao: "salvo" })
    },
    async abrir(id) {
      await salvarAgora()
      get().carregar(await abrirCaderno(id))
    },
    fechar() {
      void salvarAgora().then(() => { if (get().situacao === "salvo") set({ aberto: null, conteudo: VAZIO, referencia: VAZIO, passado: [], futuro: [] }) })
    },
    mudar(f, junta) {
      const antes = get().conteudo, depois = f(antes)
      if (depois === antes) return
      const agora = Date.now(), segue = !!junta && ultimaJunta?.nome === junta && agora - ultimaJunta.quando < 1500
      ultimaJunta = junta ? { nome: junta, quando: agora } : undefined
      mudou({ conteudo: depois, futuro: [], ...(segue ? {} : { passado: [...get().passado, antes].slice(-PASSOS) }) })
    },
    identificar(m) { const { aberto } = get(); if (aberto) mudou({ aberto: { ...aberto, ...m } }) },
    desfazer() { const { passado, futuro, conteudo } = get(), antes = passado.at(-1); ultimaJunta = undefined; if (antes) mudou({ conteudo: antes, passado: passado.slice(0, -1), futuro: [conteudo, ...futuro] }) },
    refazer() { const { passado, futuro, conteudo } = get(), [depois] = futuro; ultimaJunta = undefined; if (depois) mudou({ conteudo: depois, passado: [...passado, conteudo], futuro: futuro.slice(1) }) },
    compararDaqui: () => set((s) => ({ referencia: s.conteudo })),
  }
})

/** Grava o que mudou. Se algo mudar durante o envio, grava de novo em seguida. */
export async function salvarAgora(): Promise<void> {
  const { aberto, conteudo, situacao } = useCaderno.getState()
  window.clearTimeout(relogio)
  if (!aberto || enviando || (situacao !== "mudou" && situacao !== "falhou")) return
  enviando = true
  useCaderno.setState({ situacao: "salvando" })
  try {
    const { versao } = await salvarCaderno(aberto.id, { nome: aberto.nome, pasta: aberto.pasta, versao: aberto.versao, resumo: resumir?.id === aberto.id ? resumir.f() : null, conteudo })
    useCaderno.setState((s) => (s.aberto?.id === aberto.id ? { aberto: { ...s.aberto, versao }, situacao: s.situacao === "salvando" ? "salvo" : s.situacao } : {}))
  } catch (erro) {
    const conflito = erro instanceof ErroDaApi && erro.status === 409
    useCaderno.setState({ situacao: conflito ? "conflito" : "falhou" })
    // Sem conexão: tenta de novo daqui a pouco, sem perder o que está na tela.
    if (!conflito) relogio = window.setTimeout(() => void salvarAgora(), 6000)
    return
  } finally {
    enviando = false
  }
  if (useCaderno.getState().situacao === "mudou") return salvarAgora()
}

/** Outra janela salvou antes: fica o que está nesta tela, por cima da versão de lá. */
export async function ficarComEsta(): Promise<void> {
  const { aberto } = useCaderno.getState()
  if (!aberto) return
  const { versao } = await abrirCaderno(aberto.id)
  useCaderno.setState((s) => (s.aberto?.id === aberto.id ? { aberto: { ...s.aberto, versao }, situacao: "mudou" } : {}))
  await salvarAgora()
}
