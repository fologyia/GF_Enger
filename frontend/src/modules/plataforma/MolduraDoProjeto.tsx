/**
 * A página de um projeto: à esquerda o nome, a situação e as partes dele; ao lado, a parte aberta. No passo a passo da
 * estrutura a lista das etapas toma o lugar do menu, e a parte aparece sozinha.
 */
import {
  ArrowLeft, Calculator, CalendarRange, ClipboardList, FileText, History, LayoutDashboard, Link2, ListTodo, Ruler, ShieldCheck, SquareCheck, Variable,
  type LucideIcon,
} from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { useGuiada, useSequencia } from "@/modules/modelo/Sequencia"
import { mensagemDoErro } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useEstacao, type Modulo } from "@/stores/workspace"

import { EscolherProjeto } from "./EscolherProjeto"
import { texto } from "./ProjetoUI"
import { abrirDocumentoDoProjeto, PAGINA_DO_PROJETO, usePainel } from "./projeto-consultas"

const GESTAO = "ferramenta:plataforma/gestao_projetos"
export const SECAO = {
  resumo: PAGINA_DO_PROJETO, dados: GESTAO, base: "ferramenta:plataforma/base_tecnica", variaveis: "variables",
  planejamento: `${GESTAO}/planejamento`, tarefas: `${GESTAO}/tarefas`, checklist: `${GESTAO}/checklist`,
  conferencia: "ferramenta:plataforma/central_validacao", vinculos: `${PAGINA_DO_PROJETO as "ferramenta:plataforma/painel_industrial"}/vinculos`,
  externos: "ferramenta:plataforma/calculos_manuais", memorial: "documentation", revisoes: `${GESTAO}/revisoes`,
} as const satisfies Record<string, Modulo>
type Secao = keyof typeof SECAO

const GRUPOS: { titulo?: string; itens: [Secao, string, LucideIcon][] }[] = [
  { itens: [["resumo", "projectPage.summary", LayoutDashboard]] },
  { titulo: "projectPage.group.project", itens: [["dados", "projectPage.data", ClipboardList], ["base", "projectPage.basis", Ruler], ["variaveis", "projectPage.variables", Variable]] },
  { titulo: "projectPage.group.follow", itens: [["planejamento", "project.planning", CalendarRange], ["tarefas", "project.tasks", ListTodo], ["checklist", "project.checklist", SquareCheck]] },
  { titulo: "projectPage.group.deliver", itens: [["conferencia", "projectPage.check", ShieldCheck], ["externos", "projectPage.external", Calculator],
    ["vinculos", "project.links", Link2], ["memorial", "projectPage.report", FileText], ["revisoes", "project.revisions", History]] },
]

const COR_DA_SITUACAO: Record<string, string> = {
  "Em elaboração": "text-accent", "Em verificação": "text-warn", Emitido: "text-ok", Suspenso: "text-err", Arquivado: "text-muted",
}

export function Situacao({ nome }: { nome: string }) {
  return nome ? <span className={cx("inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium", COR_DA_SITUACAO[nome] ?? "text-muted")}>
    <span aria-hidden className="size-1.5 rounded-full bg-current" />{nome}</span> : null
}

/** Um quadro da página: título, o que se faz com ele à direita e o conteúdo. */
export function Quadro({ titulo, ajuda, acoes, children, className }: { titulo: string; ajuda?: string; acoes?: ReactNode; children: ReactNode; className?: string }) {
  return <section aria-label={titulo} className={cx("min-w-0 rounded-[9px] border border-line bg-panel", className)}>
    <header className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2">
      <div className="min-w-0 flex-1"><h2 className="text-[13.5px] font-semibold">{titulo}</h2>{ajuda && <p className="text-[12px] text-muted">{ajuda}</p>}</div>
      {acoes}
    </header>
    <div className="p-4">{children}</div>
  </section>
}

/** Um item do menu lateral de uma página com partes. */
export function ItemDoMenu({ nome, Icone, aberto, abrir, marca }: { nome: string; Icone: LucideIcon; aberto: boolean; abrir: () => void; marca?: ReactNode }) {
  return <li><button type="button" aria-current={aberto ? "page" : undefined} onClick={abrir}
    className={cx("flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left", aberto ? "bg-accent-soft font-semibold text-accent" : "hover:bg-surface")}>
    <Icone size={15} aria-hidden className={cx("shrink-0", !aberto && "text-muted")} /><span className="truncate">{nome}</span>{marca}
  </button></li>
}

export function TituloDaParte({ titulo, ajuda, acoes }: { titulo: string; ajuda?: string; acoes?: ReactNode }) {
  return <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
    <div className="min-w-0 flex-1"><h1 className="text-[20px] leading-tight font-semibold tracking-tight">{titulo}</h1>
      {ajuda && <p className="mt-0.5 text-muted">{ajuda}</p>}</div>
    {acoes}
  </header>
}

function Menu({ id }: { id: string }) {
  const { t } = useTranslation()
  const { modulo, irPara, definirPassoAPasso } = useEstacao()
  const { data: projeto } = useProjeto(id)
  const { data: painel } = usePainel(id)
  const aqui = modulo === "ferramenta:plataforma/central_relatorios" ? "documentation" : modulo
  const bloqueios = Number((painel?.validacao.contagens as Record<string, number> | undefined)?.Bloqueio ?? 0)
  const contas: Partial<Record<Secao, [number, string]>> = {
    tarefas: [painel?.tarefas.filter((x) => x.status !== "Concluído").length ?? 0, "bg-surface-2 text-muted"],
    checklist: [Number(painel?.resumo_checklist.abertos ?? 0), "bg-surface-2 text-muted"],
    conferencia: [bloqueios, "bg-warn/15 text-warn"],
  }
  const abrir = (secao: Secao) => {
    definirPassoAPasso(false)
    const tabela = secao === "variaveis" && projeto?.documentos.find((d) => d.tipo === "variables")
    if (tabela) abrirDocumentoDoProjeto(tabela)
    else irPara(SECAO[secao])
  }
  return <nav aria-label={t("project.sections")} className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-panel pb-4 text-[13px]">
    <button type="button" onClick={() => irPara("overview")} className="flex h-10 shrink-0 items-center gap-1.5 px-4 text-[12.5px] text-muted hover:text-text">
      <ArrowLeft size={14} aria-hidden />{t("area.allProjects")}
    </button>
    <div className="border-b border-line px-4 pb-3">
      <p className="text-[15px] leading-snug font-semibold break-words">{projeto?.nome}</p>
      <p className="mb-1 truncate text-[12px] text-muted">{[texto(painel?.cadastro.codigo), texto(painel?.cadastro.cliente)].filter(Boolean).join(" · ")}</p>
      <Situacao nome={painel?.situacao ?? ""} />
    </div>
    {GRUPOS.map(({ titulo, itens }) => <div key={titulo ?? ""} className="px-2 pt-2">
      {titulo && <h2 className="px-2 pt-1.5 pb-1 text-[11.5px] font-semibold text-muted">{t(titulo)}</h2>}
      <ul>{itens.map(([secao, nome, Icone]) => {
        const [quantos, cor] = contas[secao] ?? [0, ""]
        return <ItemDoMenu key={secao} nome={t(nome)} Icone={Icone} aberto={SECAO[secao] === aqui} abrir={() => abrir(secao)}
          marca={quantos > 0 && <span aria-hidden className={cx("ml-auto rounded-full px-1.5 text-[11px] font-semibold tabular-nums", cor)}>{quantos}</span>} />
      })}</ul>
    </div>)}
  </nav>
}

/** `solta`: a parte cuida da própria rolagem e do título. */
export function MolduraDoProjeto({ titulo, ajuda, acoes, solta = false, children }: {
  titulo: string; ajuda?: string; acoes?: ReactNode; solta?: boolean; children: (id: string) => ReactNode
}) {
  const { t } = useTranslation()
  const id = useEstacao((s) => s.projetoId)
  const projeto = useProjeto(id)
  const guiada = useGuiada(useSequencia())
  if (!id) return <EscolherProjeto titulo={t(titulo)} />
  const parte = solta ? <div className="min-h-0 min-w-0 flex-1">{children(id)}</div>
    : <div key={id} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[2400px] flex-col gap-4 px-6 py-5 text-[13px]">
        <TituloDaParte titulo={t(titulo)} ajuda={ajuda && t(ajuda)} acoes={acoes} />
        {projeto.error ? <p role="alert" className="text-err">{mensagemDoErro(projeto.error)}</p> : children(id)}
      </div>
    </div>
  return guiada ? <div className="flex h-full">{parte}</div>
    : <div className="flex h-full" data-testid="pagina-do-projeto"><Menu id={id} />{parte}</div>
}
