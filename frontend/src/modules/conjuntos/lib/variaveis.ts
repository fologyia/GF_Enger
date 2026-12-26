/**
 * Os campos do conjunto desenhado que recebem variável do projeto ("=F_pino", ou "vao = 3 m" para
 * criar uma na hora): as cargas e o "resiste a", e também o desenho — x e y dos nós, comprimento e
 * inclinação da peça, a distância das cargas e dos nós presos a uma peça —, os apoios, a seção à mão
 * e a flecha admissível. A chave é "<id do objeto>:<campo>" ("estrutura" para o que vale para a
 * estrutura toda); cada campo sabe ler e gravar o número na unidade da tela (o modelo guarda N e mm),
 * o que deixa o "Atualizar" e a limpeza ao salvar no mesmo lugar que o inspetor.
 */
import { vinculoDoCampo, type VinculoDeVariavel } from "@/lib/variaveis"

import { esticarPeca } from "./esticar"
import { ancoraDoS, unidadeDaAncora } from "./parametrico"
import {
  areaDeCisalhamento, comComplemento, comprimento, comRigidez, noPorId, secaoDigitada, trocar,
  type Apoio, type ApoioDistribuido, type Carga, type ComplementoDaSecao, type No, type Peca, type Portico,
} from "./portico"

interface CampoComVariavel {
  /** A unidade da tela; a da distância depende de onde se mede (mm, ou % do comprimento). */
  unidade: string | ((p: Portico, id: string) => string)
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

const no = (p: Portico, id: string) => noPorId(p, id)
const peca = (p: Portico, id: string) => (p.pecas ?? []).find((x) => x.id === id)
const apoio = (p: Portico, id: string) => (p.apoios ?? []).find((x) => x.id === id)
const base = (p: Portico, id: string) => (p.apoios_distribuidos ?? []).find((x) => x.id === id)
const r6 = (v: number) => Math.round(v * 1e6) / 1e6

/** Move o fim da peça para dar o comprimento `l` ou a inclinação `graus`, com o início parado. */
function pontaDaPeca(p: Portico, pc: Peca, l: number, graus: number): Portico {
  const a = noPorId(p, pc.no_i)!
  const rad = (graus * Math.PI) / 180
  return trocar<No>(p, "nos", pc.no_j, { x: r6(a.x + l * Math.cos(rad)), y: r6(a.y + l * Math.sin(rad)) })
}
const inclinacao = (p: Portico, pc: Peca) => {
  const a = noPorId(p, pc.no_i)!, b = noPorId(p, pc.no_j)!
  return r6((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI)
}

/** Número de um apoio (ângulo, rigidez da mola), com o fator da tela. */
function doApoio(chave: "angulo_graus" | "kx_N_mm" | "ky_N_mm" | "kr_Nmm_rad", unidade: string, fator = 1, minimo: number | null = 0): CampoComVariavel {
  return {
    unidade,
    ler: (p, id) => { const a = apoio(p, id); return a ? (a[chave] ?? 0) / fator : null },
    gravar: (p, id, v) => trocar<Apoio>(p, "apoios", id, { [chave]: minimo === null ? v * fator : Math.max(minimo, v * fator) }),
  }
}

/** Número de um apoio distribuído. `ler` dá o valor de agora (o fim vazio é o fim da peça). */
function daBase(unidade: string, ler: (p: Portico, d: ApoioDistribuido) => number | null,
  mudar: (d: ApoioDistribuido, v: number) => Partial<ApoioDistribuido>): CampoComVariavel {
  return {
    unidade,
    ler: (p, id) => { const d = base(p, id); return d ? ler(p, d) : null },
    gravar: (p, id, v) => { const d = base(p, id); return d ? trocar<ApoioDistribuido>(p, "apoios_distribuidos", id, mudar(d, v)) : p },
  }
}

/** A seção dada à mão (A, I, W): digitar solta a peça do catálogo e do documento de seção. */
function daSecao(chave: "area_mm2" | "inercia_mm4" | "modulo_resistente_mm3", unidade: string, fator: number): CampoComVariavel {
  return {
    unidade,
    ler: (p, id) => { const s = peca(p, id)?.secao; const v = s?.[chave]; return v ? v / fator : null },
    gravar: (p, id, v) => {
      const pc = peca(p, id)
      if (!pc || !(v > 0)) return p
      return trocar<Peca>(p, "pecas", id, { secao: secaoDigitada(pc.secao, { [chave]: v * fator }) })
    },
  }
}

/** O que a seção diz além de A, I e W: o outro eixo, o cortante e a torção. Zero apaga. */
function doComplemento(chave: "inercia_fora_mm4" | "constante_torcao_mm4" | "empenamento_mm6", unidade: string, fator: number): CampoComVariavel {
  return {
    unidade,
    ler: (p, id) => { const v = peca(p, id)?.secao?.complemento?.[chave]; return v ? v / fator : null },
    gravar: (p, id, v) => comDado(p, id, { [chave]: v > 0 ? v * fator : null }),
  }
}
const comDado = (p: Portico, id: string, parcial: Partial<ComplementoDaSecao>) => {
  const pc = peca(p, id)
  return pc ? trocar<Peca>(p, "pecas", id, { secao: comComplemento(pc.secao, parcial) }) : p
}

/** Distância de uma carga (ou de um nó preso) a partir de onde ela é medida; sem âncora, do início. */
const distancia: CampoComVariavel = {
  unidade: (p, id) => {
    const n = no(p, id)
    if (n) return unidadeDaAncora(n.sobre?.de ?? "inicio")
    const c = carga(p, id)
    return unidadeDaAncora(c && c.tipo !== "distribuida" ? c.ancora?.de ?? "inicio" : "inicio")
  },
  ler: (p, id) => {
    const n = no(p, id)
    if (n) return n.sobre ? n.sobre.d : null
    const c = carga(p, id)
    if (!c || c.tipo === "distribuida" || !c.peca) return null
    return c.ancora ? c.ancora.d : (c.s ?? 0)
  },
  gravar: (p, id, v) => {
    const n = no(p, id)
    if (n) return n.sobre ? trocar<No>(p, "nos", id, { sobre: { ...n.sobre, d: v } }) : p
    const c = carga(p, id)
    if (!c || c.tipo === "distribuida") return p
    return trocar<Carga>(p, "cargas", id, { ancora: { de: c.ancora?.de ?? "inicio", d: v } })
  },
}

/** Início ("a") ou fim ("b") do trecho da distribuída, medido de onde a âncora diz. */
function trecho(lado: "a" | "b"): CampoComVariavel {
  const chave = lado === "a" ? "ancora_a" : "ancora_b"
  const dist = (p: Portico, id: string) => { const c = carga(p, id); return c?.tipo === "distribuida" ? c : null }
  return {
    unidade: (p, id) => unidadeDaAncora(dist(p, id)?.[chave]?.de ?? (lado === "a" ? "inicio" : "fim")),
    ler: (p, id) => {
      const c = dist(p, id)
      const pc = c && peca(p, c.peca)
      if (!c || !pc) return null
      const l = comprimento(p, pc)
      const ancora = c[chave] ?? ancoraDoS(lado === "a" ? "inicio" : "fim", lado === "a" ? c.a ?? 0 : c.b ?? l, l)
      return ancora.d
    },
    gravar: (p, id, v) => {
      const c = dist(p, id)
      if (!c) return p
      const de = c[chave]?.de ?? (lado === "a" ? "inicio" : "fim")
      // "até" medido do fim com zero é a peça até o fim (b vazio).
      if (lado === "b" && de === "fim" && Math.abs(v) < 1e-9) return trocar<Carga>(p, "cargas", id, { b: null, ancora_b: null })
      const pc = peca(p, c.peca)
      return trocar<Carga>(p, "cargas", id, { [chave]: { de, d: v }, ...(lado === "b" && c.b == null && pc ? { b: comprimento(p, pc) } : {}) })
    },
  }
}

export const CAMPOS_COM_VARIAVEL: Record<string, CampoComVariavel> = {
  // O desenho: nós, medidas da peça e as distâncias das âncoras.
  x: { unidade: "mm", ler: (p, id) => no(p, id)?.x ?? null, gravar: (p, id, v) => trocar<No>(p, "nos", id, { x: v }) },
  y: { unidade: "mm", ler: (p, id) => no(p, id)?.y ?? null, gravar: (p, id, v) => trocar<No>(p, "nos", id, { y: v }) },
  comprimento: {
    unidade: "mm",
    ler: (p, id) => { const pc = peca(p, id); return pc && no(p, pc.no_i) && no(p, pc.no_j) ? r6(comprimento(p, pc)) : null },
    // Paramétrico: o fim anda e leva junto o que está além dele (ver lib/esticar); o que não fecha não muda nada.
    gravar: (p, id, v) => { const r = esticarPeca(p, id, v); return "erro" in r ? p : r },
  },
  inclinacao: {
    unidade: "°",
    ler: (p, id) => { const pc = peca(p, id); return pc && no(p, pc.no_i) && no(p, pc.no_j) ? inclinacao(p, pc) : null },
    gravar: (p, id, v) => { const pc = peca(p, id); return pc ? pontaDaPeca(p, pc, comprimento(p, pc), v) : p },
  },
  distancia,
  distancia_a: trecho("a"),
  distancia_b: trecho("b"),
  // A peça: seção à mão e o E.
  area: daSecao("area_mm2", "mm²", 1),
  inercia: daSecao("inercia_mm4", "cm⁴", 1e4),
  modulo_w: daSecao("modulo_resistente_mm3", "cm³", 1e3),
  inercia_fora: doComplemento("inercia_fora_mm4", "cm⁴", 1e4),
  torcao: doComplemento("constante_torcao_mm4", "cm⁴", 1e4),
  empenamento: doComplemento("empenamento_mm6", "cm⁶", 1e6),
  area_cisalhamento: {
    unidade: "mm²",
    ler: (p, id) => areaDeCisalhamento(peca(p, id)?.secao),
    gravar: (p, id, v) => comDado(p, id, { area_cisalhamento_mm2: v > 0 ? v : null, momento_estatico_mm3: null, espessura_mm: null }),
  },
  // De quanto em quanto a peça é travada fora do plano (zero = no comprimento todo).
  travamento: {
    unidade: "mm",
    ler: (p, id) => peca(p, id)?.travada_a_cada_mm ?? null,
    gravar: (p, id, v) => trocar<Peca>(p, "pecas", id, { travada_a_cada_mm: Math.max(0, v) }),
  },
  modulo_e: {
    unidade: "GPa",
    ler: (p, id) => { const pc = peca(p, id); return pc ? (pc.modulo_elasticidade_MPa ?? 200000) / 1000 : null },
    gravar: (p, id, v) => (v > 0 ? trocar<Peca>(p, "pecas", id, { modulo_elasticidade_MPa: v * 1000 }) : p),
  },
  // Os apoios.
  angulo: doApoio("angulo_graus", "°", 1, null),
  kx: doApoio("kx_N_mm", "N/mm"),
  ky: doApoio("ky_N_mm", "N/mm"),
  kr: doApoio("kr_Nmm_rad", "kN·m/rad", 1e6),
  // O apoio distribuído.
  base_a: daBase("mm", (_p, d) => d.a ?? 0, (_d, v) => ({ a: Math.max(0, v) })),
  base_b: daBase("mm", (p, d) => d.b ?? (() => { const pc = peca(p, d.peca); return pc ? r6(comprimento(p, pc)) : null })(), (_d, v) => ({ b: Math.max(0, v) })),
  base_k: daBase("N/mm²", (_p, d) => d.k_N_mm2, (d, v) => comRigidez(d, Math.max(0, v))),
  base_kt: daBase("N/mm²", (_p, d) => d.kt_N_mm2, (_d, v) => ({ kt_N_mm2: Math.max(0, v) })),
  base_largura: daBase("mm", (_p, d) => d.largura_mm ?? null, (_d, v) => ({ largura_mm: v > 0 ? v : null })),
  // A estrutura toda.
  limite_flecha: {
    unidade: "",
    ler: (p) => p.limite_flecha ?? 350,
    gravar: (p, _id, v) => (v > 0 ? { ...p, limite_flecha: v } : p),
  },
  // As cargas.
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

/** O ângulo da força (graus, −90 = para baixo), com a intensidade parada. */
CAMPOS_COM_VARIAVEL.angulo_forca = {
  unidade: "°",
  ler: (p, id) => {
    const c = carga(p, id)
    return c?.tipo === "forca" ? r6((Math.atan2(c.fy ?? 0, c.fx ?? 0) * 180) / Math.PI) : null
  },
  gravar: (p, id, v) => {
    const c = carga(p, id)
    if (c?.tipo !== "forca") return p
    const f = Math.hypot(c.fx ?? 0, c.fy ?? 0), r = (v * Math.PI) / 180
    return trocar<Carga>(p, "cargas", id, { fx: r6(f * Math.cos(r)), fy: r6(f * Math.sin(r)) })
  },
}
CAMPOS_COM_VARIAVEL.excentricidade = {
  unidade: "mm",
  ler: (p, id) => { const c = carga(p, id); return c?.tipo === "forca" ? c.excentricidade_mm ?? null : null },
  gravar: (p, id, v) => trocar<Carga>(p, "cargas", id, { excentricidade_mm: v || null }),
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
  if (!achado) return null
  const [id, campo] = achado
  return { valor: campo.ler(p, id), unidade: typeof campo.unidade === "function" ? campo.unidade(p, id) : campo.unidade }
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
