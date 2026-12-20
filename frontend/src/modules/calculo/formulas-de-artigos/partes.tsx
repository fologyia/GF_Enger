/** O que as abas do resultado da folha têm em comum. */
import type { useFolha } from "@/modules/formula-studio/contexto"
import { useMensagens } from "@/stores/mensagens"
import type { VariavelDaFolha } from "@/types/montador"

import { lerNumero } from "./lib/digitar"

export type Folha = NonNullable<ReturnType<typeof useFolha>>
export const CELULA = "border-t border-line px-2 py-1"
export const CAMPO = "h-7 w-24 rounded border border-line bg-surface px-1.5 text-right font-mono text-[12px]"

export const numero = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { maximumSignificantDigits: 5, useGrouping: false })
export const comUnidade = (nome: string, unidade: string) => unidade ? `${nome} (${unidade})` : nome

/** As letras que se digitam e não são o que a folha procura. */
export const entradas = (variaveis: VariavelDaFolha[]) =>
  variaveis.filter((v) => !v.alvo && (v.papel === "entrada" || (v.papel === "resultado" && v.digitado !== null)))

export const inteiro = (v: number) => String(v).replace(".", ",")

/** Um número guardado com a unidade dele; em branco, vale o que aparece apagado. Só muda a conta ao sair. */
export function CampoDeNumero({ rotulo, guardado, unidade, marcador, aoMudar }: {
  rotulo: string; guardado: { valor: number; unidade: string } | undefined
  unidade: string; marcador: string; aoMudar: (v: number | null) => void
}) {
  // Escrito antes de trocar a unidade da tela: mostra a unidade dele, para não enganar.
  const outra = guardado && guardado.unidade !== unidade ? ` ${guardado.unidade}` : ""
  const escrito = guardado ? inteiro(guardado.valor) + outra : ""
  return <input key={escrito} defaultValue={escrito} placeholder={marcador} aria-label={rotulo} className={CAMPO}
    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    onBlur={(e) => {
      const texto = e.target.value.trim()
      if (texto === escrito) return
      const valor = lerNumero(texto)
      if (texto && valor === null) e.target.value = escrito
      else aoMudar(valor)
    }} />
}

export function copiar(texto: string, aviso: string) {
  const { avisar } = useMensagens.getState()
  navigator.clipboard?.writeText(texto).then(() => avisar("ok", aviso), (erro: Error) => avisar("erro", erro.message))
}
