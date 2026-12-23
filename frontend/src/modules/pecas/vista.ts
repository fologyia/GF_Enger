/** O arranjo da bancada: que parte dos dados está aberta e onde ficam os resultados. Fica guardado de um dia para o outro. */
import { create } from "zustand"
import { persist } from "zustand/middleware"

export const SECOES = ["arquivos", "escopo", "material", "rodadas", "criterios", "medicoes", "identificacao"] as const
export type Secao = (typeof SECOES)[number]

/** O tamanho de cada painel, em pixels: o que um painel solta vai todo para a peça. */
export const MEDIDAS = { dados: 340, lado: 540, baixo: 380 }
export type Medida = keyof typeof MEDIDAS

interface Vista {
  secao: Secao
  dados: boolean
  resultados: boolean
  /** Os resultados ao lado da peça ou embaixo dela. */
  lugar: "lado" | "baixo"
  /** Só a peça, com tudo recolhido; ao sair, volta o que estava aberto. */
  soPeca: boolean
  medidas: Record<Medida, number>
}

export const useVista = create<Vista>()(persist((): Vista => ({
  secao: "arquivos", dados: true, resultados: true, lugar: "lado", soPeca: false, medidas: MEDIDAS,
}), { name: "gbenger-studio:bancada-de-pecas", version: 1 }))

export const guardarMedida = (qual: Medida, px: number) => useVista.setState((s) => ({ medidas: { ...s.medidas, [qual]: px } }))

/** Mostra uma parte dos dados; pedir a que já está à vista recolhe o painel. */
export const mostrarSecao = (secao: Secao, alternar = false) => useVista.setState((s) =>
  alternar && s.dados && !s.soPeca && s.secao === secao ? { dados: false } : { secao, dados: true, soPeca: false })
export const mostrarDados = (dados: boolean) => useVista.setState(dados ? { dados, soPeca: false } : { dados })
export const mostrarResultados = (resultados: boolean) => useVista.setState(resultados ? { resultados, soPeca: false } : { resultados })
export const alternarSoPeca = () => useVista.setState((s) => {
  // Com os dois já recolhidos não há o que esconder: o botão traz tudo de volta.
  if (!s.soPeca && !s.dados && !s.resultados) return { dados: true, resultados: true }
  return { soPeca: !s.soPeca }
})

/** A parte dos dados em que está cada grupo (a âncora que as pendências citam). */
const DONA: Record<string, Secao> = {
  arquivos: "arquivos", escopo: "escopo", material: "material", criterios: "criterios", projeto: "criterios",
  linhas: "medicoes", regioes: "medicoes", identificacao: "identificacao",
}
export const secaoDa = (ancora: string): Secao => ancora.startsWith("rodada") ? "rodadas" : DONA[ancora] ?? "arquivos"
