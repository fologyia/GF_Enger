/**
 * Visão geral: projetos, documentos de cada um e criação de montagens. "Exportar" grava o projeto
 * inteiro num arquivo .gbenger.json (cópia de segurança ou para outro computador); "Importar"
 * restaura um arquivo desses como projeto novo, sem tocar nos que já existem.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { Download, FilePlus, FolderPlus, Upload } from "lucide-react"
import { useRef, useState } from "react"

import { Botao, cx, Vazio } from "@/components/ui"
import { criarDocumento, criarProjeto, exportarProjeto, importarProjeto } from "@/services/api"
import { useProjeto, useProjetos } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

type Estacao = ReturnType<typeof useEstacao.getState>
const NOME_DO_TIPO = { formula: "Montagem", drawing: "Análise sobre desenho", section: "Seção", assembly: "Estrutura", beam: "Estrutura (viga ou eixo)", variables: "Variáveis do projeto" } as const

/** Cria uma montagem no projeto aberto (ou num projeto novo, se não houver) e abre em aba. */
export async function criarMontagem(estacao: Estacao, cliente: QueryClient, nome?: string) {
  let projetoId = estacao.projetoId
  if (!projetoId) {
    const projeto = await criarProjeto("Projeto sem nome")
    projetoId = projeto.id
    estacao.abrirProjeto(projetoId)
  }
  const doc = await criarDocumento(projetoId, "formula", nome ?? "Montagem", {})
  await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
  await cliente.invalidateQueries({ queryKey: ["projetos"] })
  estacao.abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
}

export function CentroDaVisaoGeral() {
  const estacao = useEstacao()
  const cliente = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const { data: projetos, isLoading, error } = useProjetos()
  const { data: projeto } = useProjeto(estacao.projetoId)
  const motivoNovaMontagem = useMotivoDoModulo("calculo")
  const [nome, setNome] = useState("")
  const arquivo = useRef<HTMLInputElement>(null)

  const exportar = async (id: string, nomeDoProjeto: string) => {
    try {
      const pacote = await exportarProjeto(id)
      const link = document.createElement("a")
      link.href = URL.createObjectURL(new Blob([JSON.stringify(pacote, null, 1)], { type: "application/json" }))
      link.download = `${nomeDoProjeto.replace(/[^\p{L}\p{N} ._-]+/gu, "_").trim() || "projeto"}.gbenger.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      avisar("ok", `Projeto ${nomeDoProjeto} exportado (${pacote.documentos.length} documentos, ${pacote.secoes.length} seções salvas).`)
    } catch (e) {
      avisar("erro", e instanceof Error ? e.message : String(e))
    }
  }

  const importar = async (escolhido: File) => {
    try {
      let pacote: unknown
      try {
        pacote = JSON.parse(await escolhido.text())
      } catch {
        throw new Error("O arquivo não é um projeto do GBEnger Studio.")
      }
      const r = await importarProjeto(pacote as Parameters<typeof importarProjeto>[0])
      await cliente.invalidateQueries({ queryKey: ["projetos"] })
      estacao.abrirProjeto(r.projeto.id)
      avisar(r.avisos.length ? "alerta" : "ok", [`Projeto ${r.projeto.nome} importado como projeto novo.`, ...r.avisos].join(" "))
    } catch (e) {
      avisar("erro", e instanceof Error ? e.message : String(e))
    }
  }

  const novoProjeto = async () => {
    const texto = nome.trim()
    if (!texto) return
    try {
      const criado = await criarProjeto(texto)
      setNome("")
      estacao.abrirProjeto(criado.id)
      await cliente.invalidateQueries({ queryKey: ["projetos"] })
    } catch (e) {
      avisar("erro", e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="rounded-md border border-line bg-panel">
          <header className="flex items-center justify-between border-b border-line px-3 py-2">
            <h2 className="text-[13px] font-semibold">Projetos</h2>
            <Botao onClick={() => arquivo.current?.click()} data-testid="importar-projeto"
              title="Restaura um arquivo .gbenger.json como projeto novo.">
              <Upload size={14} /> Importar
            </Botao>
            <input ref={arquivo} type="file" accept=".json,application/json" className="hidden" data-testid="arquivo-de-projeto"
              onChange={(e) => {
                const escolhido = e.target.files?.[0]
                e.target.value = ""
                if (escolhido) void importar(escolhido)
              }} />
          </header>
          <form
            className="flex gap-2 border-b border-line p-3"
            onSubmit={(e) => {
              e.preventDefault()
              void novoProjeto()
            }}
          >
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome do novo projeto"
              aria-label="Nome do novo projeto"
              className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-2 text-[12px] outline-none focus:border-accent"
              data-testid="nome-do-projeto"
            />
            <Botao type="submit" variante="primario" disabled={!nome.trim()} data-testid="criar-projeto">
              <FolderPlus size={14} /> Criar
            </Botao>
          </form>
          {isLoading && <p className="p-3 text-muted">Carregando…</p>}
          {error && <p className="p-3 text-err">A API não respondeu: {error.message}</p>}
          <ul>
            {(projetos ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => estacao.abrirProjeto(p.id)}
                  className={cx(
                    "flex w-full items-center justify-between border-b border-line px-3 py-2 text-left hover:bg-surface",
                    p.id === estacao.projetoId && "bg-accent-soft",
                  )}
                >
                  <span className="truncate text-[12.5px] font-medium">{p.nome}</span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {p.documentos.length} doc. · {new Date(p.atualizado_em).toLocaleDateString("pt-BR")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {projetos?.length === 0 && <p className="p-3 text-[12px] text-muted">Nenhum projeto ainda.</p>}
        </section>
        <section className="rounded-md border border-line bg-panel">
          {!projeto ? (
            <Vazio titulo="Escolha ou crie um projeto">
              Cada projeto reúne as montagens do Montador de fórmulas e, quando forem migrados, os desenhos e as seções.
            </Vazio>
          ) : (
            <>
              <header className="flex items-center justify-between border-b border-line px-3 py-2">
                <div className="min-w-0">
                  <h2 className="truncate text-[13px] font-semibold">{projeto.nome}</h2>
                  <p className="text-[11px] text-muted">
                    Revisão {projeto.revisao} · criado em {new Date(projeto.criado_em).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Botao onClick={() => void exportar(projeto.id, projeto.nome)} data-testid="exportar-projeto"
                    title="Grava o projeto inteiro num arquivo: cópia de segurança ou para abrir noutro computador.">
                    <Download size={14} /> Exportar
                  </Botao>
                  <Botao
                    variante="primario"
                    disabled={!!motivoNovaMontagem}
                    title={motivoNovaMontagem ?? undefined}
                    onClick={() => void criarMontagem(estacao, cliente).catch((e: Error) => avisar("erro", e.message))}
                    data-testid="nova-montagem"
                  >
                    <FilePlus size={14} /> Nova montagem
                  </Botao>
                </div>
              </header>
              {projeto.documentos.length === 0 ? (
                <p className="p-3 text-[12px] text-muted">O projeto ainda não tem documentos.</p>
              ) : (
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="text-left text-[11px] text-muted">
                      <th className="px-3 py-1.5 font-medium">Documento</th>
                      <th className="px-3 py-1.5 font-medium">Tipo</th>
                      <th className="px-3 py-1.5 font-medium">Versão</th>
                      <th className="px-3 py-1.5 font-medium">Atualizado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projeto.documentos.map((d) => (
                      <tr
                        key={d.id}
                        className="cursor-pointer border-t border-line hover:bg-surface"
                        onClick={() => estacao.abrirAba({ documentoId: d.id, projetoId: projeto.id, tipo: d.tipo, nome: d.nome })}
                      >
                        <td className="px-3 py-1.5 font-medium">{d.nome}</td>
                        <td className="px-3 py-1.5 text-muted">{NOME_DO_TIPO[d.tipo]}</td>
                        <td className="px-3 py-1.5 font-mono">{d.versao}</td>
                        <td className="px-3 py-1.5 text-muted">{new Date(d.atualizado_em).toLocaleString("pt-BR")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
