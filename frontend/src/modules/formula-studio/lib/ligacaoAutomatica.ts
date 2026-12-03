import type { BlocoDoCatalogo, Grafo, No, Porta } from "@/types/montador"

import { liga, ligar, motivoDeRecusa, portasDoNo, type Ligacao } from "./portas"

const FILA = new Set(["secao", "linha", "corrente"])
const daFila = (porta: Porta) => FILA.has(porta.tipo)
const mesmaLetra = (saida: Porta, entrada: Porta) => liga(saida, entrada) && saida.rotulo === entrada.rotulo

/** Encaixa o bloco inserido pelo clique, seguindo `ligarGrupo` e `ligarOutros` do original. */
export function encaixarBloco(grafo: Grafo, novo: No, porChave: Map<string, BlocoDoCatalogo>, lacos: string[]): Grafo {
  let atual = { ...grafo, nos: [...grafo.nos, novo] }
  const anteriores = grafo.nos
  const recentes = [...anteriores].reverse()
  const portas = (no: No) => portasDoNo(no, porChave)
  const temEntrada = (no: No, p: Porta) => atual.fios.some((f) => f.para === no.id && f.entrada === p.chave)
  const temSaida = (no: No, p: Porta) => atual.fios.some((f) => f.de === no.id && f.saida === p.chave)
  const conectar = (g: Grafo, fio: Ligacao) => motivoDeRecusa(g, fio, porChave, lacos) === null
    ? ligar(g, fio, porChave)
    : null
  const unir = (de: No, saida: Porta, para: No, entrada: Porta) => {
    atual = conectar(atual, { de: de.id, saida: saida.chave, para: para.id, entrada: entrada.chave }) ?? atual
  }

  const p = portas(novo)
  const entrada = p.entradas.find(daFila)
  const saida = p.saidas.find(daFila)
  if (entrada) {
    let encaixou = false
    if (saida) {
      const consumidor = recentes.find((n) => {
        const ps = portas(n)
        const ent = ps.entradas.find(daFila)
        return ent && !ps.saidas.some(daFila) && temEntrada(n, ent)
      })
      const destino = consumidor && portas(consumidor).entradas.find(daFila)
      const anterior = consumidor && destino && atual.fios.find((f) => f.para === consumidor.id && f.entrada === destino.chave)
      if (anterior && consumidor && destino) {
        const primeiro = conectar(atual, { ...anterior, para: novo.id, entrada: entrada.chave })
        const segundo = primeiro && conectar(primeiro, {
          de: novo.id, saida: saida.chave, para: consumidor.id, entrada: destino.chave,
        })
        if (segundo) {
          atual = segundo
          encaixou = true
        }
      }
    }
    if (!encaixou) {
      const fim = recentes.find((n) => {
        const s = portas(n).saidas.find(daFila)
        return s && !temSaida(n, s)
      }) ?? recentes.find((n) => portas(n).saidas.some(daFila))
      const ultima = fim && portas(fim).saidas.find(daFila)
      if (fim && ultima) unir(fim, ultima, novo, entrada)
    }
  }
  if (saida && !temSaida(novo, saida)) {
    const livre = anteriores.find((n) => portas(n).entradas.some((e) => daFila(e) && e.tipo === saida.tipo && !temEntrada(n, e)))
    const primeira = livre && portas(livre).entradas.find((e) => daFila(e) && !temEntrada(livre, e))
    if (livre && primeira) unir(novo, saida, livre, primeira)
  }

  for (const ent of p.entradas) {
    if (ent.tipo === "valor" || ent.tipo === "material") {
      if (temEntrada(novo, ent)) continue
      const serve = (n: No, s: Porta) => ent.tipo === "valor"
        ? mesmaLetra(s, ent) && !temSaida(n, s)
        : s.tipo === "material"
      const fonte = recentes.find((n) => portas(n).saidas.some((s) => serve(n, s)))
      const s = fonte && portas(fonte).saidas.find((s) => serve(fonte, s))
      if (fonte && s) unir(fonte, s, novo, ent)
    } else if (ent.tipo === "condicao") {
      for (const n of anteriores) {
        const s = portas(n).saidas.find((s) => s.tipo === "condicao")
        if (s && !temSaida(n, s)) unir(n, s, novo, ent)
      }
    }
  }
  for (const s of p.saidas) {
    if (s.tipo === "condicao") {
      const fim = anteriores.find((n) => portas(n).entradas.some((e) => e.tipo === "condicao"))
      const ent = fim && portas(fim).entradas.find((e) => e.tipo === "condicao")
      if (fim && ent) unir(novo, s, fim, ent)
    } else if (s.tipo === "material") {
      for (const n of anteriores) {
        const ent = portas(n).entradas.find((e) => e.tipo === "material" && !temEntrada(n, e))
        if (ent) unir(novo, s, n, ent)
      }
    } else if (s.tipo === "valor") {
      const serve = (n: No, e: Porta) => mesmaLetra(s, e) && !temEntrada(n, e)
      const destino = recentes.find((n) => portas(n).entradas.some((e) => serve(n, e)))
      const ent = destino && portas(destino).entradas.find((e) => serve(destino, e))
      if (destino && ent) unir(novo, s, destino, ent)
    }
  }
  return atual
}
