import { useMutation, useQueryClient } from "@tanstack/react-query"
import { FolderOpen, Library, Ungroup } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, Secao } from "@/components/ui"
import { salvarConjunto } from "@/services/api"
import { chaveDoCatalogo } from "@/services/consultas"
import { useFormulas } from "@/stores/formulas"
import type { Acao, EditorDeConjunto, Grafo, No, ReferenciaDePorta } from "@/types/montador"

import { useParte, usePorChave } from "./contexto"
import { nomeDoNo } from "./lib/grafo"

const LADOS = ["entradas", "saidas"] as const

export function InspetorDeConjunto({
  documentoId, grafo, no, noId, opcoes, ocupado, erroDoPedido,
}: {
  documentoId: string
  grafo: Grafo
  no: No
  noId: string
  opcoes: EditorDeConjunto | undefined
  ocupado: boolean
  erroDoPedido: string | null
}) {
  const { t } = useTranslation()
  const porChave = usePorChave()
  const parte = useParte()
  const executar = useFormulas((s) => s.executar)
  const navegar = useFormulas((s) => s.navegar)
  const consultas = useQueryClient()
  const salvar = useMutation({
    mutationFn: () => salvarConjunto(grafo, noId, parte),
    onSuccess: () => consultas.invalidateQueries({ queryKey: chaveDoCatalogo }),
  })
  const partes = noId.split("/")
  const caminho = partes.slice(0, -1)
  const nomeAtual = nomeDoNo(no, porChave)
  const [nome, definirNome] = useState(nomeAtual)
  const alterado = nome.trim() !== nomeAtual
  const fazer = (mudanca: Omit<Extract<Acao, { acao: "conjunto"; operacao: "renomear" }>, "acao" | "caminho" | "no">
    | { operacao: "desagrupar" }
    | { operacao: "portas"; entradas_publicas: [string, string][]; saidas_publicas: [string, string][] }) =>
    void executar(documentoId, [{ acao: "conjunto", caminho, no: no.id, ...mudanca }])

  function marcar(lado: typeof LADOS[number], porta: ReferenciaDePorta, marcada: boolean) {
    const pares = (lista: { no?: string; porta?: string }[] | undefined): [string, string][] =>
      (lista ?? []).flatMap((p) => p.no && p.porta ? [[p.no, p.porta]] : [])
    const entradas = pares(no.portas?.entradas)
    const saidas = pares(no.portas?.saidas)
    const editar = (atuais: [string, string][]): [string, string][] => marcada
      ? [...atuais, [porta.no, porta.porta]]
      : atuais.filter(([id, chave]) => id !== porta.no || chave !== porta.porta)
    fazer({
      operacao: "portas",
      entradas_publicas: lado === "entradas" ? editar(entradas) : entradas,
      saidas_publicas: lado === "saidas" ? editar(saidas) : saidas,
    })
  }

  const artigo = no.opcoes?.artigo ? no.opcoes as Record<string, string> : null
  return (
    <>
      {artigo && <Secao titulo={t("sheet.group")}>
        <div className="text-[13px] font-semibold">{artigo.assunto}</div>
        <div className="text-[12px]">{artigo.subtitulo}</div>
        <p className="mt-1 text-[11.5px] text-muted">
          {artigo.fonte ? t("sheet.source", { fonte: artigo.fonte }) : t("sheet.noSource")}
          {" · "}{t("sheet.version", { versao: artigo.versao_do_artigo })}
        </p>
        {artigo.limites && <p className="mt-1 text-[11.5px] text-warn">{t("sheet.limitsAre", { limites: artigo.limites })}</p>}
      </Secao>}
      <Secao titulo="Conjunto">
        <form className="flex items-end gap-1" onSubmit={(e) => {
          e.preventDefault()
          if (alterado && nome.trim() && !ocupado) fazer({ operacao: "renomear", nome })
        }}>
          <label className="min-w-0 flex-1 text-[11px] text-muted">
            Nome do conjunto
            <input value={nome} onChange={(e) => definirNome(e.target.value)} maxLength={200}
              className="block h-7 w-full rounded border border-line bg-surface px-1.5 text-[12px] text-text" />
          </label>
          <Botao type="submit" disabled={ocupado || !alterado || !nome.trim()}>Renomear</Botao>
        </form>
        <div className="mt-2 flex flex-wrap gap-1">
          <Botao onClick={() => navegar(documentoId, partes)}><FolderOpen size={13} /> Abrir conjunto</Botao>
          <Botao disabled={ocupado} onClick={() => fazer({ operacao: "desagrupar" })}><Ungroup size={13} /> Desagrupar</Botao>
          <Botao disabled={ocupado || alterado || salvar.isPending} onClick={() => salvar.mutate()}>
            <Library size={13} /> Salvar versão na biblioteca
          </Botao>
        </div>
        {salvar.data && <p className="mt-1 text-[12px] text-ok" role="status">Versão {salvar.data.versao} salva na biblioteca.</p>}
        {salvar.isError && <p className="mt-1 text-[12px] text-err" role="alert">{salvar.error.message}</p>}
        {erroDoPedido && <p className="mt-1 text-[12px] text-err" role="alert">{erroDoPedido}</p>}
      </Secao>
      <Secao titulo="Blocos internos">
        <ul className="space-y-0.5 text-[12px]">
          {no.grafo?.nos.map((n) => <li key={n.id}>{nomeDoNo(n, porChave)} <span className="text-muted">· {n.id}</span></li>)}
        </ul>
      </Secao>
      <Secao titulo="Portas públicas">
        {LADOS.map((lado) => (
          <fieldset key={lado} className="mb-2" disabled={ocupado}>
            <legend className="mb-1 text-[11px] font-semibold text-muted">{lado === "entradas" ? "Entradas" : "Saídas"}</legend>
            {(opcoes?.[lado] ?? []).map((p) => {
              const interno = no.grafo?.nos.find((n) => n.id === p.no)
              const visivel = (no.portas?.[lado] ?? []).some((a) => a.no === p.no && a.porta === p.porta)
              return (
                <label key={JSON.stringify([p.no, p.porta])} className="flex items-center gap-1.5 py-0.5 text-[12px]">
                  <input type="checkbox" checked={visivel} onChange={(e) => marcar(lado, p, e.target.checked)} />
                  <span>{p.rotulo} <span className="text-muted">· {interno ? nomeDoNo(interno, porChave) : p.no} ({p.no})</span></span>
                </label>
              )
            })}
            {!opcoes?.[lado].length && <p className="text-[12px] text-muted">Nenhuma porta disponível.</p>}
          </fieldset>
        ))}
      </Secao>
    </>
  )
}
