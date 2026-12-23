/**
 * A estrutura metálica passo a passo, da base técnica ao memorial. O servidor diz as etapas, na ordem
 * do trabalho, e a situação de cada uma; aqui elas aparecem em quatro lugares: a página com todas, a
 * lista no painel da esquerda, a faixa no alto de cada ferramenta e o cartão na tela do projeto.
 */
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Check, LayoutList, LockKeyhole, X } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx, TituloDePainel } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { vistaDaFerramenta } from "@/layouts/NavegacaoDeModulos"
import { ErroProjeto, EsperaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { useModulos } from "@/services/consultas"
import { motivoDeBloqueio, motivoDoModulo } from "@/services/liberacao"
import { useEstacao, type Modulo } from "@/stores/workspace"

type Sequencia = Projetos["SequenciaDaEstrutura"]
type Etapa = Omit<Required<Projetos["EtapaDaSequencia"]>, "outras"> & {
  numero: number; nome: string; fazer: string; textos: string[]; vista?: Modulo; motivo: string | null
  outras: { nome: string; vista?: Modulo; quantidade: number }[]
}
type Estado = Etapa["estado"]

export const PAGINA_DA_SEQUENCIA: Modulo = "ferramenta:plataforma/roteiro_projeto"
/** As duas entradas do modelo são a mesma etapa, seja qual for a origem que o projeto usa agora. */
const ENTRADAS: Modulo[] = ["ferramenta:modelo/origem_do_modelo", "ferramenta:modelo/enviar_do_robot"]
const FASES = ["preparar", "cargas", "solidworks", "verificar", "memorial"] as const

/** A sequência do projeto aberto ou, com `id`, a de outro; `null`: nenhuma. */
export function useSequencia(id?: string | null) {
  const { t } = useTranslation()
  const aberto = useEstacao((s) => s.projetoId)
  const projetoId = id === undefined ? aberto : id
  const tela = useEstacao((s) => s.modulo)
  const { data: modulos } = useModulos()
  const liberada = motivoDoModulo(modulos, "modelo") === null
  // Debaixo da chave do projeto: gravar qualquer documento dele atualiza as etapas.
  const consulta = useQuery({
    queryKey: ["projeto", projetoId, "sequencia"], enabled: !!projetoId && liberada,
    queryFn: () => pedido<Sequencia>(`/api/v1/modelo/projects/${projetoId}/sequence`, "GET"),
  })
  const dados = projetoId && liberada ? consulta.data : undefined
  const ferramenta = (idDoModulo: string, id: string) => {
    const modulo = modulos?.find((m) => m.id === idDoModulo)
    const achada = modulo?.ferramentas.find((f) => f.id === id)
    return {
      nome: tituloNoIdioma(achada?.titulo) ?? id, vista: modulo && achada && vistaDaFerramenta(modulo, achada),
      motivo: modulo ? motivoDeBloqueio(modulo) : null,
    }
  }
  const etapas = (dados?.etapas ?? []).map((e, i): Etapa => {
    const chave = e.ferramenta === "enviar_do_robot" ? "modeloRobot"
      : e.id === "plano" && dados?.origem === "Robot" ? "planoRobot" : e.id
    const { vista, motivo } = ferramenta(e.modulo, e.ferramenta)
    return {
      ...e, opcional: !!e.opcional, desatualizada: !!e.desatualizada, detalhes: e.detalhes ?? [], numero: i + 1, vista, motivo,
      nome: t(`model.flow.step.${chave}`), fazer: t(`model.flow.do.${chave}`),
      textos: (e.detalhes ?? []).map((d) => t(`model.flow.${d.chave}`, d.valores ?? {})),
      outras: (e.outras ?? []).map((o) => ({ ...ferramenta(o.modulo, o.ferramenta), quantidade: o.quantidade ?? 0 })),
    }
  })
  return {
    dados, etapas, liberada, projetoId, erro: consulta.error, motivo: motivoDoModulo(modulos, "modelo"),
    atual: etapas.find((e) => e.vista === tela || e.outras.some((o) => o.vista === tela)
      || (e.id === "modelo" && ENTRADAS.includes(tela))),
    proxima: etapas.find((e) => e.id === dados?.proxima),
  }
}

/** O passo a passo está ligado e a tela aberta faz parte dele: as etapas ficam no lugar das ferramentas e do menu do projeto. */
export function useGuiada(sequencia: ReturnType<typeof useSequencia>) {
  const { passoAPasso, modulo } = useEstacao()
  return passoAPasso && !!sequencia.dados && (!!sequencia.atual || modulo === PAGINA_DA_SEQUENCIA)
}

/** Ir a uma etapa por aqui liga o passo a passo: a lista da esquerda passa a ser a das etapas. */
function useAbrirEtapa() {
  const { irPara, definirPassoAPasso } = useEstacao()
  return (vista?: Modulo) => {
    if (!vista) return
    definirPassoAPasso(true)
    irPara(vista)
  }
}

const COR: Record<Estado, string> = {
  ok: "border-ok/50 bg-ok/15 text-ok", atencao: "border-warn/60 bg-warn/15 text-warn",
  erro: "border-err/60 bg-err/15 text-err", pendente: "border-line bg-panel text-muted",
}

/** O número da etapa; concluída, com pendência ou reprovada, o sinal toma o lugar dele. */
function Marca({ etapa, proxima, grande = false }: { etapa: Etapa; proxima?: boolean; grande?: boolean }) {
  const { t } = useTranslation()
  return <span className={cx("relative z-[1] inline-flex shrink-0 items-center justify-center rounded-full border font-semibold tabular-nums",
    grande ? "size-6 text-[11.5px]" : "size-5 text-[10.5px]", COR[etapa.estado],
    proxima && etapa.estado === "pendente" && "!border-accent !bg-accent !text-white")}>
    <span aria-hidden>{etapa.estado === "ok" ? <Check size={12} strokeWidth={3} /> : etapa.estado === "erro"
      ? <X size={12} strokeWidth={3} /> : etapa.estado === "atencao" ? "!" : etapa.numero}</span>
    <span className="sr-only">{t(`model.flow.state.${etapa.estado}`)}</span>
  </span>
}

/** `fim`: o que vai no fim da linha do texto. */
export function Andamento({ dados, fim }: { dados: Pick<Sequencia, "concluidas" | "total">; fim?: ReactNode }) {
  const { t } = useTranslation()
  return <span className="grid gap-1">
    <span className="h-1.5 overflow-hidden rounded-full bg-line/60" role="progressbar" aria-label={t("model.flow.title")}
      aria-valuemin={0} aria-valuemax={dados.total} aria-valuenow={dados.concluidas}>
      <span className="block h-full rounded-full bg-ok transition-[width]" style={{ width: `${(100 * dados.concluidas) / dados.total}%` }} />
    </span>
    <span className="flex gap-2 text-[11px] text-muted"><span className="truncate">{t("model.flow.progress", { feitas: dados.concluidas, total: dados.total })}</span>{fim}</span>
  </span>
}

/** O painel da esquerda no passo a passo: as etapas em ordem, no lugar das ferramentas do módulo. */
export function ListaDaSequencia() {
  const { t } = useTranslation()
  const { dados, etapas, atual, proxima } = useSequencia()
  const tela = useEstacao((s) => s.modulo)
  const abrir = useAbrirEtapa()
  if (!dados) return null
  return <nav aria-label={t("model.flow.title")} className="flex min-h-0 flex-1 flex-col border-t border-line text-[12px]">
    <TituloDePainel titulo={t("model.flow.title")} />
    <div className="space-y-2 border-b border-line px-3 py-2">
      <Andamento dados={dados} />
    </div>
    <div className="min-h-0 overflow-y-auto pb-3">
      <button type="button" aria-current={tela === PAGINA_DA_SEQUENCIA ? "page" : undefined}
        className={cx("flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface",
          tela === PAGINA_DA_SEQUENCIA && "bg-accent-soft text-accent")}
        onClick={() => abrir(PAGINA_DA_SEQUENCIA)}>
        <LayoutList size={14} aria-hidden className="mx-[3px] shrink-0" />{t("model.flow.overview")}
      </button>
      {FASES.map((fase) => {
        const daFase = etapas.filter((e) => e.fase === fase)
        return daFase.length > 0 && <section key={fase} aria-label={t(`model.flow.phase.${fase}`)}>
          <h3 className="px-3 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{t(`model.flow.phase.${fase}`)}</h3>
          <ol>
            {daFase.map((etapa, i) => {
              const aqui = etapa === atual
              const aviso = etapa.estado === "atencao" || etapa.estado === "erro"
              return <li key={etapa.id} className="relative">
                {i < daFase.length - 1 && <span aria-hidden className="absolute top-6 bottom-[-6px] left-[21.5px] w-px bg-line" />}
                <button type="button" disabled={!etapa.vista} title={etapa.motivo ?? (etapa.textos.join(" · ") || undefined)}
                  aria-current={etapa.vista === tela ? "step" : undefined} onClick={() => abrir(etapa.vista)}
                  className={cx("flex w-full items-start gap-2 px-3 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-60",
                    aqui ? "bg-accent-soft" : "hover:bg-surface")}>
                  <Marca etapa={etapa} proxima={etapa === proxima} />
                  <span className="min-w-0 flex-1 pt-px">
                    <span className={cx("flex items-baseline gap-1.5", aqui && "font-semibold text-accent")}>
                      <span className="truncate">{etapa.nome}</span>
                      {etapa.opcional && <span className="ml-auto shrink-0 text-[10px] font-normal text-muted">{t("model.flow.optional")}</span>}
                    </span>
                    {aviso && <span className={cx("block truncate text-[11px]", etapa.estado === "erro" ? "text-err" : "text-warn")}>
                      {etapa.textos.at(-1)}
                    </span>}
                  </span>
                  {etapa.motivo && <LockKeyhole size={12} aria-hidden className="mt-1 shrink-0 text-warn" />}
                </button>
                {aqui && etapa.outras.length > 0 && <ul className="pb-1">
                  {etapa.outras.map((o) => <li key={o.nome}>
                    <button type="button" disabled={!o.vista} aria-current={o.vista === tela ? "page" : undefined}
                      onClick={() => abrir(o.vista)}
                      className={cx("relative flex w-full items-center gap-2 py-1 pr-3 pl-10 text-left text-[11.5px] hover:bg-surface disabled:opacity-60",
                        o.vista === tela ? "text-accent" : "text-muted")}>
                      <span className="truncate">{o.nome}</span>
                      {o.quantidade > 0 && <span className="ml-auto rounded-full bg-surface-2 px-1.5 text-[10px]">{o.quantidade}</span>}
                    </button>
                  </li>)}
                </ul>}
              </li>
            })}
          </ol>
        </section>
      })}
    </div>
  </nav>
}

/** No alto da ferramenta: qual é a etapa, o que fazer nela e o caminho para a anterior e a próxima. */
export function FaixaDaEtapa() {
  const { t } = useTranslation()
  const { etapas, atual } = useSequencia()
  const passoAPasso = useEstacao((s) => s.passoAPasso)
  const abrir = useAbrirEtapa()
  // Os cálculos avulsos (uma placa de base solta, o memorial de uma máquina) só entram na sequência a pedido.
  if (!atual || !(passoAPasso || atual.modulo === "modelo" || atual.modulo === "cargas")) return null
  const anterior = etapas[atual.numero - 2]
  const seguinte = etapas[atual.numero]
  return <section aria-label={t("model.flow.title")} data-testid="faixa-da-etapa"
    className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-3 py-1.5 text-[12px]">
    <Marca etapa={atual} proxima grande />
    <div className="min-w-0 flex-1 leading-snug">
      <p className="truncate">
        <button type="button" className="text-muted hover:text-text hover:underline" onClick={() => abrir(PAGINA_DA_SEQUENCIA)}>
          {t("model.flow.stepOf", { n: atual.numero, total: etapas.length })}
        </button>
        <span className="font-semibold"> · {atual.nome}</span>
        <span className={cx("ml-2", atual.estado === "ok" ? "text-ok" : atual.estado === "erro" ? "text-err"
          : atual.estado === "atencao" ? "text-warn" : "text-muted")}>{atual.textos.join(" · ")}</span>
      </p>
      <p className="truncate text-muted" title={atual.fazer}>{atual.fazer}</p>
    </div>
    <Botao variante="fantasma" disabled={!anterior?.vista} onClick={() => abrir(anterior?.vista)}
      title={anterior?.nome}><ArrowLeft size={14} aria-hidden />{t("model.flow.previous")}</Botao>
    {seguinte && <Botao variante={atual.estado === "ok" || atual.opcional ? "primario" : "normal"} disabled={!seguinte.vista}
      title={seguinte.motivo ?? undefined} onClick={() => abrir(seguinte.vista)}>
      {t("model.flow.next", { nome: seguinte.nome })}<ArrowRight size={14} aria-hidden />
    </Botao>}
  </section>
}

/** Na tela do projeto: em que etapa a estrutura está e o botão para continuar dali. */
export function CartaoDaSequencia() {
  const { t } = useTranslation()
  const { dados, proxima } = useSequencia()
  const abrir = useAbrirEtapa()
  if (!dados || !proxima) return null
  return <section aria-label={t("model.flow.title")}
    className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-line bg-panel px-4 py-3 text-[12px] lg:col-span-2">
    <div className="min-w-60 flex-1 space-y-2">
      <h2 className="text-[13px] font-semibold">{t("model.flow.title")}</h2>
      <Andamento dados={dados} />
    </div>
    <div className="min-w-60 flex-1">
      <p className="font-medium">{proxima.numero}. {proxima.nome}</p>
      <p className="text-muted">{proxima.fazer}</p>
    </div>
    <div className="flex gap-2">
      <Botao onClick={() => abrir(PAGINA_DA_SEQUENCIA)}>{t("model.flow.seeAll")}</Botao>
      <Botao variante="primario" disabled={!proxima.vista} onClick={() => abrir(proxima.vista)}>
        {t("model.flow.continue")}<ArrowRight size={14} aria-hidden />
      </Botao>
    </div>
  </section>
}

/** A página com todas as etapas, uma coluna por fase. */
export function PaginaDaSequencia({ children }: { children?: ReactNode }) {
  const { t } = useTranslation()
  const { dados, etapas, proxima, erro, liberada, motivo, projetoId } = useSequencia()
  const abrir = useAbrirEtapa()
  const fases = FASES.map((fase) => ({ fase, daFase: etapas.filter((e) => e.fase === fase) })).filter((f) => f.daFase.length > 0)
  return <div className="h-full space-y-4 overflow-y-auto p-5 text-[12px]">
    <header className="flex flex-wrap items-center gap-x-8 gap-y-3">
      <div>
        <h1 className="text-lg font-semibold">{t("model.flow.title")}</h1>
        <p className="text-muted">{t(dados?.origem === "Robot" ? "model.flow.introRobot" : "model.flow.intro")}</p>
      </div>
      {dados && <div className="w-72"><Andamento dados={dados} /></div>}
      {proxima && <Botao variante="primario" className="ml-auto h-9 px-4" disabled={!proxima.vista} onClick={() => abrir(proxima.vista)}>
        {t("model.flow.continueAt", { n: proxima.numero, nome: proxima.nome })}<ArrowRight size={15} aria-hidden />
      </Botao>}
    </header>
    {!projetoId ? <EsperaProjeto id={null} /> : !liberada ? <p className="text-warn">{motivo}</p>
      : !dados ? <EsperaProjeto erro={erro} /> : <>
        <div data-testid="sequencia-do-modelo" className={cx("grid items-start gap-3 md:grid-cols-2",
          fases.length > 4 ? "xl:grid-cols-[1fr_1fr_1fr_2fr_1fr]" : "xl:grid-cols-[1fr_1fr_2fr_1fr]")}>
          {fases.map(({ fase, daFase }, i) => <section key={fase} aria-label={t(`model.flow.phase.${fase}`)}
            className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-panel p-2.5">
            <h2 className="flex items-center gap-2 px-1 pb-0.5 text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">
              {t(`model.flow.phase.${fase}`)}
              {i < fases.length - 1 && <ArrowRight size={13} aria-hidden className="ml-auto hidden xl:block" />}
            </h2>
            <ol className={cx("grid gap-2", fase === "verificar" && "xl:grid-cols-2")}>
              {daFase.map((etapa) => <li key={etapa.id} className={cx("rounded-md border bg-bg",
                etapa === proxima ? "border-accent" : "border-line")}>
                <button type="button" disabled={!etapa.vista} title={etapa.motivo ?? undefined} onClick={() => abrir(etapa.vista)}
                  className="flex w-full items-start gap-2.5 rounded-md p-2.5 text-left hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60">
                  <Marca etapa={etapa} proxima={etapa === proxima} grande />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2 pt-0.5">
                      <span className="font-semibold">{etapa.nome}</span>
                      {etapa.opcional && <span className="ml-auto text-[10.5px] text-muted">{t("model.flow.optional")}</span>}
                    </span>
                    <span className="mt-0.5 block text-muted">{etapa.fazer}</span>
                    {etapa.textos.map((linha) => <span key={linha} className={cx("mt-1 block break-words", etapa.estado === "ok" ? "text-ok"
                      : etapa.estado === "atencao" ? "text-warn" : etapa.estado === "erro" ? "text-err" : "text-muted/80")}>{linha}</span>)}
                  </span>
                </button>
                {etapa.outras.length > 0 && <div className="flex flex-wrap gap-1 border-t border-line/60 px-2.5 py-2">
                  {etapa.outras.map((o) => <button key={o.nome} type="button" disabled={!o.vista} onClick={() => abrir(o.vista)}
                    className={cx("rounded border border-line px-1.5 py-0.5 text-[11px] hover:bg-surface hover:text-text disabled:opacity-60",
                      o.quantidade ? "text-text" : "text-muted")}>{o.nome}{o.quantidade > 0 && ` · ${o.quantidade}`}</button>)}
                </div>}
              </li>)}
            </ol>
          </section>)}
        </div>
        <ErroProjeto erro={erro} />
        {children}
      </>}
  </div>
}
