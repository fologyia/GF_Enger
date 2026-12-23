/**
 * O estudo que está na bancada e o documento gravado dele. Fica na aba do navegador, por conta: a tela volta como estava
 * depois do F5, da Análise de fadiga e das Juntas aparafusadas, gravada ou não.
 */
import { useMutation } from "@tanstack/react-query"
import { create } from "zustand"
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware"

import { traduzir } from "@/idioma"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"
import { useEstacao, type Modulo } from "@/stores/workspace"

import { aEstudo, enviarArquivos, estudoInicial, nomeDoModelo, type Estudo, type Gravado } from "./modelo"

export const VISTA_DA_BANCADA: Modulo = "ferramenta:pecas/resultados_solidworks"

interface EstudoAberto {
  /** Muda a cada estudo posto na bancada: a vista (campo, corte, peças à mostra) recomeça com ele. */
  vez: number
  projeto: string | null
  doc: Gravado | null
  nome: string
  /** O estudo da tela no momento da gravação, para saber se algo mudou depois. */
  como: string
  estudo: Estudo
  /** O que o último envio recusou ou avisou. */
  envio: Pick<Projetos["ArquivosEnviados"], "recusados" | "avisos"> | null
}

function tentar<T>(fazer: () => T): T | null {
  try {
    return fazer()
  } catch {
    // Armazenamento bloqueado ou cheio: a bancada funciona, só não lembra do estudo.
    return null
  }
}

const chave = () => `${useEstacao.persist.getOptions().name}:peca`
const sessao: StateStorage = {
  getItem: () => tentar(() => window.sessionStorage.getItem(chave())),
  setItem: (_, valor) => void tentar(() => window.sessionStorage.setItem(chave(), valor)),
  removeItem: () => void tentar(() => window.sessionStorage.removeItem(chave())),
}

const vazio = () => ({ projeto: null, doc: null, nome: "", como: "", estudo: estudoInicial(), envio: null })

export const useEstudoAberto = create<EstudoAberto>()(persist((): EstudoAberto => ({ vez: 0, ...vazio() }), {
  name: "peca", version: 1, skipHydration: true, storage: createJSONStorage(() => sessao),
  merge: (salvo, atual) => {
    const antes = salvo as Partial<EstudoAberto> | undefined
    return antes?.estudo ? { ...atual, ...antes, estudo: aEstudo(antes.estudo), envio: null } : atual
  },
}))
// A estação carrega com a conta no nome: só depois dela se sabe de quem é o estudo guardado nesta aba.
useEstacao.persist.onFinishHydration(() => void useEstudoAberto.persist.rehydrate())

/** O que se tira do estudo aberto: o documento só vale no projeto dele; em outro, a tela tem uma cópia a guardar. */
export function lerAberto(s: EstudoAberto, projetoId: string | null) {
  const titulo = s.nome.trim() || s.estudo.nome || nomeDoModelo(s.estudo) || traduzir("fea.defaultName")
  const mudou = !!s.doc && (s.como !== JSON.stringify(s.estudo) || titulo !== s.doc.documento.nome)
  const doc = s.projeto === projetoId ? s.doc : null
  return { estudo: s.estudo, doc, titulo, alterado: !!doc && mudou, porGuardar: s.estudo.rodadas.length > 0 && (mudou || !s.doc) }
}

export function useEstudoDaTela() {
  const projetoId = useEstacao((s) => s.projetoId)
  return lerAberto(useEstudoAberto(), projetoId)
}

export const mudarEstudo = (troca: (antes: Estudo) => Estudo) => useEstudoAberto.setState((s) => ({ estudo: troca(s.estudo) }))

/** Põe na bancada um estudo gravado, um recém-enviado ou nenhum: ela volta ao começo. */
export function abrirNaBancada(doc: Gravado | null, enviado?: Estudo) {
  const estudo = enviado ?? (doc ? aEstudo(doc.estudo) : estudoInicial())
  useEstudoAberto.setState((s) => ({
    ...vazio(), vez: s.vez + 1, estudo,
    ...(doc && { projeto: doc.documento.projeto_id, doc, nome: doc.documento.nome, como: JSON.stringify(estudo) }),
  }))
}

/** Pergunta antes de tirar da bancada um estudo com algo que ainda não foi guardado. */
export function podeTrocar(): boolean {
  const { titulo, porGuardar } = lerAberto(useEstudoAberto.getState(), useEstacao.getState().projetoId)
  return !porGuardar || window.confirm(traduzir("fea.discard", { nome: titulo }))
}

/** Envia os arquivos do SolidWorks e põe a leitura na bancada: num estudo novo ou junto do que já está aberto. */
export function useEnvio() {
  return useMutation({
    mutationFn: ({ arquivos, novo }: { arquivos: File[]; novo?: boolean }) =>
      enviarArquivos(arquivos, novo ? estudoInicial() : useEstudoAberto.getState().estudo),
    onSuccess: (r, { novo }) => {
      const estudo = aEstudo(r.estudo), envio = { recusados: r.recusados, avisos: r.avisos }
      if (novo && estudo.rodadas.length) abrirNaBancada(null, estudo)
      useEstudoAberto.setState(novo ? { envio } : { estudo, envio })
    },
  })
}
