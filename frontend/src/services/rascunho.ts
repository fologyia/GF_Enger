/**
 * O rascunho de um documento aberto e a gravação dele no projeto (Estruturas, Desenhar seção, Análise sobre desenho).
 *
 * O rascunho fica na memória das consultas e continua lá com a aba fechada. Gravar sai sozinho, pelo botão, pelo Ctrl+S,
 * ao trocar de tela e nas voltas entre módulos: tudo passa por ``gravarRascunho``, uma gravação de cada vez por documento
 * e com a versão que o servidor devolveu, senão a segunda voltaria como conflito.
 */
import type { QueryClient } from "@tanstack/react-query"

import { ErroDaApi, gravarDocumento, obterDocumento } from "./api"

export type Rascunho = {
  versao: number; alterado: boolean
  /** Como vai a gravação do que mudou. "conflito": outra janela gravou antes, e quem decide é o usuário. */
  gravacao?: "salvando" | "falhou" | "conflito"
}
export type TipoDeRascunho<R extends Rascunho> = {
  chave: (documento: string) => readonly unknown[]
  /** O que vai para o projeto. */
  conteudo: (rascunho: R) => Record<string, unknown>
  /** As partes que o usuário muda: trocada qualquer uma delas durante a gravação, falta gravar de novo. */
  partes: readonly (keyof R)[]
  /** Os documentos com rota própria: sem elas, valem as de qualquer documento do projeto. */
  gravar?: (documento: string, versao: number, conteudo: Record<string, unknown>) => Promise<{ versao: number }>
  ler?: (documento: string) => Promise<{ versao: number }>
}

const emCurso = new Map<string, Promise<void>>()

/** Grava o que mudou e ainda não foi. Com outra gravação no ar, espera por ela e grava o que tiver mudado depois. */
export function gravarRascunho<R extends Rascunho>(consultas: QueryClient, tipo: TipoDeRascunho<R>, documento: string): Promise<void> {
  const anterior = emCurso.get(documento) ?? Promise.resolve()
  const envio = anterior.catch(() => undefined).then(() => enviar(consultas, tipo, documento)).finally(() => {
    if (emCurso.get(documento) === envio) emCurso.delete(documento)
  })
  emCurso.set(documento, envio)
  return envio
}

async function enviar<R extends Rascunho>(consultas: QueryClient, tipo: TipoDeRascunho<R>, documento: string) {
  const chave = tipo.chave(documento)
  const atual = consultas.getQueryData<R>(chave)
  if (!atual?.alterado) return
  const situacao = (gravacao: Rascunho["gravacao"]) => consultas.setQueryData<R>(chave, (r) => r && { ...r, gravacao })
  situacao("salvando")
  try {
    const { versao } = await (tipo.gravar ?? gravarDocumento)(documento, atual.versao, tipo.conteudo(atual))
    consultas.setQueryData<R>(chave, (depois) => depois && {
      ...depois, versao, gravacao: undefined, alterado: tipo.partes.some((parte) => depois[parte] !== atual[parte]),
    })
  } catch (erro) {
    situacao(erro instanceof ErroDaApi && erro.status === 409 ? "conflito" : "falhou")
    throw erro
  }
  void consultas.invalidateQueries({ queryKey: ["projeto"] })
}

/** Outra janela gravou antes: fica o que está nesta tela, por cima da versão de lá. */
export async function ficarComEste<R extends Rascunho>(consultas: QueryClient, tipo: TipoDeRascunho<R>, documento: string): Promise<void> {
  const { versao } = await (tipo.ler ?? obterDocumento)(documento)
  consultas.setQueryData<R>(tipo.chave(documento), (r) => r && { ...r, versao, alterado: true, gravacao: undefined })
  await gravarRascunho(consultas, tipo, documento)
}
