/** Tipos, valores iniciais e consultas da tela de juntas aparafusadas (unidades internas: N, mm, MPa, N·mm). */
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { idiomaAtual } from "@/idioma"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"

export const rota = "/api/v1/machines/bolted-joints"
type JuntaApi = Projetos["Junta"]
export type Origem = NonNullable<Projetos["app__schemas__juntas__CasoDeCarga"]["origem"]>
/** A junta com as listas sempre presentes: o contrato as torna opcionais por terem valor padrão no servidor. */
export type Junta = Omit<JuntaApi, "membros" | "cargas" | "grupo"> & {
  membros: Membro[]; cargas: Carga[]; grupo: Omit<JuntaApi["grupo"], "parafusos"> & { parafusos: NonNullable<JuntaApi["grupo"]["parafusos"]> }
}
export type Resultado = Projetos["ResultadoDaJunta"]
export type Verificacao = Projetos["Verificacao"]
export type Catalogo = Projetos["CatalogoDeFixadores"]
export type Membro = Projetos["Membro"]
export type Carga = Projetos["app__schemas__juntas__CasoDeCarga"]
export type Gravada = Projetos["JuntaGravada"]

export const origemVazia: Origem = {
  modulo: "", documento_id: "", elemento: "", combinacao: "", sistema_de_eixos: "", sinal: "", ponto_de_referencia: "",
}

export const aJunta = (j: JuntaApi): Junta => ({
  ...j, membros: j.membros ?? [], cargas: j.cargas ?? [], grupo: { ...j.grupo, parafusos: j.grupo.parafusos ?? [] },
})

export const membroNovo = (n: number): Membro => ({
  nome: `Chapa ${n}`, tipo: "chapa", espessura_mm: 10, E_MPa: 207000, Sy_MPa: 250, Sut_MPa: 400, material: "",
  n_furos_na_secao: 1, fracao_da_carga: 1,
})

export const cargaNova = (n: number): Carga => ({
  nome: `Caso ${n}`, Fx_N: 0, Fy_N: 0, Fz_N: 0, Mx_Nmm: 0, My_Nmm: 0, Mz_Nmm: 0, ponto_x_mm: 0, ponto_y_mm: 0, ponto_z_mm: 0,
})

/** Junta de partida: M16 8.8, duas chapas e quatro parafusos, sem carga — o resultado dela é "incompleto", nunca "aprovado". */
export const juntaInicial = (): Junta => ({
  nome: "Junta aparafusada", fixador: { rosca: { familia: "iso_grossa", designacao: "M16x2" }, classe: "ISO 8.8", E_MPa: 207000 },
  membros: [membroNovo(1), membroNovo(2)], fixacao: "passante",
  pretensao: {
    metodo: "percentual_prova", fracao_prova: 0.75, K: 0.2, modelo_torque: "simplificado", mu_rosca: 0.15, mu_apoio: 0.15,
    semiangulo_perfil_deg: 30, dispersao_pct: 0, perda_pct: 0, origem_dos_dados: "",
  },
  rigidez: { metodo: "cones", semiangulo_deg: 30, material_empirico: "aco", fonte_fornecida: "" },
  grupo: {
    tipo: "retangular", nx: 2, ny: 2, sx_mm: 150, sy_mm: 120, n: 6, raio_mm: 100, angulo_inicial_deg: 0, passo_mm: 80,
    angulo_da_linha_deg: 0, centro_x_mm: 0, centro_y_mm: 0, parafusos: [],
  },
  cargas: [cargaNova(1)], atrito: { considerar: false, mu: 0.2, n_interfaces: 1 },
  cisalhamento: { planos: 1, rosca_no_plano: "auto", plano_apos_membro: 1, base_resistencia: "Sp", fator_cisalhamento: 0.577 },
  fadiga: { ativa: false, criterio: "goodman", asme_resistencia: "Sy" }, fs_requerido: 1.5, membros_rigidos: true,
  contato: { ativo: false, centro_x_mm: 0, centro_y_mm: 0 },
})

export function useCatalogoDeJuntas() {
  return useQuery({ queryKey: ["catalogo-juntas"], queryFn: () => pedido<Catalogo>(rota + "/catalog", "GET"), staleTime: Infinity })
}

/** A análise a cada pausa de 300 ms na digitação; enquanto a nova não chega, a antiga fica marcada como desatualizada. */
export function usePreviaDaJunta(junta: Junta) {
  const chave = JSON.stringify({ junta })
  const [estavel, estabilizar] = useState(chave)
  useEffect(() => {
    const espera = window.setTimeout(() => estabilizar(chave), 300)
    return () => window.clearTimeout(espera)
  }, [chave])
  const consulta = useQuery({
    queryKey: ["previa-juntas", estavel],
    queryFn: () => pedido<Resultado>(rota + "/preview", "POST", JSON.parse(estavel)),
    enabled: estavel === chave, placeholderData: keepPreviousData, retry: false,
  })
  const pendente = estavel !== chave || consulta.isFetching
  return { resultado: consulta.data, erro: pendente ? null : consulta.error, pendente }
}

export const numero = (v: number | null | undefined, casas = 3): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—"
  const grande = Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 1e-3)
  return new Intl.NumberFormat(idiomaAtual(), grande
    ? { notation: "scientific", maximumFractionDigits: casas }
    : { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : casas }).format(v)
}

export const percentual = (v: number | null | undefined): string => v == null ? "—" : `${numero(v * 100, 1)} %`

/** O campo numérico opcional do contrato: vazio vira `null`. */
export const opcional = (v: number | null | undefined): number | null => v ?? null
