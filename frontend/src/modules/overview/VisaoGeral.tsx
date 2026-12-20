/**
 * Visão geral: projetos, documentos de cada um e criação de montagens. "Exportar" grava o projeto
 * inteiro num arquivo .gbenger.json (cópia de segurança ou para outro computador); "Importar"
 * restaura um arquivo desses como projeto novo, sem tocar nos que já existem.
 */
import { useTranslation } from "react-i18next"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { Download, FilePlus, FolderPlus, Trash2, Upload } from "lucide-react"
import { useRef, useState } from "react"

import { idiomaAtual, traduzir } from "@/idioma"
import { useMenuDeContexto } from "@/components/MenuDeContexto"
import { Botao, BotaoIcone, cx, Vazio } from "@/components/ui"
import { podeExcluir, useApagarDocumento, useApagarProjeto } from "@/services/apagar"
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
export async function criarMontagem(estacao: Estacao, cliente: QueryClient, nome?: string, parte = "solidos", modo?: string) {
  let projetoId = estacao.projetoId
  if (!projetoId) {
    const projeto = await criarProjeto(traduzir("projects.anonymous"))
    projetoId = projeto.id
    estacao.abrirProjeto(projetoId)
  }
  const doc = await criarDocumento(projetoId, "formula", nome ?? traduzir("projects.initialAssembly"),
    { ...(parte === "solidos" ? {} : { parte }), ...(modo ? { modo } : {}) })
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
  const excluirProjeto = useApagarProjeto()
  const excluirDocumento = useApagarDocumento()
  const { abrir: abrirMenu, menu } = useMenuDeContexto()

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
      {menu}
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
              <li key={p.id}
                className={cx("group flex items-center border-b border-line hover:bg-surface", p.id === estacao.projetoId && "bg-accent-soft")}
                onContextMenu={(e) => abrirMenu(e, [
                  { rotulo: t("shell.open"), aoEscolher: () => estacao.abrirProjeto(p.id) },
                  { rotulo: t("projects.export"), icone: <Download size={13} />, aoEscolher: () => void exportar(p.id, p.nome) },
                  { rotulo: t("delete.project"), icone: <Trash2 size={13} />, perigo: true,
                    desligado: excluirProjeto.pendente, aoEscolher: () => excluirProjeto.apagar(p) },
                ])}>
                <button
                  type="button"
                  onClick={() => estacao.abrirProjeto(p.id)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-left"
                >
                  <span className="truncate text-[12.5px] font-medium">{p.nome}</span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {t("projects.count", { count: p.documentos.length, data: new Date(p.atualizado_em).toLocaleDateString(idiomaAtual()) })}
                  </span>
                </button>
                <BotaoIcone rotulo={t("delete.project")} data-testid={`excluir-projeto-${p.id}`}
                  disabled={excluirProjeto.pendente} onClick={() => excluirProjeto.apagar(p)}
                  className="mr-1 opacity-0 hover:text-err focus-visible:opacity-100 group-hover:opacity-100">
                  <Trash2 size={13} />
                </BotaoIcone>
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
                  <Botao onClick={() => excluirProjeto.apagar(projeto)} data-testid="excluir-projeto"
                    disabled={excluirProjeto.pendente} className="hover:text-err">
                    <Trash2 size={14} /> {t("delete.project")}
                  </Botao>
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
                      <th className="w-8" aria-hidden="true" />
                    </tr>
                  </thead>
                  <tbody>
                    {projeto.documentos.map((d) => (
                      <tr
                        key={d.id}
                        className="group cursor-pointer border-t border-line hover:bg-surface"
                        onClick={() => abrirDocumentoDoProjeto(d)}
                        onContextMenu={podeExcluir(d.tipo) ? (e) => abrirMenu(e, [
                          { rotulo: t("shell.open"), aoEscolher: () => abrirDocumentoDoProjeto(d) },
                          { rotulo: t(d.tipo === "formula" ? "delete.assembly" : "delete.document"), icone: <Trash2 size={13} />,
                            perigo: true, desligado: excluirDocumento.pendente, aoEscolher: () => excluirDocumento.apagar(d) },
                        ]) : undefined}
                      >
                        <td className="px-3 py-1.5 font-medium">{d.nome}</td>
                        <td className="px-3 py-1.5 text-muted">{t(`type.${d.tipo}`)}</td>
                        <td className="px-3 py-1.5 font-mono">{d.versao}</td>
                        <td className="px-3 py-1.5 text-muted">{new Date(d.atualizado_em).toLocaleString(idiomaAtual())}</td>
                        <td className="pr-1 text-right">
                          {podeExcluir(d.tipo) && (
                            <BotaoIcone rotulo={t(d.tipo === "formula" ? "delete.assembly" : "delete.document")}
                              data-testid={`excluir-documento-${d.id}`} disabled={excluirDocumento.pendente}
                              onClick={(e) => { e.stopPropagation(); excluirDocumento.apagar(d) }}
                              className="opacity-0 hover:text-err focus-visible:opacity-100 group-hover:opacity-100">
                              <Trash2 size={13} />
                            </BotaoIcone>
                          )}
                        </td>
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
