/** O explorador lateral: o projeto aberto com os documentos dele e o conteúdo do módulo ativo. */
import { FilePlus, FileText, FolderOpen, Pencil, SquareArrowOutUpRight } from "lucide-react"
import { useState, type ReactNode } from "react"

import { NomeEditavel, useMenuDeContexto } from "@/components/MenuDeContexto"
import { BotaoIcone, cx, TituloDePainel } from "@/components/ui"
import { useProjeto } from "@/services/consultas"
import { useRenomearDocumento } from "@/services/renomear"
import { useEstacao } from "@/stores/workspace"

const NOME_DO_TIPO = { formula: "Montagem", drawing: "Desenho", section: "Seção", assembly: "Estrutura", beam: "Estrutura (viga)", variables: "Variáveis" } as const

export function Explorador({ aoNovaMontagem, motivoNovaMontagem, navegacao, children }: {
  aoNovaMontagem: () => void
  motivoNovaMontagem: string | null
  navegacao?: ReactNode
  children?: ReactNode
}) {
  const { projetoId, abaAtiva, abrirAba, irPara } = useEstacao()
  const { data: projeto } = useProjeto(projetoId)
  const { abrir, menu } = useMenuDeContexto()
  const renomear = useRenomearDocumento()
  const [editando, definirEditando] = useState<string | null>(null)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {menu}
      <TituloDePainel titulo="Projeto">
        <BotaoIcone rotulo="Abrir lista de projetos" onClick={() => irPara("overview")}>
          <FolderOpen size={14} />
        </BotaoIcone>
        <BotaoIcone rotulo="Nova montagem" onClick={aoNovaMontagem}
          disabled={!projetoId || !!motivoNovaMontagem} title={motivoNovaMontagem ?? undefined}>
          <FilePlus size={14} />
        </BotaoIcone>
      </TituloDePainel>
      <div className="max-h-[38%] shrink-0 overflow-y-auto py-1">
        {!projeto ? (
          <p className="px-3 py-2 text-[12px] text-muted">Nenhum projeto aberto. Abra um na Visão geral.</p>
        ) : (
          <>
            <div className="truncate px-3 py-1 text-[12px] font-semibold" title={projeto.nome}>
              {projeto.nome}
            </div>
            {projeto.documentos.length === 0 && <p className="px-3 text-[12px] text-muted">Sem documentos.</p>}
            {projeto.documentos.map((d) => {
              const abrirDoc = () => abrirAba({ documentoId: d.id, projetoId: projeto.id, tipo: d.tipo, nome: d.nome })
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
                  onKeyDown={(e) => { if (e.key === "F2") { e.preventDefault(); definirEditando(d.id) } }}
                  onContextMenu={(e) => abrir(e, [
                    { rotulo: "Abrir", icone: <SquareArrowOutUpRight size={13} />, aoEscolher: abrirDoc },
                    { rotulo: "Renomear", icone: <Pencil size={13} />, atalho: "F2", aoEscolher: () => definirEditando(d.id) },
                  ])}
                  className={cx(
                    "flex w-full items-center gap-1.5 py-1 pr-2 pl-5 text-left text-[12px] hover:bg-surface",
                    d.id === abaAtiva && "bg-accent-soft text-accent",
                  )}
                  title={`${NOME_DO_TIPO[d.tipo]} · versão ${d.versao} · botão direito para renomear`}
                >
                  <FileText size={13} className="shrink-0" />
                  <span className="truncate">{d.nome}</span>
                  <span className="ml-auto text-[10px] text-muted">{NOME_DO_TIPO[d.tipo]}</span>
                </button>
              )
            })}
          </>
        )}
      </div>
      {navegacao}
      {children && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-line">
          <TituloDePainel titulo="Biblioteca de blocos" />
          {children}
        </div>
      )}
    </div>
  )
}
