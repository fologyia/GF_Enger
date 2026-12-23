/**
 * A barra do alto, uma só: Início, a área em que se está (e a troca por ali mesmo), os menus, o estado do
 * documento, o projeto aberto, a busca, o tema, as configurações e a conta.
 */
import * as Menu from "@radix-ui/react-dropdown-menu"
import { Check, ChevronDown, ChevronRight, FileText, Folder, FolderOpen, House, Library, LockKeyhole, Moon, Search, Settings, Sun, UserRound } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { BotaoIcone, cx } from "@/components/ui"
import { AREAS, modulosDaArea, vistaDaArea, type AreaDoPrograma } from "@/modules/inicio/areas"
import { PAGINA_DO_PROJETO } from "@/modules/plataforma/projeto-consultas"
import { LugarDaBarra } from "@/modules/plataforma/TelaDeCalculo"
import type { ModuloDoCatalogo } from "@/services/api"
import { useProjeto, useProjetos } from "@/services/consultas"
import { motivoDeBloqueio } from "@/services/liberacao"
import { deDocumento, useEstacao, type Modulo } from "@/stores/workspace"

import { EstadoDoDocumento, MenusDoPrograma } from "./BarraDeMenus"

/** As telas que servem a todas as áreas. */
const COMUNS = [
  { vista: "overview", titulo: "shell.projects", secao: "projetos", Icone: Folder },
  { vista: "library", titulo: "shell.libraries", secao: "bibliotecas", Icone: Library },
  { vista: "documentation", titulo: "shell.documentation", secao: "documentacao", Icone: FileText },
] as const satisfies { vista: Modulo; titulo: string; secao: string; Icone: typeof Folder }[]
export type SecaoComum = (typeof COMUNS)[number]["secao"] | "configuracoes"

const CONTEUDO = "z-50 max-h-[70vh] min-w-60 overflow-y-auto rounded-md border border-line bg-panel p-1 text-text shadow-xl"
const ITEM = "flex h-8 cursor-default items-center gap-2.5 rounded px-2 text-[12.5px] outline-none data-[disabled]:opacity-45 data-[highlighted]:bg-accent data-[highlighted]:text-white"
const GATILHO = "flex h-7 min-w-0 items-center gap-1.5 rounded px-2 text-[12.5px] outline-none hover:bg-surface-2 focus-visible:ring-1 focus-visible:ring-accent data-[state=open]:bg-surface-2"

const Ponto = ({ cor }: { cor: string }) => <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cor }} />

function TrocarDeArea({ area, secao, modulos }: { area?: AreaDoPrograma; secao?: SecaoComum; modulos: readonly ModuloDoCatalogo[] }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const comum = COMUNS.find((c) => c.secao === secao)
  const nome = area ? t(`area.title.${area.id}`) : t(comum?.titulo ?? "shell.settings")
  return <Menu.Root>
    <Menu.Trigger data-testid="trocar-area" aria-label={t("area.switch", { nome })} className={cx(GATILHO, "bg-surface font-semibold")}>
      <Ponto cor={area?.cor ?? "var(--muted)"} /><span className="truncate">{nome}</span><ChevronDown size={14} aria-hidden className="shrink-0 text-muted" />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content align="start" sideOffset={3} className={CONTEUDO}>
        {AREAS.map((a) => {
          const dela = modulosDaArea(modulos, a)
          if (!dela.length) return null
          const motivo = dela.every((m) => motivoDeBloqueio(m)) ? motivoDeBloqueio(dela[0]!) : null
          return <Menu.Item key={a.id} className={ITEM} disabled={!!motivo} title={motivo ?? undefined} data-testid={`ir-para-${a.id}`}
            onSelect={() => irPara(vistaDaArea(a.id))}>
            <Ponto cor={a.cor} />{t(`area.title.${a.id}`)}
            {motivo ? <LockKeyhole size={13} aria-hidden className="ml-auto" /> : a.id === area?.id && <Check size={14} aria-hidden className="ml-auto" />}
          </Menu.Item>
        })}
        <Menu.Separator className="my-1 h-px bg-line" />
        {COMUNS.map(({ vista, titulo, secao: dela, Icone }) => <Menu.Item key={vista} className={ITEM} onSelect={() => irPara(vista)}>
          <Icone size={14} aria-hidden className="-mx-[3px]" />{t(titulo)}{dela === secao && !area && <Check size={14} aria-hidden className="ml-auto" />}
        </Menu.Item>)}
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}

function ProjetoAberto() {
  const { t } = useTranslation()
  const { projetoId, modulo, abrirProjeto, irPara } = useEstacao()
  const { data: aberto } = useProjeto(projetoId)
  const { data: projetos } = useProjetos()
  const trocar = (id: string) => {
    abrirProjeto(id)
    // Numa tela de documento, a aba tem de ser do projeto escolhido.
    if (deDocumento(modulo)) irPara(modulo)
    // Na lista dos projetos, escolher um é abri-lo.
    else if (modulo === "overview") irPara(PAGINA_DO_PROJETO)
  }
  return <Menu.Root>
    <Menu.Trigger data-testid="projeto-aberto" aria-label={aberto ? t("area.projectOpen", { nome: aberto.nome }) : t("area.chooseProject")}
      className={cx(GATILHO, "max-w-48 border border-line", !aberto && "text-muted")}>
      <FolderOpen size={14} aria-hidden className="shrink-0 text-muted" /><span className="truncate">{aberto?.nome ?? t("area.chooseProject")}</span>
      <ChevronDown size={14} aria-hidden className="shrink-0 text-muted" />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content align="end" sideOffset={3} className={cx(CONTEUDO, "max-w-80")}>
        {(projetos ?? []).map((p) => <Menu.Item key={p.id} className={ITEM} onSelect={() => trocar(p.id)}>
          <span className="truncate">{p.nome}</span>{p.id === projetoId && <Check size={14} aria-hidden className="ml-auto shrink-0" />}
        </Menu.Item>)}
        {!!projetos?.length && <Menu.Separator className="my-1 h-px bg-line" />}
        <Menu.Item className={ITEM} onSelect={() => irPara("overview")}><Folder size={14} aria-hidden />{t("area.allProjects")}</Menu.Item>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}

export function Cabecalho({ area, secao, modulos, aoNovaMontagem, motivoNovaMontagem, abrirBusca, menus, projeto }: {
  area?: AreaDoPrograma
  secao?: SecaoComum
  modulos: readonly ModuloDoCatalogo[]
  aoNovaMontagem: () => void
  motivoNovaMontagem: string | null
  abrirBusca: () => void
  /** Os menus são do trabalho em documentos; a tela de entrada não os tem. */
  menus: boolean
  /** O projeto aberto, onde ele diz algo: os cadernos de Cálculos não são de projeto. */
  projeto: boolean
}) {
  const { t } = useTranslation()
  const { tema, definirTema, modulo, irPara } = useEstacao()
  const naEntrada = modulo === "inicio"
  const Marca = ({ children }: { children: ReactNode }) => <span className="flex shrink-0 items-center gap-2 px-1">{children}</span>
  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-panel px-2.5">
      <Marca>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="1" y="1" width="18" height="18" rx="4" fill="var(--accent)" />
          <path d="M5 13.5 9 6l2.4 4.4L13 8l2 5.5" fill="none" stroke="white" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
        <span className={cx("text-[13px] font-semibold tracking-tight", !naEntrada && "hidden min-[1280px]:inline")}>
          GBEnger <span className="font-normal text-muted">Studio</span>
        </span>
      </Marca>
      {!naEntrada && <nav aria-label={t("shell.navigation")} className="ml-1 flex min-w-0 items-center gap-1">
        <button type="button" data-testid="inicio" onClick={() => irPara("inicio")} className={cx(GATILHO, "shrink-0 text-muted hover:text-text")}>
          <House size={15} aria-hidden />{t("area.home")}
        </button>
        <ChevronRight size={14} aria-hidden className="shrink-0 text-muted" />
        <TrocarDeArea area={area} secao={secao} modulos={modulos} />
      </nav>}
      {menus ? <div className="ml-2 shrink-0"><MenusDoPrograma aoNovaMontagem={aoNovaMontagem} motivoNovaMontagem={motivoNovaMontagem} /></div>
        : !naEntrada && <LugarDaBarra />}
      <div className="ml-auto flex min-w-0 items-center gap-1">
        {menus && <EstadoDoDocumento montadorLiberado={!motivoNovaMontagem} />}
        {projeto && <ProjetoAberto />}
        <BotaoIcone rotulo={t("shell.find")} atalho="Ctrl+K" aria-keyshortcuts="Control+K Meta+K" onClick={abrirBusca}><Search size={16} /></BotaoIcone>
        <BotaoIcone rotulo={tema === "dark" ? t("shell.lightTheme") : t("shell.darkTheme")} onClick={() => definirTema(tema === "dark" ? "light" : "dark")}>
          {tema === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </BotaoIcone>
        <BotaoIcone rotulo={t("shell.settings")} ativo={modulo === "settings"} onClick={() => irPara("settings")}><Settings size={16} /></BotaoIcone>
        <BotaoIcone rotulo={t("accounts.account")} ativo={modulo === "ferramenta:plataforma/conta"} onClick={() => irPara("ferramenta:plataforma/conta")}>
          <UserRound size={16} />
        </BotaoIcone>
      </div>
    </header>
  )
}
