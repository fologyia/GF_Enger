/**
 * A entrada do Montador de fluidos, do térmico e do de processos (FL-001, TE-001, TE-002). No
 * original são páginas que abrem o mesmo Montador com outra parte (`core/montador_modelos.py`,
 * `PARTE_FLUIDOS`...); aqui a montagem é um documento `formula` que guarda a parte, e esta tela
 * lista as montagens da parte no projeto aberto, cria uma nova e abre no Montador do Studio.
 */
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Workflow } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { ehFolha } from "./lib/folha"
import { ErroProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { criarDocumento, obterCatalogo, obterDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"
import type { ConteudoDeFormula } from "@/types/montador"

/** Os títulos são os da página original, iguais nas duas línguas do catálogo do motor. */
export function PortaDoMontador({ parte }: { parte: "fluidos" | "termico" | "processos" }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const abrirAba = useEstacao((s) => s.abrirAba)
  const cliente = useQueryClient()
  const catalogo = useQuery({ queryKey: ["catalogo", parte], queryFn: () => obterCatalogo(parte), staleTime: Infinity })
  const projeto = useProjeto(projetoId)
  const montagens = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula")
  // A parte está no conteúdo; a lista do projeto só traz o resumo de cada documento.
  const conteudos = useQueries({
    queries: montagens.map((d) => ({
      queryKey: ["parte-da-montagem", d.id, d.versao],
      queryFn: () => obterDocumento(d.id),
      staleTime: Infinity,
    })),
  })
  const daParte = montagens.filter((_, i) => {
    const conteudo = conteudos[i]?.data?.conteudo as Partial<ConteudoDeFormula> | undefined
    return conteudo !== undefined && !ehFolha(conteudo) && (conteudo.parte ?? "solidos") === parte
  })
  const [erro, setErro] = useState<unknown>(null)
  const [criando, setCriando] = useState(false)
  const titulo = catalogo.data?.titulo ?? ""

  const nova = async () => {
    if (!projetoId) return
    setCriando(true)
    setErro(null)
    try {
      const nome = t("formulaParts.newName", { titulo, numero: daParte.length + 1 })
      const doc = await criarDocumento(projetoId, "formula", nome, { parte })
      await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
      abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
    } catch (falha) {
      setErro(falha)
    } finally {
      setCriando(false)
    }
  }

  return <PaginaProjeto titulo={`formulaParts.title.${parte}`}>
    {catalogo.data && <p className="max-w-4xl text-muted">{catalogo.data.subtitulo}</p>}
    {!projetoId ? <p className="text-muted">{t("formulaParts.noProject")}</p> : <>
      <section aria-label={t("formulaParts.list")} className="space-y-2 rounded border border-line p-3">
        <h2 className="text-[13px] font-semibold">{t("formulaParts.list")}</h2>
        {conteudos.some((c) => c.isLoading) ? <p className="text-muted">{t("formulaParts.loading")}</p>
          : daParte.length === 0 ? <p className="text-muted">{t("formulaParts.empty")}</p>
            : <ul className="space-y-1">{daParte.map((d) => <li key={d.id}>
              <button type="button" className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-accent hover:bg-accent-soft"
                onClick={() => abrirAba({ documentoId: d.id, projetoId, tipo: "formula", nome: d.nome })}>
                <Workflow size={13} aria-hidden />{d.nome}
              </button>
              <span className="ml-2 text-muted">{t("formulaParts.version", { versao: d.versao })}</span>
            </li>)}</ul>}
        <Botao variante="primario" disabled={criando || !titulo} onClick={() => void nova()}>
          <Plus size={13} />{t("formulaParts.new", { titulo })}
        </Botao>
        <ErroProjeto erro={erro ?? catalogo.error ?? projeto.error} />
      </section>
      {catalogo.data && <section aria-label={t("formulaParts.models")} className="space-y-1 rounded border border-line p-3">
        <h2 className="text-[13px] font-semibold">{t("formulaParts.models")}</h2>
        <p className="text-muted">{t("formulaParts.modelsHelp")}</p>
        <ul className="list-disc pl-5">{catalogo.data.modelos.map((m) => <li key={m.nome}>{m.nome}</li>)}</ul>
      </section>}
    </>}
  </PaginaProjeto>
}
