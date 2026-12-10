/**
 * O painel da barra: o item escolhido na prancheta, a barra, a seção, o material, os casos e as
 * combinações e as opções. Cada número aceita conta e unidade ("300 mm" num campo em m); o valor das
 * cargas aceita variável do projeto ("=F_pino").
 */
import { useQuery } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"

import { Botao, cx, Secao } from "@/components/ui"
import { textoDoNumero, lerValorDigitado } from "@/lib/numero"
import { opcoesDaViga } from "@/services/api"
import { SeloDaVariavel, useEntradaComVariavel } from "@/modules/variaveis/contexto"

import type { components } from "@/types/api"

import {
  APOIOS, casosDoModelo, DEFINICAO_DA_CARGA, fmt, itemDe, comComprimento, modeloInicial, SECOES, semItem, trocarApoio, trocarCarga, trocarRotula,
  type CargaDaViga, type CombinacaoDaViga, type MaterialDaViga, type ModeloDaViga, type ResultadoDaViga, type SecaoDaViga,
  type TipoDeApoio, type TipoDeSecao,
} from "./lib/viga"

const CAMPO = "h-7 w-full min-w-0 rounded border border-line bg-surface px-1.5 text-[12px]"
type SecaoUsada = components["schemas"]["PropriedadesDaSecaoDaViga"]
type MaterialUsado = components["schemas"]["MaterialUsado"]
const formatar = (v: number) => String(Number(v.toPrecision(6))).replace(".", ",")

/** Um número da barra: conta, unidade e, com ``chave``, variável do projeto. */
export function Numero({ rotulo, valor, unidade, aoMudar, testId, chave, vazio, placeholder, nomeNoVinculo, dica }: {
  rotulo: string; valor: number | null | undefined; unidade: string; aoMudar: (v: number | null) => void; testId?: string
  chave?: string; vazio?: boolean; placeholder?: string; nomeNoVinculo?: string; dica?: string
}) {
  const campo = useEntradaComVariavel({
    chave, valor: valor ?? null, unidade, rotulo: nomeNoVinculo ?? rotulo, aoMudar, formatar,
    lerNumero: (texto) => (texto.trim() === "" ? (vazio ? { valor: null } : { erro: "Digite um número." }) : lerValorDigitado(texto, valor ?? 0, unidade)),
  })
  return (
    <div className="mb-1.5" title={dica}>
      <label className="relative grid grid-cols-[1fr_118px_44px] items-center gap-1.5 text-[12px]">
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

export function InspetorDaViga({ modelo, resultado, selecao, aoMudar, selecionar }: {
  modelo: ModeloDaViga; resultado: ResultadoDaViga | null; selecao: string | null
  aoMudar: (m: ModeloDaViga) => void; selecionar: (id: string | null) => void
}) {
  const achado = itemDe(modelo, selecao)
  return (
    <>
      {achado && (
        <Secao titulo={achado.tipo === "apoio" ? `Apoio ${achado.item.id}` : achado.tipo === "rotula" ? `Rótula ${achado.item.id}`
          : `${DEFINICAO_DA_CARGA[achado.item.tipo].nome} ${achado.item.id}`}>
          {resultado?.erro && resultado.item === achado.item.id && <p className="mb-1.5 text-[11.5px] text-err">{resultado.erro}</p>}
          {achado.tipo === "apoio" && (
            <>
              <label className="mb-1.5 grid grid-cols-[1fr_162px] items-center gap-1.5 text-[12px]">
                <span className="text-muted">Tipo</span>
                <select className={CAMPO} value={achado.item.tipo ?? "pino"} data-testid="tipo-do-apoio"
                  onChange={(e) => {
                    const tipo = e.target.value as TipoDeApoio
                    aoMudar(trocarApoio(modelo, achado.item.id, { tipo, ...(tipo === "mola" && !achado.item.kv_N_mm && !achado.item.kr_Nmm_rad ? { kv_N_mm: 1000 } : {}) }))
                  }}>
                  {APOIOS.map((a) => <option key={a.tipo} value={a.tipo}>{a.nome}</option>)}
                </select>
              </label>
              <p className="mb-1.5 text-[11px] text-muted">{APOIOS.find((a) => a.tipo === achado.item.tipo)?.dica}</p>
              <Numero rotulo="Posição x" valor={achado.item.x_m} unidade="m" testId="x-do-item"
                aoMudar={(v) => v != null && aoMudar(trocarApoio(modelo, achado.item.id, { x_m: v }))} />
              {achado.item.tipo === "mola" && (
                <>
                  <Numero rotulo="Rigidez vertical kv" valor={achado.item.kv_N_mm ?? null} unidade="N/mm" vazio
                    aoMudar={(v) => aoMudar(trocarApoio(modelo, achado.item.id, { kv_N_mm: v }))} />
                  <Numero rotulo="Rigidez à rotação kr" valor={achado.item.kr_Nmm_rad ?? null} unidade="N·mm/rad" vazio
                    aoMudar={(v) => aoMudar(trocarApoio(modelo, achado.item.id, { kr_Nmm_rad: v }))} />
                </>
              )}
            </>
          )}
          {achado.tipo === "rotula" && (
            <>
              <p className="mb-1.5 text-[11px] text-muted">Articulação interna: passa cortante e normal, o momento é zero aqui.</p>
              <Numero rotulo="Posição x" valor={achado.item.x_m} unidade="m" testId="x-do-item"
                aoMudar={(v) => v != null && aoMudar(trocarRotula(modelo, achado.item.id, { x_m: v }))} />
            </>
          )}
          {achado.tipo === "carga" && <EditorDaCarga carga={achado.item} modelo={modelo} aoMudar={aoMudar} />}
          <Botao className="mt-1 w-full justify-center" onClick={() => { aoMudar(semItem(modelo, achado.item.id)); selecionar(null) }} data-testid="apagar-item">
            <Trash2 size={13} /> Apagar (Delete)
          </Botao>
        </Secao>
      )}
      <Secao titulo="Barra">
        <Numero rotulo="Comprimento L" valor={modelo.L_m ?? 6} unidade="m" testId="comprimento-da-barra"
          aoMudar={(v) => v != null && v > 0 && aoMudar(comComprimento(modelo, v))} />
        <p className="text-[11px] text-muted">O que está na ponta direita acompanha o novo comprimento.</p>
      </Secao>
      <EditorDaSecao secao={modelo.secao ?? modeloInicial().secao!} usada={resultado?.secao}
        aoMudar={(secao) => aoMudar({ ...modelo, secao })} erro={resultado?.item === "secao" ? resultado.erro ?? "" : ""} />
      <EditorDoMaterial material={modelo.material ?? modeloInicial().material!} usado={resultado?.material}
        aoMudar={(material) => aoMudar({ ...modelo, material })} erro={resultado?.item === "material" ? resultado.erro ?? "" : ""} />
      <EditorDasCombinacoes casos={casosDoModelo(modelo)} combinacoes={modelo.combinacoes ?? []}
        aoMudar={(combinacoes) => aoMudar({ ...modelo, combinacoes })} />
      <Secao titulo="Opções">
        <label className="mb-1 flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={!!modelo.peso_proprio} onChange={(e) => aoMudar({ ...modelo, peso_proprio: e.target.checked })}
            data-testid="peso-proprio" />
          Peso próprio (área × densidade × g)
        </label>
        <label className="mb-1.5 flex items-center gap-1.5 text-[12px]" title="A compressão amplifica a flecha e o momento (P–Δ).">
          <input type="checkbox" checked={!!modelo.segunda_ordem} onChange={(e) => aoMudar({ ...modelo, segunda_ordem: e.target.checked })}
            data-testid="segunda-ordem" />
          Segunda ordem (efeito P–Δ)
        </label>
        <Numero rotulo="Flecha adm. L/" valor={modelo.limite_flecha ?? 350} unidade="" testId="limite-da-flecha"
          aoMudar={(v) => v != null && v > 0 && aoMudar({ ...modelo, limite_flecha: v })} />
      </Secao>
    </>
  )
}

function EditorDaCarga({ carga, modelo, aoMudar }: { carga: CargaDaViga; modelo: ModeloDaViga; aoMudar: (m: ModeloDaViga) => void }) {
  const def = DEFINICAO_DA_CARGA[carga.tipo]
  const mudar = (parcial: Partial<CargaDaViga>) => aoMudar(trocarCarga(modelo, carga.id, parcial))
  const casos = casosDoModelo(modelo)
  return (
    <>
      <p className="mb-1.5 text-[11px] text-muted">Positivo: {def.sentidos[0]}; negativo: {def.sentidos[1]}.</p>
      <Numero rotulo={def.trecho ? "Início x" : "Posição x"} valor={carga.x_m} unidade="m" testId="x-do-item"
        aoMudar={(v) => v != null && mudar({ x_m: v })} />
      {def.trecho && (
        <Numero rotulo="Fim x" valor={carga.x2_m ?? modelo.L_m ?? 6} unidade="m" testId="x2-do-item" aoMudar={(v) => v != null && mudar({ x2_m: v })} />
      )}
      <Numero rotulo={def.trecho ? "Valor no início" : "Valor"} valor={carga.valor} unidade={def.unidade} testId="valor-do-item"
        chave={`${carga.id}:valor`} nomeNoVinculo={`${def.nome} ${carga.id}: valor`}
        aoMudar={(v) => v != null && mudar({ valor: v })} />
      {def.trecho && (
        <Numero rotulo="Valor no fim" valor={carga.valor2 ?? null} unidade={def.unidade} vazio placeholder="igual" testId="valor2-do-item"
          chave={`${carga.id}:valor2`} nomeNoVinculo={`${def.nome} ${carga.id}: valor no fim`}
          dica="Vazio: constante. Diferente do início: trapezoidal ou triangular." aoMudar={(v) => mudar({ valor2: v })} />
      )}
      {carga.tipo === "axial" && (
        <Numero rotulo="Excentricidade e" valor={carga.excentricidade_mm ?? null} unidade="mm" vazio placeholder="no centroide"
          dica="Axial fora do centroide (+ acima): soma o momento −e·N no mesmo ponto." aoMudar={(v) => mudar({ excentricidade_mm: v })} />
      )}
      <label className="mb-1.5 grid grid-cols-[1fr_162px] items-center gap-1.5 text-[12px]">
        <span className="text-muted">Caso de carga</span>
        <input className={CAMPO} list="casos-da-viga" defaultValue={carga.caso || ""} key={carga.id + (carga.caso ?? "")} placeholder="Permanente"
          data-testid="caso-do-item" onBlur={(e) => e.target.value.trim() !== (carga.caso ?? "") && mudar({ caso: e.target.value.trim() })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        <datalist id="casos-da-viga">{[...new Set(["Permanente", "Sobrecarga", "Vento", ...casos])].map((c) => <option key={c} value={c} />)}</datalist>
      </label>
    </>
  )
}

/** A seção pela forma (as medidas, um perfil do catálogo ou uma seção salva) e o que ela dá. */
export function EditorDaSecao({ secao, usada, aoMudar, erro, titulo = "Seção" }: {
  secao: SecaoDaViga; usada?: SecaoUsada | null; aoMudar: (s: SecaoDaViga) => void; erro: string; titulo?: string
}) {
  const opcoes = useQuery({ queryKey: ["opcoes-da-viga"], queryFn: opcoesDaViga, staleTime: Infinity })
  const tipo = secao.tipo ?? "retangular"
  const def = SECOES.find((s) => s.tipo === tipo)
  const props = usada
  return (
    <Secao titulo={titulo}>
      <select className={cx(CAMPO, "mb-1.5")} value={tipo} data-testid="tipo-da-secao"
        onChange={(e) => {
          const novo = e.target.value as TipoDeSecao
          const d = SECOES.find((s) => s.tipo === novo)
          aoMudar({ ...secao, tipo: novo, medidas: d?.padrao ?? [], perfil: novo === "perfil" ? secao.perfil || "W 200 x 46,1 (H)" : secao.perfil })
        }}>
        {SECOES.map((s) => <option key={s.tipo} value={s.tipo}>{s.nome}</option>)}
        {tipo === "texto" && <option value="texto">Do modelo em texto</option>}
      </select>
      {tipo === "texto" && <p className="mb-1.5 font-mono text-[11px] text-muted">{secao.linha}</p>}
      {def?.medidas.map((rotulo, k) => (
        <Numero key={`${tipo}-${k}`} rotulo={rotulo} valor={(secao.medidas ?? [])[k] ?? def.padrao[k] ?? 0} unidade="mm" testId={`medida-${k}`}
          aoMudar={(v) => {
            if (v == null || v < 0) return
            const medidas = [...(secao.medidas ?? def.padrao)]
            medidas[k] = v
            aoMudar({ ...secao, medidas })
          }} />
      ))}
      {tipo === "perfil" && (
        <>
          <input className={cx(CAMPO, "mb-1.5")} list="perfis-da-viga" defaultValue={secao.perfil ?? ""} key={secao.perfil}
            placeholder="W 200 x 46,1 (H)" data-testid="perfil-da-viga"
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== secao.perfil && aoMudar({ ...secao, perfil: e.target.value.trim() })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          <datalist id="perfis-da-viga">{(opcoes.data?.perfis ?? []).map((p) => <option key={p} value={p} />)}</datalist>
          <label className="mb-1.5 flex items-center gap-2 text-[12px]">
            <span className="text-muted">Flexão em torno do eixo</span>
            {(["x", "y"] as const).map((eixo) => (
              <label key={eixo} className="flex items-center gap-0.5">
                <input type="radio" checked={(secao.eixo ?? "x") === eixo} onChange={() => aoMudar({ ...secao, eixo })} /> {eixo}
              </label>
            ))}
          </label>
          <p className="mb-1.5 text-[11px] text-muted">Os perfis do catálogo e as seções salvas em Desenhar seção.</p>
        </>
      )}
      {erro && <p className="mb-1 text-[11.5px] text-err" data-testid="erro-da-secao">{erro}</p>}
      {props && (
        <div className="rounded bg-surface px-2 py-1 font-mono text-[11px] text-muted" data-testid="propriedades-da-secao">
          A {fmt(props.area_mm2)} mm² · I {fmt(props.inercia_mm4 / 1e4)} cm⁴ · W {fmt(props.W_mm3 / 1e3)} cm³
        </div>
      )}
    </Secao>
  )
}

/** O material: típico, do catálogo ou próprio (E, G, Sy, densidade), e o que ele dá. */
export function EditorDoMaterial({ material, usado, aoMudar, erro }: {
  material: MaterialDaViga; usado?: MaterialUsado | null; aoMudar: (m: MaterialDaViga) => void; erro: string
}) {
  const opcoes = useQuery({ queryKey: ["opcoes-da-viga"], queryFn: opcoesDaViga, staleTime: Infinity })
  const tipo = material.tipo ?? "pronto"
  return (
    <Secao titulo="Material">
      <div className="mb-1.5 grid grid-cols-3 gap-1 text-[11.5px]">
        {(["pronto", "catalogo", "proprio"] as const).map((t) => (
          <button key={t} type="button" data-testid={`material-${t}`}
            className={cx("rounded border px-1 py-0.5", tipo === t ? "border-accent bg-accent-soft text-accent" : "border-line")}
            onClick={() => aoMudar(t === "pronto" ? { tipo: t, nome: "aco", linha: "" } : t === "catalogo"
              ? { tipo: t, nome: opcoes.data?.materiais_do_catalogo[0] ?? "AISI 1020 laminado a quente", linha: "" }
              : { tipo: t, nome: "", E_GPa: usado?.E_GPa ?? 200, G_GPa: usado?.G_GPa ?? 77, Sy_MPa: usado?.Sy_MPa ?? 250, linha: "" })}>
            {t === "pronto" ? "Típico" : t === "catalogo" ? "Catálogo" : "Próprio"}
          </button>
        ))}
      </div>
      {tipo === "texto" && <p className="mb-1.5 font-mono text-[11px] text-muted">{material.linha}</p>}
      {tipo === "pronto" && (
        <select className={cx(CAMPO, "mb-1.5")} value={material.nome ?? "aco"} data-testid="material-pronto"
          onChange={(e) => aoMudar({ ...material, nome: e.target.value })}>
          {Object.entries(opcoes.data?.materiais_prontos ?? { aco: "Aço estrutural" }).map(([k, rotulo]) => <option key={k} value={k}>{rotulo}</option>)}
        </select>
      )}
      {tipo === "catalogo" && (
        <select className={cx(CAMPO, "mb-1.5")} value={material.nome ?? ""} data-testid="material-do-catalogo"
          onChange={(e) => aoMudar({ ...material, nome: e.target.value })}>
          {(opcoes.data?.materiais_do_catalogo ?? [material.nome ?? ""]).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      )}
      {tipo === "proprio" ? (
        <>
          <Numero rotulo="E" valor={material.E_GPa ?? null} unidade="GPa" aoMudar={(v) => v != null && v > 0 && aoMudar({ ...material, E_GPa: v })} />
          <Numero rotulo="G" valor={material.G_GPa ?? null} unidade="GPa" vazio placeholder="E/2,6"
            aoMudar={(v) => aoMudar({ ...material, G_GPa: v })} />
          <Numero rotulo="Sy" valor={material.Sy_MPa ?? null} unidade="MPa" vazio placeholder="sem" aoMudar={(v) => aoMudar({ ...material, Sy_MPa: v })} />
          <Numero rotulo="Densidade" valor={material.densidade_kg_m3 ?? null} unidade="kg/m³" vazio placeholder="7850"
            aoMudar={(v) => aoMudar({ ...material, densidade_kg_m3: v })} />
        </>
      ) : tipo !== "texto" && (
        <Numero rotulo="Sy (trocar)" valor={material.Sy_MPa ?? null} unidade="MPa" vazio placeholder={usado?.Sy_MPa ? textoDoNumero(usado.Sy_MPa) : "—"}
          testId="sy-do-material" dica="Vazio: o Sy do material escolhido." aoMudar={(v) => aoMudar({ ...material, Sy_MPa: v })} />
      )}
      {erro && <p className="mb-1 text-[11.5px] text-err">{erro}</p>}
      {usado && (
        <div className="rounded bg-surface px-2 py-1 text-[11px] text-muted" title={usado.fonte}>
          <span className="font-mono">E {fmt(usado.E_GPa)} GPa · G {fmt(usado.G_GPa)} GPa · Sy {usado.Sy_MPa ? `${fmt(usado.Sy_MPa)} MPa` : "—"}</span>
          {usado.fonte && <div className="mt-0.5 line-clamp-2">{usado.fonte}</div>}
        </div>
      )}
    </Secao>
  )
}

/** As combinações dos casos de carga: cada uma pesa os casos; a envoltória mostra a pior em cada ponto. */
export function EditorDasCombinacoes({ casos, combinacoes, aoMudar }: {
  casos: string[]; combinacoes: CombinacaoDaViga[]; aoMudar: (c: CombinacaoDaViga[]) => void
}) {
  const trocar = (k: number, c: CombinacaoDaViga) => aoMudar(combinacoes.map((x, i) => (i === k ? c : x)))
  return (
    <Secao titulo="Casos e combinações">
      <p className="mb-1.5 text-[11px] text-muted">
        Casos nas cargas: {casos.length ? casos.join(", ") : "nenhum"}. Cada combinação pesa os casos; a envoltória mostra a pior delas em cada x.
      </p>
      {combinacoes.map((c, k) => (
        <div key={k} className="mb-1.5 rounded border border-line p-1.5" data-testid={`combinacao-${k}`}>
          <div className="mb-1 flex items-center gap-1">
            <input className={CAMPO} defaultValue={c.nome} key={c.nome} aria-label="Nome da combinação"
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.nome && trocar(k, { ...c, nome: e.target.value.trim() })} />
            <button type="button" className="rounded p-1 text-muted hover:text-err" title="Apagar a combinação"
              onClick={() => aoMudar(combinacoes.filter((_, i) => i !== k))}><Trash2 size={13} /></button>
          </div>
          {casos.map((caso) => (
            <Numero key={caso} rotulo={caso} valor={(c.fatores ?? {})[caso] ?? 0} unidade="×" testId={`fator-${k}-${caso}`}
              aoMudar={(v) => v != null && trocar(k, { ...c, fatores: { ...(c.fatores ?? {}), [caso]: v } })} />
          ))}
        </div>
      ))}
      <Botao className="w-full justify-center" data-testid="nova-combinacao" disabled={!casos.length}
        onClick={() => aoMudar([...combinacoes, {
          nome: combinacoes.length ? `Comb ${combinacoes.length + 1}` : "ELU",
          fatores: Object.fromEntries(casos.map((caso, k) => [caso, combinacoes.length ? 1 : caso === "Permanente" || k === 0 ? 1.4 : 1.5])),
        }])}>
        <Plus size={13} /> Nova combinação
      </Botao>
    </Secao>
  )
}
