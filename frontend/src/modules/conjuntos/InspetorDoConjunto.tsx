/**
 * Inspetor: só os campos do objeto selecionado. Valores na tela em kN, kN·m, kN/m e mm; o modelo
 * guarda N e mm. Peça escolhe a seção do catálogo, de uma seção salva, digitada à mão, ou manda
 * desenhar na Seção (com volta para cá).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PenTool, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx, Secao } from "@/components/ui"
import { lerValorDigitado } from "@/lib/numero"
import { SeloDaVariavel, useEntradaComVariavel } from "@/modules/variaveis/contexto"
import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"
import { fontesDaSecao, obterDocumento, salvarSecaoNoCatalogo, secaoDaPeca } from "@/services/api"
import { chaveDoCatalogo, useProjeto } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { EditorDaSecao, EditorDasCombinacoes, EditorDoMaterial } from "./EditoresDaBarra"

import {
  areaDeCisalhamento, casosDo, comComplemento, comprimento, comRigidez, fmt, MODELOS_PRONTOS, NOME_DA_LIGACAO, NOME_DO_APOIO, pecasDoNo, remover, secaoDigitada, trocar,
  type Apoio, type ApoioDistribuido, type Carga, type ComplementoDaSecao, type No, type Peca, type Portico, type ResultadoDoPortico, type SecaoDaPeca,
} from "./lib/portico"
import { textoDaNaoConferida, type NaoConferida } from "./lib/utilizacao"
import type { components } from "@/types/api"
import { ancoraDoS, NOME_DE_ONDE, sDaAncora, unidadeDaAncora } from "./lib/parametrico"
import type { Ancora, DeOnde } from "./lib/portico"
import { chaveDoCampo, gravarNaChave } from "./lib/variaveis"
import { ModelosDoOriginal, TextoDaEstrutura } from "./TextoDaEstrutura"

type Resistencia = components["schemas"]["Resistencia"]

const CAMPO = "h-7 w-full min-w-0 rounded border border-line bg-surface px-1.5 text-[12px]"

const formatar = (v: number) => String(Number(v.toPrecision(6))).replace(".", ",")

/**
 * Número do inspetor: aceita conta e unidade (300/2, 1,5 m), "=F_pino" (as variáveis do projeto) e
 * "vao = 3 m", que cria a variável na hora. Com `chave` o campo fica ligado à variável (muda junto).
 * `vazio` deixa apagar o campo (o "resiste a" vazio não confere).
 */
function Numero({ rotulo, valor, unidade, aoMudar, testId, chave, vazio, placeholder, nomeNoVinculo }: {
  rotulo: string; valor: number | null; unidade: string; aoMudar: (v: number | null) => void; testId?: string
  chave?: string; vazio?: boolean; placeholder?: string
  /** O nome do campo em "Usada em" ("Força F1: intensidade"); sem ele, o rótulo. */
  nomeNoVinculo?: string
}) {
  const campo = useEntradaComVariavel({
    chave, valor, unidade, rotulo: nomeNoVinculo ?? rotulo, aoMudar, formatar,
    lerNumero: (texto) => (texto.trim() === "" ? (vazio ? { valor: null } : { erro: "Digite um número." }) : lerValorDigitado(texto, valor ?? 0, unidade)),
  })
  return (
    <div className="mb-1.5">
      <label className="relative grid grid-cols-[1fr_112px_44px] items-center gap-1.5 text-[12px]">
        <span className="text-muted">{rotulo}</span>
        <span className={cx("flex h-7 items-center gap-0.5 rounded border bg-surface pr-1 focus-within:border-accent",
          campo.erro ? "border-err" : campo.vinculo ? "border-accent/50" : "border-line")}>
          <input {...campo.entrada} inputMode="decimal" className="h-full w-full min-w-0 bg-transparent px-1.5 text-[12px] outline-none"
            data-testid={testId} placeholder={placeholder} aria-label={rotulo} />
          <SeloDaVariavel vinculo={campo.vinculo} editar={campo.editarConta} />
        </span>
        <span className="text-[11px] text-muted">{unidade}</span>
        {campo.sugestoes}
      </label>
      {campo.erro && <p className="mt-0.5 text-right text-[11px] text-err">{campo.erro}</p>}
    </div>
  )
}

export function InspetorDoConjunto({ portico, selecao, aoMudar, selecionar, aoDesenharSecao, resultado }: {
  portico: Portico; selecao: string | null; aoMudar: (p: Portico) => void; selecionar: (id: string | null) => void
  aoDesenharSecao: DesenharSecao; resultado?: ResultadoDoPortico
}) {
  const no = (portico.nos ?? []).find((x) => x.id === selecao)
  const peca = (portico.pecas ?? []).find((x) => x.id === selecao)
  const apoio = (portico.apoios ?? []).find((x) => x.id === selecao)
  const base = (portico.apoios_distribuidos ?? []).find((x) => x.id === selecao)
  const carga = (portico.cargas ?? []).find((x) => x.id === selecao)
  if (!selecao || !(no || peca || apoio || base || carga)) {
    const vazio = !(portico.pecas ?? []).length
    return (
      <>
        {/* Aberto na estrutura vazia; depois do primeiro desenho fecha, para as opções subirem. */}
        <section className="border-b border-line px-3 py-2.5">
          <details key={String(vazio)} open={vazio}>
            <summary className="cursor-pointer text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">Como montar</summary>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[12px] text-muted">
            <li><b>Peça (P)</b>: clique no início e no fim de cada barra (viga, eixo, coluna, escora). Terminar num nó ou <b>no meio de outra peça</b> liga as duas (o anel tracejado marca a ligação no meio).</li>
            <li><b>Apoios</b>: engaste, pino, rolete, deslizante ou mola num nó. No painel do apoio, "Resiste a" diz quanto ele aguenta. <b>Apoio distribuído (B)</b>: dois cliques na peça, para a que se apoia ao longo de um trecho.</li>
            <li><b>Cargas</b> com dois cliques: força (ponto e direção), momento (ponto e sentido), distribuída (início e fim); torque com um. O valor abre ao lado.</li>
            <li>As <b>reações</b> aparecem em verde no desenho enquanto você monta; o que impede a conta fica marcado em laranja.</li>
            <li>Escolha a <b>seção</b> de cada peça (pela forma, do catálogo ou <b>desenhada</b>: clique na peça e use "Desenhar a seção") para ter flecha e tensão; abra <b>Forças</b> para os diagramas.</li>
            <li><b>Mudar medidas</b>: clique no número de uma cota (ligue "Cotas das peças" ou "Cotas dos eixos") e digite; o resto do desenho anda junto. Arraste uma peça para mover; duplo clique pega a estrutura toda.</li>
          </ol>
          </details>
        </section>
        <OpcoesDaEstrutura portico={portico} aoMudar={aoMudar} />
        <EditorDasCombinacoes casos={casosDo(portico)} combinacoes={portico.combinacoes ?? []}
          aoMudar={(combinacoes) => aoMudar({ ...portico, combinacoes })} />
        <Secao titulo={vazio ? "Começar de um modelo" : "Modelos prontos"}>
          <div className="grid gap-1">
            {MODELOS_PRONTOS.map((m) => (
              <button key={m.id} type="button" title={m.dica} data-testid={`modelo-pronto-${m.id}`}
                className="rounded border border-line px-2 py-1 text-left text-[12px] hover:bg-surface"
                onClick={() => {
                  if (!vazio && !window.confirm(`Trocar o desenho atual pelo modelo "${m.nome}"? (Ctrl+Z desfaz)`)) return
                  aoMudar(m.gerar()); selecionar(null)
                }}>
                <b>{m.nome}</b><div className="text-[11px] text-muted">{m.dica}</div>
              </button>
            ))}
          </div>
        </Secao>
        <ModelosDoOriginal vazio={vazio} aoMudar={(p) => { aoMudar(p); selecionar(null) }} />
        <TextoDaEstrutura portico={portico} vazio={vazio} aoMudar={(p) => { aoMudar(p); selecionar(null) }} />
      </>
    )
  }
  const apagar = (
    <Botao className="mt-2 w-full justify-center" onClick={() => { aoMudar(remover(portico, selecao)); selecionar(null) }} data-testid="apagar-selecao">
      <Trash2 size={13} /> Apagar
    </Botao>
  )
  if (peca) {
    const usadas = resultado?.propriedades?.find((x) => x.peca === peca.id)
    const pendencia = resultado?.pendencias?.find((x) => x.alvo === peca.id)?.mensagem ?? ""
    return <InspetorDaPeca portico={portico} peca={peca} aoMudar={aoMudar} apagar={apagar} aoDesenharSecao={aoDesenharSecao}
      usadas={usadas} erro={pendencia} faltam={faltasDaPeca(resultado, peca.id)} />
  }
  if (no) {
    return (
      <Secao titulo={`Nó ${no.id}`}>
        <Numero rotulo="x" valor={no.x} unidade="mm" aoMudar={(x) => x !== null && aoMudar(trocar<No>(portico, "nos", no.id, { x }))}
          chave={chaveDoCampo(no.id, "x")} nomeNoVinculo={`Nó ${no.id}: x`} testId="no-x" />
        <Numero rotulo="y" valor={no.y} unidade="mm" aoMudar={(y) => y !== null && aoMudar(trocar<No>(portico, "nos", no.id, { y }))}
          chave={chaveDoCampo(no.id, "y")} nomeNoVinculo={`Nó ${no.id}: y`} testId="no-y" />
        {no.sobre && (() => {
          const base = (portico.pecas ?? []).find((x) => x.id === no.sobre!.peca)
          if (!base) return null
          return (
            <PosicaoNaPeca rotulo={`Sobre ${base.nome || base.id}`} ancora={no.sobre} l={comprimento(portico, base)} testId="no-distancia"
              chave={chaveDoCampo(no.id, "distancia")} nomeNoVinculo={`Nó ${no.id}: distância na peça`}
              aoMudar={(a) => aoMudar(trocar<No>(portico, "nos", no.id, { sobre: { ...no.sobre!, ...a } }))}
              nota="O nó está ligado no meio da peça: fica a essa distância quando a peça muda." />
          )
        })()}
        <label className="grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
          <span className="text-muted">Ligação</span>
          <select className={CAMPO} value={no.ligacao ?? "rigida"} data-testid="ligacao-do-no"
            onChange={(e) => aoMudar(trocar<No>(portico, "nos", no.id, { ligacao: e.target.value as No["ligacao"] }))}>
            {Object.entries(NOME_DA_LIGACAO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
        <p className="mt-1 text-[11px] text-muted">Pino: cada peça gira livre no nó (momento zero ali). Parafuso e solda contam como rígidas.</p>
        <LigaAs portico={portico} no={no.id} selecionar={selecionar} />
        <CampoDeResistencia titulo="A ligação resiste a" id={no.id} valor={no.capacidade ?? null}
          aoMudar={(capacidade) => aoMudar(trocar<No>(portico, "nos", no.id, { capacidade }))} />
        {apagar}
      </Secao>
    )
  }
  if (apoio) {
    const mudar = (parcial: Partial<Apoio>) => aoMudar(trocar<Apoio>(portico, "apoios", apoio.id, parcial))
    return (
      <Secao titulo={`Apoio ${apoio.id} — nó ${apoio.no}`}>
        <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
          <span className="text-muted">Tipo</span>
          <select className={CAMPO} value={apoio.tipo} onChange={(e) => mudar({ tipo: e.target.value as Apoio["tipo"] })}>
            {Object.entries(NOME_DO_APOIO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
        {apoio.tipo === "rolete" && <Numero rotulo="Inclinação do chão" valor={apoio.angulo_graus ?? 0} unidade="°" aoMudar={(v) => mudar({ angulo_graus: v ?? 0 })}
          chave={chaveDoCampo(apoio.id, "angulo")} nomeNoVinculo={`Apoio ${apoio.id}: inclinação`} />}
        {apoio.tipo === "rolete" && <p className="mb-1.5 text-[11px] text-muted">90° = parede: trava só o horizontal (a trava axial de uma viga).</p>}
        {apoio.tipo === "deslizante" && (
          <>
            <Numero rotulo="Direção do trilho" valor={apoio.angulo_graus ?? 0} unidade="°" testId="trilho-do-apoio" aoMudar={(v) => mudar({ angulo_graus: v ?? 0 })}
              chave={chaveDoCampo(apoio.id, "angulo")} nomeNoVinculo={`Apoio ${apoio.id}: trilho`} />
            <p className="mb-1.5 text-[11px] text-muted">Trava o giro e a direção perpendicular ao trilho. 0° corre na horizontal; 90° desce livre (o engaste deslizante da viga).</p>
          </>
        )}
        {apoio.tipo === "mola" && (
          <>
            <Numero rotulo="kx" valor={apoio.kx_N_mm ?? 0} unidade="N/mm" aoMudar={(v) => mudar({ kx_N_mm: Math.max(0, v ?? 0) })}
              chave={chaveDoCampo(apoio.id, "kx")} nomeNoVinculo={`Mola ${apoio.id}: kx`} />
            <Numero rotulo="ky" valor={apoio.ky_N_mm ?? 0} unidade="N/mm" aoMudar={(v) => mudar({ ky_N_mm: Math.max(0, v ?? 0) })}
              chave={chaveDoCampo(apoio.id, "ky")} nomeNoVinculo={`Mola ${apoio.id}: ky`} />
            <Numero rotulo="kθ" valor={(apoio.kr_Nmm_rad ?? 0) / 1e6} unidade="kN·m/rad" aoMudar={(v) => mudar({ kr_Nmm_rad: Math.max(0, (v ?? 0) * 1e6) })}
              chave={chaveDoCampo(apoio.id, "kr")} nomeNoVinculo={`Mola ${apoio.id}: kθ`} />
          </>
        )}
        <LigaAs portico={portico} no={apoio.no} selecionar={selecionar} />
        <CampoDeResistencia titulo="O apoio resiste a" id={apoio.id} valor={apoio.capacidade ?? null} aoMudar={(capacidade) => mudar({ capacidade })} />
        {apagar}
      </Secao>
    )
  }
  if (base) return <InspetorDaBase portico={portico} base={base} aoMudar={aoMudar} apagar={apagar} />
  return <InspetorDaCarga portico={portico} carga={carga!} aoMudar={aoMudar} apagar={apagar} />
}

/** O apoio distribuído: o trecho, a rigidez da base (com a conta E·b/h ao lado) e a largura de contato. */
function InspetorDaBase({ portico, base, aoMudar, apagar }: {
  portico: Portico; base: ApoioDistribuido; aoMudar: (p: Portico) => void; apagar: React.ReactNode
}) {
  const { t } = useTranslation()
  const mudar = (parcial: Partial<ApoioDistribuido>) => aoMudar(trocar<ApoioDistribuido>(portico, "apoios_distribuidos", base.id, parcial))
  const peca = (portico.pecas ?? []).find((x) => x.id === base.peca)
  const l = peca ? comprimento(portico, peca) : 0
  const nome = `Apoio ${base.id}`
  const largura = (
    <Numero rotulo="Largura de contato" valor={base.largura_mm ?? null} unidade="mm" vazio placeholder="para a pressão" testId="base-largura"
      chave={chaveDoCampo(base.id, "base_largura")} nomeNoVinculo={`${nome}: largura`} aoMudar={(v) => mudar({ largura_mm: v && v > 0 ? v : null })} />
  )
  return (
    <Secao titulo={`Apoio distribuído ${base.id} — ${peca?.nome || base.peca}`}>
      <Numero rotulo="Começa a" valor={base.a ?? 0} unidade="mm" testId="base-de" chave={chaveDoCampo(base.id, "base_a")} nomeNoVinculo={`${nome}: começo`}
        aoMudar={(v) => mudar({ a: Math.max(0, v ?? 0) })} />
      <Numero rotulo="Termina a" valor={base.b ?? null} unidade="mm" vazio placeholder={`fim (${fmt(l)})`} testId="base-ate"
        chave={chaveDoCampo(base.id, "base_b")} nomeNoVinculo={`${nome}: fim`} aoMudar={(v) => mudar({ b: v === null ? null : Math.max(0, v) })} />
      <p className="mb-1.5 text-[11px] text-muted">Medidos do início da peça. "Termina a" vazio = até o fim dela.</p>
      <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
        <span className="text-muted">{t("structure.base.type")}</span>
        <select className={CAMPO} value={base.rigido ? "rigido" : "elastico"} data-testid="base-tipo"
          onChange={(e) => mudar({ rigido: e.target.value === "rigido" })}>
          <option value="elastico">{t("structure.base.elastic")}</option>
          <option value="rigido">{t("structure.base.rigid")}</option>
        </select>
      </label>
      {base.rigido ? <>
        <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
          <span className="text-muted">{t("structure.base.along")}</span>
          <select className={CAMPO} value={base.desliza ? "desliza" : "preso"} data-testid="base-ao-longo"
            onChange={(e) => mudar({ desliza: e.target.value === "desliza" })}>
            <option value="preso">{t("structure.base.held")}</option>
            <option value="desliza">{t("structure.base.slides")}</option>
          </select>
        </label>
        {largura}
        <p className="text-[11px] text-muted" data-testid="nota-da-base">{t("structure.base.rigidHelp")}</p>
      </> : <>
        <Numero rotulo="Rigidez k (perpendicular)" valor={base.k_N_mm2} unidade="N/mm²" testId="base-k" chave={chaveDoCampo(base.id, "base_k")}
          nomeNoVinculo={`${nome}: rigidez`} aoMudar={(v) => mudar(comRigidez(base, Math.max(0, v ?? 0)))} />
        <Numero rotulo="Rigidez kt (ao longo)" valor={base.kt_N_mm2} unidade="N/mm²" testId="base-kt" chave={chaveDoCampo(base.id, "base_kt")}
          nomeNoVinculo={`${nome}: rigidez ao longo`} aoMudar={(v) => mudar({ kt_N_mm2: Math.max(0, v ?? 0) })} />
        {largura}
        <p className="mb-1.5 text-[11px] text-muted">
          k: a força (N) que cada milímetro da peça recebe quando ela afunda 1 mm (N/mm por mm = N/mm²). kt = 0: a peça desliza livre sobre a base.
        </p>
        <RigidezDoCalco key={base.id} largura={base.largura_mm ?? null} aoUsar={(k) => mudar(comRigidez(base, k))} />
        <p className="mt-1.5 text-[11px] text-muted" data-testid="nota-da-base">
          A base segura a peça nos dois sentidos (não descola). Se a peça só encosta e a reação trocar de sentido, a estrutura avisa. As reações
          e os esforços dependem de k: confira com ele maior e menor.
        </p>
      </>}
      {apagar}
    </Secao>
  )
}

/** k = E·b/h de um calço (ou camada) debaixo da peça: módulo, largura e altura dele. */
function RigidezDoCalco({ largura, aoUsar }: { largura: number | null; aoUsar: (k: number) => void }) {
  const [e, definirE] = useState(""), [b, definirB] = useState(largura ? formatar(largura) : ""), [h, definirH] = useState("")
  const ler = (t: string, unidade: string) => { const r = t.trim() ? lerValorDigitado(t, 0, unidade) : null; return r && "valor" in r && r.valor ? r.valor : null }
  const [vE, vb, vh] = [ler(e, "MPa"), ler(b, "mm"), ler(h, "mm")]
  const k = vE && vb && vh && vE > 0 && vb > 0 && vh > 0 ? Number(((vE * vb) / vh).toPrecision(6)) : null
  const campo = (rotulo: string, valor: string, definir: (t: string) => void, unidade: string, testId: string) => (
    <label className="text-[11px] text-muted">{rotulo}
      <span className="mt-0.5 flex items-center gap-1">
        <input className={CAMPO} value={valor} onChange={(ev) => definir(ev.target.value)} inputMode="decimal" data-testid={testId} aria-label={rotulo} />{unidade}
      </span>
    </label>
  )
  return (
    <details className="rounded border border-line p-1.5 text-[12px]" data-testid="rigidez-do-calco">
      <summary className="cursor-pointer text-muted">Calcular k de um calço (E·b/h)</summary>
      <div className="mt-1 grid grid-cols-3 gap-1.5">
        {campo("E do calço", e, definirE, "MPa", "calco-e")}
        {campo("Largura b", b, definirB, "mm", "calco-b")}
        {campo("Altura h", h, definirH, "mm", "calco-h")}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted" data-testid="k-do-calco">{k ? `k = ${fmt(k, 5)} N/mm²` : "Borracha ≈ 5 a 10 MPa, madeira ≈ 400 (perpendicular), concreto ≈ 25.000."}</span>
        <Botao disabled={!k} onClick={() => k && aoUsar(k)} data-testid="usar-k-do-calco">Usar</Botao>
      </div>
    </details>
  )
}

function CasoDaCarga({ portico, carga, mudar }: { portico: Portico; carga: Carga; mudar: (p: Partial<Carga>) => void }) {
  const casos = casosDo(portico)
  return (
    <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
      <span className="text-muted">Caso de carga</span>
      <select className={CAMPO} value={carga.caso ?? "C1"} data-testid="caso-da-carga" onChange={(e) => mudar({ caso: e.target.value })}>
        {(casos.includes(carga.caso ?? "C1") ? casos : [...casos, carga.caso ?? "C1"]).map((c) => <option key={c}>{c}</option>)}
      </select>
    </label>
  )
}

function InspetorDaCarga({ portico, carga, aoMudar, apagar }: { portico: Portico; carga: Carga; aoMudar: (p: Portico) => void; apagar: React.ReactNode }) {
  const mudar = (parcial: Partial<Carga>) => aoMudar(trocar<Carga>(portico, "cargas", carga.id, parcial))
  const caso = <CasoDaCarga portico={portico} carga={carga} mudar={mudar} />
  const peca = (portico.pecas ?? []).find((x) => x.id === carga.peca)
  const l = peca ? comprimento(portico, peca) : 0
  const onde = peca ? `sobre ${peca.nome || peca.id}` : `no nó ${"no" in carga ? carga.no : ""}`
  if (carga.tipo === "distribuida") {
    return (
      <Secao titulo={`Distribuída ${carga.id} — ${onde}`}>
        <Numero rotulo="w no início" valor={carga.wi ?? 0} unidade="kN/m" aoMudar={(v) => mudar({ wi: v ?? 0 })} testId="w-inicio"
          chave={chaveDoCampo(carga.id, "wi")} nomeNoVinculo={`Distribuída ${carga.id}: w no início`} />
        <Numero rotulo="w no fim" valor={carga.wf ?? carga.wi ?? 0} unidade="kN/m" aoMudar={(v) => mudar({ wf: v ?? 0 })}
          chave={chaveDoCampo(carga.id, "wf")} nomeNoVinculo={`Distribuída ${carga.id}: w no fim`} />
        {peca && (
          <>
            <PosicaoNaPeca rotulo="Começa a" l={l} testId="distribuida-de" chave={chaveDoCampo(carga.id, "distancia_a")} nomeNoVinculo={`Distribuída ${carga.id}: começo`}
              ancora={carga.ancora_a ?? ancoraDoS("inicio", carga.a ?? 0, l)}
              aoMudar={(ancora_a) => mudar({ ancora_a })} />
            <PosicaoNaPeca rotulo="Termina a" l={l} testId="distribuida-ate" chave={chaveDoCampo(carga.id, "distancia_b")} nomeNoVinculo={`Distribuída ${carga.id}: fim`}
              ancora={carga.ancora_b ?? ancoraDoS("fim", carga.b ?? l, l)}
              aoMudar={(ancora_b) => mudar(ancora_b.de === "fim" && Math.abs(ancora_b.d) < 1e-9
                // Zero do fim = até o fim da peça (b vazio, acompanha a peça sem âncora).
                ? { b: null, ancora_b: null } : { ancora_b, b: carga.b ?? l })} />
          </>
        )}
        <label className="grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
          <span className="text-muted">Direção</span>
          <select className={CAMPO} value={carga.direcao ?? "global"} data-testid="direcao-da-distribuida"
            onChange={(e) => mudar({ direcao: e.target.value as "local" | "global" | "axial" })}>
            <option value="global">Vertical (peso)</option>
            <option value="local">Perpendicular à peça</option>
            <option value="axial">Ao longo da peça (axial)</option>
          </select>
        </label>
        <p className="mt-1 text-[11px] text-muted">
          {carga.direcao === "axial" ? "Positivo = do início para o fim da peça." : "Negativo = para baixo (ou para a direita da peça, na perpendicular)."}
        </p>
        {caso}
        {apagar}
      </Secao>
    )
  }
  const posicao = peca && (
    <PosicaoNaPeca rotulo="Posição na peça" l={l} testId="posicao-da-carga" chave={chaveDoCampo(carga.id, "distancia")}
      nomeNoVinculo={`Carga ${carga.id}: posição`} ancora={carga.ancora ?? ancoraDoS("inicio", carga.s ?? 0, l)}
      aoMudar={(ancora) => mudar({ ancora })} />
  )
  if (carga.tipo === "momento") {
    return (
      <Secao titulo={`Momento ${carga.id} — ${onde}`}>
        <Numero rotulo="M (anti-horário +)" valor={(carga.mz ?? 0) / 1e6} unidade="kN·m" aoMudar={(v) => mudar({ mz: (v ?? 0) * 1e6 })}
          chave={chaveDoCampo(carga.id, "mz")} nomeNoVinculo={`Momento ${carga.id}`} />
        {posicao}
        {caso}
        {apagar}
      </Secao>
    )
  }
  if (carga.tipo === "torque") {
    return (
      <Secao titulo={`Torque ${carga.id} — ${onde}`}>
        <Numero rotulo="T (no eixo da peça)" valor={(carga.t ?? 0) / 1e6} unidade="kN·m" aoMudar={(v) => mudar({ t: (v ?? 0) * 1e6 })}
          chave={chaveDoCampo(carga.id, "t")} nomeNoVinculo={`Torque ${carga.id}`} />
        {posicao}
        {caso}
        {apagar}
      </Secao>
    )
  }
  if (carga.direcao === "local" && peca) {
    return (
      <Secao titulo={`Força ${carga.id} — ${onde}`}>
        <DirecaoDaForca carga={carga} mudar={mudar} />
        <Numero rotulo="Ao longo da peça (+ para o fim)" valor={(carga.fx ?? 0) / 1000} unidade="kN" testId="forca-ao-longo"
          chave={chaveDoCampo(carga.id, "fx")} nomeNoVinculo={`Força ${carga.id}: ao longo`} aoMudar={(v) => mudar({ fx: (v ?? 0) * 1000 })} />
        <Numero rotulo="Perpendicular (+ à esquerda)" valor={(carga.fy ?? 0) / 1000} unidade="kN" testId="forca-perpendicular"
          chave={chaveDoCampo(carga.id, "fy")} nomeNoVinculo={`Força ${carga.id}: perpendicular`} aoMudar={(v) => mudar({ fy: (v ?? 0) * 1000 })} />
        <Excentricidade carga={carga} mudar={mudar} />
        {posicao}
        {caso}
        {apagar}
      </Secao>
    )
  }
  const f = Math.hypot(carga.fx ?? 0, carga.fy ?? 0)
  const ang = (Math.atan2(carga.fy ?? 0, carga.fx ?? 0) * 180) / Math.PI
  const polar = (mod: number, graus: number) => {
    const r = (graus * Math.PI) / 180
    mudar({ fx: Math.round(mod * Math.cos(r) * 1e6) / 1e6, fy: Math.round(mod * Math.sin(r) * 1e6) / 1e6 })
  }
  return (
    <Secao titulo={`Força ${carga.id} — ${onde}`}>
      <Numero rotulo="Intensidade" valor={f / 1000} unidade="kN" aoMudar={(v) => polar((v ?? 0) * 1000, ang)} testId="forca-intensidade"
        chave={chaveDoCampo(carga.id, "intensidade")} nomeNoVinculo={`Força ${carga.id}: intensidade`} />
      <Numero rotulo="Ângulo (−90 = para baixo)" valor={Math.round(ang * 100) / 100} unidade="°" aoMudar={(v) => polar(f, v ?? ang)}
        chave={chaveDoCampo(carga.id, "angulo_forca")} nomeNoVinculo={`Força ${carga.id}: ângulo`} testId="forca-angulo" />
      <div className="mb-1.5 text-[11px] text-muted">Fx = {fmt((carga.fx ?? 0) / 1000)} kN · Fy = {fmt((carga.fy ?? 0) / 1000)} kN</div>
      {peca && <DirecaoDaForca carga={carga} mudar={mudar} />}
      {peca && <Excentricidade carga={carga} mudar={mudar} />}
      {posicao}
      {caso}
      {apagar}
    </Secao>
  )
}

/** Abre o desenho de seção da peça: um documento novo, ou o que já está ligado a ela. */
type DesenharSecao = (peca: Peca, existente?: { id: string; nome: string }) => void

/**
 * O caminho para desenhar a seção, nos dois modos: o editor de seção abre numa aba e, ao salvar e
 * voltar, a seção desenhada entra na peça. Com a seção já vinculada, reabre o mesmo desenho.
 */
function DesenhoDaSecao({ peca, aoDesenharSecao }: { peca: Peca; aoDesenharSecao: DesenharSecao }) {
  const projeto = useProjeto(useEstacao((e) => e.projetoId))
  const s = peca.secao
  const doc = s?.documento && !peca.forma ? projeto.data?.documentos.find((d) => d.id === s.documento) : undefined
  return (
    <div className="mb-2 rounded border border-accent/40 bg-accent-soft/40 p-1.5 text-[12px]" data-testid="desenho-da-secao">
      {doc ? (
        <div className="flex gap-1">
          <Botao className="flex-1 justify-center" onClick={() => aoDesenharSecao(peca, { id: doc.id, nome: doc.nome })} data-testid="abrir-secao-da-peca"
            title={`Abre o documento ${doc.nome} para mudar o desenho; salve e volte para atualizar a peça.`}>
            <PenTool size={13} /> Abrir o desenho
          </Botao>
          <Botao onClick={() => aoDesenharSecao(peca)} data-testid="desenhar-secao-da-peca" title="Começa outro desenho de seção para esta peça.">Outro</Botao>
        </div>
      ) : (
        <Botao variante="primario" className="w-full justify-center" onClick={() => aoDesenharSecao(peca)} data-testid="desenhar-secao-da-peca">
          <PenTool size={13} /> Desenhar a seção (e voltar)
        </Botao>
      )}
      <p className="mt-1 text-[11px] text-muted">
        Abre o editor de seção numa aba. Desenhe, dê um nome e clique em Salvar e voltar: a seção entra nesta peça. O editor
        também fica em Bibliotecas › Desenhar seção.
      </p>
    </div>
  )
}

/** O que ficou sem conferir na peça em algum caso ou combinação, uma vez cada. */
function faltasDaPeca(resultado: ResultadoDoPortico | undefined, peca: string): NaoConferida[] {
  const achadas = new Map<string, NaoConferida>()
  for (const caso of [...(resultado?.casos ?? []), ...(resultado?.combinacoes ?? [])])
    for (const r of caso.pecas) if (r.peca === peca) for (const x of r.nao_conferidas ?? []) achadas.set(x.tipo, x)
  return [...achadas.values()]
}

function InspetorDaPeca({ portico, peca, aoMudar, apagar, aoDesenharSecao, usadas, erro, faltam }: {
  portico: Portico; peca: Peca; aoMudar: (p: Portico) => void; apagar: React.ReactNode; aoDesenharSecao: DesenharSecao
  usadas?: NonNullable<ResultadoDoPortico["propriedades"]>[number]; erro: string; faltam: NaoConferida[]
}) {
  const { t } = useTranslation()
  const avisar = useMensagens((s) => s.avisar)
  const fontes = useQuery({ queryKey: ["fontes-da-secao"], queryFn: fontesDaSecao, staleTime: Infinity })
  const [buscando, definirBuscando] = useState(false)
  const mudar = (parcial: Partial<Peca>) => aoMudar(trocar<Peca>(portico, "pecas", peca.id, parcial))
  const s = peca.secao
  async function escolher(nome: string) {
    if (!nome) return
    definirBuscando(true)
    try {
      mudar({ secao: await secaoDaPeca(nome) })
    } catch (e) {
      avisar("erro", (e as Error).message)
    } finally {
      definirBuscando(false)
    }
  }
  // Valor digitado deixa a seção manual: o vínculo com o documento de seção não vale mais.
  const manual = (parcial: Partial<SecaoDaPeca>) => mudar({ secao: secaoDigitada(s, parcial) })
  const dado = (parcial: Partial<ComplementoDaSecao>) => mudar({ secao: comComplemento(s, parcial) })
  const nomeDaPeca = `Peça ${peca.nome || peca.id}`
  const extra = s?.complemento
  const avisoDoQueFalta = faltam.length > 0 && (
    <div className="mt-2 rounded border border-warn/40 bg-warn/10 p-1.5 text-[11.5px]" data-testid="falta-conferir">
      <p className="font-semibold">{t("structure.section.missing")}</p>
      <ul className="ml-3.5 list-disc">{faltam.map((x) => <li key={x.tipo}>{textoDaNaoConferida(x)}</li>)}</ul>
    </div>
  )
  const nomes = [...(fontes.data?.salvas ?? []).map((n) => `★ ${n}`), ...(fontes.data?.perfis ?? [])]
  return (
    <Secao titulo={`Peça ${peca.id}`}>
      <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
        <span className="text-muted">Nome</span>
        <input key={peca.nome} className={CAMPO} defaultValue={peca.nome ?? ""} onBlur={(e) => e.target.value !== peca.nome && mudar({ nome: e.target.value })} />
      </label>
      <Numero rotulo="Comprimento" valor={Math.round(comprimento(portico, peca) * 1e3) / 1e3} unidade="mm" testId="comprimento-da-peca"
        chave={chaveDoCampo(peca.id, "comprimento")} nomeNoVinculo={`Peça ${peca.nome || peca.id}: comprimento`}
        aoMudar={(v) => v != null && v > 0 && aoMudar(gravarNaChave(portico, chaveDoCampo(peca.id, "comprimento"), v))} />
      <Numero rotulo="Inclinação" valor={inclinacaoDa(portico, peca)} unidade="°" testId="inclinacao-da-peca"
        chave={chaveDoCampo(peca.id, "inclinacao")} nomeNoVinculo={`Peça ${peca.nome || peca.id}: inclinação`}
        aoMudar={(v) => v != null && aoMudar(gravarNaChave(portico, chaveDoCampo(peca.id, "inclinacao"), v))} />
      <div className="mb-2 text-[11px] text-muted">Nós {peca.no_i} → {peca.no_j} · o início fica parado; o fim e o que está além dele andam junto.</div>
      <div className="mb-2 rounded border border-line p-1.5 text-[12px]">
        <div className="mb-0.5 font-semibold">Pontas</div>
        {(["i", "j"] as const).map((ponta) => {
          const chave = ponta === "i" ? "articulada_i" : "articulada_j"
          return (
            <label key={ponta} className="flex items-center gap-1.5">
              <input type="checkbox" checked={!!peca[chave]} data-testid={`articulada-${ponta}`}
                onChange={(e) => mudar({ [chave]: e.target.checked } as Partial<Peca>)} />
              {ponta === "i" ? "Início" : "Fim"} ({ponta === "i" ? peca.no_i : peca.no_j}) articulado
            </label>
          )
        })}
        <p className="mt-0.5 text-[11px] text-muted">Articulada: esta peça gira livre na ponta (momento zero ali); as outras peças do nó não. Escora de mão francesa e biela: as duas pontas.</p>
      </div>
      <div className="mb-1 flex items-center gap-1 text-[12px]" role="group" aria-label="Como dar a seção">
        <span className="mr-1 font-semibold">Seção</span>
        {([["forma", "Pela forma"], ["propriedades", "A, I, W"]] as const).map(([k, rotulo]) => (
          <button key={k} type="button" data-testid={`secao-por-${k}`}
            className={cx("rounded border px-1.5 py-0.5 text-[11.5px]", (k === "forma") === !!peca.forma ? "border-accent bg-accent-soft text-accent" : "border-line")}
            onClick={() => mudar(k === "forma"
              ? { forma: peca.forma ?? { tipo: "retangular", medidas: [100, 200], perfil: "", eixo: "x", linha: "" }, material: peca.material ?? { tipo: "pronto", nome: "aco", linha: "" } }
              : { forma: null })}>
            {rotulo}
          </button>
        ))}
      </div>
      <DesenhoDaSecao peca={peca} aoDesenharSecao={aoDesenharSecao} />
      {peca.forma ? (
        <>
          <p className="mb-1 text-[11px] text-muted">Retangular, circular, tubo, perfil I ou do catálogo: A, I, W saem da forma; E e o peso, do material.</p>
          <EditorDaSecao titulo="Forma" secao={peca.forma} usada={usadas?.secao} erro={erro} aoMudar={(forma) => mudar({ forma })} />
          <EditorDoMaterial material={peca.material ?? { tipo: "pronto", nome: "aco", linha: "" }} usado={usadas?.material} erro=""
            aoMudar={(material) => mudar({ material })} />
          <TravamentoDaPeca peca={peca} mudar={mudar} />
          {avisoDoQueFalta}
          {apagar}
        </>
      ) : <>
      <select className={CAMPO} value="" disabled={buscando} data-testid="secao-do-catalogo"
        onChange={(e) => void escolher(e.target.value.replace(/^★ /, ""))}>
        <option value="">{s ? `${s.nome} (trocar…)` : "Escolher do catálogo…"}</option>
        {nomes.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      {s?.documento && <VinculoDaPeca secao={s} aoMudar={(secao) => mudar({ secao })} />}
      <div className="mt-2">
        <Numero rotulo="Área A" valor={s?.area_mm2 ?? 0} unidade="mm²" aoMudar={(v) => v && v > 0 && manual({ area_mm2: v })}
          chave={chaveDoCampo(peca.id, "area")} nomeNoVinculo={`Peça ${peca.nome || peca.id}: A`} />
        <Numero rotulo="Inércia I" valor={(s?.inercia_mm4 ?? 0) / 1e4} unidade="cm⁴" aoMudar={(v) => v && v > 0 && manual({ inercia_mm4: v * 1e4 })}
          chave={chaveDoCampo(peca.id, "inercia")} nomeNoVinculo={`Peça ${peca.nome || peca.id}: I`} />
        <Numero rotulo="Módulo W" valor={(s?.modulo_resistente_mm3 ?? 0) / 1e3} unidade="cm³" aoMudar={(v) => v && v > 0 && manual({ modulo_resistente_mm3: v * 1e3 })}
          chave={chaveDoCampo(peca.id, "modulo_w")} nomeNoVinculo={`Peça ${peca.nome || peca.id}: W`} />
        <Numero rotulo="E" valor={(peca.modulo_elasticidade_MPa ?? 200000) / 1000} unidade="GPa" aoMudar={(v) => v && v > 0 && mudar({ modulo_elasticidade_MPa: v * 1000 })}
          chave={chaveDoCampo(peca.id, "modulo_e")} nomeNoVinculo={`Peça ${peca.nome || peca.id}: E`} />
      </div>
      {s && (
        <div className="mt-2 rounded border border-line p-1.5" data-testid="complemento-da-secao">
          <div className="mb-1 text-[12px] font-semibold" title={t("structure.section.otherHelp")}>{t("structure.section.other")}</div>
          <Numero rotulo={t("structure.section.iOther")} valor={extra?.inercia_fora_mm4 ? extra.inercia_fora_mm4 / 1e4 : null} unidade="cm⁴" vazio
            placeholder={t("structure.section.notInformed")} testId="inercia-do-outro-eixo" chave={chaveDoCampo(peca.id, "inercia_fora")}
            nomeNoVinculo={`${nomeDaPeca}: I do outro eixo`} aoMudar={(v) => dado({ inercia_fora_mm4: v && v > 0 ? v * 1e4 : null })} />
          <Numero rotulo={t("structure.section.shearArea")} valor={areaDeCisalhamento(s)} unidade="mm²" vazio
            placeholder={t("structure.section.notInformed")} testId="area-de-cisalhamento" chave={chaveDoCampo(peca.id, "area_cisalhamento")}
            nomeNoVinculo={`${nomeDaPeca}: área de cisalhamento`}
            aoMudar={(v) => dado({ area_cisalhamento_mm2: v && v > 0 ? v : null, momento_estatico_mm3: null, espessura_mm: null })} />
          <Numero rotulo={t("structure.section.torsion")} valor={extra?.constante_torcao_mm4 ? extra.constante_torcao_mm4 / 1e4 : null} unidade="cm⁴" vazio
            placeholder={t("structure.section.notInformed")} testId="constante-de-torcao" chave={chaveDoCampo(peca.id, "torcao")}
            nomeNoVinculo={`${nomeDaPeca}: J`} aoMudar={(v) => dado({ constante_torcao_mm4: v && v > 0 ? v * 1e4 : null })} />
          <Numero rotulo={t("structure.section.warping")} valor={extra?.empenamento_mm6 ? extra.empenamento_mm6 / 1e6 : null} unidade="cm⁶" vazio
            placeholder={t("structure.section.notInformed")} testId="empenamento" chave={chaveDoCampo(peca.id, "empenamento")}
            nomeNoVinculo={`${nomeDaPeca}: C_w`} aoMudar={(v) => dado({ empenamento_mm6: v && v > 0 ? v * 1e6 : null })} />
          <p className="text-[11px] text-muted">{t("structure.section.otherHelp")}</p>
        </div>
      )}
      <TravamentoDaPeca peca={peca} mudar={mudar} />
      {avisoDoQueFalta}
      {!s && <p className="text-[11px] text-warn">Sem seção: as reações saem certas no isostático, mas flecha e tensão não.</p>}
      {apagar}
      </>}
    </Secao>
  )
}

/** O que segura a peça fora do plano: só as pontas, a cada certa distância ou no comprimento todo. */
function TravamentoDaPeca({ peca, mudar }: { peca: Peca; mudar: (parcial: Partial<Peca>) => void }) {
  const { t } = useTranslation()
  const cada = peca.travada_a_cada_mm
  const modo = cada == null ? "ends" : cada > 0 ? "every" : "full"
  return (
    <div className="mt-2 rounded border border-line p-1.5" data-testid="travamento-da-peca">
      <div className="mb-1 text-[12px] font-semibold">{t("structure.bracing.title")}</div>
      <select className={CAMPO} value={modo} aria-label={t("structure.bracing.title")} data-testid="travamento-modo"
        onChange={(e) => mudar({ travada_a_cada_mm: e.target.value === "ends" ? null : e.target.value === "full" ? 0 : 1000 })}>
        {(["ends", "every", "full"] as const).map((k) => <option key={k} value={k}>{t(`structure.bracing.${k}`)}</option>)}
      </select>
      {modo === "every" && (
        <div className="mt-1.5">
          <Numero rotulo={t("structure.bracing.spacing")} valor={cada!} unidade="mm" testId="travamento-distancia" chave={chaveDoCampo(peca.id, "travamento")}
            nomeNoVinculo={`Peça ${peca.nome || peca.id}: travamento a cada`} aoMudar={(v) => v != null && v > 0 && mudar({ travada_a_cada_mm: v })} />
        </div>
      )}
      <p className="mt-1 text-[11px] text-muted">{t("structure.bracing.help")}</p>
    </div>
  )
}

/** Peso próprio, segunda ordem e flecha admissível: valem para a estrutura toda. */
function OpcoesDaEstrutura({ portico, aoMudar }: { portico: Portico; aoMudar: (p: Portico) => void }) {
  return (
    <Secao titulo="Opções da estrutura">
      <label className="mb-1 flex items-center gap-1.5 text-[12px]">
        <input type="checkbox" checked={!!portico.peso_proprio} data-testid="peso-proprio"
          onChange={(e) => aoMudar({ ...portico, peso_proprio: e.target.checked })} />
        Peso próprio das peças (no caso {casosDo(portico).includes("Permanente") ? "Permanente" : casosDo(portico)[0]})
      </label>
      <label className="mb-1 flex items-center gap-1.5 text-[12px]" title="Efeito P–Δ: vale para a barra reta, no detalhe da barra.">
        <input type="checkbox" checked={!!portico.segunda_ordem} data-testid="segunda-ordem"
          onChange={(e) => aoMudar({ ...portico, segunda_ordem: e.target.checked })} />
        Segunda ordem (P–Δ, barra reta)
      </label>
      <Numero rotulo="Flecha adm. L/" valor={portico.limite_flecha ?? 350} unidade="" testId="limite-da-flecha"
        aoMudar={(v) => v != null && v > 0 && aoMudar({ ...portico, limite_flecha: v })}
        chave={chaveDoCampo("estrutura", "limite_flecha")} nomeNoVinculo="Estrutura: flecha admissível L/" />
    </Secao>
  )
}

type Forca = Extract<Carga, { tipo: "forca" }>

const inclinacaoDa = (p: Portico, pc: Peca) => {
  const a = (p.nos ?? []).find((n) => n.id === pc.no_i), b = (p.nos ?? []).find((n) => n.id === pc.no_j)
  return a && b ? Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI * 1e4) / 1e4 : 0
}

/**
 * A posição de uma carga (ou de um nó preso) na peça: a distância e de onde ela se mede. Trocar
 * "de onde" mantém o lugar e refaz a distância; quando a peça muda de tamanho, quem fica parado é a
 * distância a partir daquele lugar ("sempre a 500 mm do fim", "no meio", "a 25 %").
 */
function PosicaoNaPeca({ rotulo, ancora, l, aoMudar, chave, nomeNoVinculo, testId, nota }: {
  rotulo: string; ancora: Ancora; l: number; aoMudar: (a: Ancora) => void; chave: string; nomeNoVinculo: string; testId: string; nota?: string
}) {
  const s = sDaAncora(ancora, l)
  return (
    <div className="mb-1.5 rounded border border-line/70 px-1.5 pt-1.5 pb-1" data-testid={testId}>
      <Numero rotulo={rotulo} valor={Math.round(ancora.d * 1e4) / 1e4} unidade={unidadeDaAncora(ancora.de)} testId={`${testId}-valor`}
        chave={chave} nomeNoVinculo={nomeNoVinculo} aoMudar={(v) => v != null && aoMudar({ ...ancora, d: v })} />
      <label className="mb-0.5 grid grid-cols-[1fr_156px] items-center gap-1.5 text-[12px]">
        <span className="text-muted">medida</span>
        <select className={CAMPO} value={ancora.de} data-testid={`${testId}-de`} aria-label="De onde se mede a distância"
          onChange={(e) => aoMudar(ancoraDoS(e.target.value as DeOnde, s, l))}>
          {(Object.keys(NOME_DE_ONDE) as DeOnde[]).map((k) => <option key={k} value={k}>{NOME_DE_ONDE[k]}</option>)}
        </select>
      </label>
      <p className="text-[11px] text-muted">
        {ancora.de === "inicio" ? "" : `s = ${fmt(s)} mm do início · `}
        {nota ?? (ancora.de === "inicio" ? "Fica a essa distância do início quando a peça muda." : ancora.de === "fim" ? "Fica a essa distância do fim quando a peça muda."
          : ancora.de === "meio" ? "Fica a essa distância do meio (+ para o fim) quando a peça muda." : "Fica nessa fração do comprimento quando a peça muda.")}
      </p>
    </div>
  )
}

/** Força em x e y (global) ou ao longo da peça e perpendicular a ela (local). */
function DirecaoDaForca({ carga, mudar }: { carga: Forca; mudar: (p: Partial<Carga>) => void }) {
  return (
    <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
      <span className="text-muted">Direção</span>
      <select className={CAMPO} value={carga.direcao ?? "global"} data-testid="direcao-da-forca"
        onChange={(e) => mudar({ direcao: e.target.value as "global" | "local" })}>
        <option value="global">Pelo ângulo (x, y)</option>
        <option value="local">Ao longo e perpendicular à peça</option>
      </select>
    </label>
  )
}

/** Excentricidade: a parte axial da força a uma distância do eixo soma o momento −e·N ali. */
function Excentricidade({ carga, mudar }: { carga: Forca; mudar: (p: Partial<Carga>) => void }) {
  return (
    <Numero rotulo="Excentricidade e" valor={carga.excentricidade_mm ?? null} unidade="mm" vazio placeholder="no eixo" testId="excentricidade"
      aoMudar={(v) => mudar({ excentricidade_mm: v || null })} chave={chaveDoCampo(carga.id, "excentricidade")} nomeNoVinculo={`Força ${carga.id}: excentricidade`} />
  )
}

/** O vínculo da peça com o documento de seção do projeto: em dia, desatualizado (a seção mudou) ou quebrado. */
function VinculoDaPeca({ secao, aoMudar }: { secao: SecaoDaPeca; aoMudar: (s: SecaoDaPeca) => void }) {
  const projeto = useProjeto(useEstacao((e) => e.projetoId))
  const consultas = useQueryClient()
  const avisar = useMensagens((m) => m.avisar)
  const atualizar = useMutation({
    mutationFn: async () => {
      const fonte = await obterDocumento(secao.documento!)
      const conteudo = fonte.conteudo as { esboco?: Record<string, unknown>; configuracoes?: unknown[] }
      if (!conteudo.esboco) throw new Error("O documento de seção está vazio.")
      await salvarSecaoNoCatalogo(secao.nome, conteudo.esboco, conteudo.configuracoes ?? [])
      await consultas.refetchQueries({ queryKey: chaveDoCatalogo })
      const nova = await secaoDaPeca(secao.nome)
      aoMudar({ ...nova, origem: "secao", documento: secao.documento, versao: fonte.versao })
    },
    onSuccess: () => avisar("ok", `A seção ${secao.nome} foi atualizada na peça.`),
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!projeto.data || !secao.documento) return null
  const referencia = { documento: secao.documento, nome: secao.nome, versao: secao.versao ?? 0 }
  const situacao = situacaoDaReferencia(referencia, projeto.data.documentos)
  const fonte = projeto.data.documentos.find((d) => d.id === secao.documento)
  if (situacao === "em dia") {
    return <p className="mt-1 text-[11px] text-muted" data-testid="vinculo-da-peca">
      Vinculada ao documento de seção {fonte?.nome} (versão {secao.versao}).
    </p>
  }
  if (situacao === "quebrada") {
    return <p className="mt-1 text-[11px] text-warn" data-testid="vinculo-da-peca">
      Referência quebrada: o documento da seção {secao.nome} não está mais no projeto. A peça usa os valores
      gravados nela. O memorial consolidado não sai assim.
    </p>
  }
  return (
    <div className="mt-1 rounded border border-warn/40 bg-warn/10 p-1.5 text-[11px]" data-testid="vinculo-da-peca">
      <p>A seção {secao.nome} mudou depois de ir para a peça (versão {secao.versao} → {fonte?.versao}).</p>
      <div className="mt-1 flex gap-1">
        <Botao variante="primario" disabled={atualizar.isPending} onClick={() => atualizar.mutate()} data-testid="atualizar-secao-da-peca"
          title="Grava a seção de agora no catálogo e traz A, I e W novos para a peça.">Atualizar</Botao>
        <Botao title="Continua com os valores que estão na peça." data-testid="fixar-secao-da-peca"
          onClick={() => aoMudar({ ...secao, versao: fonte!.versao })}>
          Manter fixada
        </Botao>
      </div>
    </div>
  )
}

/** As peças que o nó liga, cada uma clicável: "Peça 1 (no meio, a 1000 mm)". */
function LigaAs({ portico, no, selecionar }: { portico: Portico; no: string; selecionar: (id: string) => void }) {
  const lista = pecasDoNo(portico, no)
  return (
    <div className="mt-2 text-[12px]" data-testid="liga-as-pecas">
      <div className="text-muted">{lista.length > 1 ? "Liga estas peças:" : lista.length ? "Só uma peça chega aqui:" : "Nenhuma peça passa aqui."}</div>
      <ul className="mt-0.5 space-y-0.5">
        {lista.map(({ peca, onde, s }) => (
          <li key={peca.id}>
            <button type="button" className="text-accent underline" onClick={() => selecionar(peca.id)}>{peca.nome || peca.id}</button>
            <span className="text-muted"> — {onde === "meio" ? `no meio, a ${fmt(s)} mm do início` : `pela ponta (${onde})`}{(onde === "início" && peca.articulada_i) || (onde === "fim" && peca.articulada_j) ? ", articulada" : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** "Resiste a": força e momento que o apoio ou a ligação aguenta; vazio = não confere. Em Forças sai o uso. */
function CampoDeResistencia({ titulo, id, valor, aoMudar }: { titulo: string; id: string; valor: Resistencia | null; aoMudar: (v: Resistencia | null) => void }) {
  const gravar = (parcial: Partial<Resistencia>) => {
    const novo = { forca_N: valor?.forca_N ?? null, momento_Nmm: valor?.momento_Nmm ?? null, ...parcial }
    aoMudar(novo.forca_N || novo.momento_Nmm ? novo : null)
  }
  const positivo = (v: number | null) => (v !== null && v > 0 ? v : null)
  return (
    <div className="mt-2 rounded border border-line p-1.5" data-testid="resiste-a">
      <div className="mb-1 text-[12px] font-semibold">{titulo}</div>
      <Numero rotulo="Força (resultante)" valor={valor?.forca_N ? valor.forca_N / 1000 : null} unidade="kN" vazio placeholder="não confere"
        testId="resiste-forca" chave={chaveDoCampo(id, "resiste_forca")} nomeNoVinculo={`${titulo} (${id}): força`}
        aoMudar={(v) => gravar({ forca_N: positivo(v) === null ? null : v! * 1000 })} />
      <Numero rotulo="Momento" valor={valor?.momento_Nmm ? valor.momento_Nmm / 1e6 : null} unidade="kN·m" vazio placeholder="não confere"
        testId="resiste-momento" chave={chaveDoCampo(id, "resiste_momento")} nomeNoVinculo={`${titulo} (${id}): momento`}
        aoMudar={(v) => gravar({ momento_Nmm: positivo(v) === null ? null : v! * 1e6 })} />
      <p className="text-[11px] text-muted">Em Forças aparece quanto disso cada caso usa. Deixe vazio para não conferir.</p>
    </div>
  )
}
