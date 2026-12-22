/** O explorador lateral: o projeto aberto com os documentos dele e o conteúdo do módulo ativo. */
import { useTranslation } from "react-i18next"
import { FilePlus, FileText, FolderOpen, Pencil, SquareArrowOutUpRight, Trash2 } from "lucide-react"
import { useState, type ReactNode } from "react"

import { NomeEditavel, useMenuDeContexto } from "@/components/MenuDeContexto"
import { BotaoIcone, cx, TituloDePainel } from "@/components/ui"
import { podeExcluir, useApagarDocumento } from "@/services/apagar"
import { useProjeto } from "@/services/consultas"
import { useRenomearDocumento } from "@/services/renomear"
import { useNaFolha } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"
import { abrirDocumentoDoProjeto, vistasProjeto } from "@/modules/plataforma/projeto-consultas"

export function Explorador({ aoNovaMontagem, motivoNovaMontagem, navegacao, children }: {
  aoNovaMontagem: () => void
  motivoNovaMontagem: string | null
  navegacao?: ReactNode
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const { projetoId, abaAtiva, irPara } = useEstacao()
  const naFolha = useNaFolha()
  const { data: projeto } = useProjeto(projetoId)
  const { abrir, menu } = useMenuDeContexto()
  const renomear = useRenomearDocumento()
  const excluir = useApagarDocumento()
  const [editando, definirEditando] = useState<string | null>(null)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {menu}
      <TituloDePainel titulo={t("shell.project")}>
        <BotaoIcone rotulo={t("shell.projectList")} onClick={() => irPara("overview")}>
          <FolderOpen size={14} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("shell.newAssembly")} onClick={aoNovaMontagem}
          disabled={!projetoId || !!motivoNovaMontagem} title={motivoNovaMontagem ?? undefined}>
          <FilePlus size={14} />
        </BotaoIcone>
      </TituloDePainel>
      <div className="max-h-[38%] shrink-0 overflow-y-auto py-1">
        {!projeto ? (
          <p className="px-3 py-2 text-[12px] text-muted">{t("shell.noProjectHelp")}</p>
        ) : (
          <>
            <div className="truncate px-3 py-1 text-[12px] font-semibold" title={projeto.nome}>
              {projeto.nome}
            </div>
            {projeto.documentos.length === 0 && <p className="px-3 text-[12px] text-muted">{t("shell.noDocs")}</p>}
            {projeto.documentos.map((d) => {
              const abrirDoc = () => abrirDocumentoDoProjeto(d)
              const gerenciado = !!vistasProjeto[d.tipo]
              if (editando === d.id) {
                return (
                  <div key={d.id} className="flex w-full items-center gap-1.5 py-0.5 pr-2 pl-5">
                    <FileText size={13} className="shrink-0 text-muted" />
                    <NomeEditavel nome={d.nome} className="flex-1" aoSair={() => definirEditando(null)}
                      aoGravar={(nome) => renomear.mutate({ id: d.id, nome })} />
                  </div>
                )
              }
              return (
                <button
                  key={d.id}
                  type="button"
                  data-testid={`documento-${d.id}`}
                  onClick={abrirDoc}
                  onKeyDown={(e) => {
                    if (gerenciado) return
                    if (e.key === "F2") { e.preventDefault(); definirEditando(d.id) }
                    if (e.key === "Delete" && podeExcluir(d.tipo)) { e.preventDefault(); excluir.apagar(d) }
                  }}
                  onContextMenu={(e) => abrir(e, [
                    { rotulo: t("shell.open"), icone: <SquareArrowOutUpRight size={13} />, aoEscolher: abrirDoc },
                    ...(gerenciado ? [] : [
                      { rotulo: t("shell.rename"), icone: <Pencil size={13} />, atalho: "F2", aoEscolher: () => definirEditando(d.id) },
                    ]),
                    ...(!podeExcluir(d.tipo) ? [] : [
                      {
                        rotulo: t(d.tipo === "formula" ? "delete.assembly" : "delete.document"), icone: <Trash2 size={13} />,
                        atalho: "Del", perigo: true, desligado: excluir.pendente, aoEscolher: () => excluir.apagar(d),
                      },
                    ]),
                  ])}
                  className={cx(
                    "flex w-full items-center gap-1.5 py-1 pr-2 pl-5 text-left text-[12px] hover:bg-surface",
                    d.id === abaAtiva && "bg-accent-soft text-accent",
                  )}
                  title={t("shell.explorerDoc", { tipo: t(`shortType.${d.tipo}`, { defaultValue: t(`type.${d.tipo}`) }), versao: d.versao })}
                >
                  <FileText size={13} className="shrink-0" />
                  <span className="truncate">{d.nome}</span>
                  <span className="ml-auto text-[10px] text-muted">{t(`shortType.${d.tipo}`, { defaultValue: t(`type.${d.tipo}`) })}</span>
                </button>
              )
            })}
          </>
        )}
      </div>
      {navegacao}
      {children && (
        <div className="flex min-h-[40%] flex-1 flex-col border-t border-line">
          <TituloDePainel titulo={t(naFolha ? "sheet.explorer" : "shell.blockLibrary")} />
          {children}
        </div>
      )}
    </div>
  )
}
