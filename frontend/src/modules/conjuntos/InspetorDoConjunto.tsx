/**
 * Inspetor: só os campos do objeto selecionado. Valores na tela em kN, kN·m, kN/m e mm; o modelo
 * guarda N e mm. Peça escolhe a seção do catálogo, de uma seção salva, digitada à mão, ou manda
 * desenhar na Seção (com volta para cá).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PenTool, Trash2 } from "lucide-react"
import { useState } from "react"

import { Botao, Secao } from "@/components/ui"
import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"
import { fontesDaSecao, obterDocumento, salvarSecaoNoCatalogo, secaoDaPeca } from "@/services/api"
import { chaveDoCatalogo, useProjeto } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import {
  comprimento, fmt, NOME_DA_LIGACAO, NOME_DO_APOIO, remover, trocar, type Apoio, type Carga, type No, type Peca,
  type Portico, type SecaoDaPeca,
} from "./lib/portico"

const CAMPO = "h-7 w-full min-w-0 rounded border border-line bg-surface px-1.5 text-[12px]"

function Numero({ rotulo, valor, unidade, aoMudar, testId, passo }: {
  rotulo: string; valor: number; unidade: string; aoMudar: (v: number) => void; testId?: string; passo?: number
}) {
  return (
    <label className="mb-1.5 grid grid-cols-[1fr_96px_44px] items-center gap-1.5 text-[12px]">
      <span className="text-muted">{rotulo}</span>
      <input key={valor} type="number" step={passo ?? "any"} className={CAMPO} defaultValue={Number(valor.toPrecision(6))} data-testid={testId}
        onBlur={(e) => { const v = Number(e.target.value.replace(",", ".")); if (Number.isFinite(v) && v !== valor) aoMudar(v) }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      <span className="text-[11px] text-muted">{unidade}</span>
    </label>
  )
}

export function InspetorDoConjunto({ portico, selecao, aoMudar, selecionar, aoDesenharSecao }: {
  portico: Portico; selecao: string | null; aoMudar: (p: Portico) => void; selecionar: (id: string | null) => void
  aoDesenharSecao: (peca: Peca) => void
}) {
  const no = (portico.nos ?? []).find((x) => x.id === selecao)
  const peca = (portico.pecas ?? []).find((x) => x.id === selecao)
  const apoio = (portico.apoios ?? []).find((x) => x.id === selecao)
  const carga = (portico.cargas ?? []).find((x) => x.id === selecao)
  if (!selecao || !(no || peca || apoio || carga)) {
    return (
      <Secao titulo="Como montar">
        <ol className="list-decimal space-y-1 pl-4 text-[12px] text-muted">
          <li><b>Peça (P)</b>: clique no início e no fim de cada barra. Pontas que se tocam viram uma ligação.</li>
          <li><b>Apoios</b>: engaste, pino, rolete ou mola num nó.</li>
          <li><b>Cargas</b>: força, momento ou distribuída sobre a peça.</li>
          <li>Escolha a <b>seção</b> de cada peça (clique nela) para ter flecha e tensão.</li>
          <li>Abra <b>Forças</b> para ver reações, corpo livre e diagramas.</li>
        </ol>
      </Secao>
    )
  }
  const apagar = (
    <Botao className="mt-2 w-full justify-center" onClick={() => { aoMudar(remover(portico, selecao)); selecionar(null) }} data-testid="apagar-selecao">
      <Trash2 size={13} /> Apagar
    </Botao>
  )
  if (peca) return <InspetorDaPeca portico={portico} peca={peca} aoMudar={aoMudar} apagar={apagar} aoDesenharSecao={aoDesenharSecao} />
  if (no) {
    return (
      <Secao titulo={`Nó ${no.id}`}>
        <Numero rotulo="x" valor={no.x} unidade="mm" aoMudar={(x) => aoMudar(trocar<No>(portico, "nos", no.id, { x }))} />
        <Numero rotulo="y" valor={no.y} unidade="mm" aoMudar={(y) => aoMudar(trocar<No>(portico, "nos", no.id, { y }))} />
        <label className="grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
          <span className="text-muted">Ligação</span>
          <select className={CAMPO} value={no.ligacao ?? "rigida"} data-testid="ligacao-do-no"
            onChange={(e) => aoMudar(trocar<No>(portico, "nos", no.id, { ligacao: e.target.value as No["ligacao"] }))}>
            {Object.entries(NOME_DA_LIGACAO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
        <p className="mt-1 text-[11px] text-muted">Pino: cada peça gira livre no nó (momento zero ali). Parafuso e solda contam como rígidas.</p>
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
        {apoio.tipo === "rolete" && <Numero rotulo="Inclinação do chão" valor={apoio.angulo_graus ?? 0} unidade="°" aoMudar={(v) => mudar({ angulo_graus: v })} />}
        {apoio.tipo === "mola" && (
          <>
            <Numero rotulo="kx" valor={apoio.kx_N_mm ?? 0} unidade="N/mm" aoMudar={(v) => mudar({ kx_N_mm: Math.max(0, v) })} />
            <Numero rotulo="ky" valor={apoio.ky_N_mm ?? 0} unidade="N/mm" aoMudar={(v) => mudar({ ky_N_mm: Math.max(0, v) })} />
            <Numero rotulo="kθ" valor={(apoio.kr_Nmm_rad ?? 0) / 1e6} unidade="kN·m/rad" aoMudar={(v) => mudar({ kr_Nmm_rad: Math.max(0, v * 1e6) })} />
          </>
        )}
        {apagar}
      </Secao>
    )
  }
  return <InspetorDaCarga portico={portico} carga={carga!} aoMudar={aoMudar} apagar={apagar} />
}

function InspetorDaCarga({ portico, carga, aoMudar, apagar }: { portico: Portico; carga: Carga; aoMudar: (p: Portico) => void; apagar: React.ReactNode }) {
  const mudar = (parcial: Partial<Carga>) => aoMudar(trocar<Carga>(portico, "cargas", carga.id, parcial))
  const peca = (portico.pecas ?? []).find((x) => x.id === carga.peca)
  const l = peca ? comprimento(portico, peca) : 0
  const onde = peca ? `sobre ${peca.nome || peca.id}` : `no nó ${"no" in carga ? carga.no : ""}`
  if (carga.tipo === "distribuida") {
    return (
      <Secao titulo={`Distribuída ${carga.id} — ${onde}`}>
        <Numero rotulo="w no início" valor={carga.wi ?? 0} unidade="kN/m" aoMudar={(v) => mudar({ wi: v })} testId="w-inicio" />
        <Numero rotulo="w no fim" valor={carga.wf ?? carga.wi ?? 0} unidade="kN/m" aoMudar={(v) => mudar({ wf: v })} />
        <Numero rotulo="de" valor={carga.a ?? 0} unidade="mm" aoMudar={(v) => mudar({ a: Math.min(Math.max(0, v), l) })} />
        <Numero rotulo="até" valor={carga.b ?? l} unidade="mm" aoMudar={(v) => mudar({ b: Math.min(Math.max(0, v), l) })} />
        <label className="grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
          <span className="text-muted">Direção</span>
          <select className={CAMPO} value={carga.direcao ?? "global"} onChange={(e) => mudar({ direcao: e.target.value as "local" | "global" })}>
            <option value="global">Vertical (peso)</option>
            <option value="local">Perpendicular à peça</option>
          </select>
        </label>
        <p className="mt-1 text-[11px] text-muted">Negativo = para baixo (ou para a direita da peça, na perpendicular).</p>
        {apagar}
      </Secao>
    )
  }
  const posicao = peca && <Numero rotulo="Posição na peça" valor={carga.s ?? 0} unidade="mm" aoMudar={(v) => mudar({ s: Math.min(Math.max(0, v), l) })} />
  if (carga.tipo === "momento") {
    return (
      <Secao titulo={`Momento ${carga.id} — ${onde}`}>
        <Numero rotulo="M (anti-horário +)" valor={(carga.mz ?? 0) / 1e6} unidade="kN·m" aoMudar={(v) => mudar({ mz: v * 1e6 })} />
        {posicao}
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
      <Numero rotulo="Intensidade" valor={f / 1000} unidade="kN" aoMudar={(v) => polar(v * 1000, ang)} testId="forca-intensidade" />
      <Numero rotulo="Ângulo (−90 = para baixo)" valor={Math.round(ang * 100) / 100} unidade="°" aoMudar={(v) => polar(f, v)} />
      <div className="mb-1.5 text-[11px] text-muted">Fx = {fmt((carga.fx ?? 0) / 1000)} kN · Fy = {fmt((carga.fy ?? 0) / 1000)} kN</div>
      {posicao}
      {apagar}
    </Secao>
  )
}

function InspetorDaPeca({ portico, peca, aoMudar, apagar, aoDesenharSecao }: {
  portico: Portico; peca: Peca; aoMudar: (p: Portico) => void; apagar: React.ReactNode; aoDesenharSecao: (peca: Peca) => void
}) {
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
  const manual = (parcial: Partial<SecaoDaPeca>) =>
    // Valor digitado deixa a seção manual: o vínculo com o documento de seção não vale mais.
    mudar({ secao: { nome: "manual", area_mm2: 1000, inercia_mm4: 1e6, modulo_resistente_mm3: null, ...s, ...parcial,
      origem: "manual", documento: null, versao: null } })
  const nomes = [...(fontes.data?.salvas ?? []).map((n) => `★ ${n}`), ...(fontes.data?.perfis ?? [])]
  return (
    <Secao titulo={`Peça ${peca.id}`}>
      <label className="mb-1.5 grid grid-cols-[1fr_140px] items-center gap-1.5 text-[12px]">
        <span className="text-muted">Nome</span>
        <input key={peca.nome} className={CAMPO} defaultValue={peca.nome ?? ""} onBlur={(e) => e.target.value !== peca.nome && mudar({ nome: e.target.value })} />
      </label>
      <div className="mb-2 text-[11px] text-muted">Comprimento {fmt(comprimento(portico, peca))} mm · nós {peca.no_i} → {peca.no_j}</div>
      <div className="mb-1 text-[12px] font-semibold">Seção</div>
      <select className={CAMPO} value="" disabled={buscando} data-testid="secao-do-catalogo"
        onChange={(e) => void escolher(e.target.value.replace(/^★ /, ""))}>
        <option value="">{s ? `${s.nome} (trocar…)` : "Escolher do catálogo…"}</option>
        {nomes.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      {s?.documento && <VinculoDaPeca secao={s} aoMudar={(secao) => mudar({ secao })} />}
      <Botao className="mt-1.5 w-full justify-center" onClick={() => aoDesenharSecao(peca)} data-testid="desenhar-secao-da-peca">
        <PenTool size={13} /> Desenhar a seção (e voltar)
      </Botao>
      <div className="mt-2">
        <Numero rotulo="Área A" valor={s?.area_mm2 ?? 0} unidade="mm²" aoMudar={(v) => v > 0 && manual({ area_mm2: v })} />
        <Numero rotulo="Inércia I" valor={(s?.inercia_mm4 ?? 0) / 1e4} unidade="cm⁴" aoMudar={(v) => v > 0 && manual({ inercia_mm4: v * 1e4 })} />
        <Numero rotulo="Módulo W" valor={(s?.modulo_resistente_mm3 ?? 0) / 1e3} unidade="cm³" aoMudar={(v) => v > 0 && manual({ modulo_resistente_mm3: v * 1e3 })} />
        <Numero rotulo="E" valor={(peca.modulo_elasticidade_MPa ?? 200000) / 1000} unidade="GPa" aoMudar={(v) => v > 0 && mudar({ modulo_elasticidade_MPa: v * 1000 })} />
      </div>
      {!s && <p className="text-[11px] text-warn">Sem seção: as reações saem certas no isostático, mas flecha e tensão não.</p>}
      {apagar}
    </Secao>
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
