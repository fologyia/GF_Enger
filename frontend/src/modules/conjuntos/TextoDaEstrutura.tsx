/**
 * Estruturas, painel sem seleção: a barra reta em texto (a linguagem do programa original), para ler,
 * copiar ou colar e desenhar, e os modelos prontos de barra do original (os da antiga Vigas e eixos).
 */
import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { Botao, Secao } from "@/components/ui"
import { estruturaDaViga, exemplosDeViga, textoDaEstrutura, vigaDoTexto } from "@/services/api"
import { useMensagens } from "@/stores/mensagens"

import type { Portico } from "./lib/portico"

function confirmarTroca(vazio: boolean, nome: string): boolean {
  return vazio || window.confirm(`Trocar o desenho atual por "${nome}"? (Ctrl+Z desfaz)`)
}

export function TextoDaEstrutura({ portico, vazio, aoMudar }: { portico: Portico; vazio: boolean; aoMudar: (p: Portico) => void }) {
  const avisar = useMensagens((s) => s.avisar)
  const atual = useQuery({
    queryKey: ["texto-da-estrutura", portico],
    queryFn: ({ signal }) => textoDaEstrutura(portico, signal),
    enabled: !vazio,
  })
  const [texto, definirTexto] = useState("")
  const [editado, definirEditado] = useState(false)
  // Enquanto não é editado, o campo acompanha o desenho.
  useEffect(() => { if (!editado) definirTexto(atual.data?.texto ?? "") }, [atual.data, editado])
  const desenhar = useMutation({
    mutationFn: async () => estruturaDaViga(await vigaDoTexto(texto)),
    onSuccess: (novo) => { aoMudar(novo); definirEditado(false); avisar("ok", "Texto desenhado como estrutura.") },
    onError: (erro) => avisar("erro", erro.message),
  })
  return (
    <Secao titulo="Barra reta em texto">
      <p className="mb-1 text-[11.5px] text-muted">
        A linguagem do programa original (viga, apoio, forca, distribuida…). Cole um texto e desenhe, ou copie o desta barra.
      </p>
      {!vazio && atual.data?.motivo && !editado && (
        <p className="mb-1 text-[11.5px] text-muted" data-testid="texto-indisponivel">Sem texto: {atual.data.motivo}</p>
      )}
      <textarea className="h-36 w-full resize-y rounded border border-line bg-surface p-1.5 font-mono text-[11.5px]" spellCheck={false}
        value={texto} onChange={(e) => { definirTexto(e.target.value); definirEditado(true) }}
        aria-label="Barra em texto" data-testid="texto-da-estrutura" placeholder={"viga 6\napoio pino 0\napoio rolete 6\ndistribuida -10 0 6"} />
      <div className="mt-1 flex gap-1">
        <Botao disabled={!texto.trim() || !editado || desenhar.isPending} data-testid="desenhar-texto"
          onClick={() => { if (confirmarTroca(vazio, "o texto")) desenhar.mutate() }}>
          {desenhar.isPending ? "Desenhando…" : "Desenhar o texto"}
        </Botao>
        {editado && <Botao onClick={() => definirEditado(false)} data-testid="descartar-texto">Voltar ao desenho</Botao>}
      </div>
    </Secao>
  )
}

export function ModelosDoOriginal({ vazio, aoMudar }: { vazio: boolean; aoMudar: (p: Portico) => void }) {
  const avisar = useMensagens((s) => s.avisar)
  const exemplos = useQuery({ queryKey: ["exemplos-de-viga"], queryFn: exemplosDeViga, staleTime: Infinity })
  const abrir = useMutation({
    mutationFn: (modelo: Parameters<typeof estruturaDaViga>[0]) => estruturaDaViga(modelo),
    onSuccess: aoMudar,
    onError: (erro) => avisar("erro", erro.message),
  })
  return (
    <Secao titulo="Barras e eixos do programa original">
      {exemplos.isError && <p className="text-[12px] text-warn">{exemplos.error.message}</p>}
      <div className="grid gap-1">
        {(exemplos.data ?? []).map((ex, k) => (
          <button key={ex.nome} type="button" title={ex.descricao} data-testid={`modelo-do-original-${k}`} disabled={abrir.isPending}
            className="rounded border border-line px-2 py-1 text-left text-[12px] hover:bg-surface"
            onClick={() => { if (confirmarTroca(vazio, ex.nome)) abrir.mutate(ex.modelo) }}>
            <b>{ex.nome}</b><div className="text-[11px] text-muted">{ex.descricao}</div>
          </button>
        ))}
      </div>
    </Secao>
  )
}
