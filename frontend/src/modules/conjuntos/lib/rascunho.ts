/**
 * O rascunho da estrutura aberta e a gravação dele no projeto.
 *
 * O rascunho fica na memória das consultas e continua lá com a aba fechada. Gravar sai sozinho, pelo botão, pelo Ctrl+S,
 * ao trocar de tela e na volta da seção: tudo passa por ``gravarEstrutura``, uma gravação de cada vez por documento e
 * com a versão que o servidor devolveu, senão a segunda voltaria como conflito.
 */
import type { QueryClient } from "@tanstack/react-query"

import type { VinculoDeVariavel } from "@/lib/variaveis"
import { ErroDaApi, estruturaDaViga, gravarDocumento, obterDocumento } from "@/services/api"
import type { components } from "@/types/api"

import { conjuntoVazio, FORMATO, type Conjunto } from "./conjunto"
import { ajustarParametros } from "./parametrico"
import { FORMATO_V2, porticoVazio, type Portico } from "./portico"
import { vinculosDaViga, vinculosQueValem } from "./variaveis"

export type Rascunho = {
  versao: number; conjunto: Conjunto; portico: Portico; alterado: boolean; variaveis: Record<string, VinculoDeVariavel>
  /** Como vai a gravação do que mudou. "conflito": outra janela gravou antes, e quem decide é o usuário. */
  gravacao?: "salvando" | "falhou" | "conflito"
}

export const chaveDoRascunho = (documento: string) => ["rascunho-do-conjunto", documento]

export async function abrirRascunho(documento: string): Promise<Rascunho> {
  const doc = await obterDocumento(documento)
  const salvo = doc.conteudo as {
    formato?: string; conjunto?: Conjunto; portico?: Portico; variaveis?: Record<string, VinculoDeVariavel>
    modelo?: components["schemas"]["ModeloDaViga"]
  }
  // Viga de Vigas e eixos: vira estrutura (peças cortadas nas rótulas); ao salvar, grava como estrutura.
  if (!salvo.portico && salvo.modelo) {
    const portico = await estruturaDaViga(salvo.modelo)
    return { versao: doc.versao, conjunto: conjuntoVazio(), portico, alterado: false, variaveis: vinculosDaViga(salvo.variaveis ?? {}, portico) }
  }
  return {
    versao: doc.versao,
    conjunto: salvo.formato === FORMATO && salvo.conjunto ? salvo.conjunto : conjuntoVazio(),
    // Os nós em T já gravados ficam presos à peça (a âncora só vive no desenho).
    portico: salvo.portico?.formato === FORMATO_V2 ? ajustarParametros(null, salvo.portico) : porticoVazio(),
    alterado: false,
    variaveis: salvo.variaveis ?? {},
  }
}

/** A consulta do rascunho: depois de aberto, só muda por aqui (nunca é buscado de novo por cima do que se editou). */
export const consultaDoRascunho = (documento: string) => ({
  queryKey: chaveDoRascunho(documento), queryFn: () => abrirRascunho(documento), staleTime: Infinity, gcTime: Infinity,
})

const emCurso = new Map<string, Promise<void>>()

/** Grava o que mudou e ainda não foi. Com outra gravação no ar, espera por ela e grava o que tiver mudado depois. */
export function gravarEstrutura(consultas: QueryClient, documento: string): Promise<void> {
  const anterior = emCurso.get(documento) ?? Promise.resolve()
  const envio = anterior.catch(() => undefined).then(() => enviar(consultas, documento)).finally(() => {
    if (emCurso.get(documento) === envio) emCurso.delete(documento)
  })
  emCurso.set(documento, envio)
  return envio
}

async function enviar(consultas: QueryClient, documento: string) {
  const chave = chaveDoRascunho(documento)
  const atual = consultas.getQueryData<Rascunho>(chave)
  if (!atual?.alterado) return
  const situacao = (gravacao: Rascunho["gravacao"]) => consultas.setQueryData<Rascunho>(chave, (r) => r && { ...r, gravacao })
  situacao("salvando")
  const variaveis = vinculosQueValem(atual.portico, atual.variaveis)
  try {
    const { versao } = await gravarDocumento(documento, atual.versao, {
      formato: FORMATO, conjunto: atual.conjunto, portico: atual.portico, ...(Object.keys(variaveis).length ? { variaveis } : {}),
    })
    consultas.setQueryData<Rascunho>(chave, (depois) => depois && {
      ...depois, versao, gravacao: undefined,
      alterado: depois.conjunto !== atual.conjunto || depois.portico !== atual.portico || depois.variaveis !== atual.variaveis,
    })
  } catch (erro) {
    situacao(erro instanceof ErroDaApi && erro.status === 409 ? "conflito" : "falhou")
    throw erro
  }
  void consultas.invalidateQueries({ queryKey: ["projeto"] })
}

/** Outra janela gravou antes: fica o que está nesta tela, por cima da versão de lá. */
export async function ficarComEsta(consultas: QueryClient, documento: string): Promise<void> {
  const { versao } = await obterDocumento(documento)
  consultas.setQueryData<Rascunho>(chaveDoRascunho(documento), (r) => r && { ...r, versao, alterado: true, gravacao: undefined })
  await gravarEstrutura(consultas, documento)
}
