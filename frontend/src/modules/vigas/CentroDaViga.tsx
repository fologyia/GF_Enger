/**
 * Vigas e eixos: a consulta rápida de uma barra reta com o núcleo do programa original. A barra se
 * desenha (apoios, rótulas e cargas com um clique; a distribuída com dois), a conta refaz sozinha a
 * cada mudança e as reações aparecem no desenho. Embaixo, os diagramas na mesma escala da barra, a
 * leitura de qualquer x com o mouse, os extremos e as verificações, a consulta de uma seção (com as
 * contas do Montador que ela preenche), a envoltória das combinações e o modelo em texto.
 * O documento grava sozinho.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, ExternalLink, FilePlus, FileText, MousePointer2, Redo2, Undo2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Botao, cx, Secao, Vazio } from "@/components/ui"
import type { VinculoDeVariavel } from "@/lib/variaveis"
import { useLevarAoMontador } from "@/modules/conjuntos/VerificarNoMontador"
import { AvisoDeVariaveis, ProvedorDeVinculos, useVinculosConferidos } from "@/modules/variaveis/contexto"
import {
  baixarMemorialDaViga, criarDocumento, exemplosDeViga, gravarDocumento, obterDocumento, resolverViga, secaoNaViga, vigaDoTexto,
} from "@/services/api"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { DIAGRAMAS, Diagrama, EscolhaDosDiagramas } from "./Diagramas"
import { InspetorDaViga } from "./Inspetor"
import { PranchetaDaViga, type FerramentaDaViga } from "./Prancheta"
import {
  APOIOS, campoDaChave, CARGAS, FORMATO_DA_VIGA, fmt, gravarNaChave, modeloInicial, NOME_DO_APOIO, semItem, vinculosQueValem,
  type ModeloDaViga, type ResultadoDaViga,
} from "./lib/viga"

export function CentroDaViga() {
  const { abas, abaAtiva, projetoId, abrirAba, irPara } = useEstacao()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const aba = abas.find((a) => a.documentoId === abaAtiva && a.tipo === "beam")
  const criar = useMutation({
    mutationFn: (id: string) => criarDocumento(id, "beam", "Viga", { formato: FORMATO_DA_VIGA, modelo: modeloInicial() }),
    onSuccess: (doc) => {
      abrirAba({ documentoId: doc.id, tipo: "beam", nome: doc.nome, projetoId: doc.projeto_id })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!aba) {
    return (
      <Vazio titulo="Vigas e eixos">
        <div className="max-w-md space-y-2 text-[12px]">
          <p>
            Uma barra reta para consultar na hora: apoios, rótulas, forças, distribuídas, momentos, axial e torque, com as
            reações no desenho, os diagramas de V, M e flecha, as tensões e as verificações. Mesmo núcleo do programa antigo.
          </p>
          <div className="flex justify-center">
            <Botao variante="primario" disabled={criar.isPending} data-testid="nova-viga"
              onClick={() => (projetoId ? criar.mutate(projetoId) : irPara("overview"))}>
              <FilePlus size={14} /> {projetoId ? "Nova viga" : "Abrir um projeto"}
            </Botao>
          </div>
        </div>
      </Vazio>
    )
  }
  return <DocumentoDaViga key={aba.documentoId} documento={aba.documentoId} />
}

interface Rascunho {
  modelo: ModeloDaViga
  variaveis: Record<string, VinculoDeVariavel>
  versao: number
  alterado: boolean
}

const chaveDoRascunho = (documento: string) => ["viga", documento] as const

function DocumentoDaViga({ documento }: { documento: string }) {
  const chave = useMemo(() => chaveDoRascunho(documento), [documento])
  const rascunho = useQuery({
    queryKey: chave, staleTime: Infinity, gcTime: Infinity,
    queryFn: async (): Promise<Rascunho> => {
      const doc = await obterDocumento(documento)
      const salvo = (doc.conteudo ?? {}) as { modelo?: ModeloDaViga; variaveis?: Record<string, VinculoDeVariavel> }
      return { modelo: salvo.modelo ?? modeloInicial(), variaveis: salvo.variaveis ?? {}, versao: doc.versao, alterado: false }
    },
  })
  if (!rascunho.data) return <Vazio titulo="Abrindo a barra…">{rascunho.error?.message}</Vazio>
  return <EditorDaViga documento={documento} />
}

/** O valor que só muda depois de ``ms`` sem mudar (o arrasto não pede uma conta por pixel). */
function useAtrasado<T>(valor: T, ms: number): T {
  const [atrasado, definir] = useState(valor)
  useEffect(() => {
    const id = window.setTimeout(() => definir(valor), ms)
    return () => window.clearTimeout(id)
  }, [valor, ms])
  return atrasado
}

function EditorDaViga({ documento }: { documento: string }) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const chave = useMemo(() => chaveDoRascunho(documento), [documento])
  const rascunho = useQuery({ queryKey: chave, queryFn: () => consultas.getQueryData<Rascunho>(chave)!, staleTime: Infinity, gcTime: Infinity }).data!
  const modelo = rascunho.modelo
  const [ferramenta, definirFerramenta] = useState<FerramentaDaViga>("selecionar")
  const [selecao, selecionar] = useState<string | null>(null)
  const [cursorX, definirCursorX] = useState<number | null>(null)
  const [fixado, definirFixado] = useState<number | null>(null)
  const [girante, definirGirante] = useState(false)
  const [ligados, definirLigados] = useState<string[]>(() => ["V", "M", "flecha"])
  const [inverterM, definirInverterM] = useState(false)
  const [largura, definirLargura] = useState(800)
  const [textoAberto, definirTextoAberto] = useState(false)
  const passado = useRef<ModelosNoTempo>([])
  const futuro = useRef<ModelosNoTempo>([])
  const arrastando = useRef(false)
  const [, redesenhar] = useState(0)

  const medir = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && definirLargura(Math.max(420, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const mudar = useCallback((novo: ModeloDaViga, juntar = false) => {
    const atual = consultas.getQueryData<Rascunho>(chave)
    if (!atual || novo === atual.modelo) return
    if (!juntar || !arrastando.current) {
      passado.current = [...passado.current.slice(-79), atual.modelo]
      futuro.current = []
    }
    arrastando.current = juntar
    consultas.setQueryData<Rascunho>(chave, { ...atual, modelo: novo, alterado: true })
  }, [consultas, chave])

  const desfazer = useCallback((para: "tras" | "frente") => {
    const atual = consultas.getQueryData<Rascunho>(chave)
    const [de, ate] = para === "tras" ? [passado, futuro] : [futuro, passado]
    const alvo = de.current[de.current.length - 1]
    if (!atual || !alvo) return
    de.current = de.current.slice(0, -1)
    ate.current = [...ate.current, atual.modelo]
    consultas.setQueryData<Rascunho>(chave, { ...atual, modelo: alvo, alterado: true })
    redesenhar((k) => k + 1)
  }, [consultas, chave])

  const vincular = useCallback((campo: string, vinculo: VinculoDeVariavel | null) => {
    consultas.setQueryData<Rascunho>(chave, (atual) => {
      if (!atual) return atual
      const variaveis = { ...atual.variaveis }
      if (vinculo) variaveis[campo] = vinculo
      else delete variaveis[campo]
      return { ...atual, variaveis, alterado: true }
    })
  }, [consultas, chave])
  const conferidos = useVinculosConferidos(rascunho.variaveis, (campo) => campoDaChave(modelo, campo))

  // Grava sozinho 0,8 s depois da última mudança, e ao sair do documento.
  const gravando = useRef(false)
  const gravar = useCallback(async () => {
    const atual = consultas.getQueryData<Rascunho>(chave)
    if (!atual?.alterado || gravando.current) return
    gravando.current = true
    try {
      const variaveis = vinculosQueValem(atual.modelo, atual.variaveis)
      const gravado = await gravarDocumento(documento, atual.versao, {
        formato: FORMATO_DA_VIGA, modelo: atual.modelo, ...(Object.keys(variaveis).length ? { variaveis } : {}),
      })
      consultas.setQueryData<Rascunho>(chave, (depois) => depois && {
        ...depois, versao: gravado.versao, alterado: depois.modelo !== atual.modelo || depois.variaveis !== atual.variaveis,
      })
      void consultas.invalidateQueries({ queryKey: ["projeto"] })
    } catch (e) {
      avisar("erro", `A viga não foi gravada: ${(e as Error).message}`)
    } finally {
      gravando.current = false
    }
  }, [consultas, chave, documento, avisar])
  useEffect(() => {
    if (!rascunho.alterado) return
    const id = window.setTimeout(() => void gravar(), 800)
    return () => window.clearTimeout(id)
  }, [rascunho, gravar])
  useEffect(() => () => void gravar(), [gravar])

  const pedido = useAtrasado(modelo, 120)
  const conta = useQuery({
    queryKey: ["viga-resultado", pedido], queryFn: ({ signal }) => resolverViga(pedido, signal),
    placeholderData: keepPreviousData, staleTime: Infinity,
  })
  const resultado: ResultadoDaViga | null = conta.data ?? null
  const ok = !!resultado && !resultado.erro && !!resultado.diagramas
  const consulta = useQuery({
    queryKey: ["viga-secao", pedido, fixado, girante],
    queryFn: ({ signal }) => secaoNaViga({ modelo: pedido, x_m: fixado!, eixo_girante: girante }, signal),
    enabled: fixado != null && ok, placeholderData: keepPreviousData, staleTime: Infinity,
  })

  // N e T aparecem sozinhos quando a barra ganha axial ou torque, e saem quando ela perde.
  const temAxial = (modelo.cargas ?? []).some((c) => c.tipo === "axial" || c.tipo === "axial_distribuida")
  const temTorque = (modelo.cargas ?? []).some((c) => c.tipo === "torque")
  useEffect(() => {
    definirLigados((l) => {
      const sem = l.filter((id) => !(id === "N" && !temAxial) && !(id === "T" && !temTorque))
      return [...sem, ...(temAxial && !sem.includes("N") ? ["N"] : []), ...(temTorque && !sem.includes("T") ? ["T"] : [])]
    })
  }, [temAxial, temTorque])

  // Teclado: Delete apaga, Ctrl+Z/Ctrl+Y desfazem, Esc volta a selecionar.
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement
      if (alvo.closest("input, textarea, select, [contenteditable]")) return
      if (!document.querySelector("[data-testid='prancheta-da-viga']")) return
      if ((e.key === "Delete" || e.key === "Backspace") && selecao) {
        e.preventDefault()
        mudar(semItem(modelo, selecao))
        selecionar(null)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault()
        desfazer(e.shiftKey ? "frente" : "tras")
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault()
        desfazer("frente")
      } else if (e.key === "Escape") {
        definirFerramenta("selecionar")
      }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [modelo, selecao, mudar, desfazer])

  const nome = useEstacao((s) => s.abas.find((a) => a.documentoId === documento)?.nome ?? "Viga")
  const word = useMutation({
    mutationFn: () => baixarMemorialDaViga(nome, modelo),
    onSuccess: (arquivo) => {
      const link = document.createElement("a")
      link.href = URL.createObjectURL(arquivo)
      link.download = `${nome}.docx`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  const L = modelo.L_m ?? 6
  const d = ok ? resultado.diagramas! : null
  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <BarraDaViga ferramenta={ferramenta} aoFerramenta={definirFerramenta} resultado={resultado} calculando={conta.isFetching}
          rascunho={rascunho} podeDesfazer={passado.current.length > 0} podeRefazer={futuro.current.length > 0} aoDesfazer={desfazer}
          aoModeloPronto={(m) => { mudar(m); selecionar(null); definirFixado(null) }} aoWord={() => word.mutate()} gerandoWord={word.isPending}
          aoTexto={() => definirTextoAberto((a) => !a)} textoAberto={textoAberto} />
        <div className="min-h-0 flex-1 overflow-auto">
          <div ref={medir} className="px-1">
            {resultado?.erro && (
              <div className="mx-2 mt-2 rounded border border-err/50 bg-err/10 px-2 py-1 text-[12px] text-err" data-testid="erro-da-viga">
                {resultado.erro}
                {resultado.item && resultado.item !== "barra" && (
                  <button type="button" className="ml-2 underline" onClick={() => selecionar(resultado.item ?? null)}>mostrar</button>
                )}
              </div>
            )}
            <PranchetaDaViga modelo={modelo} resultado={resultado} largura={largura} ferramenta={ferramenta} selecao={selecao} cursorX={cursorX}
              aoSelecionar={selecionar} aoMudar={mudar} aoCursor={definirCursorX} aoTerminarArrasto={() => { arrastando.current = false }} />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-2 py-1">
              <EscolhaDosDiagramas ligados={ligados} aoTrocar={(id) => definirLigados((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))} />
              <label className="flex items-center gap-1 text-[11.5px] text-muted" title="Marcado: M desenhado do lado da fibra tracionada (convenção de estruturas).">
                <input type="checkbox" checked={inverterM} onChange={(e) => definirInverterM(e.target.checked)} /> M do lado tracionado
              </label>
            </div>
            {d && DIAGRAMAS.filter((def) => ligados.includes(def.id)).map((def) => (
              <Diagrama key={def.id} id={def.id} titulo={def.titulo} unidade={def.unidade} cor={def.cor} cor2={def.cor2} xs={d.x_m} ys={d[def.serie]}
                ys2={def.serie2 ? d[def.serie2] : undefined} largura={largura} L={L} cursorX={cursorX} fixado={fixado}
                inverter={def.id === "M" && inverterM} aoCursor={definirCursorX} aoFixar={definirFixado} />
            ))}
            {!d && !resultado?.erro && <p className="px-3 py-6 text-[12px] text-muted">Calculando…</p>}
            {ok && resultado.envoltoria && (
              <Envoltoria resultado={resultado} largura={largura} L={L} cursorX={cursorX} fixado={fixado} aoCursor={definirCursorX} aoFixar={definirFixado} />
            )}
            {ok && (
              <div className="grid gap-2 p-2 xl:grid-cols-3">
                <Reacoes resultado={resultado} />
                <Extremos resultado={resultado} aoFixar={definirFixado} />
                <ConsultaDaSecao documento={documento} nome={nome} resultado={resultado} fixado={fixado} aoFixar={definirFixado}
                  girante={girante} aoGirante={definirGirante} consulta={consulta.data ?? null} erro={consulta.error?.message ?? ""} />
              </div>
            )}
            {textoAberto && <ModeloEmTexto resultado={resultado} aoAplicar={(m) => { mudar(m); selecionar(null) }} />}
          </div>
        </div>
      </div>
      <aside className="w-[300px] shrink-0 overflow-auto border-l border-line bg-panel" data-testid="painel-da-viga">
        <AvisoDeVariaveis className="m-2" conferidos={conferidos}
          aoAtualizar={(itens) => {
            mudar(itens.reduce((m, c) => gravarNaChave(m, c.chave, c.novo!.valor), modelo))
            itens.forEach((c) => vincular(c.chave, c.novo))
          }}
          aoSoltar={(itens) => itens.forEach((c) => vincular(c.chave, null))} />
        <ProvedorDeVinculos vinculos={rascunho.variaveis} vincular={vincular}>
          <InspetorDaViga modelo={modelo} resultado={resultado} selecao={selecao} aoMudar={(m) => mudar(m)} selecionar={selecionar} />
        </ProvedorDeVinculos>
      </aside>
    </div>
  )
}

type ModelosNoTempo = ModeloDaViga[]

function BarraDaViga({ ferramenta, aoFerramenta, resultado, calculando, rascunho, podeDesfazer, podeRefazer, aoDesfazer, aoModeloPronto,
  aoWord, gerandoWord, aoTexto, textoAberto }: {
  ferramenta: FerramentaDaViga; aoFerramenta: (f: FerramentaDaViga) => void; resultado: ResultadoDaViga | null; calculando: boolean
  rascunho: Rascunho; podeDesfazer: boolean; podeRefazer: boolean; aoDesfazer: (p: "tras" | "frente") => void
  aoModeloPronto: (m: ModeloDaViga) => void; aoWord: () => void; gerandoWord: boolean; aoTexto: () => void; textoAberto: boolean
}) {
  const exemplos = useQuery({ queryKey: ["exemplos-de-viga"], queryFn: exemplosDeViga, staleTime: Infinity })
  const botao = (f: FerramentaDaViga, rotulo: ReactNode, dica: string) => (
    <button key={f} type="button" title={dica} onClick={() => aoFerramenta(f)} data-testid={`ferramenta-viga-${f}`}
      className={cx("rounded px-1.5 py-1 text-[11.5px] whitespace-nowrap", ferramenta === f ? "bg-accent-soft text-accent" : "hover:bg-surface")}>
      {rotulo}
    </button>
  )
  const estado = !resultado
    ? { texto: "Calculando…", cor: "text-muted" }
    : resultado.erro
      ? { texto: "Não resolve", cor: "text-err" }
      : resultado.grau_hiperestaticidade
        ? { texto: `Hiperestática (grau ${resultado.grau_hiperestaticidade})`, cor: "text-ok" }
        : { texto: "Isostática", cor: "text-ok" }
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-line bg-panel px-2 py-1">
      {botao("selecionar", <MousePointer2 size={13} />, "Selecionar e arrastar (Esc)")}
      <span className="mx-1 h-4 w-px bg-line" />
      {APOIOS.map((a) => botao(`apoio:${a.tipo}`, a.nome, a.dica))}
      {botao("rotula", "Rótula", "Articulação interna: momento zero ali")}
      <span className="mx-1 h-4 w-px bg-line" />
      {CARGAS.map((c) => botao(c.tipo, c.nome, c.dica))}
      <span className="mx-1 h-4 w-px bg-line" />
      <button type="button" disabled={!podeDesfazer} onClick={() => aoDesfazer("tras")} title="Desfazer (Ctrl+Z)" className="rounded p-1 hover:bg-surface disabled:opacity-40"
        data-testid="desfazer-viga"><Undo2 size={13} /></button>
      <button type="button" disabled={!podeRefazer} onClick={() => aoDesfazer("frente")} title="Refazer (Ctrl+Y)" className="rounded p-1 hover:bg-surface disabled:opacity-40">
        <Redo2 size={13} /></button>
      <select className="h-6 max-w-[150px] rounded border border-line bg-surface px-1 text-[11.5px]" value="" data-testid="modelo-pronto-da-viga"
        onChange={(e) => {
          const escolhido = exemplos.data?.find((x) => x.nome === e.target.value)
          if (escolhido) aoModeloPronto(escolhido.modelo)
        }}>
        <option value="">Modelo pronto…</option>
        {(exemplos.data ?? []).map((x) => <option key={x.nome} value={x.nome} title={x.descricao}>{x.nome}</option>)}
      </select>
      <button type="button" onClick={aoTexto} data-testid="abrir-texto-da-viga" title="O modelo na linguagem de texto do programa antigo"
        className={cx("rounded px-1.5 py-1 text-[11.5px]", textoAberto ? "bg-accent-soft text-accent" : "hover:bg-surface")}>Texto</button>
      <button type="button" onClick={aoWord} disabled={gerandoWord || !!resultado?.erro} data-testid="word-da-viga" title="Memorial da barra em Word"
        className="flex items-center gap-1 rounded px-1.5 py-1 text-[11.5px] hover:bg-surface disabled:opacity-40"><FileText size={13} /> Word</button>
      <span className="ml-auto flex items-center gap-2 text-[11.5px]">
        <span className="text-muted" data-testid="gravacao-da-viga">{rascunho.alterado ? "Gravando…" : "Gravado"}</span>
        <span className={cx("font-semibold", estado.cor, calculando && "opacity-60")} data-testid="estado-da-viga">{estado.texto}</span>
      </span>
    </div>
  )
}

function Reacoes({ resultado }: { resultado: ResultadoDaViga }) {
  const eq = resultado.equilibrio ?? {}
  const residuo = Math.max(Math.abs(eq.residuo_fy_N ?? 0), Math.abs(eq.residuo_fx_N ?? 0))
  return (
    <Secao titulo="Reações de apoio">
      <table className="w-full text-[12px]" data-testid="tabela-de-reacoes-da-viga">
        <thead className="text-[11px] text-muted">
          <tr><th className="text-left">Apoio</th><th className="text-right">x (m)</th><th className="text-right">Fy (kN)</th>
            <th className="text-right">Fx (kN)</th><th className="text-right">Mz (kN·m)</th></tr>
        </thead>
        <tbody className="font-mono">
          {(resultado.reacoes ?? []).map((r) => (
            <tr key={r.apoio} data-testid={`linha-reacao-${r.apoio}`}>
              <td className="font-sans" title={NOME_DO_APOIO[(r.tipo === "engaste deslizante" ? "deslizante" : r.tipo === "apoio horizontal" ? "trava_axial" : r.tipo) as keyof typeof NOME_DO_APOIO]}>{r.apoio}</td>
              <td className="text-right">{fmt(r.x_m)}</td>
              <td className="text-right">{fmt(r.fy_kN)}</td>
              <td className="text-right">{fmt(r.fx_kN)}</td>
              <td className="text-right">{fmt(r.mz_kNm)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(resultado.reacoes ?? []).some((r) => r.mt_kNm) && (
        <p className="mt-1 text-[11px] text-muted">Torque nos apoios: {(resultado.reacoes ?? []).filter((r) => r.mt_kNm).map((r) => `${r.apoio} ${fmt(r.mt_kNm)} kN·m`).join(" · ")}</p>
      )}
      <p className="mt-1 text-[11px] text-muted" data-testid="equilibrio-da-viga">
        Fy + para cima, Mz + anti-horário. Equilíbrio global {residuo < 1e-3 ? "conferido ✓" : `com resíduo de ${residuo.toExponential(1)} N`}
        {resultado.grau_hiperestaticidade ? ` · hiperestática de grau ${resultado.grau_hiperestaticidade}, por rigidez direta` : ""}.
      </p>
    </Secao>
  )
}

function Extremos({ resultado, aoFixar }: { resultado: ResultadoDaViga; aoFixar: (x: number) => void }) {
  const fs = resultado.fator_seguranca
  const flecha = resultado.flecha
  const mostrados = (resultado.extremos ?? []).filter((e) => Math.abs(e.valor) > 1e-12 || ["cortante", "momento", "flecha"].includes(e.grandeza))
  return (
    <Secao titulo="Extremos e verificações">
      <table className="w-full text-[12px]" data-testid="extremos-da-viga">
        <tbody>
          {mostrados.map((e) => (
            <tr key={e.grandeza} className="cursor-pointer hover:bg-surface" title="Clique para consultar esta seção" onClick={() => aoFixar(e.x_m)}
              data-testid={`extremo-${e.grandeza}`}>
              <td className="text-muted">{e.rotulo}</td>
              <td className="text-right font-mono">{fmt(e.grandeza === "cortante" || e.grandeza === "momento" || e.grandeza === "normal" || e.grandeza === "torque" ? Math.abs(e.valor) : e.valor)} {e.unidade}</td>
              <td className="pl-2 text-right text-[11px] text-muted">x {fmt(e.x_m, 3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 space-y-1 text-[12px]">
        {fs != null && (
          <p className={cx(fs < 1 ? "text-err" : fs < 1.5 ? "text-warn" : "text-ok")} data-testid="fator-de-seguranca-da-viga">
            Escoamento (von Mises, Sy {fmt(resultado.material?.Sy_MPa)} MPa): <b>n = {fmt(fs, 3)}</b>
            {fs < 1 ? " — passa do escoamento." : fs < 1.5 ? " — margem pequena." : ""}
          </p>
        )}
        {fs == null && <p className="text-[11.5px] text-muted">Sem Sy no material: o fator de segurança ao escoamento não sai.</p>}
        {flecha && (
          <p className={flecha.atende ? "text-ok" : "text-warn"} data-testid="flecha-da-viga">
            Flecha {fmt(flecha.flecha_mm, 3)} mm para {flecha.criterio} = {fmt(flecha.admissivel_mm, 3)} mm ({Math.round(flecha.utilizacao * 100)} %)
            {flecha.atende ? " — atende." : " — não atende."}
          </p>
        )}
        {resultado.fator_carga_critica != null && (
          <p className="text-[11.5px]">
            Flambagem no plano: fator de carga crítica {fmt(resultado.fator_carga_critica, 3)}
            {resultado.fator_carga_critica_transversal != null ? ` · fora do plano (estimado) ${fmt(resultado.fator_carga_critica_transversal, 3)}` : ""}
            {resultado.segunda_ordem ? " · P–Δ incluído" : ""}.
          </p>
        )}
        {resultado.critica && (
          <p className="text-[11.5px] text-muted">
            Seção mais solicitada: x = {fmt(resultado.critica.x_m, 3)} m, {resultado.critica.ponto.toLowerCase()} (σ {fmt(resultado.critica.sigma_MPa)} MPa,
            τ {fmt(resultado.critica.tau_MPa)} MPa).
          </p>
        )}
        {(resultado.avisos ?? []).map((a, k) => <p key={k} className="text-[11.5px] text-warn">{a}</p>)}
      </div>
    </Secao>
  )
}

function ConsultaDaSecao({ documento, nome, resultado, fixado, aoFixar, girante, aoGirante, consulta, erro }: {
  documento: string; nome: string; resultado: ResultadoDaViga; fixado: number | null; aoFixar: (x: number | null) => void
  girante: boolean; aoGirante: (v: boolean) => void
  consulta: Awaited<ReturnType<typeof secaoNaViga>> | null; erro: string
}) {
  const levar = useLevarAoMontador(documento, nome)
  const [texto, definirTexto] = useState("")
  useEffect(() => definirTexto(fixado != null ? fmt(fixado, 6) : ""), [fixado])
  return (
    <Secao titulo="Consulta numa seção">
      <div className="mb-1.5 flex items-center gap-1 text-[12px]">
        <span className="text-muted">x =</span>
        <input className="h-7 w-20 rounded border border-line bg-surface px-1.5 text-right font-mono text-[12px]" value={texto} inputMode="decimal"
          data-testid="x-da-consulta" placeholder="clique"
          onChange={(e) => definirTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            const x = Number(texto.replace(",", "."))
            if (Number.isFinite(x)) aoFixar(x)
          }} />
        <span className="text-muted">m</span>
        <select className="ml-auto h-7 max-w-[150px] rounded border border-line bg-surface px-1 text-[11.5px]" value=""
          onChange={(e) => e.target.value && aoFixar(Number(e.target.value))} data-testid="secoes-notaveis">
          <option value="">Seções notáveis…</option>
          {Object.entries(resultado.notaveis ?? {}).map(([rotulo, x]) => <option key={rotulo} value={x}>{rotulo} (x {fmt(x, 3)})</option>)}
        </select>
      </div>
      {fixado == null && <p className="text-[11.5px] text-muted">Clique num diagrama, num extremo ou escolha uma seção notável.</p>}
      {erro && <p className="text-[11.5px] text-err">{erro}</p>}
      {fixado != null && consulta && (
        <>
          <table className="w-full font-mono text-[12px]" data-testid="valores-da-consulta">
            <tbody>
              {([["N", consulta.N_kN, "kN"], ["V", consulta.V_kN, "kN"], ["M", consulta.M_kNm, "kN·m"], ["T", consulta.T_kNm, "kN·m"],
                ["Flecha", consulta.flecha_mm, "mm"], ["σ", consulta.sigma_MPa, "MPa"], ["τ", consulta.tau_MPa, "MPa"],
                ["von Mises", consulta.von_mises_MPa, "MPa"]] as const).map(([r, v, u]) => (
                <tr key={r} data-testid={`consulta-${r}`}><td className="font-sans text-muted">{r}</td><td className="text-right">{fmt(v)}</td><td className="pl-1 text-[11px] text-muted">{u}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-0.5 text-[11px] text-muted">Ponto governante: {consulta.ponto.toLowerCase()}.</p>
          <label className="mt-1.5 flex items-center gap-1.5 text-[12px]" title="Eixo girando: cada fibra passa por tração e compressão a cada volta.">
            <input type="checkbox" checked={girante} onChange={(e) => aoGirante(e.target.checked)} data-testid="eixo-girante" />
            A barra gira (eixo): fadiga
          </label>
          {girante && (
            <p className="text-[11.5px] font-mono" data-testid="fadiga-da-consulta">
              σa {fmt(consulta.sigma_alternada_MPa)} · σm {fmt(consulta.sigma_media_MPa)} · τ {fmt(consulta.tau_torcao_MPa)} MPa
            </p>
          )}
          <div className="mt-2 space-y-1" data-testid="levar-ao-montador">
            <div className="text-[11.5px] font-semibold">Dimensionar no Montador</div>
            {(consulta.montador ?? []).map((v) => (
              <div key={v.modelo}>
                <Botao className="w-full justify-between" disabled={levar.isPending} onClick={() => levar.mutate(v)} data-testid={`montador-${v.modelo}`}>
                  {v.rotulo} <ExternalLink size={12} />
                </Botao>
                <p className="mt-0.5 text-[11px] text-muted">{v.explicacao}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </Secao>
  )
}

function Envoltoria({ resultado, largura, L, cursorX, fixado, aoCursor, aoFixar }: {
  resultado: ResultadoDaViga; largura: number; L: number; cursorX: number | null; fixado: number | null
  aoCursor: (x: number | null) => void; aoFixar: (x: number) => void
}) {
  const env = resultado.envoltoria!
  return (
    <div className="border-t border-line" data-testid="envoltoria-da-viga">
      <div className="px-2 pt-1.5 text-[12px] font-semibold">Envoltória das combinações (linha cheia: máximo; tracejada: mínimo)</div>
      <Diagrama id="env-V" titulo="Envoltória de V" unidade="kN" cor="#2563eb" cor2="#2563eb" xs={env.x_m} ys={env.V_max_kN} ys2={env.V_min_kN}
        largura={largura} L={L} cursorX={cursorX} fixado={fixado} aoCursor={aoCursor} aoFixar={aoFixar} />
      <Diagrama id="env-M" titulo="Envoltória de M" unidade="kN·m" cor="#dc2626" cor2="#dc2626" xs={env.x_m} ys={env.M_max_kNm} ys2={env.M_min_kNm}
        largura={largura} L={L} cursorX={cursorX} fixado={fixado} aoCursor={aoCursor} aoFixar={aoFixar} />
      <table className="mx-2 mb-2 text-[12px]" data-testid="governantes-da-viga">
        <thead className="text-[11px] text-muted"><tr><th className="text-left">Grandeza</th><th className="px-2 text-left">Governa</th><th className="text-right">Valor</th><th className="pl-2 text-right">x (m)</th></tr></thead>
        <tbody>
          {env.governantes.map((g) => (
            <tr key={g.grandeza}><td>{g.grandeza}</td><td className="px-2">{g.combinacao}</td><td className="text-right font-mono">{fmt(g.valor)} {g.unidade}</td><td className="pl-2 text-right font-mono">{fmt(g.x_m, 3)}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="px-2 pb-2 text-[11px] text-muted">
        Os diagramas de cima e as reações usam as cargas como desenhadas (sem fatores). A envoltória resolve a barra uma vez por combinação.
      </p>
    </div>
  )
}

function ModeloEmTexto({ resultado, aoAplicar }: { resultado: ResultadoDaViga | null; aoAplicar: (m: ModeloDaViga) => void }) {
  const avisar = useMensagens((s) => s.avisar)
  const [texto, definirTexto] = useState(resultado?.texto ?? "")
  const [erro, definirErro] = useState("")
  const aplicar = useMutation({
    mutationFn: () => vigaDoTexto(texto),
    onSuccess: (m) => { aoAplicar(m); definirErro(""); avisar("ok", "O texto virou o desenho.") },
    onError: (e) => definirErro(e.message),
  })
  return (
    <div className="m-2 rounded border border-line p-2" data-testid="modelo-em-texto">
      <div className="mb-1 flex items-center gap-2 text-[12px]">
        <span className="font-semibold">Modelo em texto</span>
        <span className="text-muted">a linguagem do programa antigo: uma instrução por linha (viga, secao, material, apoio, P, q, M, N, T, combinacao…)</span>
      </div>
      <textarea className="h-44 w-full rounded border border-line bg-surface p-1.5 font-mono text-[12px]" value={texto} spellCheck={false}
        onChange={(e) => definirTexto(e.target.value)} data-testid="texto-da-viga" />
      {erro && <pre className="mt-1 text-[11.5px] whitespace-pre-wrap text-err" data-testid="erro-do-texto">{erro}</pre>}
      <div className="mt-1 flex gap-1.5">
        <Botao variante="primario" disabled={aplicar.isPending} onClick={() => aplicar.mutate()} data-testid="aplicar-texto">Levar ao desenho</Botao>
        <Botao onClick={() => definirTexto(resultado?.texto ?? "")}>Do desenho</Botao>
        <Botao onClick={() => void navigator.clipboard?.writeText(texto)}><Copy size={12} /> Copiar</Botao>
      </div>
    </div>
  )
}
