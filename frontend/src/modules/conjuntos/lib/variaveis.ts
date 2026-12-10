/**
 * Os campos do conjunto desenhado que recebem variável do projeto ("=F_pino"): intensidade da força,
 * momento, distribuída e "resiste a". A chave é "<id do objeto>:<campo>"; cada campo sabe ler e
 * gravar o número na unidade da tela (o modelo guarda N e mm), o que deixa o "Atualizar" e a
 * limpeza ao salvar no mesmo lugar que o inspetor.
 */
import { vinculoDoCampo, type VinculoDeVariavel } from "@/lib/variaveis"

import { trocar, type Apoio, type Carga, type No, type Portico } from "./portico"

interface CampoComVariavel {
  unidade: string
  ler: (p: Portico, id: string) => number | null
  gravar: (p: Portico, id: string, v: number) => Portico
}

const carga = (p: Portico, id: string) => (p.cargas ?? []).find((c) => c.id === id)
const comCapacidade = (p: Portico, id: string): { lista: "apoios" | "nos"; obj: Apoio | No } | null => {
  const apoio = (p.apoios ?? []).find((a) => a.id === id)
  if (apoio) return { lista: "apoios", obj: apoio }
  const no = (p.nos ?? []).find((n) => n.id === id)
  return no ? { lista: "nos", obj: no } : null
}

/** Força: muda a intensidade e mantém a direção (para baixo, se ainda não tinha). */
export function comIntensidade(fx: number, fy: number, modulo: number): { fx: number; fy: number } {
  const ang = fx || fy ? Math.atan2(fy, fx) : -Math.PI / 2
  return { fx: Math.round(modulo * Math.cos(ang) * 1e6) / 1e6, fy: Math.round(modulo * Math.sin(ang) * 1e6) / 1e6 }
}

function resistencia(chave: "forca_N" | "momento_Nmm", fator: number): CampoComVariavel {
  return {
    unidade: chave === "forca_N" ? "kN" : "kN·m",
    ler: (p, id) => {
      const v = comCapacidade(p, id)?.obj.capacidade?.[chave]
      return v ? v / fator : null
    },
    gravar: (p, id, v) => {
      const alvo = comCapacidade(p, id)
      if (!alvo) return p
      const atual = alvo.obj.capacidade ?? { forca_N: null, momento_Nmm: null }
      const capacidade = { forca_N: atual.forca_N ?? null, momento_Nmm: atual.momento_Nmm ?? null, [chave]: v > 0 ? v * fator : null }
      return alvo.lista === "apoios"
        ? trocar<Apoio>(p, "apoios", id, { capacidade: capacidade.forca_N || capacidade.momento_Nmm ? capacidade : null })
        : trocar<No>(p, "nos", id, { capacidade: capacidade.forca_N || capacidade.momento_Nmm ? capacidade : null })
    },
  }
}

export const CAMPOS_COM_VARIAVEL: Record<string, CampoComVariavel> = {
  intensidade: {
    unidade: "kN",
    ler: (p, id) => {
      const c = carga(p, id)
      return c?.tipo === "forca" ? Math.hypot(c.fx ?? 0, c.fy ?? 0) / 1000 : null
    },
    gravar: (p, id, v) => {
      const c = carga(p, id)
      return c?.tipo === "forca" ? trocar<Carga>(p, "cargas", id, comIntensidade(c.fx ?? 0, c.fy ?? 0, v * 1000)) : p
    },
  },
  mz: {
    unidade: "kN·m",
    ler: (p, id) => {
      const c = carga(p, id)
      return c?.tipo === "momento" ? (c.mz ?? 0) / 1e6 : null
    },
    gravar: (p, id, v) => trocar<Carga>(p, "cargas", id, { mz: v * 1e6 }),
  },
  wi: {
    unidade: "kN/m",
    ler: (p, id) => {
      const c = carga(p, id)
      return c?.tipo === "distribuida" ? (c.wi ?? 0) : null
    },
    gravar: (p, id, v) => trocar<Carga>(p, "cargas", id, { wi: v }),
  },
  wf: {
    unidade: "kN/m",
    ler: (p, id) => {
      const c = carga(p, id)
      return c?.tipo === "distribuida" ? (c.wf ?? c.wi ?? 0) : null
    },
    gravar: (p, id, v) => trocar<Carga>(p, "cargas", id, { wf: v }),
  },
  resiste_forca: resistencia("forca_N", 1000),
  resiste_momento: resistencia("momento_Nmm", 1e6),
  // Componentes da força (as forças e axiais que vieram de Vigas e eixos) e o torque.
  fx: componente("fx"),
  fy: componente("fy"),
  t: {
    unidade: "kN·m",
    ler: (p, id) => {
      const c = carga(p, id)
      return c?.tipo === "torque" ? (c.t ?? 0) / 1e6 : null
    },
    gravar: (p, id, v) => trocar<Carga>(p, "cargas", id, { t: v * 1e6 }),
  },
}

function componente(eixo: "fx" | "fy"): CampoComVariavel {
  return {
    unidade: "kN",
    ler: (p, id) => {
      const c = carga(p, id)
      return c?.tipo === "forca" ? (c[eixo] ?? 0) / 1000 : null
    },
    gravar: (p, id, v) => trocar<Carga>(p, "cargas", id, { [eixo]: v * 1000 }),
  }
}

/**
 * Os vínculos de uma viga de Vigas e eixos ("<carga>:valor" e ":valor2") nas chaves da estrutura: a força
 * vira fy, a axial fx, o momento mz, o torque t e a distribuída wi e wf. Os que não batem caem ao salvar.
 */
export function vinculosDaViga(vinculos: Record<string, VinculoDeVariavel>, p: Portico): Record<string, VinculoDeVariavel> {
  const saida: Record<string, VinculoDeVariavel> = {}
  for (const [chave, vinculo] of Object.entries(vinculos)) {
    const k = chave.lastIndexOf(":")
    const id = chave.slice(0, k), campo = chave.slice(k + 1)
    const c = carga(p, id)
    if (!c) continue
    const novo = c.tipo === "distribuida" ? (campo === "valor2" ? "wf" : "wi")
      : campo !== "valor" ? null
        : c.tipo === "forca" ? ((c.fx ?? 0) !== 0 && (c.fy ?? 0) === 0 ? "fx" : "fy")
          : c.tipo === "momento" ? "mz" : "t"
    if (novo) saida[`${id}:${novo}`] = vinculo
  }
  return saida
}

export const chaveDoCampo = (id: string, campo: keyof typeof CAMPOS_COM_VARIAVEL) => `${id}:${campo}`

function partes(chave: string): [string, CampoComVariavel] | null {
  const k = chave.lastIndexOf(":")
  const campo = CAMPOS_COM_VARIAVEL[chave.slice(k + 1)]
  return k > 0 && campo ? [chave.slice(0, k), campo] : null
}

/** O número e a unidade de agora do campo da chave (null: o objeto ou o campo não existe mais). */
export function campoDaChave(p: Portico, chave: string): { valor: number | null; unidade: string } | null {
  const achado = partes(chave)
  return achado ? { valor: achado[1].ler(p, achado[0]), unidade: achado[1].unidade } : null
}

export function gravarNaChave(p: Portico, chave: string, valor: number): Portico {
  const achado = partes(chave)
  return achado ? achado[1].gravar(p, achado[0], valor) : p
}

/** Só os vínculos cujo campo ainda tem o número que veio da variável. */
export function vinculosQueValem(p: Portico, vinculos: Record<string, VinculoDeVariavel>): Record<string, VinculoDeVariavel> {
  return Object.fromEntries(Object.entries(vinculos).filter(([chave, v]) => {
    const campo = campoDaChave(p, chave)
    return !!campo && !!vinculoDoCampo(v, campo.valor, campo.unidade)
  }))
}
