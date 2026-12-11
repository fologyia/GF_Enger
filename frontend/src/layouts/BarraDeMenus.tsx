/** Barra superior global: identidade, menus, salvar, processamento e alterações não salvas. */
import * as Menu from "@radix-ui/react-dropdown-menu"
import { Loader2, Moon, Save, Sun } from "lucide-react"
import type { ReactNode } from "react"

import { BotaoIcone, cx } from "@/components/ui"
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
  const { tema, definirTema, irPara, alternarPainel, alternarMaximizado, abaAtiva, abas } = useEstacao()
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
      <nav className="flex items-center" aria-label="Menus">
        <MenuDoTopo titulo="Projeto">
          <Item aoEscolher={() => irPara("overview")}>Projetos…</Item>
          <Item aoEscolher={aoNovaMontagem} motivo={motivoNovaMontagem}>Nova montagem</Item>
          <Separador />
          <Item comando="salvar" atalho="Ctrl+S" desabilitado={processando}>
            Salvar
          </Item>
          <Item comando="salvarRevisao" desabilitado={processando}>Registrar revisão…</Item>
          <Separador />
          <Item comando="importar">Abrir montagem (.json)…</Item>
          <Item comando="exportar">Exportar montagem (.json)</Item>
          <Item comando="baixarWord" desabilitado={processando}>Baixar em Word (.docx)</Item>
          <Item comando="baixarExcel" desabilitado={processando}>Baixar em Excel (.xlsx)</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo="Editar">
          <Item comando="desfazer" atalho="Ctrl+Z">
            Desfazer
          </Item>
          <Item comando="refazer" atalho="Ctrl+Y">
            Refazer
          </Item>
          <Separador />
          <Item comando="copiar" atalho="Ctrl+C">
            Copiar blocos
          </Item>
          <Item comando="colar" atalho="Ctrl+V">
            Colar blocos
          </Item>
          <Item comando="excluir" atalho="Del">
            Excluir seleção
          </Item>
          <Item comando="selecionarTudo" atalho="Ctrl+A">
            Selecionar tudo
          </Item>
          <Separador />
          <Item comando="limpar">Limpar a prancheta</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo="Inserir">
          <Item aoEscolher={() => alternarPainel("explorador", true)}>Bloco da biblioteca…</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo="Ferramentas">
          <Item comando="organizar">Organizar automaticamente</Item>
          <Item comando="rastrear">Rastrear o resultado</Item>
        </MenuDoTopo>
        <MenuDoTopo titulo="Visualização">
          <Item comando="ajustar" atalho="F">
            Ajustar à tela
          </Item>
          <Item aoEscolher={alternarMaximizado} atalho="Ctrl+Shift+M">
            Maximizar a área de trabalho
          </Item>
          <Separador />
          <Item aoEscolher={() => alternarPainel("explorador")} atalho="Ctrl+B">
            Explorador
          </Item>
          <Item aoEscolher={() => alternarPainel("inspetor")} atalho="Ctrl+Alt+I">
            Inspetor
          </Item>
          <Item aoEscolher={() => alternarPainel("inferior")} atalho="Ctrl+J">
            Painel inferior
          </Item>
          <Separador />
          <Item aoEscolher={() => definirTema(tema === "dark" ? "light" : "dark")}>
            Tema {tema === "dark" ? "claro" : "escuro"}
          </Item>
        </MenuDoTopo>
        <MenuDoTopo titulo="Ajuda">
          <Item aoEscolher={() => window.open("/api/docs", "_blank", "noopener")}>Documentação da API</Item>
          <Item aoEscolher={() => irPara("settings")}>Sobre o motor de cálculo</Item>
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
            <Loader2 size={13} className="animate-spin" /> {doc?.gravando ? "Gravando" : "Calculando"}
          </span>
        )}
        {doc && (
          <span
            className={cx("text-[11.5px]", naoSalvo ? "text-warn" : "text-muted")}
            data-testid="estado-de-salvamento"
          >
            {doc.erroAoGravar ? "Erro ao gravar" : naoSalvo ? "● Alterações não salvas" : "Salvo"}
          </span>
        )}
        <BotaoIcone rotulo="Salvar" atalho="Ctrl+S" disabled={!salvar || processando} onClick={() => salvar?.()}>
          <Save size={15} />
        </BotaoIcone>
        <BotaoIcone
          rotulo={tema === "dark" ? "Tema claro" : "Tema escuro"}
          onClick={() => definirTema(tema === "dark" ? "light" : "dark")}
        >
          {tema === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </BotaoIcone>
      </div>
    </header>
  )
}
