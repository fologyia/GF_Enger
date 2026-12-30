import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { create } from "zustand"

import { api, dados, type ResumoDeDocumento } from "@/services/api"
import { useEstacao, type Modulo } from "@/stores/workspace"
import type { components } from "@/types/api"

export type Projetos = components["schemas"]
export const parametros = (projetoId: string) => ({ path: { projeto_id: projetoId } })
export const rota = (projetoId: string, caminho: string) => `/api/v1/projects/${projetoId}/${caminho}`

export const vistasProjeto: Partial<Record<ResumoDeDocumento["tipo"], Modulo>> = {
  project_data: "ferramenta:plataforma/gestao_projetos", design_basis: "ferramenta:plataforma/base_tecnica",
  external_calc: "ferramenta:plataforma/calculos_manuais", document_links: "ferramenta:plataforma/painel_industrial/vinculos",
  linked_check: "ferramenta:plataforma/painel_industrial/vinculos",
  frame_loads: "ferramenta:cargas/cargas_esqueleto",
  open_wind: "ferramenta:cargas/vento_estrutura_aberta",
  building_wind: "ferramenta:cargas/vento_nbr6123",
  load_plan: "ferramenta:cargas/plano_cargas",
  load_cases: "ferramenta:cargas/casos_carga",
  floor_beam: "ferramenta:metalica/viga_de_piso",
  column_check: "ferramenta:metalica/flambagem_colunas",
  lateral_restraint: "ferramenta:metalica/contencao_lateral",
  project_materials: "ferramenta:plataforma/materiais_tecnicos",
  structural_model: "ferramenta:modelo/origem_do_modelo",
  model_forces: "ferramenta:modelo/esforcos_modelo",
  model_reactions: "ferramenta:modelo/reacoes_nas_bases",
  model_columns: "ferramenta:modelo/colunas_do_modelo",
  model_sensors: "ferramenta:modelo/sensores_do_modelo",
  model_view: "ferramenta:modelo/modelo_3d",
  model_bom: "ferramenta:modelo/lista_de_material",
  steel_frame_bracing: "ferramenta:metalica/contraventamento_estrutura",
  steel_grating_stair: "ferramenta:metalica/degrau_escada",
  steel_fixed_ladder: "ferramenta:metalica/escada_marinheiro",
  steel_member: "ferramenta:metalica/estruturas_aco",
  steel_web_forces: "ferramenta:metalica/forcas_localizadas",
  steel_monorail: "ferramenta:metalica/monovia",
  steel_composite: "ferramenta:metalica/viga_mista",
  steel_web_openings: "ferramenta:metalica/aberturas_alma",
  steel_purlins: "ferramenta:metalica/tercas",
  steel_connection: "ferramenta:metalica/ligacoes_estruturais",
  steel_bolts: "ferramenta:metalica/projeto_parafusos",
  steel_splice: "ferramenta:metalica/emenda_pilar",
  steel_moment_joint: "ferramenta:metalica/ligacao_rigida",
  steel_tubular_joint: "ferramenta:metalica/nos_tubulares",
  steel_brace_joint: "ferramenta:metalica/ligacao_contraventamento",
  steel_base_plate: "ferramenta:metalica/placa_de_base",
  steel_fatigue: "ferramenta:metalica/fadiga_estrutural",
  steel_fire: "ferramenta:metalica/incendio",
  machine_part: "ferramenta:maquinas/assistente_cargas",
  static_check: "ferramenta:analises/analise_estatica",
  mohr_check: "ferramenta:analises/circulo_mohr",
  fatigue_check: "ferramenta:analises/analise_fadiga",
  sensitivity_check: "ferramenta:analises/analise_sensibilidade",
  fea_study: "ferramenta:pecas/resultados_solidworks",
  gbcad_part: "ferramenta:gbcad/desenho_de_pecas",
  machine_fit: "ferramenta:maquinas/ajustes_e_tolerancias",
  bolted_joint: "ferramenta:maquinas/juntas_aparafusadas",
  pipe_network: "ferramenta:fluidos/rede_de_tubos",
  tanks_and_lines: "ferramenta:fluidos/tanques_e_linhas",
  closed_circuit: "ferramenta:termica/circuito_fechado",
  transient_heat: "ferramenta:termica/calor_no_tempo",
}

/** A página de um projeto: o resumo dele, com o menu do projeto ao lado. */
export const PAGINA_DO_PROJETO: Modulo = "ferramenta:plataforma/painel_industrial"

export function abrirPaginaDoProjeto(id: string, vista: Modulo = PAGINA_DO_PROJETO) {
  const estacao = useEstacao.getState()
  if (estacao.projetoId !== id) estacao.abrirProjeto(id)
  if (estacao.passoAPasso) estacao.definirPassoAPasso(false)
  estacao.irPara(vista)
}

export function useCarteira(responsavel = "") {
  return useQuery({
    queryKey: ["projetos", "carteira", responsavel],
    queryFn: () => dados(api.GET("/api/v1/projects/portfolio", { params: { query: { responsavel } } }), "project.readError"),
  })
}

export function usePainel(id: string | null) {
  return useQuery({
    queryKey: ["painel-projeto", id], enabled: !!id,
    queryFn: () => dados(api.GET("/api/v1/projects/{projeto_id}/dashboard", { params: parametros(id!) }), "project.readError"),
  })
}

export function useDadosTecnicos(id: string | null) {
  const params = parametros(id!)
  const base = useQuery({
    queryKey: ["base-tecnica", id], enabled: !!id,
    queryFn: () => dados(api.GET("/api/v1/projects/{projeto_id}/design-basis", { params }), "project.readError") as Promise<Projetos["VisaoDaBase"]>,
  })
  const grafo = useQuery({
    queryKey: ["vinculos-tecnicos", id], enabled: !!id,
    queryFn: () => dados(api.GET("/api/v1/projects/{projeto_id}/document-links", { params }), "project.readError"),
  })
  return { base, grafo }
}

/** Edições pequenas com o mesmo tratamento de erro e invalidação nas telas de projeto. */
export async function pedido<T = unknown>(caminho: string, metodo: string, corpo?: unknown): Promise<T> {
  const formulario = corpo instanceof FormData
  const response = await fetch(caminho, {
    method: metodo,
    headers: corpo !== undefined && !formulario ? { "Content-Type": "application/json" } : {},
    body: formulario ? corpo : corpo !== undefined ? JSON.stringify(corpo) : undefined,
  })
  if (response.status === 204) return undefined as T
  const valor: unknown = await response.json()
  return dados(Promise.resolve({
    data: response.ok ? valor as T : undefined,
    error: response.ok ? undefined : valor,
    response,
  }), "project.writeError")
}

export function useEdicaoProjeto(id: string, caminho: string) {
  const cliente = useQueryClient()
  return useMutation({
    mutationFn: ({ subrota, metodo, corpo }: { subrota: string; metodo: string; corpo?: unknown }) =>
      pedido(rota(id, subrota), metodo, corpo),
    onSuccess: async () => {
      await Promise.all([["projeto", id], ["projetos"], ["painel-projeto", id],
        ["vinculos-tecnicos", id], ["base-tecnica", id], ["calculos-externos", id], ["registros", id], ["materiais-do-projeto", id]]
        .map((queryKey) => cliente.invalidateQueries({ queryKey })))
    },
    mutationKey: [caminho, id],
  })
}

/** O documento que o explorador pediu numa tela com vários do mesmo tipo (as vigas de piso, por exemplo). */
export const useDocumentoPedido = create<{ id: string | null; pedir: (id: string | null) => void }>()((set) => ({
  id: null, pedir: (id) => set({ id }),
}))

/** Abre o documento pedido de fora (o explorador, o "Continuar") assim que ele estiver na lista da ferramenta. */
export function useAtenderPedido<T extends { documento: { id: string } }>(lista: readonly T[] | undefined, abrir: (doc: T) => void) {
  const { id, pedir } = useDocumentoPedido()
  useEffect(() => {
    const achado = id ? lista?.find((d) => d.documento.id === id) : undefined
    if (!achado) return
    pedir(null)
    abrir(achado)
  }, [id, lista])
}

export function abrirDocumentoDoProjeto(doc: Pick<ResumoDeDocumento, "id" | "tipo" | "nome" | "projeto_id">) {
  const estacao = useEstacao.getState()
  const vista = vistasProjeto[doc.tipo]
  if (vista) {
    useDocumentoPedido.getState().pedir(doc.id)
    if (estacao.projetoId !== doc.projeto_id) estacao.abrirProjeto(doc.projeto_id)
    estacao.irPara(vista)
  } else if (doc.tipo === "formula" || doc.tipo === "drawing" || doc.tipo === "section"
      || doc.tipo === "assembly" || doc.tipo === "beam" || doc.tipo === "variables") {
    estacao.abrirAba({ documentoId: doc.id, projetoId: doc.projeto_id, tipo: doc.tipo, nome: doc.nome })
  }
}
