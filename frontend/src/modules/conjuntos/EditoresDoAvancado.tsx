/**
 * Editores das células do modo Avançado: no lugar de digitar código ("p=0;0 q=100;0",
 * "viga.esq", "ux uy rz", "1,5×F1, F2"), campos e listas. Cada editor monta o mesmo texto que
 * as funções `aplicar*` de `lib/conjunto.ts` já leem e conferem, então o modelo gravado é igual.
 */
import { Plus, X } from "lucide-react"
import { useState } from "react"

import { cx } from "@/components/ui"

import type { Conjunto } from "./lib/conjunto"

const CAMPO = "h-6 min-w-0 rounded border border-line bg-surface px-1 text-[12px]"
const fmt = (n: number) => String(n).replace(".", ",")

// ---------------------------------------------------------------- portas

interface Porta { nome: string; x: string; y: string }

export function lerPortas(texto: string): Porta[] {
  return texto.split(/\s+/).filter(Boolean).map((t) => {
    const m = /^([^=]+)=([^;]*);(.*)$/.exec(t)
    return m ? { nome: m[1]!, x: m[2]!, y: m[3]! } : { nome: t, x: "0", y: "0" }
  })
}

export const textoDasPortas = (portas: Porta[]) =>
  portas.filter((p) => p.nome.trim()).map((p) => `${p.nome.trim()}=${p.x.trim() || "0"};${p.y.trim() || "0"}`).join(" ")

/** As portas de uma peça (onde ela se liga às outras), uma por linha: nome, x e y em mm. */
export function EditorDePortas({ valor, trocar, id }: { valor: string; trocar: (v: string) => void; id: string }) {
  const portas = lerPortas(valor)
  const mudar = (k: number, parcial: Partial<Porta>) => {
    const novas = portas.map((p, j) => (j === k ? { ...p, ...parcial } : p))
    const texto = textoDasPortas(novas)
    if (texto !== valor) trocar(texto)
  }
  const usados = new Set(portas.map((p) => p.nome))
  let n = portas.length + 1
  while (usados.has(`p${n}`)) n++
  return (
    <div className="flex flex-wrap items-center gap-1" data-testid={`portas-${id}`}>
      {portas.map((p, k) => (
        <span key={`${k}-${p.nome}`} className="flex items-center gap-0.5 rounded border border-line bg-bg px-1 py-px">
          <input aria-label={`Nome da porta ${k + 1} de ${id}`} className={cx(CAMPO, "w-12")} defaultValue={p.nome}
            onBlur={(e) => e.target.value !== p.nome && mudar(k, { nome: e.target.value })} onKeyDown={enter} />
          <span className="text-[10.5px] text-muted">x</span>
          <input aria-label={`x da porta ${p.nome}`} className={cx(CAMPO, "w-12 text-right font-mono")} defaultValue={p.x}
            onBlur={(e) => e.target.value !== p.x && mudar(k, { x: e.target.value })} onKeyDown={enter} />
          <span className="text-[10.5px] text-muted">y</span>
          <input aria-label={`y da porta ${p.nome}`} className={cx(CAMPO, "w-12 text-right font-mono")} defaultValue={p.y}
            onBlur={(e) => e.target.value !== p.y && mudar(k, { y: e.target.value })} onKeyDown={enter} />
          <span className="text-[10.5px] text-muted">mm</span>
          <button type="button" aria-label={`Tirar a porta ${p.nome}`} className="text-muted hover:text-err"
            onClick={() => trocar(textoDasPortas(portas.filter((_, j) => j !== k)))}><X size={11} /></button>
        </span>
      ))}
      <button type="button" className="flex h-6 items-center gap-0.5 rounded px-1 text-[11px] text-accent hover:bg-surface"
        onClick={() => trocar(textoDasPortas([...portas, { nome: `p${n}`, x: "0", y: "0" }]))}>
        <Plus size={11} /> porta
      </button>
    </div>
  )
}

// ---------------------------------------------------------------- lados da ligação

/** Peça e porta de um lado da ligação; no lado b, também "o chão (solo)". */
export function EditorDeLado({ valor, trocar, conjunto, permitirSolo, rotulo, testId }: {
  valor: string; trocar: (v: string) => void; conjunto: Conjunto; permitirSolo?: boolean; rotulo: string; testId?: string
}) {
  const solo = permitirSolo && (!valor.trim() || valor.trim().toLowerCase() === "solo")
  const [instancia = "", porta = ""] = solo ? [] : valor.split(".")
  const comp = conjunto.instancias.find((i) => i.id === instancia)
  const portas = comp?.portas.map((p) => p.id) ?? []
  return (
    <span className="flex items-center gap-0.5" data-testid={testId}>
      <select aria-label={`${rotulo}: peça`} className={cx(CAMPO, "w-28")} value={solo ? "solo" : instancia}
        onChange={(e) => {
          if (e.target.value === "solo") return trocar("solo")
          const outra = conjunto.instancias.find((i) => i.id === e.target.value)
          trocar(`${e.target.value}.${outra?.portas[0]?.id ?? "p"}`)
        }}>
        {permitirSolo && <option value="solo">chão (solo)</option>}
        {!comp && !solo && <option value={instancia}>{instancia || "—"}</option>}
        {conjunto.instancias.map((i) => <option key={i.id} value={i.id}>{i.nome || i.id}</option>)}
      </select>
      {!solo && (
        <select aria-label={`${rotulo}: porta`} className={cx(CAMPO, "w-20")} value={porta}
          onChange={(e) => trocar(`${instancia}.${e.target.value}`)}>
          {!portas.includes(porta) && <option value={porta}>{porta || "—"}</option>}
          {portas.map((p) => <option key={p} value={p}>porta {p}</option>)}
        </select>
      )}
    </span>
  )
}

// ---------------------------------------------------------------- graus transferidos

const NO_PLANO = [["ux", "Fx"], ["uy", "Fy"], ["rz", "Mz"]] as const
const NO_ESPACO = [["uz", "Fz"], ["rx", "Mx"], ["ry", "My"]] as const

/** O que a ligação passa de uma peça à outra. "Padrão" deixa o tipo decidir (articulação: Fx e Fy). */
export function EditorDeGraus({ valor, trocar, testId }: { valor: string; trocar: (v: string) => void; testId?: string }) {
  const padrao = !valor.trim() || /^padr[ãa]o$/i.test(valor.trim())
  const marcados = new Set(padrao ? [] : valor.split(/[\s,]+/).filter(Boolean))
  const [espaco, definirEspaco] = useState(NO_ESPACO.some(([g]) => marcados.has(g)))
  const alternar = (g: string) => {
    const novos = new Set(marcados)
    if (novos.has(g)) novos.delete(g)
    else novos.add(g)
    const ordem = [...NO_PLANO, ...NO_ESPACO].map(([x]) => x).filter((x) => novos.has(x))
    trocar(ordem.length ? ordem.join(" ") : "padrão")
  }
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-[11.5px]" data-testid={testId}>
      <label className="flex items-center gap-0.5" title="O tipo da ligação decide o que passa">
        <input type="checkbox" checked={padrao} onChange={(e) => trocar(e.target.checked ? "padrão" : "ux uy")} /> do tipo
      </label>
      {!padrao && [...NO_PLANO, ...(espaco ? NO_ESPACO : [])].map(([g, r]) => (
        <label key={g} className="flex items-center gap-0.5" title={`${r}: ${g.startsWith("u") ? "força" : "momento"} em ${g.slice(1)}`}>
          <input type="checkbox" checked={marcados.has(g)} onChange={() => alternar(g)} /> {r}
        </label>
      ))}
      {!padrao && !espaco && (
        <button type="button" className="text-[10.5px] text-muted underline" onClick={() => definirEspaco(true)}>3D</button>
      )}
    </span>
  )
}

// ---------------------------------------------------------------- rigidez da mola

/** Só as molas têm rigidez: número e unidade. Aceita "200" ou "200 kN/mm" digitado. */
export function EditorDeRigidez({ valor, trocar, tipo, testId }: { valor: string; trocar: (v: string) => void; tipo: string; testId: string }) {
  if (tipo !== "mola_linear" && tipo !== "mola_rotacional") return <span className="text-[11px] text-muted">— (só mola)</span>
  const unidades = tipo === "mola_linear" ? ["kN/mm", "N/mm"] : ["kN·m/rad", "N·mm/rad"]
  const m = /^([-+\d.,eE]*)\s*(.*)$/.exec(valor.trim())
  const numero = m?.[1] ?? "", unidade = (m?.[2] || unidades[0])!
  return (
    <span className="flex items-center gap-0.5">
      <input key={valor} data-testid={testId} aria-label="Rigidez" className={cx(CAMPO, "w-16 text-right font-mono")} defaultValue={numero}
        placeholder="valor"
        onBlur={(e) => {
          const lido = /^([-+\d.,eE]+)\s*(.*)$/.exec(e.target.value.trim())
          const texto = lido ? `${lido[1]} ${lido[2]?.trim() || unidade}` : ""
          if (texto !== valor) trocar(texto)
        }} onKeyDown={enter} />
      <select aria-label="Unidade da rigidez" className={cx(CAMPO, "w-24")} value={unidade}
        onChange={(e) => trocar(`${numero || "0"} ${e.target.value}`)}>
        {(unidades.includes(unidade) ? unidades : [unidade, ...unidades]).map((u) => <option key={u}>{u}</option>)}
      </select>
    </span>
  )
}

// ---------------------------------------------------------------- parcelas do caso

/** "1,5×F1, F2" ↔ { F1: "1,5", F2: "1" }. */
export function lerParcelas(texto: string): Record<string, string> {
  const fatores: Record<string, string> = {}
  for (const parte of texto.split(/;|,(?=\s|\D)/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(?:([^×*x]+)\s*[×*x]\s*)?([A-Za-z_][A-Za-z0-9_.-]*)$/.exec(parte)
    if (m) fatores[m[2]!] = m[1]?.trim() ?? "1"
  }
  return fatores
}

export function textoDasParcelas(fontes: string[], fatores: Record<string, string>): string {
  return fontes.filter((f) => (fatores[f] ?? "").trim()).map((f) => {
    const v = fatores[f]!.trim()
    return v === "1" ? f : `${v}×${f}`
  }).join(", ")
}

/** O fator de cada carga neste caso: vazio = a carga não entra. */
export function EditorDeParcelas({ valor, trocar, conjunto, caso }: { valor: string; trocar: (v: string) => void; conjunto: Conjunto; caso: string }) {
  const fontes = conjunto.fontes.map((f) => f.id)
  const fatores = lerParcelas(valor)
  if (!fontes.length) return <span className="text-[11px] text-muted">Crie cargas na tabela acima.</span>
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid={`parcelas-${caso}`}>
      {fontes.map((f) => (
        <label key={f} className={cx("flex items-center gap-0.5 rounded border px-1", fatores[f] ? "border-accent/50 bg-accent-soft/40" : "border-line")}
          title={`Fator da carga ${f} neste caso (vazio: não entra)`}>
          <span className="font-mono text-[11px]">{f}</span>
          <span className="text-[10.5px] text-muted">×</span>
          <input aria-label={`Fator de ${f} no caso ${caso}`} className={cx(CAMPO, "w-10 text-right font-mono")} defaultValue={fatores[f] ? fmtFator(fatores[f]!) : ""}
            placeholder="—" key={`${f}-${fatores[f] ?? ""}`}
            onBlur={(e) => {
              const novos = { ...fatores, [f]: e.target.value.trim() }
              const texto = textoDasParcelas(fontes, novos)
              if (texto !== valor) trocar(texto)
            }} onKeyDown={enter} />
        </label>
      ))}
    </span>
  )
}

const fmtFator = (v: string) => (Number.isFinite(Number(v.replace(",", "."))) ? fmt(Number(v.replace(",", "."))) : v)

function enter(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") e.currentTarget.blur()
}
