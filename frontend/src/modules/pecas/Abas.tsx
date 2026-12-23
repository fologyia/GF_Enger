/** Os resultados: a resposta e as abas de verificações, leitura, faces, gráficos, zonas, lei do material, etapas, campos e arquivos. */
import { useQuery } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import { lazy, Suspense, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { CampoAberto } from "@/components/cena-3d/campo"
import { Botao, cx } from "@/components/ui"
import { TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido } from "@/modules/plataforma/projeto-consultas"
import { abrirGrupo, Abas, Resposta, type AbaDaTela, type Tom } from "@/modules/plataforma/TelaDeCalculo"

import { ciclos, medida, numero, valorDoCampo, porcento, situacao, uso, type Arquivo, type PassoDoRoteiro, type Estudo, type FadigaDoSolid, type Grandeza, type Resultado, type ResultadoDaRodada, type Status, rota, type VerificacaoDoPrograma } from "./modelo"

import { EstadoDaFadiga, ParafusosParaJuntas } from "./Ligacoes"

const Distribuicao = lazy(() => import("./Graficos").then((m) => ({ default: m.Distribuicao })))
const Lei = lazy(() => import("./Graficos").then((m) => ({ default: m.Lei })))
const Evolucao = lazy(() => import("./Graficos").then((m) => ({ default: m.Evolucao })))
const Convergencia = lazy(() => import("./Graficos").then((m) => ({ default: m.Convergencia })))
const Conectores = lazy(() => import("./Graficos").then((m) => ({ default: m.Conectores })))
const PecasNoTempo = lazy(() => import("./Graficos").then((m) => ({ default: m.PecasNoTempo })))
const CurvaSN = lazy(() => import("./Graficos").then((m) => ({ default: m.CurvaSN })))
const Mohr = lazy(() => import("./Graficos").then((m) => ({ default: m.Mohr })))
const Boca = lazy(() => import("./Graficos").then((m) => ({ default: m.Boca })))
const Linearizada = lazy(() => import("./Graficos").then((m) => ({ default: m.Linearizada })))

/** Os critérios do projeto, na ordem do memorial da ferramenta. */
const DO_PROJETO = ["c1", "c2", "c3", "c4", "c5", "c6", "c7"]
/** Quanto o sextavado gira solto dentro da boca: φ = 30° − arccos(b / entre cantos). */
const giroLivre = (boca: number, cantos: number) => 30 - Math.acos(Math.min(boca / cantos, 1)) * 180 / Math.PI

const TOM: Record<Resultado["conclusao"], Tom> = { APROVADO: "ok", REPROVADO: "erro", INCOMPLETO: "alerta", BLOQUEADO: "erro" }
const COR: Record<Status, string> = { PASS: "text-ok", FAIL: "text-err", ALERTA: "text-warn", NOT_EVALUATED: "text-warn", NOT_APPLICABLE: "text-muted" }
const BARRA: Record<Status, string> = { PASS: "bg-ok", FAIL: "bg-err", ALERTA: "bg-warn", NOT_EVALUATED: "bg-line", NOT_APPLICABLE: "bg-line" }
export type Focar = (ponto: readonly [number, number, number], alcance?: number) => void

/** O título traduzido pelo código da verificação; sem tradução, o que veio do servidor. */
const checagem = (t: TFunction, codigo: string, titulo: string) => t(`fea.check.${codigo}`, { defaultValue: titulo })
const trio = (v: readonly number[], junta = " × ") => v.map((x) => numero(x, 1)).join(junta)

/** Abre a parte dos dados onde a ação se resolve e põe o foco no campo. */
function Resolver({ destino, campo, chave }: { destino: PassoDoRoteiro["destino"]; campo?: string; chave: string }) {
  const { t } = useTranslation()
  return <button type="button" className="whitespace-nowrap text-accent underline-offset-2 hover:underline"
    title={t(`fea.where.${destino}`)} onClick={() => abrirGrupo(destino === "rodada" ? `rodada:${chave}` : destino, campo ?? "")}>
    {t(destino === "arquivos" ? "fea.resolveFiles" : "fea.resolve")}</button>
}

const PESO: Record<PassoDoRoteiro["prioridade"], string> = { bloqueia: "text-err", obrigatoria: "text-warn", complementa: "text-muted" }

/** Os passos para fechar o estudo, em ordem, cada um com o lugar onde se resolve. */
function Roteiro({ r, ate }: { r: ResultadoDaRodada; ate?: number }) {
  const { t } = useTranslation()
  const passos = r.roteiro ?? []
  if (!passos.length) return null
  const vistos = ate ? passos.slice(0, ate) : passos
  // Aprovado ou reprovado já é parecer: o que sobra não fecha nada, só completa.
  const titulo = t(r.conclusao === "APROVADO" || r.conclusao === "REPROVADO" ? "fea.routeClosed" : "fea.route")
  return <section aria-label={titulo} className="space-y-1">
    <h3 className="font-medium">{titulo}</h3>
    <ol className="space-y-1.5">{vistos.map((p, i) => <li key={p.origem + p.codigo} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-x-1.5">
      <span className="tabular-nums text-muted">{i + 1}.</span>
      <span className="min-w-0" title={ate ? p.acao : undefined}><b className={cx("mr-1 font-medium", PESO[p.prioridade])}>{t(`fea.weight.${p.prioridade}`)}</b>{p.titulo}
        {p.acao && !ate && <span className="block text-muted">{p.acao}</span>}</span>
      <Resolver destino={p.destino} campo={p.campo} chave={r.chave} />
    </li>)}</ol>
    {ate && passos.length > ate && <p className="text-muted">{t("fea.routeMore", { count: passos.length - ate })}</p>}
  </section>
}

function Ver({ ir }: { ir: () => void }) {
  const { t } = useTranslation()
  return <button type="button" className="whitespace-nowrap text-accent underline-offset-2 hover:underline" onClick={ir}>{t("fea.show")}</button>
}

function Cartao({ r, pendente }: { r: ResultadoDaRodada; pendente: boolean }) {
  const { t } = useTranslation()
  // Bloqueado não tem veredito: a barra e o percentual enganariam.
  const dona = r.governa ? (r.verificacoes ?? []).find((v) => v.codigo === r.governa) : undefined
  const governa = r.conclusao === "BLOQUEADO" ? undefined : dona ?? (r.verificacoes ?? []).filter((v) => v.obrigatoria && v.utilizacao != null).sort((a, b) => b.utilizacao! - a.utilizacao!)[0]
  const maior = (g: string) => {
    const valores = (r.campos ?? []).filter((c) => c.grandeza === g).map((c) => c.estatistica.maximo)
    return valores.length ? Math.max(...valores) : null
  }
  const plastica = maior("deformacao_plastica")
  const fos = (r.campos ?? []).filter((c) => c.grandeza === "fos").map((c) => c.estatistica.minimo)
  const vm = r.tensao_maxima_MPa
  return <Resposta rotulo={t("fea.answer")} tom={TOM[r.conclusao!]} veredito={t(`fea.conclusion.${r.conclusao}`)} desatualizada={pendente}
    aproveitamento={governa?.utilizacao ?? undefined} percentual={governa ? uso(governa.utilizacao) : undefined}
    governa={governa && t("fea.governs", { titulo: checagem(t, governa.codigo, governa.titulo) })}
    metricas={[
      { rotulo: t("fea.maxStress"), valor: vm != null ? `${numero(vm, vm >= 1000 ? 0 : 1)} MPa` : "—" },
      { rotulo: t(plastica != null ? "fea.q.deformacao_plastica" : "fea.q.deformacao_total"), valor: porcento(plastica ?? maior("deformacao_total"), 3) },
      !fos.length && r.fadigas?.[0]?.vida ? { rotulo: t("fea.fat.minLife"), valor: `${r.fadigas[0].vida_no_teto ? "≥ " : ""}${ciclos(r.fadigas[0].vida.valor)}` }
        : { rotulo: t("fea.minFos"), valor: fos.length ? numero(Math.min(...fos), 2) : "—" },
    ]}>
    {r.bloqueios?.length ? r.bloqueios.map((b) => <p key={b} role="alert" className="text-err">{b}</p>)
      : r.resumo && <p className="text-[11px] text-muted">{r.resumo}</p>}
    <Roteiro r={r} ate={3} />
  </Resposta>
}

/** Uma verificação por item, com a barra de uso. Na faixa ao lado da peça cada uma empilha; com largura, abre em colunas. */
function Verificacoes({ r, so }: { r: ResultadoDaRodada; so?: string[] }) {
  const { t } = useTranslation()
  return <ul className="divide-y divide-line/70" aria-label={t("fea.tab.checks")}>
    {(r.verificacoes ?? []).filter((v) => !so || so.includes(v.codigo)).map((v, i) => {
      const s = situacao(v)
      return <li key={`${v.codigo}-${i}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-2 first:pt-0 @4xl:grid-cols-[minmax(12rem,1.1fr)_6.5rem_minmax(11rem,0.8fr)_minmax(0,3fr)]">
        <div className="min-w-0"><p className="font-semibold">{checagem(t, v.codigo, v.titulo)}</p>
          <p className="text-[11px] text-muted" title={v.revisao ? t("fea.ruleRevision", { revisao: v.revisao }) : undefined}>
            {[v.regra, t(v.obrigatoria ? "fea.required" : "fea.informative"), t(`fea.nature.${v.natureza ?? "controle"}`)].filter(Boolean).join(" · ")}</p></div>
        <b className={cx("whitespace-nowrap", COR[s])}>{t(`fea.status.${s}`)}</b>
        {v.demanda != null && <div className="col-span-2 @4xl:col-span-1 @4xl:col-start-3">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums">
            <span>{v.capacidade != null ? t("fea.ofLimit", { demanda: medida(v.demanda, v.unidade), limite: medida(v.capacidade, v.unidade) }) : medida(v.demanda, v.unidade)}</span>
            {v.utilizacao != null && <b>{uso(v.utilizacao)}</b>}</p>
          {v.utilizacao != null && <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-line/60">
            <div className={cx("h-full rounded-full", BARRA[s])} style={{ width: `${Math.min(100, Math.max(0, 100 * v.utilizacao))}%` }} /></div>}
        </div>}
        <div className="col-span-2 space-y-0.5 @4xl:col-span-1 @4xl:col-start-4">
          {v.texto && <p>{v.texto}</p>}
          {v.substituicao && <p className="text-muted">{v.equacao && `${v.equacao}: `}{v.substituicao}</p>}
          {v.proxima_acao && <p className="text-accent"><b className="font-medium">{t("fea.nextAction")}</b> {v.proxima_acao}
            {v.destino && <> <Resolver destino={v.destino} campo={v.campo} chave={r.chave} /></>}</p>}
          {v.referencia && <p className="text-[11px] text-muted">{v.referencia}</p>}
        </div>
      </li>
    })}
  </ul>
}

function Faces({ r, estudo, renomear, focar }: { r: ResultadoDaRodada; estudo: Estudo; renomear: (chave: string, nome: string) => void; focar: Focar }) {
  const { t } = useTranslation()
  const faces = [...(r.faces ?? [])].sort((a, b) => b.estatistica.maximo - a.estatistica.maximo)
  if (!faces.length) return <p className="text-muted">{t("fea.needsStress")}</p>
  return <div className="space-y-2">
    <p className="text-muted">{t("fea.facesHelp")}</p>
    <TabelaProjeto colunas={["fea.col.face", "fea.col.mean", "P95 (MPa)", "fea.col.max", "fea.col.above", ""]}
      linhas={faces.map((f) => {
        const chave = `${r.chave}:${f.id}`
        return [
          <div key={chave} className="min-w-44 space-y-1">
            <input aria-label={t("fea.faceName", { nome: f.id })} placeholder={f.nome} value={estudo.nomes_das_faces[chave] ?? ""} maxLength={80}
              className="w-full max-w-80 rounded border border-line bg-bg px-1.5 py-1 outline-none focus:border-accent" onChange={(e) => renomear(chave, e.currentTarget.value)} />
            <p className="text-[11px] text-muted">
              {[t(`fea.kind.${f.tipo}`), t("fea.nodeCount", { count: f.estatistica.n }), `${trio(f.caixa_mm)} mm`, t("fea.peakAt", { id: f.pico.id })].join(" · ")}
              {f.sem_carga && <em className="text-warn"> · {t("fea.unloaded")}</em>}</p>
          </div>,
          numero(f.estatistica.media, 1), numero(f.estatistica.p95, 1), <b key="m" className="tabular-nums">{numero(f.estatistica.maximo, 1)}</b>,
          f.acima_fy_pct != null ? `${porcento(f.acima_fy_pct, 1)} (${f.acima_fy_n})` : "—",
          <Ver key="b" ir={() => focar(f.pico.ponto, Math.max(...f.caixa_mm) * 0.6)} />,
        ]
      })} />
  </div>
}

function Zonas({ r, focar }: { r: ResultadoDaRodada; focar: Focar }) {
  const { t } = useTranslation()
  const deformacao = r.zonas_grandeza?.startsWith("deformacao")
  const unidade = deformacao ? "%" : "MPa", casas = deformacao ? 3 : 1
  return <div className="space-y-4">
    <section className="space-y-1">
      <h3 className="font-medium">{t("fea.zonesTitle")}</h3>
      {r.zonas_limite == null ? <p className="text-muted">{t("fea.zonesNeed")}</p> : <>
        <p className="text-muted">{t("fea.zonesSummary", {
          total: numero(r.zonas_total ?? 0, 0), n: numero(r.zonas_n ?? 0, 0), limite: `${numero(r.zonas_limite, casas)} ${unidade}`, campo: t(`fea.q.${r.zonas_grandeza}`),
        })}</p>
        {!!r.zonas?.length && <TabelaProjeto colunas={["#", "fea.col.points", "fea.col.max2", "fea.col.center", "fea.col.box", ""]}
          linhas={r.zonas.map((z, i) => [i + 1, numero(z.n, 0), `${numero(z.maximo, casas)} ${unidade}`, trio(z.centro, "; "), trio(z.caixa_mm),
            <Ver key="b" ir={() => focar(z.centro, Math.max(...z.caixa_mm, 5) * 1.2)} />])} />}
      </>}
    </section>
    {!!r.medidas?.length && <section className="space-y-1">
      <h3 className="font-medium">{t("fea.measures")}</h3>
      <TabelaProjeto colunas={["fea.col.measure", "fea.col.axis", "fea.col.from", "fea.col.to", "fea.col.value"]}
        linhas={r.medidas.map((m) => [m.nome, m.eixo, numero(m.de_mm, 2), numero(m.ate_mm, 2), <b key="v" className="tabular-nums">{numero(m.valor_mm, 2)}</b>])} />
    </section>}
    {!!r.simetria?.length && <section className="space-y-1">
      <h3 className="font-medium">{t("fea.symmetry")}</h3>
      <p className="text-muted">{t("fea.symmetryHelp")}</p>
      <TabelaProjeto colunas={["fea.col.axis", "fea.col.plane", "fea.col.pairs", "fea.col.median", "P90 (%)"]}
        linhas={r.simetria.map((x) => [x.eixo, numero(x.plano_mm, 2), x.pares, numero(x.diferenca_mediana_pct, 1), numero(x.diferenca_p90_pct, 1)])} />
    </section>}
  </div>
}

function Campos({ r, focar }: { r: ResultadoDaRodada; focar: Focar }) {
  const { t } = useTranslation()
  const vm = r.campos?.find((c) => c.grandeza === "tensao_vm" && c.etapa === r.etapa_avaliada) ?? r.campos?.[0]
  return <div className="grid items-start gap-4 @4xl:grid-cols-2">
    <section className="space-y-1"><h3 className="font-medium">{t("fea.allFields")}</h3>
      <TabelaProjeto colunas={["fea.field", "fea.step", "n", "fea.col.min", "fea.col.mean2", "P95", "P99", "fea.col.max2"]}
        linhas={(r.campos ?? []).map((c) => {
          const v = (x: number) => valorDoCampo(x, c.grandeza)
          return [`${t(`fea.q.${c.grandeza}`)}${c.unidade ? ` (${c.unidade === "ciclos" ? t("fea.fat.unit.ciclos") : c.unidade})` : ""}`, c.etapa ?? "—", numero(c.estatistica.n, 0), v(c.estatistica.minimo), v(c.estatistica.media),
            v(c.estatistica.p95), v(c.estatistica.p99), <b key="m">{v(c.estatistica.maximo)}</b>]
        })} /></section>
    {vm && <section className="space-y-1"><h3 className="font-medium">{t("fea.worst", { campo: t(`fea.q.${vm.grandeza}`) })}</h3>
      <TabelaProjeto colunas={["#", "fea.col.id", "fea.col.value2", "X", "Y", "Z", "fea.col.face", ""]}
        linhas={(vm.piores ?? []).map((p, i) => [i + 1, p.id, `${valorDoCampo(p.valor, vm.grandeza)} ${vm.unidade}`, ...p.ponto.map((x) => numero(x, 2)),
          p.face || "—", <Ver key="b" ir={() => focar(p.ponto)} />])} /></section>}
  </div>
}

/** O estudo de fadiga feito no SolidWorks: o que ele deu, com que método, e o que falta para aceitar. */
function Fadiga({ f, justificada, focar, ver }: { f: FadigaDoSolid; justificada: boolean; focar: Focar; ver: (g: Grandeza) => void }) {
  const { t } = useTranslation()
  const c = f.conferencia, o = f.opcoes
  const extremo = (g: Grandeza, p: FadigaDoSolid["vida"], texto: (v: number) => string) => p ? [[
    t(`fea.fat.worst.${g}`), <b key="v" className="whitespace-nowrap tabular-nums">{texto(p.valor)}</b>,
    [t("fea.links.node", { no: p.no }), p.componente].filter(Boolean).join(" · "),
    p.ponto ? <Ver key="b" ir={() => { ver(g); focar(p.ponto!) }} /> : "",
  ]] : []
  const extremos = [
    ...extremo("fadiga_vida", f.vida, (v) => `${f.vida_no_teto ? "≥ " : ""}${ciclos(v)} ${t(`fea.fat.unit.${f.unidade_da_vida}`)}`),
    ...extremo("fadiga_dano", f.dano, (v) => porcento(v)), ...extremo("fadiga_fator", f.fator, (v) => numero(v, 2)),
  ]
  const metodo = o ? [
    o.tensao && t(`fea.fat.stress.${o.tensao}`), o.media && t(`fea.fat.mean.${o.media}`), o.kf != null && `Kf = ${numero(o.kf, 2)}`,
    o.vida_infinita && t("fea.fat.infinite", { n: ciclos(o.vida_infinita) }), o.interacao && (f.eventos?.length ?? 0) > 1 && t(`fea.fat.interaction.${o.interacao}`),
  ].filter(Boolean).join(" · ") : ""
  return <section className="space-y-3" aria-label={f.estudo}>
    <div className="space-y-0.5">
      <h3 className="font-medium">{f.estudo} · <EstadoDaFadiga f={f} justificada={justificada} /></h3>
      <p>{f.substituicao}</p>
      <p className="text-muted">{f.texto}</p>
      {f.proxima_acao && <p className="text-accent"><b className="font-medium">{t("fea.nextAction")}</b> {f.proxima_acao}</p>}
    </div>
    <div className="grid items-start gap-4 @4xl:grid-cols-2">
      <div className="space-y-3">
        <CurvaSN f={f} />
        {(f.curvas ?? []).filter((x) => !x.ciclos?.length && x.origem).map((x) => <p key={x.material} className="text-muted">
          {t("fea.fat.standardCurve", { material: x.material, origem: t(`fea.fat.source.${x.origem}`) })}</p>)}
      </div>
      <div className="space-y-3">
        {!!f.ressalvas?.length && <div className="space-y-1"><h4 className="font-medium text-warn">{t("fea.fat.caveats")}</h4>
          <ul className="list-disc space-y-1 pl-4">{f.ressalvas.map((x) => <li key={x.codigo}>{x.texto}</li>)}</ul>
          <Resolver destino="escopo" campo="justificativa_da_fadiga" chave="" /></div>}
        <TabelaProjeto colunas={["fea.fat.result", "fea.col.value2", "fea.fat.where", ""]} linhas={extremos} />
        {metodo && <p><span className="text-muted">{t("fea.fat.method")}</span> {metodo}</p>}
        {!!f.eventos?.length && <TabelaProjeto colunas={["fea.fat.event", "fea.fat.loading", "R", "fea.fat.cycles", "fea.fat.studies"]}
          linhas={f.eventos.map((e) => [e.nome, e.tipo ? t(`fea.fat.type.${e.tipo}`) : "—", numero(e.R, 2),
            e.ciclos ? ciclos(e.ciclos) : e.repeticoes ? t("fea.fat.repeats", { n: ciclos(e.repeticoes) }) : "—",
            (e.estudos ?? []).map((x) => [x.estudo, x.etapa && `${t("fea.step").toLowerCase()} ${x.etapa}`, x.escala != null && `× ${numero(x.escala, 2)}`]
              .filter(Boolean).join(", ")).join("; ") || "—"])} />}
        {c ? <div className="space-y-1"><h4 className="font-medium">{t("fea.fat.check")}</h4>
          <TabelaProjeto colunas={["σa (MPa)", "σm (MPa)", "fea.fat.onCurve", "fea.fat.fromLife", "fea.col.status"]}
            linhas={[[numero(c.sigma_a_MPa, 1), numero(c.sigma_m_MPa, 1), numero(c.sigma_eq_MPa, 1), numero(c.sigma_da_curva_MPa, 1),
              <b key="s" className={c.confere ? "text-ok" : "text-warn"}>{t(c.confere ? "fea.fat.matches" : "fea.fat.differs")}</b>]]} />
          <p className="text-muted">{t("fea.fat.checkHelp")}</p></div>
          : f.sem_conferencia && <p className="text-muted">{t("fea.fat.noCheck", { motivo: f.sem_conferencia })}</p>}
        {f.avisos?.map((a) => <p key={a} className="text-warn">{a}</p>)}
      </div>
    </div>
  </section>
}

function PontoCritico({ m, focar }: { m: NonNullable<ResultadoDaRodada["mohr"]>; focar: Focar }) {
  const { t } = useTranslation()
  const tensor = [["SX", m.sx], ["SY", m.sy], ["SZ", m.sz], ["TXY", m.txy], ["TYZ", m.tyz], ["TXZ", m.txz]] as const
  return <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
    <Mohr m={m} />
    <div className="space-y-2">
      <p className="font-medium">{t(`fea.state.${m.estado}`)}</p>
      <p>{t("fea.criticalAt", { id: m.no, ponto: trio(m.ponto, "; ") })} <Ver ir={() => focar(m.ponto)} /></p>
      <TabelaProjeto colunas={["fea.col.component", "MPa"]} linhas={[
        ...tensor.flatMap(([nome, v]) => v != null ? [[nome, numero(v, 1)]] : []),
        ["P1", numero(m.p1, 1)], ["P2", numero(m.p2, 1)], ["P3", numero(m.p3, 1)], [t("fea.maxShear"), numero(m.cisalhamento_maximo, 1)],
        [t("fea.vonMisesFromPrincipals"), numero(m.von_mises, 1)], [t("fea.vonMisesFromFile"), numero(m.von_mises_do_arquivo, 1)],
      ]} />
      {m.triaxialidade != null && <p className="text-muted">{t("fea.triaxiality", { valor: numero(m.triaxialidade, 2) })}</p>}
    </div>
  </div>
}

function Bloco({ titulo, ajuda, children }: { titulo: string; ajuda?: string; children: ReactNode }) {
  const { t } = useTranslation()
  return <section className="min-w-0 space-y-1"><h3 className="font-medium">{t(titulo)}</h3>{ajuda && <p className="text-muted">{t(ajuda)}</p>}{children}</section>
}

const faixa = (a: number | null | undefined, b: number | null | undefined) => a == null && b == null ? "—"
  : a == null || b == null ? `${b == null ? "≥" : "≤"} ${porcento(a ?? b, 2)}` : Math.abs(b - a) < 0.005 ? porcento(b, 2) : `${numero(a, 2)} – ${porcento(b, 2)}`

/** Cada peça na etapa avaliada, e o que a subida da carga e os ciclos deixaram. */
function Pecas({ r, unidade, verRegime }: { r: ResultadoDaRodada; unidade: string; verRegime: () => void }) {
  const { t } = useTranslation()
  const pecas = r.pecas ?? [], ciclos = r.ciclos ?? []
  const noPonto = ciclos.filter((c) => c.ponto != null)
  const deformacao = (v: number | null | undefined) => porcento(v, 3), mm = (v: number | null | undefined) => numero(v, 3)
  const carga = (v: number | null | undefined) => v == null ? "—" : `${numero(v, 2)} ${unidade}`
  return <div className="space-y-4">
    <Bloco titulo="fea.partResults" ajuda="fea.partResultsHelp">
      <TabelaProjeto colunas={["fea.part", "fea.material", "fea.partFy", "fea.col.max", "fea.ofYield", "fea.q.deformacao_total", "fea.q.deformacao_plastica", "fea.col.displacement", "fea.yieldLoad"]}
        linhas={pecas.map((p) => {
          const i = p.etapas.findIndex((e) => (e ?? null) === (r.etapa_avaliada ?? null)), sigma = p.tensao_MPa[i]
          const passa = sigma != null && p.fy_MPa != null && sigma > p.fy_MPa
          return [
            <span key="n" className="font-medium">{p.nome || t("fea.wholeModel")}{!p.verificada && <em className="block font-normal text-muted">{t("fea.auxiliary")}</em>}</span>,
            p.material || "—", numero(p.fy_MPa, 0), <b key="s">{numero(sigma, 1)}</b>,
            <span key="f" className={passa && p.verificada ? "text-warn" : undefined}>{sigma != null && p.fy_MPa ? porcento(100 * sigma / p.fy_MPa, 0) : "—"}</span>,
            deformacao(p.deformacao_pct[i]), p.elastica ? t("fea.partElastic") : faixa(p.plastica_min_pct[i], p.plastica_max_pct[i]), mm(p.deslocamento_mm[i]),
            p.carga_do_escoamento == null ? "—" : `${p.escoou_antes ? "< " : ""}${carga(p.carga_do_escoamento)}`,
          ]
        })} />
    </Bloco>
    {ciclos.length > 0 && <Bloco titulo="fea.cyclesTitle">
      <p className="text-muted">{t("fea.cyclesHelp", { peca: r.peca_dos_ciclos || t("fea.wholeModel") })}</p>
      <TabelaProjeto colunas={["#", "fea.cyclePeak", "fea.cycleUnload", "fea.strainAtPeak", "fea.strainLeft", "fea.displacementAtPeak", "fea.displacementLeft", "fea.stressLeft", "fea.stressRange", "fea.strainRange", "fea.life"]}
        linhas={ciclos.map((c, i) => [i + 1, <span key="p" className="whitespace-nowrap">{c.pico} ({carga(c.carga_do_pico)})</span>,
          c.alivio == null ? "—" : <span key="a" className="whitespace-nowrap">{c.alivio} ({carga(c.carga_do_alivio)})</span>,
          deformacao(c.deformacao_no_pico_pct), <b key="r">{deformacao(c.deformacao_residual_pct)}</b>, mm(c.deslocamento_no_pico_mm), mm(c.deslocamento_residual_mm),
          numero(c.tensao_residual_MPa, 1), numero(c.faixa_de_tensao_MPa, 1), deformacao(c.faixa_de_deformacao_pct),
          c.vida_em_ciclos == null ? "—" : c.vida_em_ciclos >= 1e6 ? "> 10⁶" : numero(c.vida_em_ciclos, 0)])} />
      <p className="text-muted">{t("fea.lifeHelp")}</p>
    </Bloco>}
    {noPonto.length > 0 && <Bloco titulo="fea.backAndStayed" ajuda="fea.backAndStayedHelp">
      <TabelaProjeto colunas={["fea.col.peak", "fea.col.relief", "fea.col.element", "fea.col.atPeak", "fea.col.cameBack", "fea.col.stayed"]}
        linhas={noPonto.map((c) => [`${c.pico} (${carga(c.carga_do_pico)})`, c.alivio ?? "—", c.ponto, deformacao(c.ponto_no_pico_pct),
          (c.ponto_ficou_pct ?? 0) > (c.ponto_no_pico_pct ?? 0) ? <span key="v" className="text-warn">{t("fea.notRecovered")}</span> : deformacao(c.ponto_voltou_pct),
          <b key="f">{deformacao(c.ponto_ficou_pct)}</b>])} />
    </Bloco>}
    {r.regime && <Bloco titulo="fea.regimeTitle" ajuda="fea.regimeHelp">
      <p>{t("fea.regimeSteps", { carga: carga(r.regime.carga), p1: r.regime.picos[0], a1: r.regime.alivios[0], p2: r.regime.picos[1], a2: r.regime.alivios[1] })}{" "}
        <Botao className="!h-6 !px-2" onClick={verRegime}>{t("fea.seeIn3d")}</Botao></p>
      <TabelaProjeto colunas={["fea.part", "fea.col.elements", "fea.regime.0", "fea.regime.1", "fea.regime.2", "fea.regime.3", "fea.col.added"]}
        linhas={(r.regime.pecas ?? []).map((p) => [p.nome || t("fea.wholeModel"), numero(p.n, 0), porcento(p.elastico_pct, 1), porcento(p.acomodou_pct, 1),
          <span key="a" className={p.alterna_pct ? "text-warn" : undefined}>{porcento(p.alterna_pct, 1)}</span>,
          <b key="s" className={p.acumula_pct ? "text-err" : undefined}>{porcento(p.acumula_pct, 1)}</b>, deformacao(p.somada_max_pct)])} />
    </Bloco>}
    <PecasNoTempo r={r} unidade={unidade} />
  </div>
}

/** C1 a C7: o quadro, a abertura da boca, a curva do método TES, os pinos e o giro livre da porca. */
function DoProjeto({ r, estudo, unidade }: { r: ResultadoDaRodada; estudo: Estudo; unidade: string }) {
  const { t } = useTranslation()
  const p = estudo.projeto
  const rodada = estudo.rodadas.find((x) => x.chave === r.chave)
  const bocas = r.aberturas_da_boca ?? [], pinos = r.pinos ?? []
  const etapas = [...new Set(bocas.flatMap((a) => a.etapas.map((e) => e ?? null)))]
  const fase = new Map((r.evolucao ?? []).map((e) => [e.etapa ?? null, e] as const))
  const c5 = r.verificacoes?.find((v) => v.codigo === "c5" && v.capacidade)
  const cantos = p.entre_cantos_mm, b0 = p.boca_inicial_mm
  const giros = cantos && b0 && b0 < cantos ? ([
    [b0, "inicial"], ...(c5 ? [[b0 + (cantos - b0) / c5.capacidade!, "nominal"] as const] : []), [b0 + p.abertura_residual_mm, "c2"], [b0 + (cantos - b0) / p.engajamento_minimo, "c5"],
  ] as const).slice().sort((x, y) => x[0] - y[0]) : []
  return <div className="space-y-4">
    <p className="text-muted">{t("fea.proj.help")}</p>
    <Verificacoes r={r} so={DO_PROJETO} />
    {!bocas.length && <p className="text-warn">{t("fea.proj.noPairs")}</p>}
    <Suspense fallback={<p role="status" className="text-muted">{t("fea.updating")}</p>}>
      <Boca r={r} unidade={unidade} sobrecarga={p.sobrecarga ?? rodada?.carga_de_verificacao ?? null} />
    </Suspense>
    {r.tes && <p className="text-muted">{t("fea.proj.tesHelp", { k: numero(r.tes.rigidez, 2), u: unidade, origem: numero(r.tes.origem_mm, 3) })}</p>}
    <div className="grid items-start gap-4 @4xl:grid-cols-2">
      {bocas.length > 0 && <Bloco titulo="fea.proj.openingTitle" ajuda="fea.proj.openingHelp">
        <TabelaProjeto colunas={["fea.step", "fea.load", "fea.phase", ...bocas.map((a) => `${a.nome} (${a.e} → ${a.d})`)]}
          linhas={etapas.map((e) => {
            const x = fase.get(e)
            return [e ?? "—", x?.carga != null ? `${numero(x.carga, 2)} ${unidade}` : "—", t(`fea.phase.${x?.fase ?? "carga"}`),
              ...bocas.map((a) => { const i = a.etapas.findIndex((y) => (y ?? null) === e); return i < 0 ? "—" : <span key={a.nome} className="tabular-nums">{numero(a.abertura_mm[i], 3)}</span> })]
          })} />
      </Bloco>}
      {giros.length > 0 && <Bloco titulo="fea.proj.turnTitle" ajuda="fea.proj.turnHelp">
        <TabelaProjeto colunas={["fea.proj.jawCol", "fea.proj.turn", "fea.col.detail"]}
          linhas={giros.map(([b, quem]) => [numero(b, 2), `${numero(giroLivre(b, cantos!), 2)}°`, t(`fea.proj.turn.${quem}`)])} />
      </Bloco>}
    </div>
    {pinos.length > 0 && <Bloco titulo="fea.proj.pinsTitle" ajuda="fea.proj.pinsHelp">
      <TabelaProjeto colunas={["fea.col.connector", "fea.step", "fea.load", "fea.proj.factor", "fea.shearUnit", "fea.axialUnit", "M (kN·m)", "M/MRd", "V/VRd", "fea.proj.combined"]}
        linhas={pinos.map((x) => [x.nome, x.etapa, x.carga != null ? `${numero(x.carga, 2)} ${unidade}` : "—", numero(x.fator, 2), numero(x.cortante_kN, 2),
          numero(x.axial_kN, 2), numero(x.fletor_kNm, 3), numero(x.flexao, 2), numero(x.cisalhamento, 2),
          <b key="c" className={x.combinada > 1 ? "text-err" : undefined}>{numero(x.combinada, 2)}</b>])} />
    </Bloco>}
  </div>
}

/** Membrana, flexão e pico em cada linha na espessura. */
function Linearizacao({ r }: { r: ResultadoDaRodada }) {
  const { t } = useTranslation()
  const linhas = r.linearizacoes ?? []
  const mpa = (v: number | null | undefined) => numero(v, 1)
  return <div className="space-y-4">
    <p className="text-muted">{t("fea.lin.tabHelp")}</p>
    <TabelaProjeto colunas={["fea.col.name", "fea.lin.nodes", "fea.step", "fea.lin.thickness", "fea.lin.coverage", "σm (MPa)", "σb (MPa)", "σm+b (MPa)", "fea.lin.peak", "fea.lin.totalMax"]}
      linhas={linhas.map((x) => [<span key="n" className="font-medium">{x.nome}</span>, `${x.inicio} → ${x.fim}`, x.etapa ?? "—", numero(x.espessura_mm, 2),
        <span key="c" className={x.avaliada ? undefined : "text-warn"}>{porcento(x.cobertura_pct, 0)}</span>,
        mpa(x.membrana_MPa), mpa(x.flexao_MPa), <b key="mb">{mpa(x.membrana_flexao_MPa)}</b>, mpa(x.pico_MPa), mpa(x.total_max_MPa)])} />
    {linhas.filter((x) => !x.avaliada).map((x) => <p key={x.nome} className="text-warn"><b className="font-medium">{x.nome}:</b> {x.motivo}</p>)}
    <Suspense fallback={<p role="status" className="text-muted">{t("fea.updating")}</p>}>
      <div className="grid gap-3 @3xl:grid-cols-2">{linhas.filter((x) => x.avaliada).map((x) => <Linearizada key={x.nome} x={x} />)}</div>
    </Suspense>
  </div>
}

/** Cargas, vínculos e contatos como estão no estudo. */
function DoEstudo({ s }: { s: NonNullable<ResultadoDaRodada["solver"]> }) {
  const { t } = useTranslation()
  const { cargas = [], vinculos = [], interacoes = [], qualidade: q } = s
  const curva = (c: [number, number][] | undefined) => c?.length ? c.map(([tempo, k]) => `${numero(tempo, 2)} s: ${numero(100 * k, 0)} %`).join(" · ") : "—"
  const valor = (c: (typeof cargas)[number]) => c.tipo === "torque" ? `${numero((c.valor ?? 0) / 1000, 3)} kN·m` : c.tipo === "pressao" ? `${numero((c.valor ?? 0) / 1e6, 3)} MPa`
    : c.tipo === "gravidade" ? `${numero(c.valor, 2)} m/s²` : `${numero((c.valor ?? 0) / 1000, 3)} kN`
  return <div className="grid items-start gap-4 @4xl:grid-cols-2">
    {cargas.length > 0 && <Bloco titulo="fea.studyLoads"><TabelaProjeto colunas={["fea.col.name", "fea.load", "fea.parts", "fea.loadCurve"]}
      linhas={cargas.map((c) => [c.nome, valor(c), c.pecas || "—", curva(c.curva)])} /></Bloco>}
    {vinculos.length > 0 && <Bloco titulo="fea.studyFixtures"><TabelaProjeto colunas={["fea.col.name", "fea.col.kind", "fea.parts", "fea.imposed"]}
      linhas={vinculos.map((v) => {
        const empurra = v.imposto_mm?.some((x) => !!x)
        return [v.nome, v.tipo, v.pecas || "—", <span key="i" className={empurra ? "font-medium text-warn" : undefined}>{(v.imposto_mm ?? []).flatMap((x, i) =>
          x == null ? [] : [`${v.direcoes?.[i] ?? i + 1}: ${numero(x, 3)} mm`]).join(" · ") || "—"}</span>]
      })} /></Bloco>}
    {interacoes.length > 0 && <Bloco titulo="fea.studyContacts"><TabelaProjeto colunas={["fea.col.name", "fea.col.kind", "fea.frictionFactor"]}
      linhas={interacoes.map((x) => [x.nome, x.tipo, x.atrito == null ? "—" : numero(x.atrito, 2)])} /></Bloco>}
    {q && <Bloco titulo="fea.meshQuality"><p>{t("fea.meshQualityText", { bons: numero(q.ate_3_pct, 1), ruins: numero(q.acima_de_10_pct, 1), pior: numero(q.pior_razao, 1) })}
      {q.pior_jacobiano != null && ` ${t("fea.meshJacobian", { valor: numero(q.pior_jacobiano, 1) })}`}</p></Bloco>}
  </div>
}

function Forcas({ r, unidade, focar }: { r: ResultadoDaRodada; unidade: string; focar: Focar }) {
  const { reacoes = [], apoios = [], contatos = [], conectores = [] } = r.solver ?? {}
  const kN = (v: number | null | undefined) => v == null ? "—" : numero(v / 1000, 3)
  // Em malha sólida o momento da reação vem zerado; o que interessa é o momento em torno do eixo do torque.
  const temMomento = reacoes.some((x) => !!x.momento_total_Nm), naCarga = reacoes.some((x) => x.na_carga != null)
  const daEtapa = apoios.filter((a) => (a.etapa ?? null) === (r.etapa_avaliada ?? null))
  return <div className="space-y-4">
    {r.solver && <DoEstudo s={r.solver} />}
    <div className="grid items-start gap-4 @4xl:grid-cols-2">
      {reacoes.length > 0 && <Bloco titulo="fea.reactions" ajuda="fea.reactionsHelp">
        <TabelaProjeto colunas={["fea.step", "Fx (kN)", "Fy (kN)", "Fz (kN)", "F (kN)", ...(temMomento ? ["M (kN·m)"] : []), ...(naCarga ? ["fea.onLoad"] : [])]}
          linhas={reacoes.map((x) => [x.etapa ?? "—", ...x.forca_N.map(kN), <b key="f">{kN(x.forca_total_N)}</b>,
            ...(temMomento ? [kN(x.momento_total_Nm)] : []), ...(naCarga ? [<b key="c">{kN(x.na_carga)}</b>] : [])])} /></Bloco>}
      {daEtapa.length > 0 && <Bloco titulo="fea.supportsTitle" ajuda="fea.supportsHelp">
        <TabelaProjeto colunas={["#", "fea.nodes", "fea.col.center", "Fx (kN)", "Fy (kN)", "Fz (kN)", "F (kN)", "fea.col.share", ""]}
          linhas={daEtapa.map((a, i) => [i + 1, a.n, trio(a.centro, "; "), ...a.forca_N.map(kN), <b key="f">{kN(a.forca_total_N)}</b>, porcento(a.parte_pct, 1),
            <Ver key="b" ir={() => focar(a.centro, 20)} />])} /></Bloco>}
      {contatos.length > 0 && <Bloco titulo="fea.contacts">
        <TabelaProjeto colunas={["fea.step", "fea.col.face", "fea.normalForce", "fea.friction", "fea.col.share"]}
          linhas={contatos.map((c) => [c.etapa ?? "—", c.nome, kN(c.normal_N), kN(c.atrito_N), porcento(c.parte_pct, 1)])} /></Bloco>}
      {conectores.length > 0 && <Bloco titulo="fea.connectors">
        <TabelaProjeto colunas={["fea.step", "fea.col.connector", "fea.shearUnit", "fea.axialUnit", "fea.bendingUnit", "fea.torqueUnit"]}
          linhas={conectores.map((c) => [c.etapa ?? "—", c.nome, kN(c.cortante_N), kN(c.axial_N), numero(c.fletor_Nm, 1), numero(c.torque_Nm, 1)])} /></Bloco>}
    </div>
    {conectores.length > 0 && <Conectores r={r} unidade={unidade} />}
    <ParafusosParaJuntas r={r} />
  </div>
}

function Etapas({ r, resultado, unidade, fy }: { r: ResultadoDaRodada; resultado: Resultado; unidade: string; fy: number | null }) {
  const { t } = useTranslation()
  const fase = new Map((r.evolucao ?? []).map((e) => [e.etapa ?? null, e.fase] as const))
  return <div className="space-y-4">
    <Evolucao r={r} unidade={unidade} fy={fy} />
    {!!r.aberturas?.length && <Bloco titulo="fea.openings" ajuda="fea.openingsHelp">
      <TabelaProjeto colunas={["fea.col.facePair", "fea.col.distance", "fea.step", "fea.phase", "fea.col.opening"]}
        linhas={r.aberturas.flatMap((a) => a.etapas.map((e, i) => [a.nome, numero(a.distancia_mm, 2), e ?? "—", t(`fea.phase.${fase.get(e ?? null) ?? "carga"}`),
          <b key="v">{numero(a.variacao_mm[i], 4)}</b>]))} />
    </Bloco>}
    <Convergencia resultado={resultado} />
    {!!resultado.convergencia?.resultados?.length && (resultado.convergencia.malhas?.length ?? 0) > 1 && <section className="space-y-1">
      <h3 className="font-medium">{t("fea.mesh.table")}</h3>
      <TabelaProjeto colunas={["fea.mesh.regionCol", "fea.mesh.measure", ...(resultado.convergencia.malhas ?? []).map((m) => `h = ${numero(m.h_mm, 2)} mm`), "p", "fea.mesh.extrapolated", "GCI", "fea.col.status"]}
        linhas={resultado.convergencia.resultados.map((x) => [x.regiao, t(x.grandeza === "maximo" ? "fea.mesh.max" : "fea.mesh.mean"),
          ...x.valores.map((v, i) => <span key={i} className="tabular-nums">{numero(v, 1)}</span>), numero(x.ordem_p, 2), numero(x.extrapolado, 1),
          porcento(x.gci_fino_pct, 2), <span key="c" className={x.comportamento === "diverge" ? "text-err" : x.atende ? "text-ok" : "text-warn"}>{t(`fea.mesh.behavior.${x.comportamento}`)}</span>])} />
      {[...(resultado.convergencia.avisos ?? []), ...new Set(resultado.convergencia.resultados.flatMap((x) => x.avisos ?? []))].map((a) => <p key={a} className="text-warn">{a}</p>)}
    </section>}
    {(resultado.comparacao?.length ?? 0) > 1 && <section className="space-y-1">
      <h3 className="font-medium">{t("fea.comparison")}</h3>
      <TabelaProjeto colunas={["fea.run", "fea.step", "fea.load", "fea.col.mean", "P95 (MPa)", "fea.col.max", "fea.q.deformacao_total", "fea.minFos", "fea.elementSize", "fea.col.change"]}
        linhas={resultado.comparacao!.map((l) => [l.nome, l.etapa ?? "—", l.carga != null ? `${numero(l.carga, 2)} ${l.unidade_da_carga}` : "—",
          numero(l.media, 1), numero(l.p95, 1), numero(l.tensao_maxima_MPa, 1), porcento(l.deformacao_maxima, 3), numero(l.fos_minimo, 2),
          numero(l.tamanho_do_elemento_mm, 2), l.comparavel ? porcento(l.diferenca_pct, 1) : <span key="m" className="text-muted">{l.motivo || "—"}</span>])} />
    </section>}
  </div>
}

function Lista({ titulo, itens }: { titulo: string; itens: string[] | undefined }) {
  const { t } = useTranslation()
  if (!itens?.length) return null
  return <section className="space-y-1"><h3 className="font-medium">{t(titulo)}</h3>
    <ul className="list-disc space-y-1 pl-5">{itens.map((x) => <li key={x}>{x}</li>)}</ul></section>
}

function Leitura({ r, resultado }: { r: ResultadoDaRodada; resultado: Resultado }) {
  return <div className="grid items-start gap-5 @4xl:grid-cols-2">
    <div className="space-y-4">
      {/* A interpretação é escrita para a rodada principal. */}
      {resultado.principal === r.chave && <Lista titulo="fea.reading" itens={resultado.interpretacao} />}
      <Lista titulo="fea.warnings" itens={r.avisos} />
    </div>
    <div className="space-y-4">
      <Roteiro r={r} />
      <Lista titulo="fea.assumptions" itens={resultado.hipoteses} />
    </div>
  </div>
}

const PRINCIPAIS = ["tensao_vm", "fos", "deformacao_total", "deformacao_plastica", "ures", "pressao_contato", "erro_energia"]

/** Os casos com resposta exata, rodados pela versão no ar: só quando o engenheiro pede. */
function ConferirOPrograma() {
  const { t } = useTranslation()
  const [pedir, setPedir] = useState(false)
  const casos = useQuery({ queryKey: ["fea-referencia"], queryFn: () => pedido<VerificacaoDoPrograma>(`${rota}/reference`, "GET"), enabled: pedir, staleTime: Infinity })
  const v = casos.data
  return <section className="space-y-1.5">
    <h3 className="font-medium">{t("fea.ref.title")}</h3>
    <p className="text-muted">{t("fea.ref.help")}</p>
    {!v && <Botao className="!h-7" disabled={casos.isFetching} onClick={() => setPedir(true)}>{t(casos.isFetching ? "fea.ref.running" : "fea.ref.run")}</Botao>}
    {casos.isError && <p className="text-err">{t("fea.ref.error")}</p>}
    {v && <>
      <p className={v.atende ? "text-ok" : "text-err"}>{t(v.atende ? "fea.ref.ok" : "fea.ref.fail", { n: v.casos.length, regras: v.revisao_das_regras })}</p>
      <TabelaProjeto colunas={["fea.ref.case", "fea.ref.item", "fea.ref.expected", "fea.ref.obtained", "fea.ref.tolerance", "fea.col.status"]}
        linhas={v.casos.flatMap((c) => [
          ...(c.itens ?? []).map((x, j) => [j === 0 ? <span key="c" title={c.referencia}>{c.nome}</span> : "", <span key="o" title={x.conta}>{x.o_que}</span>,
            x.esperado, x.obtido, x.tolerancia || t("fea.ref.equal"),
            <span key="s" className={x.atende ? "text-ok" : "text-err"}>{t(x.atende ? "fea.ref.meets" : "fea.ref.fails")}</span>]),
          ...(c.erro ? [[c.nome, c.erro, "", "", "", <span key="s" className="text-err">{t("fea.ref.fails")}</span>]] : []),
        ])} />
      {v.casos.every((c) => c.origem === "sintetico") && <p className="text-muted">{t("fea.ref.synthetic")}</p>}
    </>}
  </section>
}

/** Cada arquivo com a unidade que trazia e a que foi usada, e a cobertura por grandeza e etapa. */
function Inventario({ r }: { r: ResultadoDaRodada }) {
  const { t } = useTranslation()
  const familia = (g: string) => g.startsWith("tensao_") || g === "pressao_contato" ? t("fea.inv.stresses")
    : g.startsWith("deformacao_") ? t("fea.inv.strains") : ["ux", "uy", "uz", "ures"].includes(g) ? t("fea.inv.displacements") : t(`fea.q.${g}`)
  const unidades = (x: NonNullable<ResultadoDaRodada["inventario"]>[number]) => {
    const grupos = new Map<string, number>()
    ;(x.grandezas ?? []).forEach((g, i) => { const k = `${familia(g)}\u0000${x.unidades?.[i] ?? ""}`; grupos.set(k, (grupos.get(k) ?? 0) + 1) })
    return [...grupos].map(([k, n]) => { const [f, u] = k.split("\u0000"); return `${f}${n > 1 ? ` (${n})` : ""}: ${u}` }).join("; ")
  }
  const c = r.cobertura
  const principais = (c?.grandezas ?? []).map((g, i) => [g, c!.pontos?.[i] ?? []] as const).filter(([g]) => PRINCIPAIS.includes(g))
  return <div className="space-y-3">
    {c && <section className="space-y-1">
      <h3 className="font-medium">{t("fea.inv.coverage")}</h3>
      {c.superficie_coberta_pct != null && <p className={c.superficie_coberta_pct < 80 ? "text-warn" : undefined}>
        {t("fea.inv.surface", { pct: porcento(c.superficie_coberta_pct, 0) })}</p>}
      {c.avisos?.filter((a) => !a.startsWith("O CSV de tensão")).map((a) => <p key={a} className="text-warn">{a}</p>)}
      {principais.length > 0 && (c.etapas?.length ?? 0) > 1 && <TabelaProjeto
        colunas={["fea.inv.quantity", ...(c.etapas ?? []).map((e) => e == null ? t("fea.inv.single") : t("fea.inv.step", { n: e }))]}
        linhas={principais.map(([g, linha]) => [t(`fea.q.${g}`), ...linha.map((n, i) => <span key={i} className={cx("tabular-nums", !n && "text-warn")}>{n ? numero(n, 0) : "—"}</span>)])} />}
    </section>}
    <TabelaProjeto colunas={["fea.col.file", "fea.inv.units", "fea.inv.coords", "n"]}
      linhas={(r.inventario ?? []).map((x) => [
        <div key="a" className="min-w-40 [overflow-wrap:anywhere]">{x.arquivo}
          <p className="text-[11px] text-muted">{[...(x.pecas ?? []), x.etapa != null && t("fea.inv.step", { n: x.etapa })].filter(Boolean).map((v) => `${v} · `)}
            <code title={`SHA-256 ${x.sha256}`}>{x.sha256.slice(0, 12)}</code></p>
          {x.corrigido && <em className="block text-muted">{t("fea.inv.corrected")}</em>}</div>,
        <span key="u" className={cx("block max-w-[34rem]", x.unidades?.some((u) => u.endsWith("(assumida)")) && "text-warn")}>
          {unidades(x) || (x.tipo === "stl" ? t("fea.inv.surfaceFile") : x.tipo === "estudo" ? t("fea.inv.studyFile") : "—")}</span>,
        <span key="c" className={x.coordenadas?.endsWith("(assumida)") ? "text-warn" : undefined}>{x.coordenadas || "—"}</span>,
        x.n ? numero(x.n, 0) : "—",
      ])} />
  </div>
}

export function abasDoEstudo({ r, resultado, estudo, arquivos, campo, focar, renomear, verRegime, verFadiga, t }: {
  verRegime: () => void; verFadiga: (qual: Grandeza) => void
  r: ResultadoDaRodada; resultado: Resultado; estudo: Estudo; arquivos: Arquivo[]; campo: CampoAberto | undefined
  focar: Focar; renomear: (chave: string, nome: string) => void; t: TFunction
}): AbaDaTela[] {
  const fy = estudo.material?.fy_MPa ?? r.fy_deduzido_MPa ?? null
  const unidade = estudo.rodadas.find((x) => x.chave === r.chave)?.unidade_da_carga ?? ""
  const s = r.solver
  const forcas = (s?.reacoes?.length ?? 0) + (s?.contatos?.length ?? 0) + (s?.conectores?.length ?? 0) + (s?.cargas?.length ?? 0) + (s?.vinculos?.length ?? 0)
  const espera = <p role="status" className="text-muted">{t("fea.updating")}</p>
  return [
    { id: "verificacoes", titulo: t("fea.tab.checks"), contagem: r.verificacoes?.length, conteudo: <Verificacoes r={r} /> },
    ...(r.verificacoes?.some((v) => DO_PROJETO.includes(v.codigo)) ? [{ id: "projeto", titulo: t("fea.tab.project"),
      contagem: r.verificacoes.filter((v) => DO_PROJETO.includes(v.codigo) && v.status === "FAIL").length || undefined,
      conteudo: <DoProjeto r={r} estudo={estudo} unidade={unidade} /> }] : []),
    { id: "leitura", titulo: t("fea.tab.reading"), contagem: r.roteiro?.length, conteudo: <Leitura r={r} resultado={resultado} /> },
    ...((r.pecas?.length ?? 0) > 1 || r.ciclos?.length ? [{ id: "pecas", titulo: t("fea.tab.parts"), contagem: r.pecas?.length,
      conteudo: <Suspense fallback={espera}><Pecas r={r} unidade={unidade} verRegime={verRegime} /></Suspense> }] : []),
    ...(r.fadigas?.length ? [{ id: "fadiga", titulo: t("fea.tab.fatigue"), contagem: r.fadigas.flatMap((f) => f.ressalvas ?? []).length || undefined,
      conteudo: <Suspense fallback={espera}><div className="space-y-5">{r.fadigas.map((f) => <Fadiga key={f.estudo} f={f} justificada={!!estudo.escopo?.justificativa_da_fadiga?.trim()} focar={focar} ver={verFadiga} />)}</div></Suspense> }] : []),
    { id: "faces", titulo: t("fea.tab.faces"), contagem: r.faces?.length, conteudo: <Faces r={r} estudo={estudo} renomear={renomear} focar={focar} /> },
    { id: "distribuicao", titulo: t("fea.tab.distribution"), conteudo: <Suspense fallback={espera}><Distribuicao r={r} campo={campo} fy={fy} /></Suspense> },
    { id: "zonas", titulo: t("fea.tab.zones"), contagem: r.zonas?.length, conteudo: <Zonas r={r} focar={focar} /> },
    { id: "lei", titulo: t("fea.tab.law"), conteudo: <Suspense fallback={espera}><Lei r={r} fy={fy} /></Suspense> },
    { id: "etapas", titulo: t("fea.tab.steps"), conteudo: <Suspense fallback={espera}><Etapas r={r} resultado={resultado} unidade={unidade} fy={fy} /></Suspense> },
    ...(forcas ? [{ id: "forcas", titulo: t("fea.tab.forces"), contagem: forcas, conteudo: <Suspense fallback={espera}><Forcas r={r} unidade={unidade} focar={focar} /></Suspense> }] : []),
    ...(r.linearizacoes?.length ? [{ id: "linearizacao", titulo: t("fea.tab.linearization"), contagem: r.linearizacoes.length,
      conteudo: <Linearizacao r={r} /> }] : []),
    ...(r.mohr ? [{ id: "mohr", titulo: t("fea.tab.critical"), conteudo: <Suspense fallback={espera}><PontoCritico m={r.mohr} focar={focar} /></Suspense> }] : []),
    { id: "campos", titulo: t("fea.tab.fields"), contagem: r.campos?.length, conteudo: <Campos r={r} focar={focar} /> },
    { id: "arquivos", titulo: t("fea.tab.files"), contagem: r.inventario?.length || arquivos.length, conteudo: <div className="space-y-3">
      {r.inventario?.length ? <Inventario r={r} /> : <TabelaProjeto colunas={["fea.col.file", "fea.col.model", "fea.col.study", "fea.col.plot", "fea.step", "n", "fea.col.date", "SHA-256"]}
        linhas={arquivos.map((a) => [a.nome, a.modelo || "—", a.estudo || "—", a.plotagem || a.tipo, a.etapa ?? "—", a.n, a.data || "—",
          <code key="h" title={a.sha256}>{a.sha256.slice(0, 12)}</code>])} />}
      <Lista titulo="fea.references" itens={resultado.referencias} />
      <p className="text-muted">{Object.values(resultado.motor ?? {}).join(" · ")}</p>
      <ConferirOPrograma />
    </div> },
  ]
}

/** A resposta e as abas. Ao lado da peça, a resposta fica em cima; embaixo dela, à esquerda, com as abas no resto da largura. */
export function PainelDeResultados({ r, pendente, abas, embaixo }: { r: ResultadoDaRodada; pendente: boolean; abas: AbaDaTela[]; embaixo: boolean }) {
  return <div className={cx("flex h-full min-h-0 bg-panel text-[12px]", !embaixo && "flex-col")}>
    <div className={cx("shrink-0 overflow-y-auto border-line", embaixo ? "w-80 border-r" : "max-h-[48%] border-b")}><Cartao r={r} pendente={pendente} /></div>
    <div className="@container min-h-0 min-w-0 flex-1"><Abas abas={abas} /></div>
  </div>
}
