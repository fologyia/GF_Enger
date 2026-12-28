/** O rascunho da estrutura aberta e como ele é gravado no projeto (ver ``services/rascunho``). */
import type { QueryClient } from "@tanstack/react-query"

import type { VinculoDeVariavel } from "@/lib/variaveis"
import { estruturaDaViga, obterDocumento } from "@/services/api"
import { gravarRascunho, type Rascunho as Base, type TipoDeRascunho } from "@/services/rascunho"
import type { components } from "@/types/api"

import { conjuntoVazio, FORMATO, type Conjunto } from "./conjunto"
import { ajustarParametros } from "./parametrico"
import { FORMATO_V2, porticoVazio, type Portico } from "./portico"
import { vinculosDaViga, vinculosQueValem } from "./variaveis"

export type Rascunho = Base & { conjunto: Conjunto; portico: Portico; variaveis: Record<string, VinculoDeVariavel> }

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

export const ESTRUTURA: TipoDeRascunho<Rascunho> = {
  chave: chaveDoRascunho,
  conteudo: ({ conjunto, portico, variaveis }) => {
    const valem = vinculosQueValem(portico, variaveis)
    return { formato: FORMATO, conjunto, portico, ...(Object.keys(valem).length ? { variaveis: valem } : {}) }
  },
  partes: ["conjunto", "portico", "variaveis"],
}

export const gravarEstrutura = (consultas: QueryClient, documento: string) => gravarRascunho(consultas, ESTRUTURA, documento)
