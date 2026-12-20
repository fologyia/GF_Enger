/**
 * A prancheta do Montador: blocos e fios no React Flow, sobre o grafo do núcleo.
 *
 * Toda mudança de engenharia (bloco novo, fio, exclusão, colagem) vira a ação `grafo` e uma conta
 * no servidor. Mover blocos e organizar a prancheta só mudam posições: não pedem conta.
 */
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesInitialized,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type IsValidConnection,
  type NodeChange,
  type OnSelectionChangeParams,
  type Viewport,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import ELK from "elkjs/lib/elk.bundled.js"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import type { BlocoDoCatalogo, Grafo, Marcas, No, PainelDaFolha } from "@/types/montador"

import { comPosicoes, paraReactFlow, TIPO_ARRASTADO, type NoDoBloco } from "./lib/grafo"
import { fecharia, fiosDaLigacao, naFolha, semFim } from "./lib/folha"
import { encaixarBloco } from "./lib/ligacaoAutomatica"
import { ligar, motivoDeRecusa, novoId } from "./lib/portas"
import { BlocoNode, type Densidade } from "./nodes/BlocoNode"
import { FormulaNode } from "./nodes/FormulaNode"
import { FormulaSimplesNode } from "./nodes/FormulaSimplesNode"

const TIPOS_DE_NO = { bloco: BlocoNode, formula: FormulaNode, formulaSimples: FormulaSimplesNode }

const MOTIVOS = {
  "mesmo bloco": "Um bloco não liga nele mesmo.",
  "porta inexistente": "Essa porta não existe neste bloco.",
  "grandezas diferentes": "Só liga grandeza igual: momento entra onde se pede momento.",
  laço: "Esse fio fecharia um laço na montagem.",
} as const

export interface PropsDaPrancheta {
  grafo: Grafo
  marcas: Marcas | undefined
  porChave: Map<string, BlocoDoCatalogo>
  lacos: string[]
  destaque: string[] | null
  prefixo: string
  densidade: Densidade
  viewportInicial?: Viewport
  selecaoInicial: string[]
  aoMudarVista: (viewport: Viewport) => void
  aoMudarGrafo: (grafo: Grafo, extra?: { colados?: Record<string, Record<string, string>> }) => void
  aoMover: (grafo: Grafo) => void
  aoSelecionar: (ids: string[]) => void
  aoRecusar: (texto: string) => void
  registrarApi: (api: ApiDaPrancheta) => void
  /** A folha de fórmulas de artigos: outro desenho dos blocos, e ligações que o servidor decide. */
  folha?: {
    painel: PainelDaFolha
    simples: boolean
    /** ``letra`` vazia no modo simples: quem liga escolhe a variável. */
    aoLigar: (de: string, para: string, letra: string) => void
    aoEscolherLigacao: (id: string | null) => void
    /** Alguém pôs um bloco no lugar à mão: daí em diante o programa não reorganiza sozinho. */
    aoArrastar: () => void
  }
}

export interface ApiDaPrancheta {
  inserir: (tipo: string) => void
  ajustar: () => void
  organizar: () => Promise<void>
  copiar: () => void
  colar: () => void
  excluirSelecao: () => void
  selecionarTudo: () => void
}

const elk = new ELK()

export function Prancheta(props: PropsDaPrancheta) {
  const { grafo, marcas, porChave, lacos, destaque, densidade, prefixo } = props
  // Os retornos chegam novos a cada renderização; a referência deixa os callbacks do React Flow
  // estáveis (senão o React Flow refaz a assinatura da seleção e entra em laço).
  const retornos = useRef(props)
  retornos.current = props
  const fluxo = useReactFlow<NoDoBloco, Edge>()
  const nosMedidos = useNodesInitialized()
  const vistaInicial = useRef(props.viewportInicial)
  const ajustouAoAbrir = useRef(!!vistaInicial.current)
  const ultimaSelecao = useRef(new Set(props.selecaoInicial))
  const area = useRef<HTMLDivElement>(null)
  const area_de_copia = useRef<{ nos: No[]; fios: Grafo["fios"] } | null>(null)
  const aoMoverVista = useCallback((_: MouseEvent | TouchEvent | null, viewport: Viewport) => {
    retornos.current.aoMudarVista(viewport)
  }, [])

  const destacados = useMemo(() => {
    if (!destaque) return null
    // O rastro vem com ids de dentro dos conjuntos (c1/n2): o conjunto inteiro acende.
    const ids = new Set<string>()
    for (const id of destaque) {
      if (id.startsWith(prefixo)) ids.add(id.slice(prefixo.length).split("/")[0] as string)
    }
    return ids.size > 0 ? ids : null
  }, [destaque, prefixo])

  const painel = props.folha?.painel
  const simples = !!props.folha?.simples
  const desenho = useMemo(
    () => {
      if (!painel) return paraReactFlow(grafo, porChave, marcas, destacados, ultimaSelecao.current, densidade, prefixo)
      const base = paraReactFlow(semFim(grafo), porChave, marcas, destacados, ultimaSelecao.current, densidade, prefixo)
      return naFolha(base, painel, simples)
    },
    [grafo, porChave, marcas, destacados, densidade, prefixo, painel, simples],
  )
  // Os nós ficam num estado local para o arrasto ser fluido; o grafo do núcleo é a referência.
  const [nos, setNos] = useState<NoDoBloco[]>(desenho.nos)
  useEffect(() => setNos(desenho.nos), [desenho.nos])
  // Os fios também: sem isto o clique não os seleciona, e Delete não os apaga.
  const [arestas, setArestas] = useState<Edge[]>(desenho.arestas)
  useEffect(() => setArestas((antes) => {
    const escolhidas = new Set(antes.filter((a) => a.selected).map((a) => a.id))
    return desenho.arestas.map((a) => escolhidas.has(a.id) ? { ...a, selected: true } : a)
  }), [desenho.arestas])
  const aoMudarArestas = useCallback((mudancas: EdgeChange[]) =>
    setArestas((atuais) => applyEdgeChanges(mudancas.filter((m) => m.type !== "remove"), atuais)), [])

  useEffect(() => {
    if (ajustouAoAbrir.current || !nosMedidos || !fluxo.viewportInitialized) return
    const quadro = requestAnimationFrame(() => {
      ajustouAoAbrir.current = true
      void fluxo.fitView({ padding: 0.15 })
    })
    return () => cancelAnimationFrame(quadro)
  }, [fluxo, nosMedidos])

  const aoMudarNos = useCallback(
    (mudancas: NodeChange<NoDoBloco>[]) => {
      // Remoção vai pelo onDelete (vira mudança de engenharia); o resto é só desenho.
      setNos((atuais) => applyNodeChanges(mudancas.filter((m) => m.type !== "remove"), atuais))
    },
    [setNos],
  )

  const terminarArrasto = useCallback(() => {
    retornos.current.folha?.aoArrastar()
    const posicoes = Object.fromEntries(fluxo.getNodes().map((n) => [n.id, n.position]))
    retornos.current.aoMover(comPosicoes(retornos.current.grafo, posicoes))
  }, [fluxo])

  const ligacaoValida: IsValidConnection<Edge> = useCallback(
    (c) =>
      !!c.source &&
      !!c.target &&
      retornos.current.folha ? !fecharia(grafo, c.source, c.target) :
      !!c.source &&
      !!c.target &&
      motivoDeRecusa(
        grafo,
        { de: c.source, saida: c.sourceHandle ?? "", para: c.target, entrada: c.targetHandle ?? "" },
        porChave,
        lacos,
      ) === null,
    [grafo, porChave, lacos],
  )

  const aoLigar = useCallback(
    (c: Connection) => {
      const { folha } = retornos.current
      if (folha) return folha.aoLigar(c.source, c.target, folha.simples ? "" : c.targetHandle ?? "")
      const ligacao = { de: c.source, saida: c.sourceHandle ?? "", para: c.target, entrada: c.targetHandle ?? "" }
      const motivo = motivoDeRecusa(grafo, ligacao, porChave, lacos)
      if (motivo) {
        retornos.current.aoRecusar(MOTIVOS[motivo])
        return
      }
      retornos.current.aoMudarGrafo(ligar(grafo, ligacao, porChave))
    },
    [grafo, porChave, lacos],
  )

  const excluir = useCallback(
    (idsDeNos: string[], idsDeFios: string[]) => {
      if (!idsDeNos.length && !idsDeFios.length) return
      const fora = new Set(idsDeNos)
      const fiosFora = new Set(idsDeFios.flatMap((id) => fiosDaLigacao(grafo, id)))
      retornos.current.aoMudarGrafo({
        nos: grafo.nos.filter((n) => !fora.has(n.id)),
        fios: grafo.fios.filter(
          (f) => !fora.has(f.de) && !fora.has(f.para) && !fiosFora.has(`${f.de}:${f.saida}->${f.para}:${f.entrada}`),
        ),
      })
    },
    [grafo],
  )

  const aoSelecionar = useCallback(({ nodes, edges }: OnSelectionChangeParams) => {
    const ligacao = edges.length === 1 && !nodes.length ? edges[0] : undefined
    retornos.current.folha?.aoEscolherLigacao(ligacao ? `${ligacao.source}=>${ligacao.target}` : null)
    const ids = nodes.map((n) => n.id)
    const atual = ultimaSelecao.current
    if (atual.size === ids.length && ids.every((id) => atual.has(id))) return
    ultimaSelecao.current = new Set(ids)
    retornos.current.aoSelecionar(ids)
  }, [])

  const inserir = useCallback((tipo: string, x: number, y: number, automatico: boolean) => {
    const { grafo, porChave, lacos, aoMudarGrafo, aoRecusar } = retornos.current
    const bloco = porChave.get(tipo)
    if (!bloco) return
    if (automatico && tipo === "resultado" && grafo.nos.some((n) => n.tipo === tipo)) {
      aoRecusar("A prancheta já tem o bloco Em função de.")
      return
    }
    const conjunto = bloco.conjunto
    const id = novoId(grafo, conjunto ? "c" : "n")
    const posicao = { id, opcoes: {}, x: Math.round(x), y: Math.round(y) }
    const no = conjunto
      ? { ...posicao, tipo: "conjunto", ...structuredClone(conjunto) }
      : { ...posicao, tipo }
    aoMudarGrafo(automatico ? encaixarBloco(grafo, no, porChave, lacos) : { ...grafo, nos: [...grafo.nos, no] })
  }, [])

  // ---- comandos da prancheta (menus e atalhos)
  const centro = useCallback(() => {
    const caixa = area.current?.getBoundingClientRect()
    if (!caixa) return { x: 80, y: 80 }
    return fluxo.screenToFlowPosition({ x: caixa.left + caixa.width / 2, y: caixa.top + caixa.height / 2 })
  }, [fluxo])

  useEffect(() => {
    const props = retornos.current
    props.registrarApi({
      inserir(tipo) {
        const p = centro()
        inserir(tipo, p.x - 110, p.y - 40, true)
      },
      ajustar: () => void fluxo.fitView({ padding: 0.15, duration: 250 }),
      async organizar() {
        const layout = await elk.layout({
          id: "raiz",
          layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.spacing.nodeNode": "40",
            "elk.layered.spacing.nodeNodeBetweenLayers": "70",
          },
          children: fluxo.getNodes().map((n) => ({
            id: n.id,
            width: n.measured?.width ?? 220,
            height: n.measured?.height ?? 120,
          })),
          edges: (painel ? semFim(grafo) : grafo).fios.map((f, i) => ({ id: `e${i}`, sources: [f.de], targets: [f.para] })),
        })
        if (!area.current || retornos.current.grafo !== grafo) return
        const posicoes = Object.fromEntries((layout.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }]))
        props.aoMover(comPosicoes(grafo, posicoes))
        window.setTimeout(() => void fluxo.fitView({ padding: 0.15, duration: 250 }), 60)
      },
      copiar() {
        const ids = new Set(fluxo.getNodes().filter((n) => n.selected).map((n) => n.id))
        if (!ids.size) return
        area_de_copia.current = {
          nos: grafo.nos.filter((n) => ids.has(n.id)),
          fios: grafo.fios.filter((f) => ids.has(f.de) && ids.has(f.para)),
        }
      },
      colar() {
        const copia = area_de_copia.current
        if (!copia?.nos.length) return
        // A cópia nasce com os números do original (`colados`: id novo → id copiado), como no
        // Montador antigo; os fios entre os blocos copiados vêm junto.
        let atual = grafo
        const novos: Record<string, string> = {}
        const nos: No[] = []
        for (const no of copia.nos) {
          const id = novoId({ ...atual, nos: [...atual.nos, ...nos] })
          novos[no.id] = id
          nos.push({ ...structuredClone(no), id, x: (no.x ?? 0) + 40, y: (no.y ?? 0) + 40 })
        }
        const fios = copia.fios.map((f) => ({ ...f, de: novos[f.de] as string, para: novos[f.para] as string }))
        atual = { nos: [...grafo.nos, ...nos], fios: [...grafo.fios, ...fios] }
        const senha = `${Date.now()}`
        const pares = Object.fromEntries(Object.entries(novos).map(([original, novo]) => [novo, original]))
        props.aoMudarGrafo(atual, { colados: { [senha]: pares } })
      },
      excluirSelecao() {
        excluir(
          fluxo.getNodes().filter((n) => n.selected).map((n) => n.id),
          fluxo.getEdges().filter((e) => e.selected).map((e) => e.id),
        )
      },
      selecionarTudo() {
        setNos((atuais) => atuais.map((n) => ({ ...n, selected: true })))
      },
    })
  }, [grafo, fluxo, centro, excluir, inserir, painel])

  return (
    <div
      ref={area}
      className="h-full w-full"
      data-testid="prancheta"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(TIPO_ARRASTADO)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = "copy"
        }
      }}
      onDrop={(e) => {
        const tipo = e.dataTransfer.getData(TIPO_ARRASTADO)
        if (!tipo) return
        e.preventDefault()
        const p = fluxo.screenToFlowPosition({ x: e.clientX, y: e.clientY })
        inserir(tipo, p.x - 110, p.y - 20, false)
      }}
    >
      <ReactFlow<NoDoBloco, Edge>
        defaultViewport={vistaInicial.current}
        onMoveEnd={aoMoverVista}
        nodes={nos}
        edges={arestas}
        onEdgesChange={aoMudarArestas}
        nodeTypes={TIPOS_DE_NO}
        onNodesChange={aoMudarNos}
        onNodeDragStop={terminarArrasto}
        onSelectionDragStop={terminarArrasto}
        onConnect={aoLigar}
        isValidConnection={ligacaoValida}
        onDelete={({ nodes, edges }) => excluir(nodes.map((n) => n.id), edges.map((e) => e.id))}
        onSelectionChange={aoSelecionar}
        deleteKeyCode={["Delete", "Backspace"]}
        multiSelectionKeyCode={["Shift", "Meta", "Control"]}
        selectionKeyCode="Shift"
        connectionRadius={simples ? 60 : 24}
        minZoom={0.15}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Lines} gap={24} color="var(--grid)" />
        {!painel && <MiniMap pannable zoomable nodeColor={() => "var(--surface-2)"} maskColor="rgba(0,0,0,0.25)" />}
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </div>
  )
}
