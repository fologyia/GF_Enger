/** Barra superior global: identidade, menus, salvar, processamento e alterações não salvas. */
import { useTranslation } from "react-i18next"
import * as Menu from "@radix-ui/react-dropdown-menu"
import { Loader2, Moon, Save, Sun } from "lucide-react"
import type { ReactNode } from "react"

import { BotaoIcone, cx } from "@/components/ui"
import { podeExcluir, useApagarDocumento, useApagarProjeto } from "@/services/apagar"
import { useProjeto } from "@/services/consultas"
import { useComandos, type NomeDoComando } from "@/stores/comandos"
import { precisaGravar, useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"

function Item({
  children,
  comando,
  aoEscolher,
  atalho,
  desabilitado,
  motivo,
}: {
  children: ReactNode
  comando?: NomeDoComando
  aoEscolher?: () => void
  atalho?: string
  desabilitado?: boolean
  motivo?: string | null
}) {
  const acao = useComandos((s) => (comando ? s.comandos[comando] : undefined))
  const efeito = aoEscolher ?? acao
  return (
    <Menu.Item
      disabled={desabilitado || !!motivo || !efeito}
      title={motivo ?? undefined}
      onSelect={() => efeito?.()}
      className="flex h-7 cursor-default items-center justify-between gap-6 rounded px-2 text-[12px] outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-accent data-[highlighted]:text-white"
    >
      <span>{children}</span>
      {atalho && <span className="text-[11px] opacity-70">{atalho}</span>}
    </Menu.Item>
  )
}

const Separador = () => <Menu.Separator className="my-1 h-px bg-line" />

function MenuDoTopo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="h-7 rounded px-2 text-[12px] text-muted outline-none hover:bg-surface hover:text-text data-[state=open]:bg-surface data-[state=open]:text-text">
        {titulo}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={2}
          className="z-50 min-w-56 rounded-md border border-line bg-panel p-1 text-text shadow-xl"
        >
          {children}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

export function BarraDeMenus({ aoNovaMontagem, motivoNovaMontagem }: {
  aoNovaMontagem: () => void
  motivoNovaMontagem: string | null
}) {
  const { t } = useTranslation()
  const { tema, definirTema, irPara, alternarPainel, alternarMaximizado, abaAtiva, abas, projetoId } = useEstacao()
  const { data: projeto } = useProjeto(projetoId)
  const excluirProjeto = useApagarProjeto()
  const excluirDocumento = useApagarDocumento()
  const doc = useFormulas((s) => (abaAtiva && !motivoNovaMontagem ? s.docs[abaAtiva] : undefined))
  const salvar = useComandos((s) => s.comandos.salvar)
  const aba = abas.find((a) => a.documentoId === abaAtiva)
  const naoSalvo = precisaGravar(doc)
  const processando = !!doc?.calculando || !!doc?.gravando

  return (
    <header className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
      <div className="mr-2 flex items-center gap-2 pl-1">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="1" y="1" width="18" height="18" rx="4" fill="var(--accent)" />
          <path d="M5 13.5 9 6l2.4 4.4L13 8l2 5.5" fill="none" stroke="white" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
        <span className="text-[13px] font-semibold tracking-tight">
          GBEnger <span className="font-normal text-muted">Studio</span>
        </span>
      </div>
      <nav className="flex items-center" aria-label={t("shell.menus")}>
        <MenuDoTopo titulo={t("shell.project")}>
          <Item aoEscolher={() => irPara("overview")}>{t("shell.projectMenu")}</Item>
          <Item aoEscolher={aoNovaMontagem} motivo={motivoNovaMontagem}>{t("shell.newAssembly")}</Item>
          <Separador />
          <Item comando="salvar" atalho="Ctrl+S" desabilitado={processando}>
            {t("shell.save")}
          </Item>
          <Item comando="salvarRevisao" desabilitado={processando}>{t("shell.saveRevision")}</Item>
          <Separador />
          <Item comando="importar">{t("shell.importAssembly")}</Item>
          <Item comando="exportar">{t("shell.exportAssembly")}</Item>
          <Item comando="baixarWord" desabilitado={processando}>{t("shell.downloadWord")}</Item>
          <Item comando="baixarExcel" desabilitado={processando}>{t("shell.downloadExcel")}</Item>
          <Separador />
          <Item desabilitado={!aba || !podeExcluir(aba.tipo) || excluirDocumento.pendente || processando}
            aoEscolher={() => aba && excluirDocumento.apagar({ id: aba.documentoId, nome: aba.nome, tipo: aba.tipo, projeto_id: aba.projetoId })}>
            {t(aba && aba.tipo !== "formula" && podeExcluir(aba.tipo) ? "delete.document" : "delete.assembly")}
          </Item>
          <Item desabilitado={!projeto || excluirProjeto.pendente} aoEscolher={() => projeto && excluirProjeto.apagar(projeto)}>
            {t("delete.project")}
          </Item>
        </MenuDoTopo>
        <MenuDoTopo titulo={t("shell.edit")}>
          <Item comando="desfazer" atalho="Ctrl+Z">
            {t("shell.undo")}
          </Item>
          <Item comando="refazer" atalho="Ctrl+Y">
            {t("shell.redo")}
          </Item>
          <Separador />
          <Item comando="copiar" atalho="Ctrl+C">
            {t("shell.copyBlocks")}
          </Item>
          <Item comando="colar" atalho="Ctrl+V">
            {t("shell.pasteBlocks")}
          </Item>
          <Item comando="excluir" atalho="Del">
            {t("shell.deleteSelection")}
          </Item>
          <Item comando="selecionarTudo" atalho="Ctrl+A">
            {t("shell.selectAll")}
          </Item>
          <Separador />
          <Item comando="limpar">{t("shell.clearBoard")}</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo={t("shell.insert")}>
          <Item aoEscolher={() => alternarPainel("explorador", true)}>{t("shell.insertBlock")}</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo={t("shell.tools")}>
          <Item comando="organizar">{t("shell.autoLayout")}</Item>
          <Item comando="rastrear">{t("shell.trace")}</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo={t("shell.view")}>
          <Item comando="ajustar" atalho="F">
            {t("shell.fit")}
          </Item>
          <Item aoEscolher={alternarMaximizado} atalho="Ctrl+Shift+M">
            {t("shell.maximize")}
          </Item>
          <Separador />
          <Item aoEscolher={() => alternarPainel("explorador")} atalho="Ctrl+B">
            {t("shell.explorer")}
          </Item>
          <Item aoEscolher={() => alternarPainel("inspetor")} atalho="Ctrl+Alt+I">
            {t("shell.inspector")}
          </Item>
          <Item aoEscolher={() => alternarPainel("inferior")} atalho="Ctrl+J">
            {t("shell.lowerPanel")}
          </Item>
          <Separador />
          <Item aoEscolher={() => definirTema(tema === "dark" ? "light" : "dark")}>
            {tema === "dark" ? t("shell.lightTheme") : t("shell.darkTheme")}
          </Item>
        </MenuDoTopo>
        <MenuDoTopo titulo={t("shell.help")}>
          <Item aoEscolher={() => window.open("/api/docs", "_blank", "noopener")}>{t("shell.apiDocs")}</Item>
          <Item aoEscolher={() => irPara("settings")}>{t("shell.aboutEngine")}</Item>
        </MenuDoTopo>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        {aba && (
          <span className="max-w-[280px] truncate text-[12px] text-muted" title={aba.nome}>
            {aba.nome}
          </span>
        )}
        {processando && (
          <span className="inline-flex items-center gap-1 text-[11.5px] text-muted" role="status">
            <Loader2 size={13} className="animate-spin" /> {doc?.gravando ? t("shell.saving") : t("shell.calculating")}
          </span>
        )}
        {doc && (
          <span
            className={cx("text-[11.5px]", naoSalvo ? "text-warn" : "text-muted")}
            data-testid="estado-de-salvamento"
          >
            {doc.erroAoGravar ? t("shell.saveError") : naoSalvo ? `● ${t("shell.unsaved")}` : t("shell.saved")}
          </span>
        )}
        <BotaoIcone rotulo={t("shell.save")} atalho="Ctrl+S" disabled={!salvar || processando} onClick={() => salvar?.()}>
          <Save size={15} />
        </BotaoIcone>
        <BotaoIcone
          rotulo={tema === "dark" ? t("shell.lightTheme") : t("shell.darkTheme")}
          onClick={() => definirTema(tema === "dark" ? "light" : "dark")}
        >
          {tema === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </BotaoIcone>
      </div>
    </header>
  )
}
