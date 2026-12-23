/** Resultados do SolidWorks: tipos, consultas e formatação da tela (unidades internas: mm e MPa). */
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"

import { abrirCampo } from "@/components/cena-3d/campo"
import { idiomaAtual } from "@/idioma"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"

export const rota = "/api/v1/part-analysis"

type EstudoApi = Projetos["EstudoFea"]
export type Peca = Projetos["PecaDaRodada"]
export type Rodada = Projetos["Rodada"] & { arquivos: Projetos["ArquivoDoEstudo"][]; etapas: Projetos["Etapa"][]; pecas: Peca[] }
/** O estudo com as listas sempre presentes: no contrato elas são opcionais por terem valor padrão. */
export type Linha = Projetos["LinhaNaEspessura"]
export type Estudo = Omit<EstudoApi, "rodadas" | "nomes_das_faces" | "linhas"> & { rodadas: Rodada[]; nomes_das_faces: Record<string, string>; linhas: Linha[] }
export type Resultado = Projetos["ResultadoFea"]
export type VerificacaoDoPrograma = Projetos["VerificacaoDoPrograma"]
export type ResultadoDaRodada = Projetos["ResultadoDaRodada"]
export type Verificacao = Projetos["VerificacaoFea"]
export type FadigaDoSolid = Projetos["FadigaDoSolid"]
export type Arquivo = Projetos["ArquivoFea"]
export type Gravado = Projetos["FeaGravado"]
export type EstudoNaLista = Projetos["EstudoNaLista"]
export type Grandeza = Projetos["PedidoDeCampo"]["grandeza"]
/** Campos calculados de dois ciclos iguais: dependem da carga e da fase de cada etapa. */
export const DOS_CICLOS: Grandeza[] = ["regime", "deformacao_somada", "deformacao_volta"]
/** Campos do estudo de fadiga do SolidWorks: valem para o estudo inteiro, sem etapa. */
export const DA_FADIGA: Grandeza[] = ["fadiga_vida", "fadiga_dano", "fadiga_fator", "fadiga_biaxialidade"]
/** Neles o menor valor é o pior. */
export const MENOR_E_PIOR: Grandeza[] = ["fos", "fadiga_vida", "fadiga_fator"]
/** A rodada e a etapa descontadas do campo, na vista de diferença. */
export type Referencia = { rodada: string; etapa: number | null }
export type Status = Verificacao["status"] | "ALERTA"

export type Projeto = Projetos["CriteriosDoProjeto"]
export type Escopo = Required<Projetos["EscopoDoEstudo"]>
export type ModoDeFalha = NonNullable<Projetos["EscopoDoEstudo"]["modos"]>[number]
export type VinculoDeclarado = Projetos["VinculoDeclarado"]
export type PassoDoRoteiro = Projetos["PassoDoRoteiro"]
export type ModeloGravado = Projetos["ModeloGravado"]
export type ModeloDeEscopo = Projetos["ModeloDeEscopo"]
export type Aceite = Projetos["Aceite"]

export const escopoInicial = (): Escopo => ({
  peca: "", uso: "", combinacoes: "", modos: [], responsavel: "", justificativa_plastica: "", fadiga: "pendente", evidencia_da_fadiga: "",
  justificativa_da_fadiga: "", convergencia: false, fadiga_ligada: null,
})
export type RegiaoDeMalha = Projetos["RegiaoDeMalha"]
export type ParDeNos = Projetos["ParDeNos"]

/** C1 a C7 com os limites propostos no memorial da ferramenta (Rev. C). */
export const projetoInicial = (): Projeto => ({
  usar: false, peca: "Chave de contra-aperto", revisao: "Rev. C", pares: [], acomodacao_mm: 0.05, abertura_residual_mm: 3, sobrecarga: null, pino_diametro_mm: null, pino_fy_MPa: null,
  gama_q: 1.5, gama_a1: 1.1, entre_cantos_mm: null, boca_inicial_mm: null, engajamento_minimo: 5, prototipo: "pendente",
  evidencia_do_prototipo: "", equilibrio_pct: 5,
})

export const aEstudo = (e: EstudoApi): Estudo => ({
  ...e, nomes_das_faces: e.nomes_das_faces ?? {}, projeto: { ...projetoInicial(), ...e.projeto }, linhas: e.linhas ?? [],
  escopo: { ...escopoInicial(), ...e.escopo }, regioes_de_malha: e.regioes_de_malha ?? [],
  rodadas: (e.rodadas ?? []).map((r) => ({ ...r, arquivos: r.arquivos ?? [], etapas: r.etapas ?? [], pecas: r.pecas ?? [], vinculos_declarados: r.vinculos_declarados ?? [] })),
})

/** O modelo do SolidWorks, sem a extensão: é o nome do estudo até alguém dar outro. */
export const nomeDoModelo = (e: Estudo) => (e.rodadas[0]?.modelo ?? "").replace(/\.sld(prt|asm)$/i, "").trim()

export const estudoInicial = (): Estudo => ({
  nome: "", principal: "", rodadas: [], nomes_das_faces: {}, linhas: [],
  identificacao: { equipamento: "", componente: "", desenho: "", revisao: "", elaborado_por: "", verificado_por: "", observacoes: "" },
  material: { nome: "", E_MPa: 205000, nu: 0.29, fy_MPa: null, fu_MPa: null, Et_MPa: null, origem: "" },
  criterios: {
    fs_requerido: 1.5, limite_plastico_pct: 5, limite_deslocamento_mm: null, tolerancia_material_pct: 2,
    tolerancia_equilibrio_pct: 5, tolerancia_entre_malhas_pct: 5, raio_do_pico_mm: 5, ciclos_exigidos: null,
    limite_de_dano_pct: 100, fator_de_fadiga_requerido: null,
  },
  projeto: projetoInicial(),
  escopo: escopoInicial(), regioes_de_malha: [],
})

/** Aplica o modelo de escopo: troca o escopo, os critérios e os limites. Os pares de nós são da malha e ficam. */
export const aplicarModelo = (e: Estudo, m: ModeloGravado): Estudo => {
  const escopo = { ...escopoInicial(), ...m.modelo.escopo }
  const criterios = { ...estudoInicial().criterios, ...m.modelo.criterios }
  const projeto = { ...projetoInicial(), ...m.modelo.projeto, pares: [] }
  return { ...e, escopo, criterios, projeto: { ...projeto, pares: e.projeto.pares ?? [] },
    modelo: { ...m.modelo, id: m.id, escopo, criterios, projeto } }
}

/** O modelo que o estudo vira: o escopo, os critérios e os limites dele, sem os pares de nós. */
export const modeloDoEstudo = (e: Estudo, nome: string, revisao: string): ModeloDeEscopo => ({
  nome, revisao, descricao: "", escopo: e.escopo, criterios: e.criterios, projeto: { ...e.projeto, pares: [] },
})

/** Verificação informativa que não atende é alerta: não decide a conclusão. */
export const situacao = (v: Verificacao): Status => v.status === "FAIL" && !v.obrigatoria ? "ALERTA" : v.status

/** O texto depois de uma pausa na digitação. */
function useEstavel(texto: string): string {
  const [estavel, estabilizar] = useState(texto)
  useEffect(() => {
    const espera = window.setTimeout(() => estabilizar(texto), 400)
    return () => window.clearTimeout(espera)
  }, [texto])
  return estavel
}

/** A análise a cada pausa na digitação; enquanto a nova não chega, a antiga continua na tela. */
export function usePrevia(estudo: Estudo) {
  const chave = JSON.stringify({ estudo })
  const estavel = useEstavel(chave)
  const vazio = !estudo.rodadas.length
  const consulta = useQuery({
    queryKey: ["previa-fea", estavel],
    queryFn: () => pedido<Projetos["PreviaFea"]>(rota + "/preview", "POST", JSON.parse(estavel)),
    enabled: !vazio && estavel === chave, placeholderData: keepPreviousData, retry: false,
  })
  const pendente = !vazio && (estavel !== chave || consulta.isFetching)
  return { previa: vazio ? undefined : consulta.data, erro: pendente || vazio ? null : consulta.error, pendente }
}

type Forma = Pick<Projetos["CampoNaPeca"], "vertices" | "triangulos" | "faces" | "contorno" | "nomes_das_faces">

/** Formas já recebidas, pelo resumo que o servidor dá: trocar de etapa ou de campo não baixa a peça de novo. */
const formas = new Map<string, Forma>()

/** Pede o campo dizendo quais formas a tela já tem e completa a resposta com a guardada. */
export async function pedirCampo(corpo: object, usarGuardadas = true): Promise<Projetos["CampoNaPeca"]> {
  const r = await pedido<Projetos["CampoNaPeca"]>(rota + "/field", "POST", { ...corpo, geometrias: usarGuardadas ? [...formas.keys()] : [] })
  if (!r.geometria) return r
  const guardada = formas.get(r.geometria)
  if (r.geometria_repetida) {
    // Saiu da memória enquanto o pedido ia: pede com a forma.
    return guardada ? { ...r, ...guardada, geometria_repetida: false } : pedirCampo(corpo, false)
  }
  formas.delete(r.geometria)
  formas.set(r.geometria, { vertices: r.vertices, triangulos: r.triangulos, faces: r.faces, contorno: r.contorno, nomes_das_faces: r.nomes_das_faces })
  while (formas.size > 6) formas.delete(formas.keys().next().value!)
  return r
}

/** O campo do 3D. A chave leva só o que muda a figura: digitar a carga não baixa a malha de novo. */
export function useCampo(estudo: Estudo, chave: string, grandeza: Grandeza, etapa: number | null, completar: boolean, comparar: Referencia | null, pecas: string[],
  comDeslocamento: boolean) {
  const rodada = estudo.rodadas.find((r) => r.chave === chave)
  const corpo = {
    rodada: chave, grandeza, etapa, completar_pelo_fos: completar, comparar, pecas, com_deslocamento: comDeslocamento,
    estudo: {
      material: estudo.material,
      rodadas: estudo.rodadas.filter((r) => r === rodada || (rodada && r.chave === comparar?.rodada)).map((r) => ({
        chave: r.chave, nome: comparar ? r.nome : "", arquivos: r.arquivos, stl: r.stl, stl_nome: r.stl_nome, stl_unidade: r.stl_unidade, pecas: r.pecas,
        ...(DOS_CICLOS.includes(grandeza) && { analise: r.analise, etapas: r.etapas }),
      })),
    },
  }
  const estavel = useEstavel(JSON.stringify(corpo))
  const consulta = useQuery({
    queryKey: ["campo-fea", estavel],
    queryFn: () => pedirCampo(JSON.parse(estavel)),
    enabled: !!rodada?.arquivos.length && (JSON.parse(estavel) as { rodada: string }).rodada === chave, placeholderData: keepPreviousData, retry: false, staleTime: Infinity, gcTime: 60_000,
  })
  const campo = useMemo(() => consulta.data && abrirCampo(consulta.data), [consulta.data])
  return { campo, erro: consulta.error, pendente: consulta.isFetching }
}

const LIMITE_DO_ENVIO = 18 * 1024 * 1024

async function compactar(arquivo: File): Promise<File> {
  const fluxo = arquivo.stream().pipeThrough(new CompressionStream("gzip"))
  return new File([await new Response(fluxo).blob()], arquivo.name + ".gz")
}

/** Envia em lotes abaixo do limite do servidor; arquivo grande vai compactado. O STL vai por último: ele depende dos CSVs. */
export async function enviarArquivos(arquivos: File[], estudo: Estudo): Promise<Projetos["ArquivosEnviados"]> {
  const ordem = [...arquivos].sort((a, b) => Number(/\.stl$/i.test(a.name)) - Number(/\.stl$/i.test(b.name)))
  const lotes: File[][] = []
  let soma = Infinity
  for (const original of ordem) {
    const arquivo = original.size > 2 * 1024 * 1024 && !/\.zip$/i.test(original.name) ? await compactar(original) : original
    if (soma + arquivo.size > LIMITE_DO_ENVIO) { lotes.push([]); soma = 0 }
    lotes[lotes.length - 1]!.push(arquivo)
    soma += arquivo.size
  }
  const tudo: Projetos["ArquivosEnviados"] = { estudo, arquivos: [], recusados: [], avisos: [] }
  for (const lote of lotes) {
    const corpo = new FormData()
    for (const arquivo of lote) corpo.append("arquivos", arquivo)
    corpo.append("estudo", JSON.stringify(tudo.estudo))
    const r = await pedido<Projetos["ArquivosEnviados"]>(rota + "/files", "POST", corpo)
    tudo.estudo = r.estudo
    tudo.arquivos.push(...r.arquivos)
    tudo.recusados!.push(...(r.recusados ?? []))
    tudo.avisos!.push(...(r.avisos ?? []))
  }
  return tudo
}

export const numero = (v: number | null | undefined, casas = 1): string =>
  v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat(idiomaAtual(), { maximumFractionDigits: casas, minimumFractionDigits: casas, signDisplay: "negative" }).format(v)

export const porcento = (v: number | null | undefined, casas = 1): string => v == null ? "—" : `${numero(v, casas)} %`

/** Vida em ciclos: inteira até dez milhões, depois em potência de dez. */
export const ciclos = (v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(v)) return "—"
  if (v < 1e7) return numero(v, 0)
  const n = Math.floor(Math.log10(v) + 1e-9)
  return `${numero(v / 10 ** n, 1)}·10${[...String(n)].map((d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]).join("")}`
}

/** Demanda sobre limite. Passou de 999 %, o número exato não ajuda: a demanda e o limite estão ao lado. */
export const uso = (utilizacao: number | null | undefined): string =>
  utilizacao == null ? "—" : 100 * utilizacao >= 999.5 ? "> 999 %" : porcento(100 * utilizacao, 0)

export const casasDe = (grandeza: Grandeza): number =>
  grandeza.startsWith("tensao") || grandeza === "pressao_contato" || grandeza === "fadiga_dano" ? 1
    : grandeza === "fadiga_vida" ? 0 : grandeza === "fos" || grandeza === "fadiga_fator" ? 2 : 3

/** O valor de um campo no idioma da tela, sem a unidade. */
export const valorDoCampo = (v: number, grandeza: Grandeza): string => grandeza === "fadiga_vida" ? ciclos(v) : numero(v, casasDe(grandeza))

/** Valor de verificação com a unidade, com casas conforme o tamanho. */
export const medida = (v: number | null | undefined, unidade: string | undefined): string =>
  v == null ? "—" : `${numero(v, Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= (unidade === "%" ? 10 : 100) ? 1 : unidade === "%" ? 3 : 2)} ${unidade ?? ""}`.trim()
