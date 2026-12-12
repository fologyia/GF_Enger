/**
 * "O que é isto?": a marca escolhe a peça (pino, barra, eixo...) e o jeito de trabalhar (corte simples
 * ou duplo, com ou sem momento) em cartões com desenho; depois a ficha mostra a figura da peça com os
 * campos nas cotas. A conta é a do Montador (o modelo da variante), e os valores aceitam as variáveis
 * do projeto ("=F_pino") e as forças de uma estrutura de Estruturas.
 */
import { useMutation, useQuery } from "@tanstack/react-query"
import { ArrowLeft, Download, ExternalLink, Network, RefreshCw, StickyNote, X } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"

import { Botao, cx, Secao } from "@/components/ui"
import { lerValorDigitado } from "@/lib/numero"
import type { VinculoDeVariavel } from "@/lib/variaveis"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"
import {
  AvisoDeVariaveis, ProvedorDeVinculos, SeloDaVariavel, useEntradaComVariavel, useVinculosConferidos,
} from "@/modules/variaveis/contexto"
import { esforcosDaEstrutura, obterDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import { type Ancora, ALTURA, DESENHO_DA_FAMILIA, DesenhoDaPeca, figuraDaPeca, LARGURA } from "./figuras"
import { comValor, comValorDeEstruturas, comVinculo, type Marca, vinculosDaMarca } from "./lib/marca"

type Analisada = components["schemas"]["MarcaAnalisada"]
type Campo = components["schemas"]["CampoDaMarca"]
export type Familia = components["schemas"]["FamiliaDePeca"]
export type Variante = components["schemas"]["VarianteDaPeca"]
type Esforco = components["schemas"]["EsforcoDaEstrutura"]

export function acharVariante(familias: Familia[], id: string | null | undefined) {
  for (const familia of familias) {
    const variante = familia.variantes.find((v) => v.id === id)
    if (variante) return { familia, variante }
  }
  return null
}

/** Uma janela por cima da tela, que fecha no X, no Esc ou no clique fora. */
function Janela({ titulo, aoFechar, children, largura = 980, testId }: {
  titulo: string; aoFechar: () => void; children: ReactNode; largura?: number; testId?: string
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null
      if (e.key === "Escape" && !(alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) aoFechar()
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [aoFechar])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3"
      onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar() }}>
      <div role="dialog" aria-modal="true" aria-label={titulo} data-testid={testId}
        className="flex max-h-[94vh] w-full flex-col overflow-hidden rounded-lg border border-line bg-panel shadow-2xl" style={{ maxWidth: largura }}>
        {children}
      </div>
    </div>,
    document.body,
  )
}

function Cabecalho({ titulo, subtitulo, aoFechar, children }: { titulo: ReactNode; subtitulo?: ReactNode; aoFechar: () => void; children?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-start gap-2 border-b border-line px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-semibold">{titulo}</h2>
        {subtitulo && <p className="text-[12px] text-muted">{subtitulo}</p>}
      </div>
      {children}
      <Botao variante="fantasma" aria-label="Fechar" onClick={aoFechar}><X size={15} /></Botao>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// O que é isto?
// ---------------------------------------------------------------------------------------------

export function OQueEIsto({ familias, inicial, aoEscolher, aoNota, aoFechar }: {
  familias: Familia[]; inicial?: string | null
  aoEscolher: (variante: Variante) => void; aoNota: () => void; aoFechar: () => void
}) {
  const [aberta, abrir] = useState<string | null>(acharVariante(familias, inicial)?.familia.id ?? null)
  const familia = familias.find((f) => f.id === aberta)
  return (
    <Janela titulo="O que é isto?" aoFechar={aoFechar} largura={920} testId="o-que-e-isto">
      <Cabecalho aoFechar={aoFechar}
        titulo={familia ? <span className="flex items-center gap-2">
          <Botao variante="fantasma" aria-label="Voltar às peças" onClick={() => abrir(null)}><ArrowLeft size={14} /></Botao>
          {familia.nome}: como trabalha aqui?
        </span> : "O que é isto?"}
        subtitulo={familia ? familia.descricao : "Escolha a peça que está neste ponto do desenho. Depois vem o jeito como ela trabalha e a figura para pôr as cotas."} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2 overflow-y-auto p-3">
        {!familia && familias.map((f) => (
          <Cartao key={f.id} testId={`familia-${f.id}`} desenho={DESENHO_DA_FAMILIA[f.id] ?? f.variantes[0]!.id} titulo={f.nome} texto={f.descricao}
            rodape={`${f.variantes.length} ${f.variantes.length === 1 ? "forma" : "formas"} de trabalhar`} aoClicar={() => abrir(f.id)} />
        ))}
        {!familia && <button type="button" onClick={aoNota} data-testid="so-nota"
          className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line p-3 text-center text-[12px] text-muted hover:border-accent hover:text-text">
          <StickyNote size={28} />
          <span className="font-semibold text-text">Só uma anotação</span>
          <span>Um texto no desenho, sem conta.</span>
        </button>}
        {familia?.variantes.map((v) => (
          <Cartao key={v.id} testId={`variante-${v.id}`} desenho={v.id} titulo={v.nome} texto={v.descricao}
            ativo={v.id === inicial} aoClicar={() => aoEscolher(v)} grande />
        ))}
      </div>
    </Janela>
  )
}

function Cartao({ desenho, titulo, texto, rodape, aoClicar, ativo, grande, testId }: {
  desenho: string; titulo: string; texto: string; rodape?: string; aoClicar: () => void; ativo?: boolean; grande?: boolean; testId: string
}) {
  return (
    <button type="button" onClick={aoClicar} data-testid={testId}
      className={cx("flex flex-col rounded-lg border bg-surface p-2 text-left transition-colors hover:border-accent hover:bg-surface-2",
        ativo ? "border-accent ring-1 ring-accent" : "border-line")}>
      <DesenhoDaPeca id={desenho} className={cx("w-full rounded bg-panel", grande ? "h-32" : "h-24")} />
      <span className="mt-1.5 text-[13px] font-semibold">{titulo}</span>
      <span className="text-[11.5px] leading-snug text-muted">{texto}</span>
      {rodape && <span className="mt-1 text-[11px] text-accent">{rodape}</span>}
    </button>
  )
}

// ---------------------------------------------------------------------------------------------
// A ficha da peça: figura com as cotas
// ---------------------------------------------------------------------------------------------

const COR_DA_SITUACAO: Record<string, string> = {
  passou: "text-ok", "não passou": "text-err", limite: "text-accent", falta: "text-warn", erro: "text-err", nota: "text-purple",
}

function posicao([x, y, lado]: Ancora): React.CSSProperties {
  return {
    left: `${(x / LARGURA) * 100}%`, top: `${(y / ALTURA) * 100}%`,
    transform: lado === "e" ? "translate(-100%,-50%)" : lado === "d" ? "translate(0,-50%)" : "translate(-50%,-50%)",
  }
}

/** Os valores da marca com as variáveis do projeto: o campo aceita "=nome". */
export function VinculosDaMarca({ marca, campos, alterar, children }: {
  marca: Marca; campos: Campo[]; alterar: (mudar: (m: Marca) => Marca) => void; children: ReactNode
}) {
  const vinculos = vinculosDaMarca(marca)
  const conferidos = useVinculosConferidos(vinculos, (chave) => {
    const campo = campos.find((c) => c.chave === chave)
    return campo && campo.valor != null ? { valor: campo.valor, unidade: campo.unidade } : null
  })
  const vincular = (chave: string, vinculo: VinculoDeVariavel | null) => alterar((m) => comVinculo(m, chave, vinculo))
  return (
    <ProvedorDeVinculos vinculos={vinculos} vincular={vincular}>
      <AvisoDeVariaveis className="mb-2" conferidos={conferidos}
        aoAtualizar={(itens) => alterar((m) => itens.reduce((atual, c) => {
          const campo = campos.find((x) => x.chave === c.chave)
          if (!campo || !c.novo) return atual
          return comVinculo(comValor(atual, c.chave, c.novo.valor * campo.fator + campo.deslocamento), c.chave, c.novo)
        }, m))}
        aoSoltar={(itens) => alterar((m) => itens.reduce((atual, c) => comVinculo(atual, c.chave, null), m))} />
      {children}
    </ProvedorDeVinculos>
  )
}

function CampoNaFigura({ campo, origem, aoMudar }: { campo: Campo; origem?: string; aoMudar: (valor: number | null) => void }) {
  const entrada = useEntradaComVariavel({
    chave: campo.chave, valor: campo.valor ?? null, unidade: campo.unidade, rotulo: `${campo.texto}: ${campo.nome}`, aoMudar,
    lerNumero: (texto) => (texto.trim() === "" ? { valor: null } : lerValorDigitado(texto, campo.valor ?? 0, campo.unidade)),
  })
  const ligada = !!campo.ligada
  return (
    <span className="relative block" title={[campo.nome, origem && `De Estruturas: ${origem}`, ligada && `Ligada à medida ${campo.ligada}`].filter(Boolean).join("\n")}>
      <span className={cx("flex h-[22px] items-center rounded border bg-panel/95 shadow-sm",
        entrada.erro ? "border-err" : entrada.vinculo || origem ? "border-accent" : "border-line focus-within:border-accent")}>
        <span className="pl-1 font-mono text-[10.5px] text-muted">{campo.texto}</span>
        <input {...entrada.entrada} disabled={ligada} aria-label={`${campo.texto}: ${campo.nome}`} data-testid={`cota-${campo.chave}`}
          className="h-full w-[52px] min-w-0 bg-transparent px-1 text-right font-mono text-[11.5px] outline-none" />
        <SeloDaVariavel vinculo={entrada.vinculo} editar={entrada.editarConta} />
        {origem && <Network size={10} className="mr-0.5 text-accent" aria-label="Valor de Estruturas" />}
        {campo.unidade && <span className="pr-1 text-[10px] text-muted">{campo.unidade}</span>}
      </span>
      {entrada.sugestoes}
      {entrada.erro && <span className="absolute top-full left-0 z-10 mt-0.5 w-48 rounded bg-panel px-1 text-[10.5px] text-err shadow">{entrada.erro}</span>}
    </span>
  )
}

export function FichaDaPeca({ analisada, familia, variante, alterar, levar, levando, trocar, aoFechar }: {
  analisada: Analisada; familia: Familia; variante: Variante
  alterar: (mudar: (m: Marca) => Marca) => void
  levar: () => void; levando: boolean; trocar: () => void; aoFechar: () => void
}) {
  const { marca, resultado, campos } = analisada
  // A figura segue os valores da marca: a seção na proporção, os dentes, a carga no a_m/L.
  const figura = useMemo(() => figuraDaPeca(variante.id, marca.valores), [variante.id, marca.valores])
  const cotas = figura?.cotas ?? {}
  const naFigura = new Set(Object.keys(cotas))
  const outros = campos.filter((c) => !naFigura.has(c.chave))
  const alvos = variante.alvos.some((a) => a.chave === marca.alvo) || !marca.alvo
    ? variante.alvos : [...variante.alvos, { chave: marca.alvo, texto: marca.alvo }]
  const mudarValor = (campo: Campo) => (v: number | null) =>
    alterar((m) => comValor(m, campo.chave, v === null ? null : v * campo.fator + campo.deslocamento))
  return (
    <Janela titulo={`${familia.nome} · ${variante.nome}`} aoFechar={aoFechar} largura={1100} testId="ficha-da-peca">
      <Cabecalho aoFechar={aoFechar} titulo={`${familia.nome} · ${variante.nome}`} subtitulo={variante.descricao}>
        <Botao onClick={trocar} data-testid="trocar-a-peca">Trocar a peça</Botao>
        <Botao disabled={levando} onClick={levar} title="A mesma conta, no Montador de fórmulas, numa montagem nova do projeto.">
          Abrir no Montador <ExternalLink size={12} />
        </Botao>
      </Cabecalho>
      <VinculosDaMarca marca={marca} campos={campos} alterar={alterar}>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] overflow-hidden max-[760px]:grid-cols-1 max-[760px]:overflow-y-auto">
          <div className="min-h-0 overflow-y-auto p-3">
            <div className="relative w-full rounded-lg border border-line bg-surface" style={{ aspectRatio: `${LARGURA} / ${ALTURA}` }} data-testid="figura-da-peca">
              <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} className="absolute inset-0 h-full w-full" role="img" aria-label={`Figura: ${familia.nome}, ${variante.nome}`}>
                {figura?.desenho}
              </svg>
              {Object.entries(cotas).map(([chave, ancora]) => {
                const campo = campos.find((c) => c.chave === chave)
                if (campo) return (
                  <div key={chave} className="absolute z-[1] focus-within:z-20" style={posicao(ancora)}>
                    <CampoNaFigura campo={campo} origem={marca.origens?.[chave]?.rotulo} aoMudar={mudarValor(campo)} />
                  </div>
                )
                if (chave !== marca.alvo) return null
                return (
                  <div key={chave} className="absolute z-[1] whitespace-nowrap rounded border border-accent bg-accent-soft px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-accent shadow-sm"
                    style={posicao(ancora)} data-testid={`cota-${chave}`} title="A letra que a conta acha">
                    {resultado.situacao === "limite" ? resultado.resumo : `${chave} = ?`}
                  </div>
                )
              })}
            </div>
            <p className="mt-1.5 text-[11.5px] text-muted">
              Digite nas cotas. Aceita conta e unidade (<span className="font-mono">2*12</span>, <span className="font-mono">3 kN</span>),
              uma variável do projeto (<span className="font-mono">=F_pino</span>) ou uma nova (<span className="font-mono">F_pino = 30 kN</span>).
            </p>
            {!!outros.length && <div className="mt-2">
              <h3 className="mb-1 text-[12px] font-semibold">Material, segurança e o resto</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-x-3">
                {outros.map((c) => (
                  <div key={c.chave} title={c.nome}>
                    <CampoDeValor rotulo={`${c.texto}: ${c.nome}`} valor={c.valor ?? null} unidade={c.unidade} chave={c.chave}
                      desabilitado={!!c.ligada} aoConfirmar={mudarValor(c)} testId={`outro-${c.chave}`} />
                    {marca.origens?.[c.chave] && <p className="-mt-0.5 mb-1 truncate text-[10.5px] text-accent">de {marca.origens[c.chave]!.rotulo}</p>}
                  </div>
                ))}
              </div>
            </div>}
          </div>
          <aside className="min-h-0 overflow-y-auto border-l border-line bg-panel">
            <Secao titulo="O que achar">
              <div className="space-y-0.5" role="radiogroup" aria-label="O que achar">
                {alvos.map((a) => (
                  <label key={a.chave} className="flex cursor-pointer items-center gap-1.5 text-[12px]">
                    <input type="radio" name="alvo-da-peca" checked={marca.alvo === a.chave} data-testid={`achar-${a.chave}`}
                      onChange={() => alterar((m) => ({ ...m, alvo: a.chave }))} />
                    <span>{a.texto}</span> <span className="font-mono text-[11px] text-muted">{a.chave}</span>
                  </label>
                ))}
              </div>
              <div className="mt-2 flex rounded border border-line p-0.5 text-[12px]" role="group" aria-label="Modo">
                {([["limite", "Achar o limite"], ["conferir", "Conferir um valor"]] as const).map(([modo, texto]) => (
                  <button key={modo} type="button" data-testid={`modo-${modo}`}
                    className={cx("flex-1 rounded px-1.5 py-0.5", (modo === "conferir") === !!marca.conferir ? "bg-accent text-white" : "text-muted hover:text-text")}
                    onClick={() => alterar((m) => ({ ...m, conferir: modo === "conferir" }))}>{texto}</button>
                ))}
              </div>
              {marca.conferir && <p className="mt-1 text-[11px] text-muted">Com o valor adotado de {marca.alvo} na figura, a conta diz se passa e quanto usa.</p>}
            </Secao>
            <Secao titulo="Resultado">
              <p className={cx("text-[15px] font-semibold", COR_DA_SITUACAO[resultado.situacao])} data-testid="resultado-da-ficha">{resultado.resumo}</p>
              <p className="mt-1 text-[12px] text-muted">{resultado.texto}</p>
              {resultado.linhas.map((l) => (
                <div key={l.nome} className="mt-1">
                  <div className="flex justify-between text-[11.5px]"><span>{l.nome}</span><span className="font-mono">{(l.uso * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %</span></div>
                  <div className="h-1.5 rounded bg-surface-2"><div className={cx("h-full rounded", l.uso > 1 ? "bg-err" : l.uso > 0.9 ? "bg-warn" : "bg-ok")} style={{ width: `${Math.min(100, l.uso * 100)}%` }} /></div>
                </div>
              ))}
              {resultado.alertas.map((a) => <p key={a} className="mt-1 text-[11.5px] text-warn">{a}</p>)}
              {!!resultado.hipoteses.length && <details className="mt-1.5 text-[11.5px]">
                <summary className="cursor-pointer text-muted">Hipóteses da conta</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">{resultado.hipoteses.map((h) => <li key={h}>{h}</li>)}</ul>
              </details>}
            </Secao>
            <PuxarDeEstruturas marca={marca} campos={campos} alterar={alterar} />
          </aside>
        </div>
      </VinculosDaMarca>
    </Janela>
  )
}

// ---------------------------------------------------------------------------------------------
// Os esforços de Estruturas
// ---------------------------------------------------------------------------------------------

const NOME_DO_TIPO = { forca: "força", momento: "momento", comprimento: "comprimento" } as const

async function esforcosDoDocumento(documento: string, caso: string) {
  const doc = await obterDocumento(documento)
  const portico = (doc.conteudo as { portico?: Record<string, unknown> }).portico
  if (!portico) throw new Error(`${doc.nome} não tem estrutura desenhada.`)
  return { nome: doc.nome, ...(await esforcosDaEstrutura({ portico, caso })) }
}

/** Puxa a força de um pino, a reação de um apoio ou o momento de uma peça para um campo da marca. */
export function PuxarDeEstruturas({ marca, campos, alterar }: {
  marca: Marca; campos: Campo[]; alterar: (mudar: (m: Marca) => Marca) => void
}) {
  const projetoId = useEstacao((s) => s.projetoId)
  const projeto = useProjeto(projetoId)
  const avisar = useMensagens((s) => s.avisar)
  const estruturas = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "assembly")
  const [escolhida, escolher] = useState("")
  const [caso, definirCaso] = useState("")
  const [aberto, abrir] = useState<string | null>(null)
  const documento = estruturas.find((d) => d.id === escolhida) ?? estruturas[0]
  const lidos = useQuery({
    queryKey: ["esforcos-da-estrutura", documento?.id, documento?.versao, caso],
    queryFn: () => esforcosDoDocumento(documento!.id, caso),
    enabled: !!documento,
  })
  const origens = Object.entries(marca.origens ?? {})
  const atualizar = useMutation({
    mutationFn: async () => {
      const lidosPorPedido = new Map<string, Awaited<ReturnType<typeof esforcosDoDocumento>>>()
      const novos: Record<string, number> = {}
      for (const [chave, origem] of origens) {
        const pedido = `${origem.documento}|${origem.caso}`
        if (!lidosPorPedido.has(pedido)) lidosPorPedido.set(pedido, await esforcosDoDocumento(origem.documento, origem.caso))
        const achado = lidosPorPedido.get(pedido)!.esforcos.find((e) => e.item === origem.item)
        if (achado) novos[chave] = achado.valor
      }
      return novos
    },
    onSuccess: (novos) => {
      alterar((m) => Object.entries(novos).reduce((atual, [chave, valor]) => comValorDeEstruturas(atual, chave, valor, m.origens![chave]!), m))
      const faltou = origens.length - Object.keys(novos).length
      avisar(faltou ? "alerta" : "ok", faltou ? `${faltou} valor(es) não estão mais na estrutura.` : "Valores atualizados com a estrutura.")
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  const usar = (esforco: Esforco, campo: Campo) => {
    if (!documento || !lidos.data) return
    alterar((m) => comValorDeEstruturas(m, campo.chave, esforco.valor, {
      documento: documento.id, caso: lidos.data.caso, item: esforco.item,
      rotulo: `${documento.nome} · ${lidos.data.caso} · ${esforco.grupo}: ${esforco.rotulo.split(":")[0]}`,
    }))
    abrir(null)
  }
  const grupos = new Map<string, Esforco[]>()
  for (const e of lidos.data?.esforcos ?? []) grupos.set(e.grupo, [...(grupos.get(e.grupo) ?? []), e])
  return (
    <Secao titulo="Puxar de Estruturas">
      {!estruturas.length ? <p className="text-[11.5px] text-muted">
        Desenhe a estrutura em Estruturas, no mesmo projeto: a força em cada pino e os esforços de cada peça aparecem aqui para
        usar nos campos.
      </p> : <>
        <div className="flex gap-1">
          <select aria-label="Estrutura" className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-1 text-[12px]"
            value={documento?.id ?? ""} onChange={(e) => { escolher(e.target.value); definirCaso("") }}>
            {estruturas.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
          </select>
          {!!lidos.data?.casos.length && <select aria-label="Caso de carga" className="h-7 rounded border border-line bg-surface px-1 text-[12px]"
            value={lidos.data.caso} onChange={(e) => definirCaso(e.target.value)}>
            {lidos.data.casos.map((c) => <option key={c}>{c}</option>)}
          </select>}
        </div>
        {lidos.isPending && <p className="mt-1 text-[11.5px] text-muted">Resolvendo a estrutura…</p>}
        {lidos.isError && <p className="mt-1 text-[11.5px] text-warn">{lidos.error.message}</p>}
        <div className="mt-1 max-h-64 space-y-1.5 overflow-y-auto" data-testid="esforcos-de-estruturas">
          {[...grupos].map(([grupo, lista]) => (
            <div key={grupo}>
              <p className="text-[11px] font-semibold text-muted">{grupo}</p>
              {lista.map((e) => {
                const servem = campos.filter((c) => c.tipo === e.tipo && !c.ligada)
                return (
                  <div key={e.item}>
                    <button type="button" disabled={!servem.length} onClick={() => abrir(aberto === e.item ? null : e.item)}
                      className="w-full rounded px-1 py-0.5 text-left text-[11.5px] hover:bg-surface disabled:opacity-40"
                      title={servem.length ? "Escolha o campo que recebe este valor" : `Nenhum campo de ${NOME_DO_TIPO[e.tipo]} nesta peça`}>
                      {e.rotulo.split(":")[0]}: <b className="font-mono">{e.rotulo.split(":").slice(1).join(":").trim()}</b>
                    </button>
                    {aberto === e.item && <div className="ml-2 border-l border-accent pl-1.5">
                      {servem.map((c) => (
                        <button key={c.chave} type="button" onClick={() => usar(e, c)} data-testid={`usar-em-${c.chave}`}
                          className="block w-full rounded px-1 py-0.5 text-left text-[11.5px] text-accent hover:bg-accent-soft">
                          <Download size={11} className="mr-1 inline" />usar em <span className="font-mono">{c.texto}</span> ({c.nome.toLowerCase()})
                        </button>
                      ))}
                    </div>}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </>}
      {!!origens.length && <div className="mt-2 border-t border-line pt-1.5 text-[11px]">
        <p className="text-muted">Vieram de Estruturas:</p>
        <ul>{origens.map(([chave, o]) => <li key={chave}><span className="font-mono">{chave}</span> ← {o.rotulo}</li>)}</ul>
        <Botao className="mt-1" disabled={atualizar.isPending} onClick={() => atualizar.mutate()} data-testid="atualizar-de-estruturas">
          <RefreshCw size={12} /> Atualizar com a estrutura
        </Botao>
      </div>}
    </Secao>
  )
}
