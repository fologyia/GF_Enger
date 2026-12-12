import { useSyncExternalStore } from "react"

import { useContaAtual } from "@/modules/contas/contexto"

const EVENTO = "gbenger:preferencias"
const assinar = (notificar: () => void) => {
  window.addEventListener(EVENTO, notificar)
  window.addEventListener("storage", notificar)
  return () => {
    window.removeEventListener(EVENTO, notificar)
    window.removeEventListener("storage", notificar)
  }
}

function ler(chave: string): string {
  try { return localStorage.getItem(chave) ?? "" } catch { return "" }
}

function gravar(chave: string, valor: string) {
  try { localStorage.setItem(chave, valor) } catch { return }
  window.dispatchEvent(new Event(EVENTO))
}

export function usePreferenciasDaBiblioteca() {
  const { conta } = useContaAtual()
  const chaveFavoritos = `gbenger/favoritos/${conta.id}`
  const chaveNome = `gbenger/nome-de-equipe/${conta.id}`
  const serializado = useSyncExternalStore(assinar, () => ler(chaveFavoritos))
  const nome = useSyncExternalStore(assinar, () => ler(chaveNome))
  let favoritos: string[] = []
  try {
    const dados: unknown = JSON.parse(serializado)
    if (Array.isArray(dados)) favoritos = dados.filter((x): x is string => typeof x === "string")
  } catch { /* uma conta nova ainda não tem favoritos */ }
  return {
    favoritos, atualizarFavoritos: (items: string[]) => gravar(chaveFavoritos, JSON.stringify(items)),
    nome, atualizarNome: (novo: string) => gravar(chaveNome, novo.trim()),
  }
}
