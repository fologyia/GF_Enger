/**
 * Documentos do Montador abertos no Studio.
 *
 * O servidor faz a conta e devolve o estado da montagem (as letras com o padrão, os números que
 * seguem os blocos, a letra pedida) junto com o resultado; aqui fica a última versão de cada um.
 * Cada pedido cancela o anterior e a resposta atrasada é ignorada pelo número do pedido.
 *
 * Desfazer e refazer guardam o estado de antes de cada mudança de engenharia (60 passos, como o
 * histórico do original). Mover um bloco não entra no histórico de conta: só atualiza a posição.
 */
import { create } from "zustand"
import type { Viewport } from "@xyflow/react"

import { dadosDaFoto, type FotoDaMontagem } from "@/modules/formula-studio/lib/foto"
import { subfluxo } from "@/modules/formula-studio/lib/grafo"
import { vinculoDoCampo, type VinculoDeVariavel } from "@/lib/variaveis"
import { avaliar, ErroDaApi, gravarDocumento, obterDocumento } from "@/services/api"
import type { components } from "@/types/api"
import type { Acao, Avaliacao, ConteudoDeFormula, EstadoDaMontagem, ExtrasDaFolha, Grafo, OrigemNaAnalise, ReferenciaDeSecao } from "@/types/montador"

import { useMensagens } from "./mensagens"
import { useEstacao } from "./workspace"

export const LIMITE_DO_HISTORICO = 60

export interface DocumentoDeFormula {
  documentoId: string
  /** A parte do Montador (sólidos, fluidos, térmico ou processos), guardada no documento. */
  parte: string
  versao: number
  estado: EstadoDaMontagem | null
  avaliacao: Avaliacao | null
  assinaturaSalva: string | null
  calculando: boolean
  erro: string | null
  passado: EstadoDaMontagem[]
  futuro: EstadoDaMontagem[]
  gravando: boolean
  erroAoGravar: string | null
  /** Posições mudaram desde a última gravação (não muda a assinatura, mas precisa ser salvo). */
  posicoesPendentes: boolean
  selecao: string[]
  caminho: string[]
  destaque: string[] | null
  fotoA: FotoDaMontagem | null
  restauracoes: number
  vistasDaPrancheta: Record<string, { restauracao: number; viewport: Viewport }>
  referencias: Record<string, ReferenciaDeSecao>
  origem: OrigemNaAnalise | null
  /** Letras que recebem variável do projeto (chave da letra → vínculo). */
  variaveis: Record<string, VinculoDeVariavel>
  folha: ExtrasDaFolha
}

interface EstadoDosDocumentos {
  docs: Record<string, DocumentoDeFormula>
  carregar: (documentoId: string) => Promise<void>
  executar: (documentoId: string, acoes: Acao[], opcoes?: { historia?: boolean }) => Promise<Avaliacao | undefined>
  receber: (documentoId: string, avaliacao: Avaliacao) => void
  moverBlocos: (documentoId: string, grafo: Grafo) => void
  desfazer: (documentoId: string) => Promise<void>
  refazer: (documentoId: string) => Promise<void>
  selecionar: (documentoId: string, ids: string[]) => void
  guardarVista: (documentoId: string, nivel: string, restauracao: number, viewport: Viewport) => void
  navegar: (documentoId: string, caminho: string[]) => void
  destacar: (documentoId: string, ids: string[] | null) => void
  gravar: (documentoId: string, revisao?: string) => Promise<void>
  guardarA: (documentoId: string) => void
  esquecerA: (documentoId: string) => void
  /** Guarda (ou tira, com ``null``) o vínculo de um bloco com um documento de seção. */
  vincular: (documentoId: string, no: string, referencia: ReferenciaDeSecao | null) => void
  /** Guarda (ou tira) o vínculo de uma letra com as variáveis do projeto. */
  vincularVariavel: (documentoId: string, chave: string, vinculo: VinculoDeVariavel | null) => void
  /** A tabela de casos e a identificação da folha de fórmulas. */
  guardarNaFolha: (documentoId: string, extras: ExtrasDaFolha) => void
  definirOrigem: (documentoId: string, origem: OrigemNaAnalise | null) => void
  voltarParaA: (documentoId: string) => Promise<void>
}

const pedidos = new Map<string, { numero: number; controle: AbortController }>()

function vazio(documentoId: string): DocumentoDeFormula {
  return {
    documentoId,
    parte: "solidos",
    versao: 0,
    estado: null,
    avaliacao: null,
    assinaturaSalva: null,
    calculando: false,
    erro: null,
    passado: [],
    futuro: [],
    gravando: false,
    erroAoGravar: null,
    posicoesPendentes: false,
    selecao: [],
    caminho: [],
    destaque: null,
    fotoA: null,
    restauracoes: 0,
    vistasDaPrancheta: {},
    referencias: {},
    origem: null,
    variaveis: {},
    folha: {},
  }
}

/** Só os vínculos cuja letra ainda tem o número que veio da variável (desfazer ou digitar solta). */
function vinculosQueValem(doc: DocumentoDeFormula): Record<string, VinculoDeVariavel> {
  const resultado = doc.avaliacao?.resultado
  // Na folha o número também vale nas fórmulas que não respondem pela letra procurada.
  const campos: Record<string, { v: number | null; u: string; alvo: boolean }> = resultado?.folha
    ? Object.fromEntries(resultado.folha.variaveis.map((v) => [v.chave, { v: v.digitado, u: v.unidade, alvo: v.alvo }]))
    : resultado?.marcas.campos ?? {}
  return Object.fromEntries(Object.entries(doc.variaveis).filter(([chave, v]) => {
    const campo = campos[chave]
    return !!campo && !campo.alvo && !!vinculoDoCampo(v, campo.v, campo.u)
  }))
}

/** A parte do documento aberto (sólidos quando ainda não carregou). */
export const parteDe = (id: string): string => useFormulas.getState().docs[id]?.parte ?? "solidos"

export const precisaGravar = (d: DocumentoDeFormula | undefined): boolean =>
  !!d?.avaliacao && (d.posicoesPendentes || d.avaliacao.resultado.assinatura !== d.assinaturaSalva)

export const useFormulas = create<EstadoDosDocumentos>()((set, get) => {
  const mudar = (id: string, parcial: Partial<DocumentoDeFormula>) =>
    set((s) => ({ docs: { ...s.docs, [id]: { ...(s.docs[id] ?? vazio(id)), ...parcial } } }))

  async function pedir(
    id: string, estado: EstadoDaMontagem | null, acoes: Acao[],
    restauracao?: components["schemas"]["RestauracaoDoHistorico"],
  ) {
    const anterior = pedidos.get(id)
    anterior?.controle.abort()
    const numero = (anterior?.numero ?? 0) + 1
    const controle = new AbortController()
    pedidos.set(id, { numero, controle })
    mudar(id, { calculando: true, erro: null })
    try {
      const doc = get().docs[id]
      const avaliacao = await avaliar(estado ?? {}, acoes, doc?.assinaturaSalva ?? null, controle.signal, restauracao, doc?.parte)
      if (pedidos.get(id)?.numero !== numero) return // chegou atrasado
      get().receber(id, avaliacao)
      return avaliacao
    } catch (erro) {
      if (controle.signal.aborted) return
      mudar(id, { calculando: false, erro: erro instanceof Error ? erro.message : String(erro) })
    }
  }

  async function restaurar(id: string, operacao: "desfazer" | "refazer") {
    const doc = get().docs[id]
    if (!doc?.estado || doc.calculando) return
    const desfazendo = operacao === "desfazer"
    const destino = desfazendo ? doc.passado.at(-1) : doc.futuro[0]
    if (!destino) return
    const avaliada = await pedir(id, destino, [], {
      operacao, estado_anterior: doc.estado as unknown as Record<string, unknown>,
    })
    if (!avaliada) return
    mudar(id, {
      passado: desfazendo ? doc.passado.slice(0, -1) : [...doc.passado, doc.estado].slice(-LIMITE_DO_HISTORICO),
      futuro: desfazendo ? [doc.estado, ...doc.futuro] : doc.futuro.slice(1),
      posicoesPendentes: doc.posicoesPendentes || JSON.stringify(doc.estado.grafo) !== JSON.stringify(avaliada.estado.grafo),
    })
    const mensagem = avaliada.resultado.mensagem_do_historico
    if (mensagem) useMensagens.getState().avisar("info", mensagem)
  }

  return {
    docs: {},

    async carregar(id) {
      const atual = get().docs[id]
      if (atual?.estado || atual?.calculando) return
      mudar(id, { calculando: true })
      try {
        const doc = await obterDocumento(id)
        const conteudo = doc.conteudo as Partial<ConteudoDeFormula>
        mudar(id, {
          parte: conteudo.parte ?? "solidos",
          versao: doc.versao, assinaturaSalva: conteudo.assinatura ?? null, referencias: conteudo.referencias ?? {},
          origem: conteudo.origem ?? null, variaveis: conteudo.variaveis ?? {},
          folha: conteudo.folha ?? {},
        })
        if (conteudo.estado) {
          await pedir(id, conteudo.estado, [])
        } else if (conteudo.modo === "artigos") {
          await pedir(id, null, [{ acao: "folha", operacao: "nova" }])
        } else {
          // Documento novo: abre no primeiro modelo da parte, como a página original.
          await pedir(id, null, [])
        }
      } catch (erro) {
        mudar(id, { calculando: false, erro: erro instanceof Error ? erro.message : String(erro) })
      }
    },

    async executar(id, acoes, opcoes = {}) {
      const doc = get().docs[id]
      if (!doc?.estado) return
      const avaliada = await pedir(id, doc.estado, acoes)
      if (!avaliada) return
      if (opcoes.historia !== false && JSON.stringify(doc.estado) !== JSON.stringify(avaliada.estado)) {
        const passado = [...doc.passado, doc.estado].slice(-LIMITE_DO_HISTORICO)
        mudar(id, { passado, futuro: [] })
      }
      if (acoes.some((acao) => acao.acao === "modelo" || acao.acao === "limpar")) {
        mudar(id, { caminho: [], selecao: [], restauracoes: doc.restauracoes + 1 })
      }
      return avaliada
    },

    receber(id, avaliacao) {
      const doc = get().docs[id] ?? vazio(id)
      const caminho = subfluxo(avaliacao.estado.grafo, doc.caminho).conjuntos.map((n) => n.id)
      mudar(id, {
        estado: avaliacao.estado,
        avaliacao,
        calculando: false,
        erro: null,
        assinaturaSalva: avaliacao.assinatura_salva ?? doc.assinaturaSalva,
        caminho,
        selecao: caminho.length === doc.caminho.length ? doc.selecao : [],
      })
    },

    moverBlocos(id, grafo) {
      const doc = get().docs[id]
      if (!doc?.estado) return
      mudar(id, { estado: { ...doc.estado, grafo }, posicoesPendentes: true })
    },

    guardarA(id) {
      const doc = get().docs[id]
      if (!doc?.estado || doc.calculando) return
      mudar(id, { fotoA: { dados: structuredClone(dadosDaFoto(doc.estado)), hora: Date.now() } })
    },

    esquecerA(id) {
      mudar(id, { fotoA: null })
    },

    async voltarParaA(id) {
      const doc = get().docs[id]
      if (!doc?.estado || !doc.fotoA || doc.calculando || doc.gravando) return
      const estado = { ...doc.estado, ...structuredClone(doc.fotoA.dados), letras_por_no: null }
      const avaliada = await pedir(id, estado, [])
      if (!avaliada) return
      mudar(id, {
        passado: [...doc.passado, doc.estado].slice(-LIMITE_DO_HISTORICO),
        futuro: [],
        selecao: [],
        destaque: null,
        restauracoes: doc.restauracoes + 1,
        posicoesPendentes: doc.posicoesPendentes
          || JSON.stringify(doc.estado.grafo) !== JSON.stringify(avaliada.estado.grafo),
      })
    },

    desfazer: (id) => restaurar(id, "desfazer"),
    refazer: (id) => restaurar(id, "refazer"),

    guardarVista(id, nivel, restauracao, viewport) {
      const doc = get().docs[id]
      if (!doc || doc.restauracoes !== restauracao) return
      const anterior = doc.vistasDaPrancheta[nivel]
      if (anterior?.restauracao === restauracao && anterior.viewport.x === viewport.x
        && anterior.viewport.y === viewport.y && anterior.viewport.zoom === viewport.zoom) return
      mudar(id, { vistasDaPrancheta: { ...doc.vistasDaPrancheta, [nivel]: { restauracao, viewport } } })
    },

    selecionar(id, ids) {
      const atual = get().docs[id]?.selecao ?? []
      if (atual.length === ids.length && atual.every((x, i) => x === ids[i])) return
      mudar(id, { selecao: ids })
    },

    navegar(id, caminho) {
      mudar(id, { caminho, selecao: [] })
    },

    vincular(id, no, referencia) {
      const atuais = { ...(get().docs[id]?.referencias ?? {}) }
      if (referencia) atuais[no] = referencia
      else delete atuais[no]
      mudar(id, { referencias: atuais, posicoesPendentes: true })
    },

    vincularVariavel(id, chave, vinculo) {
      const atuais = { ...(get().docs[id]?.variaveis ?? {}) }
      if (vinculo) atuais[chave] = vinculo
      else delete atuais[chave]
      mudar(id, { variaveis: atuais, posicoesPendentes: true })
    },

    guardarNaFolha(id, extras) {
      mudar(id, { folha: { ...get().docs[id]?.folha, ...extras }, posicoesPendentes: true })
    },

    definirOrigem(id, origem) {
      mudar(id, { origem, posicoesPendentes: true })
    },

    destacar(id, ids) {
      mudar(id, { destaque: ids })
    },

    async gravar(id, revisao) {
      const doc = get().docs[id]
      if (!doc?.estado || !doc.avaliacao) return
      mudar(id, { gravando: true, erroAoGravar: null })
      const conteudo: ConteudoDeFormula = {
        formato: "gbenger-studio/documento-formula/v1",
        parte: doc.parte,
        estado: doc.estado,
        assinatura: doc.avaliacao.resultado.assinatura,
        referencias: doc.referencias,
        ...(doc.origem ? { origem: doc.origem } : {}),
        ...(Object.keys(doc.variaveis).length ? { variaveis: vinculosQueValem(doc) } : {}),
        ...(Object.keys(doc.folha).length ? { folha: doc.folha } : {}),
      }
      try {
        const gravado = await gravarDocumento(id, doc.versao, conteudo as unknown as Record<string, unknown>, revisao)
        mudar(id, {
          versao: gravado.versao,
          assinaturaSalva: conteudo.assinatura,
          gravando: false,
          posicoesPendentes: false,
        })
        // A situação da montagem passa a dizer "salvo": refaz a rodada sem mudar nada. Gravar só
        // posições não muda a assinatura, e então não há conta a refazer.
        if (doc.assinaturaSalva !== conteudo.assinatura) {
          await pedir(id, get().docs[id]?.estado ?? doc.estado, [])
        }
      } catch (erro) {
        const texto =
          erro instanceof ErroDaApi && erro.status === 409
            ? "O documento foi alterado em outra janela. Nada foi gravado: recarregue antes de salvar."
            : erro instanceof Error
              ? erro.message
              : String(erro)
        mudar(id, { gravando: false, erroAoGravar: texto })
      }
    },
  }
})

/** O documento aberto é uma folha de fórmulas de artigos, e não uma montagem. */
export const useNaFolha = () => {
  const aba = useEstacao((s) => s.abaAtiva)
  return useFormulas((s) => !!aba && s.docs[aba]?.estado?.modo === "artigos")
}

/** A parte (sólidos, fluidos, térmico...) da montagem aberta. */
export const useParteAberta = () => {
  const aba = useEstacao((s) => s.abaAtiva)
  return useFormulas((s) => (aba ? s.docs[aba]?.parte : undefined))
}
