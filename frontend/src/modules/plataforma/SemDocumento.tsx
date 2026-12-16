import { FilePlus, FolderOpen, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, Vazio } from "@/components/ui"
import { useProjeto } from "@/services/consultas"
import { useEstacao, type Aba } from "@/stores/workspace"

/**
 * O centro de uma ferramenta sem documento aberto: o que ela faz, o botão de criar um novo e os
 * documentos do mesmo tipo que o projeto já tem, para abrir com um clique. Sem projeto aberto, diz
 * isso e leva à lista de projetos.
 */
export function SemDocumento({ titulo, descricao, tipos, icone: Icone, novo, rotuloDaLista, listaVazia, acoes }: {
  titulo: string
  descricao?: string
  /** Os tipos de documento da ferramenta; o primeiro é o que a aba abre. */
  tipos: Aba["tipo"][]
  icone: LucideIcon
  novo: { rotulo: string; criar: () => void; pendente?: boolean; testId?: string }
  rotuloDaLista: string
  listaVazia: string
  acoes?: ReactNode
}) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const abrirAba = useEstacao((s) => s.abrirAba)
  const irPara = useEstacao((s) => s.irPara)
  const projeto = useProjeto(projetoId)
  if (!projetoId) {
    return (
      <Vazio titulo={t("builder.noProject")}>
        {descricao && <p className="mb-2 max-w-md text-center text-[12px] text-muted">{descricao}</p>}
        <Botao variante="primario" className="mt-2" data-testid={novo.testId} onClick={() => irPara("overview")}>
          <FolderOpen size={13} />{t("docs.openProject")}
        </Botao>
      </Vazio>
    )
  }
  const documentos = (projeto.data?.documentos ?? []).filter((d) => tipos.includes(d.tipo as Aba["tipo"]))
    .sort((a, b) => a.nome.localeCompare(b.nome))
  return (
    <div className="flex h-full items-center justify-center p-6">
      <section aria-label={rotuloDaLista} className="w-full max-w-lg space-y-3 rounded-lg border border-line bg-panel p-4">
        <div>
          <h2 className="text-[13px] font-semibold">{titulo}</h2>
          {descricao && <p className="text-[12px] text-muted">{descricao}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Botao variante="primario" disabled={novo.pendente} data-testid={novo.testId} onClick={novo.criar}>
            <FilePlus size={13} />{novo.rotulo}
          </Botao>
          {acoes}
        </div>
        <div className="space-y-1">
          <h3 className="text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{rotuloDaLista}</h3>
          {projeto.isPending ? <p className="text-muted">{t("formulaParts.loading")}</p>
            : documentos.length === 0 ? <p className="text-muted">{listaVazia}</p>
              : <ul className="max-h-[50vh] overflow-y-auto">{documentos.map((d) => <li key={d.id}>
                <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent-soft"
                  onClick={() => abrirAba({ documentoId: d.id, projetoId, tipo: d.tipo as Aba["tipo"], nome: d.nome })}>
                  <Icone size={13} className="shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{d.nome}</span>
                  <span className="shrink-0 text-muted">{t("formulaParts.version", { versao: d.versao })}</span>
                </button>
              </li>)}</ul>}
        </div>
      </section>
    </div>
  )
}
