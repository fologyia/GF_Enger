/** As áreas de trabalho: os retângulos da tela de entrada, com os módulos que cada uma junta. */
import { Box, Building2, Cog, Droplet, ScanSearch, Table2, Variable, type LucideIcon } from "lucide-react"

import type { AreaDeTrabalho, FerramentaDoModulo, ModuloDoCatalogo } from "@/services/api"
import type { Modulo } from "@/stores/workspace"

export interface AreaDoPrograma {
  id: AreaDeTrabalho
  Icone: LucideIcon
  cor: string
  /** Os módulos na ordem do trilho e da tela da área; um que não esteja aqui vai para o fim. */
  modulos: readonly string[]
  /** O que o retângulo cita: uma ferramenta ("módulo/ferramenta") ou um módulo inteiro, com quantas tem. */
  etiquetas: readonly string[]
  /** O que se faz na área, quando ela tem uma ferramenta só: chaves de texto. */
  dizeres?: readonly string[]
  /** As telas da área têm as ações delas: sem os menus de documento na barra do alto. */
  semMenus?: boolean
}

export const AREAS: readonly AreaDoPrograma[] = [
  {
    id: "estruturas_metalicas", Icone: Building2, cor: "var(--blue)", modulos: ["metalica", "cargas", "estruturas", "modelo", "analises"],
    etiquetas: ["metalica", "modelo", "cargas", "analises", "estruturas"],
  },
  {
    id: "maquinas", Icone: Cog, cor: "var(--warn)", modulos: ["maquinas", "calculo", "analises"],
    etiquetas: ["maquinas/assistente_cargas", "calculo/montador_formulas", "maquinas/juntas_aparafusadas",
      "maquinas/ajustes_e_tolerancias", "calculo/analise_sobre_desenho", "analises"],
  },
  {
    id: "pecas", Icone: ScanSearch, cor: "var(--rose)", modulos: ["pecas"], etiquetas: [], semMenus: true,
    dizeres: ["area.does.part3d", "area.does.partChecks", "area.does.partMesh", "area.does.partReport"],
  },
  {
    id: "gbcad", Icone: Box, cor: "var(--orange)", modulos: ["gbcad"], etiquetas: [], semMenus: true,
    dizeres: ["area.does.cadSketch", "area.does.cadSolid", "area.does.cadStep"],
  },
  { id: "fluidos_termica", Icone: Droplet, cor: "var(--teal)", modulos: ["fluidos", "termica"], etiquetas: ["fluidos", "termica"] },
  {
    id: "formulas", Icone: Variable, cor: "var(--purple)", modulos: ["formulas", "calculo"],
    etiquetas: ["formulas/formulas_de_artigos", "calculo/montador_formulas", "formulas/formulas_recebidas"],
  },
  {
    id: "calculos", Icone: Table2, cor: "var(--ok)", modulos: ["calculos"], etiquetas: [], semMenus: true,
    dizeres: ["area.does.quick", "area.does.study", "area.does.tables", "area.does.excel"],
  },
]

export const vistaDaArea = (id: AreaDeTrabalho): Modulo => `area:${id}`
export const areaDaVista = (vista: Modulo) => AREAS.find((a) => vista === vistaDaArea(a.id))

/** A área em que o módulo está agora: a que já estava aberta, se ele aparece nela, ou a primeira dele. */
export function areaDoModulo(modulo: Pick<ModuloDoCatalogo, "areas"> | undefined, aberta: string | null): AreaDoPrograma | undefined {
  const id = modulo?.areas.find((a) => a === aberta) ?? modulo?.areas[0]
  return AREAS.find((a) => a.id === id)
}

export function modulosDaArea(catalogo: readonly ModuloDoCatalogo[], area: AreaDoPrograma): ModuloDoCatalogo[] {
  const lugar = (m: ModuloDoCatalogo) => (area.modulos.includes(m.id) ? area.modulos.indexOf(m.id) : area.modulos.length + m.ordem)
  return catalogo.filter((m) => m.areas.includes(area.id)).sort((a, b) => lugar(a) - lugar(b))
}

/** A que mostra o que o módulo Fórmulas enviou: na tela da área, as fórmulas aparecem direto. */
export const ehRecebidas = (f: Pick<FerramentaDoModulo, "id">) => f.id.startsWith("formulas_recebidas")

/**
 * Os mais usados primeiro; enquanto não houver uso que chegue, completa com os de sempre, na ordem deles.
 */
export function maisUsados<T>(itens: readonly T[], chave: (item: T) => string, usos: Record<string, number>, deSempre: readonly string[], quantos: number): T[] {
  const lugar = (item: T) => {
    const i = deSempre.indexOf(chave(item))
    return i < 0 ? deSempre.length : i
  }
  return itens.filter((item) => usos[chave(item)] || deSempre.includes(chave(item)))
    .sort((a, b) => (usos[chave(b)] ?? 0) - (usos[chave(a)] ?? 0) || lugar(a) - lugar(b))
    .slice(0, quantos)
}

export const semAcento = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR")
/** Todas as palavras da busca aparecem no texto, sem ligar para acento e maiúscula. */
export const combina = (texto: string, busca: string) => {
  const limpo = semAcento(texto)
  return semAcento(busca).split(/\s+/).filter(Boolean).every((palavra) => limpo.includes(palavra))
}
