/**
 * A estação de trabalho do GBEnger Studio: a tela de entrada, a primeira tela de cada área e, com uma
 * ferramenta aberta, a barra do alto, o trilho com os módulos da área, explorador, abas de
 * documentos, área central, inspetor, painel inferior e barra de status.
 *
 * Os painéis são redimensionáveis, recolhíveis e lembrados entre sessões (autoSaveId). Cada
 * módulo entrega o conteúdo dos painéis pelo registro de telas.
 */
import { useTranslation } from "react-i18next"
import {
  FileBox,
  LayoutGrid,
  ListChecks,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pencil,
  X,
} from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from "react-resizable-panels"

import { NomeEditavel, useMenuDeContexto } from "@/components/MenuDeContexto"
import { Protecao } from "@/components/Protecao"
import { BotaoIcone, cx, TituloDePainel, Vazio } from "@/components/ui"
import { DialogoNovaMontagem } from "@/modules/formula-studio/NovaMontagem"
import { AREAS, areaDaVista, areaDoModulo, modulosDaArea, vistaDaArea } from "@/modules/inicio/areas"
import { CasaDaArea } from "@/modules/inicio/CasaDaArea"
import { Inicio } from "@/modules/inicio/Inicio"
import { FaixaDaEtapa, ListaDaSequencia, PAGINA_DA_SEQUENCIA, useGuiada, useSequencia } from "@/modules/modelo/Sequencia"
import { useNovaMontagem } from "@/stores/novaMontagem"
import { comandosDosModulos, telaDaVista } from "@/modules/registro"
import { tituloNoIdioma } from "@/idioma"
import type { ModuloDoCatalogo } from "@/services/api"
import { useModulos } from "@/services/consultas"
import { motivoDeBloqueio, motivoDoModulo } from "@/services/liberacao"
import { useRenomearDocumento } from "@/services/renomear"
import { executarComando } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"
import { deDocumento, MODOS_DA_FORMULA, moduloDaAba, useEstacao, type Modulo } from "@/stores/workspace"
import { useNaFolha, useParteAberta } from "@/stores/formulas"

import { BarraDeStatus } from "./BarraDeStatus"
import { BuscaDeFerramentas } from "./BuscaDeFerramentas"
import { Cabecalho } from "./Cabecalho"
import { acompanharEndereco } from "./endereco"
import { Explorador } from "./Explorador"
import { FerramentasDoModulo, TrilhoDeModulos, vistaDaFerramenta } from "./NavegacaoDeModulos"

const DA_PARTE: Record<string, { modulo: string; ferramenta: string }> = {
  fluidos: { modulo: "fluidos", ferramenta: "montador_fluidos" }, termico: { modulo: "termica", ferramenta: "montador_termico" },
  processos: { modulo: "termica", ferramenta: "montador_processos" },
}

/** De que módulo é o que está na prancheta do Montador. Sem o módulo da parte liberado, fica no Montador. */
function donoDaPrancheta(vista: Modulo, naFolha: boolean, parte: string | undefined, modulos: readonly ModuloDoCatalogo[]) {
  if (vista !== "formula") return undefined
  if (naFolha) return { modulo: "formulas", ferramenta: "formulas_de_artigos" }
  const dono = DA_PARTE[parte ?? ""]
  return dono && modulos.find((m) => m.id === dono.modulo)?.liberado ? dono : undefined
}

function ModosDoDocumento() {
  const { modulo, abaAtiva, vistas, definirModo, alternarPainel, maximizado, alternarMaximizado } = useEstacao()
  const naFolha = useNaFolha()
  // A folha de fórmulas tem as abas dela embaixo, sem modos.
  if (modulo !== "formula" || !abaAtiva || naFolha) return null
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
  const { t } = useTranslation()
  const { abas, abaAtiva: ultima, ativarAba, fecharAba, modulo } = useEstacao()
  // A aba só fica marcada na tela do próprio documento: em outra ferramenta nenhuma está aberta ali.
  const abaAtiva = abas.find((a) => a.documentoId === ultima && moduloDaAba(a.tipo) === modulo)?.documentoId ?? null
  const { abrir, menu } = useMenuDeContexto()
  const renomear = useRenomearDocumento()
  const [editando, definirEditando] = useState<string | null>(null)
  if (!abas.length) return null
  return (
    <div className="flex h-8 shrink-0 items-end gap-px overflow-x-auto border-b border-line bg-bg px-1" role="tablist" aria-label={t("shell.openTabs")}>
      {menu}
      {abas.map((a) => (
        <div
          key={a.documentoId}
          data-testid={`aba-${a.documentoId}`}
          onContextMenu={(e) => abrir(e, [
            { rotulo: t("shell.rename"), icone: <Pencil size={13} />, atalho: "F2", aoEscolher: () => definirEditando(a.documentoId) },
            { rotulo: t("shell.close"), icone: <X size={13} />, aoEscolher: () => fecharAba(a.documentoId) },
            { rotulo: t("shell.closeOthers"), desligado: abas.length < 2,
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
            <button type="button" role="tab" aria-selected={a.documentoId === abaAtiva} title={t("shell.renameTab")}
              className="flex h-full min-w-0 items-center gap-1.5" onClick={() => ativarAba(a.documentoId)}
              onDoubleClick={() => definirEditando(a.documentoId)}
              onKeyDown={(e) => { if (e.key === "F2") { e.preventDefault(); definirEditando(a.documentoId) } }}>
              <FileBox size={13} className="shrink-0" />
              <span className="truncate">{a.nome}</span>
            </button>
          )}
          <button
            type="button"
            aria-label={t("shell.closeTab", { nome: a.nome })}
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
  const { t } = useTranslation()
  const estacao = useEstacao()
  const { tema, modulo, irPara, paineis, alternarPainel, maximizado, alternarMaximizado } = estacao
  const catalogo = useModulos()
  const modulos = catalogo.data ?? []
  const naFolha = useNaFolha()
  const tela = telaDaVista(modulo)
  // A prancheta do Montador é uma só, mas a folha é das Fórmulas e a montagem de fluidos, de Fluidos.
  const daPrancheta = donoDaPrancheta(modulo, naFolha, useParteAberta(), modulos)
  const idDoModulo = daPrancheta?.modulo
    ?? tela?.modulo ?? (modulo.startsWith("modulo:") ? modulo.slice("modulo:".length) : undefined)
  const moduloAtual = modulos.find((m) => m.id === idDoModulo)
  const ferramentaAtual = moduloAtual?.ferramentas.find((f) => f.id === tela?.ferramenta)
  const emEngenharia = !!idDoModulo && idDoModulo !== "plataforma"
  const ferramentas = moduloAtual?.ferramentas.filter((f) => emEngenharia || f.area === ferramentaAtual?.area) ?? []
  const sequencia = useSequencia()
  /** As etapas no lugar das ferramentas do módulo, enquanto a tela aberta fizer parte delas. */
  const guiada = useGuiada(sequencia)
  const naEntrada = modulo === "inicio"
  /** A primeira tela de uma área, com tudo o que ela tem. */
  const casa = areaDaVista(modulo)
  const area = casa ?? (guiada ? AREAS.find((a) => a.id === "estruturas_metalicas") : areaDoModulo(moduloAtual, estacao.area))
  const motivoAtual = moduloAtual && motivoDeBloqueio(moduloAtual)
  const ferramentaDaPrancheta = moduloAtual?.ferramentas.find((f) => f.id === daPrancheta?.ferramenta)
  const vistaAtiva = (moduloAtual && ferramentaDaPrancheta && vistaDaFerramenta(moduloAtual, ferramentaDaPrancheta)) || modulo
  const podeAbrir = !emEngenharia || moduloAtual?.liberado === true
  /** As telas do projeto têm o menu delas; no passo a passo, a lista das etapas toma o lugar. */
  const doProjeto = !!tela?.doProjeto && podeAbrir && !guiada
  const inteira = doProjeto || (!!tela?.inteira && podeAbrir)
  const semTrilho = doProjeto || (inteira && !!tela?.semTrilho)
  /** As bibliotecas também: a página tem o menu dela. */
  const daBiblioteca = !!tela?.inteira && ferramentaAtual?.area === "bibliotecas"
  const daDocumentacao = tela?.ferramenta === "documentacao" || tela?.ferramenta === "central_relatorios"
  const motivoNovaMontagem = motivoDoModulo(catalogo.data, "calculo")
  const documentoAtivo = tela && estacao.abas.find((a) => a.documentoId === estacao.abaAtiva && moduloDaAba(a.tipo) === modulo)
  const Centro = podeAbrir ? tela?.centro : undefined
  const ConteudoDoExplorador = podeAbrir ? tela?.explorador : undefined
  const PainelInferior = podeAbrir ? tela?.inferior : undefined
  const Inspetor = podeAbrir ? tela?.inspetor : undefined
  const busca = useRef<HTMLDialogElement>(null)
  const explorador = useRef<ImperativePanelHandle>(null)
  const inspetor = useRef<ImperativePanelHandle>(null)
  const inferior = useRef<ImperativePanelHandle>(null)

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
  }, [paineis, maximizado, tela, podeAbrir])

  const novaMontagem = () => {
    if (!motivoNovaMontagem) useNovaMontagem.getState().abrir()
  }

  /** Clicar de novo no que já está aberto recolhe ou reabre o painel da esquerda: mais espaço para o desenho. */
  function alternarExplorador() {
    if (maximizado) {
      alternarMaximizado()
      alternarPainel("explorador", true)
    } else alternarPainel("explorador")
  }

  function abrirSequencia() {
    if (guiada) return alternarExplorador()
    estacao.definirPassoAPasso(true)
    if (!sequencia.atual) irPara(PAGINA_DA_SEQUENCIA)
    if (!maximizado) alternarPainel("explorador", true)
  }

  function selecionarModulo(manifesto: ModuloDoCatalogo) {
    estacao.definirPassoAPasso(false)
    if (manifesto.id === idDoModulo && !guiada) {
      // No Montador sem montagem aberta a lista do módulo é o único caminho: o clique de novo não a esconde.
      const montagemAberta = estacao.abas.some((a) => a.documentoId === estacao.abaAtiva && a.tipo === "formula")
      if (modulo === "formula" && !montagemAberta) return alternarPainel("explorador", true)
      return alternarExplorador()
    }
    const disponivel = manifesto.ferramentas.map((f) => vistaDaFerramenta(manifesto, f))
    const vista = disponivel.includes(modulo) ? modulo : disponivel.find(Boolean)
    irPara(vista ?? `modulo:${manifesto.id}`)
    if (!maximizado) alternarPainel("explorador", true)
  }

  function abrirFerramenta(vista: Modulo) {
    estacao.contarUso(vista)
    irPara(vista)
  }

  function abrirBusca() {
    if (!busca.current?.open) busca.current?.showModal()
  }

  useEffect(acompanharEndereco, [])

  // Um módulo que está em duas áreas continua na que já estava aberta.
  const { definirArea, area: areaAberta } = estacao
  useEffect(() => { if (area && area.id !== areaAberta) definirArea(area.id) }, [area, areaAberta, definirArea])

  // Atalhos globais.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement
      const digitando = alvo.closest("input, textarea, select, [contenteditable=true]") !== null
      const ctrl = e.ctrlKey || e.metaKey
      const tecla = e.key.toLowerCase()
      if (ctrl && tecla === "k") {
        e.preventDefault()
        abrirBusca()
      } else if (busca.current?.open) {
        return
      } else if (ctrl && tecla === "s") {
        e.preventDefault()
        executarComando("salvar")
      } else if (ctrl && e.shiftKey && tecla === "m") {
        e.preventDefault()
        if (!executarComando("maximizar")) alternarMaximizado()
      } else if (ctrl && tecla === "b") {
        e.preventDefault()
        if (!executarComando("alternarDados")) alternarPainel("explorador")
      } else if (ctrl && tecla === "j") {
        e.preventDefault()
        if (!executarComando("alternarResultados")) alternarPainel("inferior")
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
      {comandosDosModulos.map(({ id, modulo: dono, Comandos }) =>
        motivoDoModulo(catalogo.data, dono) === null && <Comandos key={id} />)}
      <Cabecalho area={area} secao={doProjeto && !daDocumentacao ? "projetos" : ferramentaAtual?.area ?? undefined} modulos={modulos} abrirBusca={abrirBusca}
        menus={!naEntrada && !area?.semMenus && ((!doProjeto && !daBiblioteca) || deDocumento(modulo))} projeto={!naEntrada && area?.id !== "calculos"}
        aoNovaMontagem={novaMontagem} motivoNovaMontagem={motivoNovaMontagem} />
      <Protecao tela={modulo}>{naEntrada ? <main className="min-h-0 flex-1 overflow-y-auto bg-bg" aria-label={t("area.home")}><Inicio abrirBusca={abrirBusca} /></main> :
      <div className="flex min-h-0 flex-1">
        {!semTrilho && <div className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2">
          {area && <>
            <BotaoIcone rotulo={t("area.all", { nome: t(`area.title.${area.id}`) })} ativo={!!casa} data-testid="casa-da-area" className="h-9 w-9 shrink-0"
              onClick={() => irPara(vistaDaArea(area.id))}>
              <LayoutGrid size={18} />
            </BotaoIcone>
            <span aria-hidden className="my-0.5 h-px w-6 shrink-0 bg-line" />
          </>}
          {sequencia.liberada && (!area || area.id === "estruturas_metalicas") && <BotaoIcone rotulo={t("model.flow.title")} ativo={guiada} data-testid="passo-a-passo"
            className="h-9 w-9 shrink-0" onClick={abrirSequencia}>
            <ListChecks size={18} />
          </BotaoIcone>}
          {area && <TrilhoDeModulos modulos={modulosDaArea(modulos, area)} ativo={guiada || casa ? undefined : idDoModulo} selecionar={selecionarModulo} />}
          {!casa && !inteira && <div className="mt-auto flex flex-col items-center gap-1">
            <BotaoIcone rotulo={t("shell.explorer")} atalho="Ctrl+B" ativo={paineis.explorador} onClick={() => alternarPainel("explorador")}>
              <PanelLeft size={16} />
            </BotaoIcone>
            <BotaoIcone rotulo={t("shell.lowerPanel")} atalho="Ctrl+J" ativo={paineis.inferior} onClick={() => alternarPainel("inferior")}>
              <PanelBottom size={16} />
            </BotaoIcone>
            <BotaoIcone rotulo={t("shell.inspector")} atalho="Ctrl+Alt+I" ativo={paineis.inspetor} onClick={() => alternarPainel("inspetor")}>
              <PanelRight size={16} />
            </BotaoIcone>
          </div>}
        </div>}
        {casa ? <main className="min-h-0 min-w-0 flex-1 bg-bg" aria-label={t(`area.title.${casa.id}`)}><CasaDaArea key={casa.id} area={casa} /></main> :
        inteira && Centro ? <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {((doProjeto && modulo !== "overview") || daBiblioteca) && <AbasDeDocumentos />}
          <main className="min-h-0 flex-1 bg-bg" aria-label={tituloNoIdioma(ferramentaAtual?.titulo)}><Centro /></main>
        </div> :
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
            <Explorador aoNovaMontagem={novaMontagem} motivoNovaMontagem={motivoNovaMontagem} navegacao={guiada ? <ListaDaSequencia /> : moduloAtual &&
              <FerramentasDoModulo modulo={moduloAtual} ferramentas={ferramentas} vista={vistaAtiva} abrir={abrirFerramenta} />}>
              {ConteudoDoExplorador && <ConteudoDoExplorador />}
            </Explorador>
          </Panel>
          <Puxador />
          <Panel id="centro" order={2} minSize={30} className="flex min-w-0 flex-col">
            <AbasDeDocumentos />
            {podeAbrir && <ModosDoDocumento />}
            <FaixaDaEtapa />
            <PanelGroup direction="vertical" autoSaveId="gbenger-studio:paineis-v" className="min-h-0 flex-1">
              <Panel id="trabalho" order={1} minSize={25} className="min-h-0">
                <main className="h-full min-h-0 bg-bg" aria-label={tituloNoIdioma(ferramentaAtual?.titulo ?? moduloAtual?.titulo)}>
                  {motivoAtual ? (
                    <Vazio titulo={documentoAtivo ? t("shell.docDenied") : t("shell.moduleDenied")}>
                      {documentoAtivo && <p className="font-medium">{documentoAtivo.nome}</p>}
                      <p>{motivoAtual}</p>
                    </Vazio>
                  ) : Centro ? <Centro /> : moduloAtual ? (
                    <div className="h-full overflow-y-auto p-5">
                      <h1 className="text-base font-semibold">{tituloNoIdioma(moduloAtual.titulo)}</h1>
                      {paineis.explorador && !maximizado ? <p className="mt-2 text-[12px] text-muted">{t("shell.plannedTools")}</p> :
                        <FerramentasDoModulo modulo={moduloAtual} ferramentas={ferramentas} vista={vistaAtiva} abrir={abrirFerramenta} noCentro />}
                    </div>
                  ) : <Vazio titulo={catalogo.isPending ? t("shell.loadingModules") : t("shell.moduleUnavailable")} />}
                </main>
              </Panel>
              {PainelInferior && (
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
                    <PainelInferior />
                  </Panel>
                </>
              )}
            </PanelGroup>
          </Panel>
          {Inspetor && (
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
                <TituloDePainel titulo={t("shell.inspector")} />
                <Inspetor />
              </Panel>
            </>
          )}
        </PanelGroup>}
      </div>}</Protecao>
      <BuscaDeFerramentas dialogo={busca} modulos={modulos} carregando={catalogo.isPending} erro={catalogo.isError} abrir={abrirFerramenta} />
      {!naEntrada && !casa && !inteira && <BarraDeStatus montadorLiberado={!motivoNovaMontagem} />}
      <DialogoNovaMontagem />
      <Avisos />
    </div>
  )
}
