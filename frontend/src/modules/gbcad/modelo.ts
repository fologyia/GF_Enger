/** A peça aberta: o rascunho, como ele se grava, e o que se cria de novo (peça, operação, arquivo STEP). */
import { create } from "zustand"
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware"

import { traduzir } from "@/idioma"
import { abrirDocumentoDoProjeto, pedido } from "@/modules/plataforma/projeto-consultas"
import { criarProjeto, type ResumoDeDocumento } from "@/services/api"
import type { Rascunho, TipoDeRascunho } from "@/services/rascunho"
import { useEstacao, type Modulo } from "@/stores/workspace"
import type { components } from "@/types/api"

import type { Esboco, Montada, Operacao, Plano } from "./motor/tipos"

type Esquemas = components["schemas"]
export type PecaNaLista = Esquemas["PecaNaLista"]
export type ResumoDaPeca = Esquemas["ResumoDaPeca"]
type PecaAberta = Omit<Esquemas["PecaAberta"], "peca"> & { peca: PecaGbCad }

export const rota = "/api/v1/gbcad"
export const VISTA_DO_DESENHO: Modulo = "ferramenta:gbcad/desenho_de_pecas"
export const ACEITOS = ".step,.stp"

/** O que fica gravado: as operações, na ordem em que a peça é feita. */
export interface PecaGbCad { formato: "gbcad/peca/v1"; operacoes: Operacao[]; proxima: number }

export type RascunhoDaPeca = Rascunho & {
  projeto: string
  nome: string
  peca: PecaGbCad
  resumo: ResumoDaPeca
  /** A imagem da lista. Vazia: vale a que já está gravada. */
  foto: string
  /** A peça mudou depois da última foto. */
  precisaFoto: boolean
}

const ler = (id: string) => pedido<PecaAberta>(`${rota}/parts/${id}`, "GET")

export const PECA: TipoDeRascunho<RascunhoDaPeca> = {
  chave: (id) => ["gbcad-peca", id],
  conteudo: ({ nome, peca, resumo, foto }) => ({ nome, peca, resumo, foto }),
  partes: ["nome", "peca", "resumo", "foto"],
  gravar: (id, versao, conteudo) => pedido<PecaAberta>(`${rota}/parts/${id}`, "PUT", { versao, ...conteudo }),
  ler,
}

/** Depois de aberta, a peça só muda pela tela: nunca é buscada de novo por cima do que se editou. */
export const consultaDaPeca = (id: string) => ({
  queryKey: PECA.chave(id), staleTime: Infinity, gcTime: Infinity,
  queryFn: async (): Promise<RascunhoDaPeca> => {
    const { documento, versao, peca, resumo } = await ler(id)
    return { versao, alterado: false, projeto: documento.projeto_id, nome: documento.nome, peca, resumo, foto: "", precisaFoto: false }
  },
})

/** O conteúdo de um STEP do projeto. `null`: ele não está mais guardado. */
export async function buscarArquivo(projeto: string, sha: string): Promise<ArrayBuffer | null> {
  const r = await fetch(`${rota}/projects/${projeto}/files/${sha}`)
  if (r.status === 404) return null
  if (!r.ok) throw new Error(traduzir("gbcad.fileError"))
  return r.arrayBuffer()
}

// A peça aberta nesta aba do navegador, por conta: a tela volta nela depois do F5.
const chave = () => `${useEstacao.persist.getOptions().name}:gbcad`
const tentar = <T,>(fazer: () => T): T | null => { try { return fazer() } catch { return null } }
const sessao: StateStorage = {
  getItem: () => tentar(() => window.sessionStorage.getItem(chave())),
  setItem: (_, valor) => void tentar(() => window.sessionStorage.setItem(chave(), valor)),
  removeItem: () => void tentar(() => window.sessionStorage.removeItem(chave())),
}
export const usePecaAberta = create<{ id: string | null }>()(persist((): { id: string | null } => ({ id: null }), {
  name: "gbcad", version: 1, skipHydration: true, storage: createJSONStorage(() => sessao),
}))
useEstacao.persist.onFinishHydration(() => void usePecaAberta.persist.rehydrate())

/** O projeto aberto ou, sem nenhum, um novo com o nome da peça. */
async function projetoDaPeca(nome: string): Promise<string> {
  const aberto = useEstacao.getState().projetoId
  if (aberto) return aberto
  const { id } = await criarProjeto(nome)
  useEstacao.getState().abrirProjeto(id)
  return id
}

const abrir = ({ documento }: PecaAberta) => abrirDocumentoDoProjeto(documento as ResumoDeDocumento)

export async function criarPeca(nome: string) {
  const projeto = await projetoDaPeca(nome)
  abrir(await pedido<PecaAberta>(`${rota}/projects/${projeto}/parts`, "POST", { nome }))
}

export async function enviarStep(projeto: string, arquivo: File) {
  const corpo = new FormData()
  corpo.append("arquivo", arquivo)
  return pedido<Esquemas["ArquivoDoGbCad"]>(`${rota}/projects/${projeto}/files`, "POST", corpo)
}

export const importada = (n: number, arquivo: Esquemas["ArquivoDoGbCad"]): Operacao =>
  ({ tipo: "step", id: `I${n}`, nome: "", suprimida: false, arquivo: arquivo.sha256, nome_do_arquivo: arquivo.nome })

/** Uma peça nova a partir de um STEP, com o nome do arquivo. */
export async function criarDoStep(arquivo: File) {
  const nome = arquivo.name.replace(/\.(step|stp)$/i, "") || traduzir("gbcad.newPartName")
  const projeto = await projetoDaPeca(nome)
  const guardado = await enviarStep(projeto, arquivo)
  abrir(await pedido<PecaAberta>(`${rota}/projects/${projeto}/parts`, "POST", { nome, peca: { operacoes: [importada(1, guardado)], proxima: 2 } }))
}

export const esbocoVazio = (): Esboco => ({ versao: 1, pontos: { O: [0, 0] }, curvas: [], restricoes: [], cotas: [], variaveis: [] })

/** Acrescenta uma extrusão ou um corte com o esboço por desenhar. */
export function comExtrusao(peca: PecaGbCad, corta: boolean, plano: Plano, esboco: Esboco, referencias: Extract<Operacao, { tipo: "extrusao" }>["referencias"]): { peca: PecaGbCad; id: string } {
  const id = `${corta ? "C" : "E"}${peca.proxima}`
  return { id, peca: { ...peca, proxima: peca.proxima + 1, operacoes: [...peca.operacoes, {
    tipo: "extrusao", id, nome: "", suprimida: false, corta, plano, esboco, referencias, fim: "distancia", distancia: 10, inverter: false,
  }] } }
}

export const trocarOperacao = (peca: PecaGbCad, id: string, troca: Partial<Operacao>): PecaGbCad =>
  ({ ...peca, operacoes: peca.operacoes.map((o) => (o.id === id ? { ...o, ...troca } as Operacao : o)) })

/** O nome da operação na árvore: o que a pessoa escreveu ou o tipo com o número dela. */
export function nomeDaOperacao(o: Operacao): string {
  if (o.nome) return o.nome
  if (o.tipo === "step") return o.nome_do_arquivo
  return `${traduzir(o.corta ? "gbcad.cut" : "gbcad.extrude")} ${o.id.slice(1)}`
}

export function resumoDe(m: Montada): ResumoDaPeca {
  const falhas = m.operacoes.filter((o) => o.falha).length
  if (!m.peca) return { lados_mm: null, volume_mm3: 0, faces: 0, corpos: 0, falhas }
  const { caixa: [a, b], volume, faces, corpos } = m.peca, seis = (x: number) => Number(x.toPrecision(6))
  return { lados_mm: [seis(b[0] - a[0]), seis(b[1] - a[1]), seis(b[2] - a[2])], volume_mm3: seis(volume), faces: faces.length, corpos, falhas }
}
