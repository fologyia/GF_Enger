import type { ComponentType } from "react"

import type { Modulo } from "@/stores/workspace"

export interface TelaDaFerramenta {
  vista?: Modulo
  centro: ComponentType
  inspetor?: ComponentType
  inferior?: ComponentType
  explorador?: ComponentType
  comandos?: ComponentType
  /** Usa a largura toda, sem explorador, abas nem painéis: a tela tem as partes dela. */
  inteira?: boolean
  /** Com `inteira`: nem o trilho da área fica, porque a tela tem a faixa de botões dela no mesmo lugar. */
  semTrilho?: boolean
  /** Tela de projeto: a largura toda, com o menu do projeto no lugar do explorador. No passo a passo volta a lista das etapas. */
  doProjeto?: boolean
  /** Uma parte da ferramenta `de`, com endereço próprio: `ferramenta:modulo/<de>/<parte>`. */
  de?: string
}

type TelasDoModulo = Record<string, TelaDaFerramenta>

const pacotes = import.meta.glob<TelasDoModulo>("./*/modulo.tsx", { eager: true, import: "telas" })

const telas = Object.entries(pacotes).flatMap(([caminho, ferramentas]) => {
  const modulo = caminho.slice("./".length, -"/modulo.tsx".length)
  return Object.entries(ferramentas).map(([ferramenta, tela]) => ({
    ...tela, modulo, ferramenta: tela.de ?? ferramenta,
    vista: tela.vista ?? `ferramenta:${modulo}/${tela.de ? `${tela.de}/` : ""}${ferramenta}` as const,
  }))
})

export const telaDaVista = (vista: Modulo) => telas.find((tela) => tela.vista === vista)
export const telaDaFerramenta = (modulo: string, ferramenta: string) =>
  telas.find((tela) => tela.modulo === modulo && tela.ferramenta === ferramenta && !tela.de)

export const comandosDosModulos = telas.flatMap((tela) =>
  tela.comandos ? [{ id: tela.vista, modulo: tela.modulo, Comandos: tela.comandos }] : [])
