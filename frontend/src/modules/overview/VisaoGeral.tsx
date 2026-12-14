/**
 * Visão geral: projetos, documentos de cada um e criação de montagens. "Exportar" grava o projeto
 * inteiro num arquivo .gbenger.json (cópia de segurança ou para outro computador); "Importar"
 * restaura um arquivo desses como projeto novo, sem tocar nos que já existem.
 */
import { useTranslation } from "react-i18next"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { Download, FilePlus, FolderPlus, Upload } from "lucide-react"
import { useRef, useState } from "react"

import { idiomaAtual, traduzir } from "@/idioma"
import { Botao, cx, Vazio } from "@/components/ui"
import { criarDocumento, criarProjeto, exportarProjeto, importarProjeto, mensagemDoErro } from "@/services/api"
import { useProjeto, useProjetos } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"
import { useNovaMontagem } from "@/stores/novaMontagem"
import { useEstacao } from "@/stores/workspace"

import { InicioDoProjeto } from "@/modules/plataforma/InicioDoProjeto"
import { abrirDocumentoDoProjeto } from "@/modules/plataforma/projeto-consultas"

type Estacao = ReturnType<typeof useEstacao.getState>

/** Cria uma montagem no projeto aberto (ou num projeto novo, se não houver) e abre em aba. */
export async function criarMontagem(estacao: Estacao, cliente: QueryClient, nome?: string, parte = "solidos") {
  let projetoId = estacao.projetoId
  if (!projetoId) {
    const projeto = await criarProjeto(traduzir("projects.anonymous"))
    projetoId = projeto.id
    estacao.abrirProjeto(projetoId)
  }
  const doc = await criarDocumento(projetoId, "formula", nome ?? traduzir("projects.initialAssembly"),
    parte === "solidos" ? {} : { parte })
  await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
  await cliente.invalidateQueries({ queryKey: ["projetos"] })
  estacao.abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
}

export function CentroDaVisaoGeral() {
  const { t } = useTranslation()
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
      avisar("ok", t("projects.exported", { nome: nomeDoProjeto, documentos: pacote.documentos.length, secoes: pacote.secoes.length }))
    } catch (e) {
      avisar("erro", mensagemDoErro(e))
    }
  }

  const importar = async (escolhido: File) => {
    try {
      let pacote: unknown
      try {
        pacote = JSON.parse(await escolhido.text())
      } catch {
        throw new Error(t("projects.invalidFile"))
      }
      const r = await importarProjeto(pacote as Parameters<typeof importarProjeto>[0])
      await cliente.invalidateQueries({ queryKey: ["projetos"] })
      estacao.abrirProjeto(r.projeto.id)
      avisar(r.avisos.length ? "alerta" : "ok", [t("projects.imported", { nome: r.projeto.nome }), ...r.avisos].join(" "))
    } catch (e) {
      avisar("erro", mensagemDoErro(e))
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
      avisar("erro", mensagemDoErro(e))
    }
  }

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="rounded-md border border-line bg-panel">
          <header className="flex items-center justify-between border-b border-line px-3 py-2">
            <h2 className="text-[13px] font-semibold">{t("shell.projects")}</h2>
            <Botao onClick={() => arquivo.current?.click()} data-testid="importar-projeto"
              title={t("projects.importHint")}>
              <Upload size={14} /> {t("projects.import")}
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
              placeholder={t("projects.newName")}
              aria-label={t("projects.newName")}
              className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-2 text-[12px] outline-none focus:border-accent"
              data-testid="nome-do-projeto"
            />
            <Botao type="submit" variante="primario" disabled={!nome.trim()} data-testid="criar-projeto">
              <FolderPlus size={14} /> {t("projects.create")}
            </Botao>
          </form>
          {isLoading && <p className="p-3 text-muted">{t("projects.loading")}</p>}
          {error && <p className="p-3 text-err">{t("projects.apiUnavailable", { erro: mensagemDoErro(error) })}</p>}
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
                    {t("projects.count", { count: p.documentos.length, data: new Date(p.atualizado_em).toLocaleDateString(idiomaAtual()) })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {projetos?.length === 0 && <p className="p-3 text-[12px] text-muted">{t("projects.noProjects")}</p>}
        </section>
        <section className="rounded-md border border-line bg-panel">
          {!projeto ? (
            <Vazio titulo={t("projects.choose")}>
              {t("projects.description")}
            </Vazio>
          ) : (
            <>
              <header className="flex items-center justify-between border-b border-line px-3 py-2">
                <div className="min-w-0">
                  <h2 className="truncate text-[13px] font-semibold">{projeto.nome}</h2>
                  <p className="text-[11px] text-muted">
                    {t("projects.revision", { revisao: projeto.revisao, data: new Date(projeto.criado_em).toLocaleDateString(idiomaAtual()) })}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Botao onClick={() => void exportar(projeto.id, projeto.nome)} data-testid="exportar-projeto"
                    title={t("projects.backupHint")}>
                    <Download size={14} /> {t("projects.export")}
                  </Botao>
                  <Botao
                    variante="primario"
                    disabled={!!motivoNovaMontagem}
                    title={motivoNovaMontagem ?? undefined}
                    onClick={() => useNovaMontagem.getState().abrir()}
                    data-testid="nova-montagem"
                  >
                    <FilePlus size={14} /> {t("shell.newAssembly")}
                  </Botao>
                </div>
              </header>
              {projeto.documentos.length === 0 ? (
                <p className="p-3 text-[12px] text-muted">{t("projects.noDocuments")}</p>
              ) : (
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="text-left text-[11px] text-muted">
                      <th className="px-3 py-1.5 font-medium">{t("projects.document")}</th>
                      <th className="px-3 py-1.5 font-medium">{t("projects.type")}</th>
                      <th className="px-3 py-1.5 font-medium">{t("projects.version")}</th>
                      <th className="px-3 py-1.5 font-medium">{t("projects.updated")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projeto.documentos.map((d) => (
                      <tr
                        key={d.id}
                        className="cursor-pointer border-t border-line hover:bg-surface"
                        onClick={() => abrirDocumentoDoProjeto(d)}
                      >
                        <td className="px-3 py-1.5 font-medium">{d.nome}</td>
                        <td className="px-3 py-1.5 text-muted">{t(`type.${d.tipo}`)}</td>
                        <td className="px-3 py-1.5 font-mono">{d.versao}</td>
                        <td className="px-3 py-1.5 text-muted">{new Date(d.atualizado_em).toLocaleString(idiomaAtual())}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>
      </div>
      <InicioDoProjeto />
    </div>
  )
}
