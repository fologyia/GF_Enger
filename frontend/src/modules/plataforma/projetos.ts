/** O que se faz com um projeto (criar, renomear, guardar num arquivo, trazer de volta) e o que se sabe de cada um na lista. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"

import type { NomeDoDesenho } from "@/modules/inicio/desenhos"
import { DESENHOS as DAS_ESTRUTURAS } from "@/modules/inicio/casas/Estruturas"
import { DESENHOS as DOS_FLUIDOS } from "@/modules/inicio/casas/Fluidos"
import { rota as rotaDoGbCad, type PecaNaLista } from "@/modules/gbcad/modelo"
import { rota as rotaDasPecas, type EstudoNaLista } from "@/modules/pecas/modelo"
import { criarProjeto, exportarProjeto, importarProjeto, mensagemDoErro, renomearProjeto, type Projeto, type ResumoDeDocumento } from "@/services/api"
import { useProjetos } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"

import { texto } from "./ProjetoUI"
import { abrirPaginaDoProjeto, pedido, useCarteira, vistasProjeto, type Projetos } from "./projeto-consultas"

/** Cadastro, base técnica, variáveis, materiais e ligações: têm lugar próprio no menu do projeto e não são cálculos. */
const DO_PROJETO = new Set<string>(["project_data", "design_basis", "document_links", "variables", "project_materials"])
export const ehTrabalho = (d: Pick<ResumoDeDocumento, "tipo">) => !DO_PROJETO.has(d.tipo)

const DO_TIPO: Partial<Record<ResumoDeDocumento["tipo"], NomeDoDesenho>> = {
  formula: "engrenagem", drawing: "icamento", section: "secao", assembly: "trelica", beam: "viga", structural_model: "trelica",
  model_forces: "diagrama", model_reactions: "base", model_columns: "coluna", model_view: "trelica", load_cases: "viga", machine_part: "engrenagem",
  machine_fit: "eixo", bolted_joint: "parafuso", fatigue_check: "eixo", steel_fatigue: "viga", external_calc: "lista", linked_check: "coluna",
  steel_grating_stair: "viga", steel_tubular_joint: "trelica", steel_web_openings: "viga",
}

/** O desenho da ferramenta que fez o documento. */
export function desenhoDoTipo(tipo: ResumoDeDocumento["tipo"]): NomeDoDesenho {
  const ferramenta = vistasProjeto[tipo]?.split("/")[1] ?? ""
  return DO_TIPO[tipo] ?? DAS_ESTRUTURAS[ferramenta] ?? DOS_FLUIDOS[ferramenta] ?? "lista"
}

export interface ProjetoNaLista {
  id: string
  nome: string
  projeto: Projeto
  /** Os cálculos e desenhos, do último alterado ao mais antigo. */
  trabalhos: ResumoDeDocumento[]
  atualizadoEm: string
  /** A linha da carteira: situação, prazo, prioridade, cliente. Chega depois da lista. */
  linha: Record<string, unknown>
  foto?: string
}

export const ORDENS = ["alterado", "nome", "prazo", "prioridade"] as const
export type Ordem = (typeof ORDENS)[number]
const PRIORIDADES = ["Alta", "Média", "Baixa"]

export function ordenar(lista: readonly ProjetoNaLista[], ordem: Ordem): ProjetoNaLista[] {
  const recentes = (a: ProjetoNaLista, b: ProjetoNaLista) => b.atualizadoEm.localeCompare(a.atualizadoEm)
  const lugar = (p: ProjetoNaLista) => { const i = PRIORIDADES.indexOf(texto(p.linha.prioridade)); return i < 0 ? PRIORIDADES.length : i }
  const compara: Record<Ordem, (a: ProjetoNaLista, b: ProjetoNaLista) => number> = {
    alterado: recentes,
    nome: (a, b) => a.nome.localeCompare(b.nome, undefined, { numeric: true, sensitivity: "base" }) || recentes(a, b),
    // Sem prazo vai para o fim.
    prazo: (a, b) => (texto(a.linha.prazo) || "9999").localeCompare(texto(b.linha.prazo) || "9999") || recentes(a, b),
    prioridade: (a, b) => lugar(a) - lugar(b) || recentes(a, b),
  }
  return [...lista].sort(compara[ordem])
}

export const useEstruturas = () => useQuery({
  queryKey: ["projetos", "estruturas"], enabled: useMotivoDoModulo("modelo") === null, refetchOnMount: "always",
  queryFn: () => pedido<Projetos["EstruturaNaLista"][]>("/api/v1/modelo/structures", "GET"),
})

/** A foto de cada projeto: o 3D da estrutura dele ou, sem estrutura, a figura do último estudo de peça ou da última peça desenhada. */
export function useFotos(): (projetoId: string) => string | undefined {
  const estruturas = useEstruturas()
  const estudos = useQuery({
    queryKey: ["projetos", "figuras-das-pecas"], enabled: useMotivoDoModulo("pecas") === null, refetchOnMount: "always",
    queryFn: () => pedido<EstudoNaLista[]>(`${rotaDasPecas}/studies`, "GET"),
  })
  const desenhadas = useQuery({
    queryKey: ["projetos", "fotos-do-gbcad"], enabled: useMotivoDoModulo("gbcad") === null, refetchOnMount: "always",
    queryFn: () => pedido<PecaNaLista[]>(`${rotaDoGbCad}/parts`, "GET"),
  })
  const fotos = new Map<string, string>()
  for (const p of desenhadas.data ?? []) {
    if (p.tem_foto && p.resumo.lados_mm && !fotos.has(p.documento.projeto_id)) fotos.set(p.documento.projeto_id, `${rotaDoGbCad}/parts/${p.documento.id}/picture?v=${p.documento.versao}`)
  }
  const dosEstudos = new Set<string>()
  for (const { documento: d, figura } of estudos.data ?? []) {
    if (figura && !dosEstudos.has(d.projeto_id)) fotos.set(d.projeto_id, `${rotaDasPecas}/projects/${d.projeto_id}/${d.id}/picture?v=${d.versao}`)
    if (figura) dosEstudos.add(d.projeto_id)
  }
  for (const e of estruturas.data ?? []) if (e.foto) fotos.set(e.projeto_id, `/api/v1/modelo/structures/${e.projeto_id}/picture?v=${e.foto}`)
  return (id) => fotos.get(id)
}

export function useListaDeProjetos() {
  const projetos = useProjetos()
  const carteira = useCarteira()
  const foto = useFotos()
  const linhas = new Map((carteira.data?.projetos ?? []).map((l) => [texto(l.id), l]))
  const lista = (projetos.data ?? []).map((projeto): ProjetoNaLista => ({
    id: projeto.id, nome: projeto.nome, projeto, linha: linhas.get(projeto.id) ?? {}, foto: foto(projeto.id),
    trabalhos: projeto.documentos.filter(ehTrabalho).sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em)),
    atualizadoEm: projeto.documentos.reduce((ultimo, d) => (d.atualizado_em > ultimo ? d.atualizado_em : ultimo), projeto.atualizado_em),
  }))
  return { lista, carteira, carregando: projetos.isPending, erro: projetos.error }
}

/** Criar, importar e exportar: criado ou importado, o projeto já abre na página dele. */
export function useAcoesDeProjeto() {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const onError = (e: unknown) => avisar("erro", mensagemDoErro(e))
  const refazer = (id?: string) => Promise.all([["projetos"], ...(id ? [["projeto", id], ["painel-projeto", id]] : [])]
    .map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const criar = useMutation({
    mutationFn: (nome: string) => criarProjeto(nome), onError,
    onSuccess: (projeto) => {
      abrirPaginaDoProjeto(projeto.id)
      return refazer()
    },
  })
  const importar = useMutation({
    mutationFn: async (arquivo: File) => {
      let pacote: unknown
      try {
        pacote = JSON.parse(await arquivo.text())
      } catch {
        throw new Error(t("projects.invalidFile"))
      }
      return importarProjeto(pacote as Parameters<typeof importarProjeto>[0])
    },
    onError,
    onSuccess: async (r) => {
      avisar(r.avisos.length ? "alerta" : "ok", [t("projects.imported", { nome: r.projeto.nome }), ...r.avisos].join(" "))
      abrirPaginaDoProjeto(r.projeto.id)
      await refazer()
    },
  })
  const exportar = useMutation({
    mutationFn: ({ id }: { id: string; nome: string }) => exportarProjeto(id), onError,
    onSuccess: (pacote, { nome }) => {
      const link = document.createElement("a")
      link.href = URL.createObjectURL(new Blob([JSON.stringify(pacote, null, 1)], { type: "application/json" }))
      link.download = `${nome.replace(/[^\p{L}\p{N} ._-]+/gu, "_").trim() || "projeto"}.gbenger.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      avisar("ok", t("projects.exported", { nome, documentos: pacote.documentos.length, secoes: pacote.secoes.length }))
    },
  })
  const renomear = useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string }) => renomearProjeto(id, nome), onError,
    onSuccess: (projeto) => refazer(projeto.id),
  })
  return { criar, importar, exportar, renomear }
}
