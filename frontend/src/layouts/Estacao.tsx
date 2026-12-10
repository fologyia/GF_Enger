/**
 * A estação de trabalho do GBEnger Studio: barra de menus, trilho de módulos, explorador, abas de
 * documentos, área central, inspetor, painel inferior e barra de status.
 *
 * Os painéis são redimensionáveis, recolhíveis e lembrados entre sessões (autoSaveId). Cada
 * módulo entrega o conteúdo dos painéis; um módulo novo entra em `MODULOS` sem mexer no resto.
 */
import { useQueryClient } from "@tanstack/react-query"
import {
  Boxes,
  FileBox,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pencil,
  PenTool,
  Ruler,
  Settings,
  Sigma,
  Square,
  Variable,
  X,
} from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from "react-resizable-panels"

import { NomeEditavel, useMenuDeContexto } from "@/components/MenuDeContexto"
import { BotaoIcone, cx, TituloDePainel } from "@/components/ui"
import { CentroDaAnalise } from "@/modules/analise-desenho/CentroDaAnalise"
import { DocumentacaoDoProjeto } from "@/modules/documentacao/Documentacao"
import { CentroDoMontador } from "@/modules/formula-studio/CentroDoMontador"
import { ExploradorDoMontador } from "@/modules/formula-studio/Explorador"
import { InspetorDoMontador } from "@/modules/formula-studio/Inspetor"
import { PainelInferiorDoMontador } from "@/modules/formula-studio/PainelInferior"
import { useArquivosDoMontador } from "@/modules/formula-studio/useArquivos"
import { CentroDaBiblioteca } from "@/modules/library/Biblioteca"
import { CentroDoConjunto } from "@/modules/conjuntos/CentroDoConjunto"
import { CentroDaSecao } from "@/modules/secao/CentroDaSecao"
import { CentroDasVariaveis } from "@/modules/variaveis/CentroDasVariaveis"
import { CentroDaViga } from "@/modules/vigas/CentroDaViga"
import { CentroDaVisaoGeral, criarMontagem } from "@/modules/overview/VisaoGeral"
import { CentroDeConfiguracoes } from "@/modules/settings/Configuracoes"
import { useRenomearDocumento } from "@/services/renomear"
import { executarComando } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"
import { MODOS_DA_FORMULA, MODULOS_DE_DOCUMENTO, useEstacao, type Modulo } from "@/stores/workspace"

import { BarraDeMenus } from "./BarraDeMenus"
import { BarraDeStatus } from "./BarraDeStatus"
import { Explorador } from "./Explorador"

interface DefinicaoDeModulo {
  id: Modulo
  titulo: string
  icone?: ReactNode
  centro: () => ReactNode
  inspetor?: () => ReactNode
  inferior?: () => ReactNode
  explorador?: () => ReactNode
}

const MODULOS: DefinicaoDeModulo[] = [
  { id: "overview", titulo: "Projetos", centro: () => <CentroDaVisaoGeral /> },
  {
    id: "formula",
    titulo: "Montador de fórmulas",
    icone: <Sigma size={18} />,
    centro: () => <CentroDoMontador />,
    inspetor: () => <InspetorDoMontador />,
    inferior: () => <PainelInferiorDoMontador />,
    explorador: () => <ExploradorDoMontador />,
  },
  {
    id: "drawing",
    titulo: "Análise sobre desenho",
    icone: <PenTool size={18} />,
    centro: () => <CentroDaAnalise />,
  },
  {
    id: "section",
    titulo: "Desenhar seção",
    icone: <Square size={18} />,
    centro: () => <CentroDaSecao />,
  },
  {
    id: "assembly",
    titulo: "Conjuntos",
    icone: <Boxes size={18} />,
    centro: () => <CentroDoConjunto />,
  },
  {
    id: "beam",
    titulo: "Vigas e eixos",
    icone: <Ruler size={18} />,
    centro: () => <CentroDaViga />,
  },
  {
    id: "variables",
    titulo: "Variáveis do projeto",
    icone: <Variable size={18} />,
    centro: () => <CentroDasVariaveis />,
  },
  { id: "library", titulo: "Bibliotecas", centro: () => <CentroDaBiblioteca /> },
  { id: "documentation", titulo: "Documentação", centro: () => <DocumentacaoDoProjeto /> },
  { id: "settings", titulo: "Configurações", centro: () => <CentroDeConfiguracoes /> },
]

const ferramentas = MODULOS.filter((m) => (MODULOS_DE_DOCUMENTO as readonly string[]).includes(m.id))
const areas = [["overview", "Projetos"], ["formula", "Engenharia"], ["library", "Bibliotecas"], ["documentation", "Documentação"]] as const

function ModosDoDocumento() {
  const { modulo, abaAtiva, vistas, definirModo, alternarPainel, maximizado, alternarMaximizado } = useEstacao()
  if (modulo !== "formula" || !abaAtiva) return null
  const modo = vistas[abaAtiva]?.modo ?? "Modelo"
  return <nav aria-label="Modos do Montador" className="flex shrink-0 gap-1 border-b border-line bg-panel px-2">
    {MODOS_DA_FORMULA.map((nome) => <button key={nome} type="button" aria-pressed={nome === modo}
      className={cx("px-3 py-1.5 text-[12px]", nome === modo ? "border-b-2 border-accent text-text" : "text-muted hover:text-text")}
      onClick={() => {
        definirModo(abaAtiva, nome)
        if (maximizado) alternarMaximizado()
        alternarPainel("inferior", true)
      }}>{nome}</button>)}
  </nav>
}

const Puxador = ({ vertical = false }: { vertical?: boolean }) => (
  <PanelResizeHandle
    className={cx(
      "bg-line transition-colors hover:bg-accent data-[resize-handle-state=drag]:bg-accent",
      vertical ? "h-px" : "w-px",
    )}
  />
)

function AbasDeDocumentos() {
  const { abas, abaAtiva, ativarAba, fecharAba } = useEstacao()
  const { abrir, menu } = useMenuDeContexto()
  const renomear = useRenomearDocumento()
  const [editando, definirEditando] = useState<string | null>(null)
  if (!abas.length) return null
  return (
    <div className="flex h-8 shrink-0 items-end gap-px overflow-x-auto border-b border-line bg-bg px-1" role="tablist" aria-label="Documentos abertos">
      {menu}
      {abas.map((a) => (
        <div
          key={a.documentoId}
          data-testid={`aba-${a.documentoId}`}
          onContextMenu={(e) => abrir(e, [
            { rotulo: "Renomear", icone: <Pencil size={13} />, atalho: "F2", aoEscolher: () => definirEditando(a.documentoId) },
            { rotulo: "Fechar", icone: <X size={13} />, aoEscolher: () => fecharAba(a.documentoId) },
            { rotulo: "Fechar as outras", desligado: abas.length < 2,
              aoEscolher: () => abas.filter((o) => o.documentoId !== a.documentoId).forEach((o) => fecharAba(o.documentoId)) },
          ])}
          className={cx(
            "group flex h-7 max-w-56 cursor-default items-center gap-1.5 rounded-t border border-b-0 px-2 text-[12px]",
            a.documentoId === abaAtiva ? "border-line bg-panel text-text" : "border-transparent text-muted hover:text-text",
          )}
        >
          {editando === a.documentoId ? (
            <span className="flex h-full min-w-0 items-center gap-1.5">
              <FileBox size={13} className="shrink-0" />
              <NomeEditavel nome={a.nome} className="w-40" aoSair={() => definirEditando(null)}
                aoGravar={(nome) => renomear.mutate({ id: a.documentoId, nome })} />
            </span>
          ) : (
            <button type="button" role="tab" aria-selected={a.documentoId === abaAtiva} title="Duplo clique ou botão direito para renomear"
              className="flex h-full min-w-0 items-center gap-1.5" onClick={() => ativarAba(a.documentoId)}
              onDoubleClick={() => definirEditando(a.documentoId)}
              onKeyDown={(e) => { if (e.key === "F2") { e.preventDefault(); definirEditando(a.documentoId) } }}>
              <FileBox size={13} className="shrink-0" />
              <span className="truncate">{a.nome}</span>
            </button>
          )}
          <button
            type="button"
            aria-label={`Fechar ${a.nome}`}
            className="rounded opacity-60 hover:bg-surface hover:opacity-100"
            onClick={() => fecharAba(a.documentoId)}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}

function Avisos() {
  const { visiveis, dispensar } = useMensagens()
  return (
    <div className="pointer-events-none fixed right-3 bottom-8 z-50 flex w-80 flex-col gap-1.5" aria-live="polite">
      {visiveis.map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => dispensar(m.id)}
          className={cx(
            "pointer-events-auto rounded border bg-panel px-3 py-2 text-left text-[12px] shadow-lg",
            m.tipo === "erro" && "border-err/60",
            m.tipo === "alerta" && "border-warn/60",
            m.tipo === "ok" && "border-ok/60",
            m.tipo === "info" && "border-line",
          )}
        >
          {m.texto}
        </button>
      ))}
    </div>
  )
}

export function Estacao() {
  const estacao = useEstacao()
  const { tema, modulo, irPara, paineis, alternarPainel, maximizado, alternarMaximizado } = estacao
  const emEngenharia = ferramentas.some((m) => m.id === modulo)
  const ferramentaAtiva = estacao.abas.find((a) => a.documentoId === estacao.abaAtiva && a.projetoId === estacao.projetoId)?.tipo
  const definicao = useMemo(() => MODULOS.find((m) => m.id === modulo) ?? MODULOS[0], [modulo]) as DefinicaoDeModulo
  const explorador = useRef<ImperativePanelHandle>(null)
  const inspetor = useRef<ImperativePanelHandle>(null)
  const inferior = useRef<ImperativePanelHandle>(null)
  const cliente = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  useArquivosDoMontador()

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = tema
  }, [tema])

  // Os painéis seguem o estado (menu, atalho ou botão); recolher arrastando também atualiza o estado.
  useEffect(() => {
    const pares: [React.RefObject<ImperativePanelHandle | null>, boolean][] = [
      [explorador, paineis.explorador && !maximizado],
      [inspetor, paineis.inspetor && !maximizado],
      [inferior, paineis.inferior && !maximizado],
    ]
    for (const [ref, aberto] of pares) {
      if (!ref.current) continue
      if (aberto && ref.current.isCollapsed()) ref.current.expand()
      if (!aberto && !ref.current.isCollapsed()) ref.current.collapse()
    }
  }, [paineis, maximizado, definicao])

  const novaMontagem = () =>
    void criarMontagem(estacao, cliente).catch((e: Error) => avisar("erro", e.message))

  // Atalhos globais.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement
      const digitando = alvo.closest("input, textarea, select, [contenteditable=true]") !== null
      const ctrl = e.ctrlKey || e.metaKey
      const tecla = e.key.toLowerCase()
      if (ctrl && tecla === "s") {
        e.preventDefault()
        executarComando("salvar")
      } else if (ctrl && e.shiftKey && tecla === "m") {
        e.preventDefault()
        alternarMaximizado()
      } else if (ctrl && tecla === "b") {
        e.preventDefault()
        alternarPainel("explorador")
      } else if (ctrl && tecla === "j") {
        e.preventDefault()
        alternarPainel("inferior")
      } else if (ctrl && e.altKey && tecla === "i") {
        e.preventDefault()
        alternarPainel("inspetor")
      } else if (digitando) {
        return
      } else if (ctrl && tecla === "z" && !e.shiftKey) {
        e.preventDefault()
        executarComando("desfazer")
      } else if (ctrl && (tecla === "y" || (tecla === "z" && e.shiftKey))) {
        e.preventDefault()
        executarComando("refazer")
      } else if (ctrl && tecla === "c") {
        executarComando("copiar")
      } else if (ctrl && tecla === "v") {
        executarComando("colar")
      } else if (ctrl && tecla === "a") {
        if (executarComando("selecionarTudo")) e.preventDefault()
      } else if (!ctrl && tecla === "f") {
        executarComando("ajustar")
      }
    }
    window.addEventListener("keydown", aoTeclar)
    return () => window.removeEventListener("keydown", aoTeclar)
  }, [alternarMaximizado, alternarPainel])

  return (
    <div className="flex h-full flex-col">
      <BarraDeMenus aoNovaMontagem={novaMontagem} />
      <nav aria-label="Navegação global" className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        {areas.map(([id, titulo]) => {
          const ativo = id === "formula" ? emEngenharia : id === modulo
          return <button key={id} type="button" aria-current={ativo ? "page" : undefined}
            className={cx("rounded px-3 py-1 text-[12px]", ativo ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface")}
            onClick={() => irPara(id === "formula" ? (emEngenharia ? modulo : ferramentaAtiva ?? "formula") : id)}>
            {titulo}
          </button>
        })}
        <BotaoIcone className="ml-auto" rotulo="Configurações" ativo={modulo === "settings"} onClick={() => irPara("settings")}>
          <Settings size={16} />
        </BotaoIcone>
      </nav>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2">
          {emEngenharia && (
            <nav aria-label="Ferramentas de engenharia" className="flex flex-col gap-1">
              {ferramentas.map((m) => (
                <BotaoIcone key={m.id} rotulo={m.titulo} ativo={m.id === modulo} onClick={() => irPara(m.id)}
                  className="h-9 w-9" data-testid={`modulo-${m.id}`}>
                  {m.icone}
                </BotaoIcone>
              ))}
            </nav>
          )}
          <div className="mt-auto flex flex-col items-center gap-1">
            <BotaoIcone rotulo="Explorador" atalho="Ctrl+B" ativo={paineis.explorador} onClick={() => alternarPainel("explorador")}>
              <PanelLeft size={16} />
            </BotaoIcone>
            <BotaoIcone rotulo="Painel inferior" atalho="Ctrl+J" ativo={paineis.inferior} onClick={() => alternarPainel("inferior")}>
              <PanelBottom size={16} />
            </BotaoIcone>
            <BotaoIcone rotulo="Inspetor" atalho="Ctrl+Alt+I" ativo={paineis.inspetor} onClick={() => alternarPainel("inspetor")}>
              <PanelRight size={16} />
            </BotaoIcone>
          </div>
        </div>
        <PanelGroup direction="horizontal" autoSaveId="gbenger-studio:paineis-h" className="min-w-0 flex-1">
          <Panel
            ref={explorador}
            id="explorador"
            order={1}
            defaultSize={18}
            minSize={12}
            collapsible
            collapsedSize={0}
            onCollapse={() => paineis.explorador && !maximizado && alternarPainel("explorador", false)}
            onExpand={() => !paineis.explorador && alternarPainel("explorador", true)}
            className="flex flex-col bg-panel"
          >
            <Explorador aoNovaMontagem={novaMontagem}>{definicao.explorador?.()}</Explorador>
          </Panel>
          <Puxador />
          <Panel id="centro" order={2} minSize={30} className="flex min-w-0 flex-col">
            <AbasDeDocumentos />
            <ModosDoDocumento />
            <PanelGroup direction="vertical" autoSaveId="gbenger-studio:paineis-v" className="min-h-0 flex-1">
              <Panel id="trabalho" order={1} minSize={25} className="min-h-0">
                <main className="h-full min-h-0 bg-bg" aria-label={definicao.titulo}>
                  {definicao.centro()}
                </main>
              </Panel>
              {definicao.inferior && (
                <>
                  <Puxador vertical />
                  <Panel
                    ref={inferior}
                    id="inferior"
                    order={2}
                    defaultSize={34}
                    minSize={12}
                    collapsible
                    collapsedSize={0}
                    onCollapse={() => paineis.inferior && !maximizado && alternarPainel("inferior", false)}
                    onExpand={() => !paineis.inferior && alternarPainel("inferior", true)}
                  >
                    {definicao.inferior()}
                  </Panel>
                </>
              )}
            </PanelGroup>
          </Panel>
          {definicao.inspetor && (
            <>
              <Puxador />
              <Panel
                ref={inspetor}
                id="inspetor"
                order={3}
                defaultSize={22}
                minSize={15}
                collapsible
                collapsedSize={0}
                onCollapse={() => paineis.inspetor && !maximizado && alternarPainel("inspetor", false)}
                onExpand={() => !paineis.inspetor && alternarPainel("inspetor", true)}
                className="flex flex-col bg-panel"
              >
                <TituloDePainel titulo="Inspetor" />
                {definicao.inspetor()}
              </Panel>
            </>
          )}
        </PanelGroup>
      </div>
      <BarraDeStatus />
      <Avisos />
    </div>
  )
}
