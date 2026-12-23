/** O resumo do projeto: os cálculos dele e a situação de cada um, por onde começar outro e o que falta para entregar. */
import { useQuery } from "@tanstack/react-query"
import { ArrowRight, Download, FilePlus, ListChecks, Pencil, Trash2 } from "lucide-react"
import { useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

import { NomeEditavel, useMenuDeContexto } from "@/components/MenuDeContexto"
import { Botao, BotaoIcone, cx } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { quando } from "@/lib/quando"
import { AREAS, vistaDaArea } from "@/modules/inicio/areas"
import { Selo } from "@/modules/inicio/pecas"
import { CartaoDaSequencia, PAGINA_DA_SEQUENCIA, useSequencia } from "@/modules/modelo/Sequencia"
import { listarRegistros, type Projeto, type ResumoDeDocumento } from "@/services/api"
import { podeExcluir, useApagarDocumento, useApagarProjeto } from "@/services/apagar"
import { useModulos, useProjeto, useRecentes } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useRenomearDocumento } from "@/services/renomear"
import { useNovaMontagem } from "@/stores/novaMontagem"
import { useEstacao } from "@/stores/workspace"

import { Atalho } from "./Atalho"
import { MolduraDoProjeto, Quadro, SECAO } from "./MolduraDoProjeto"
import { ErroProjeto, EsperaProjeto, objeto, texto } from "./ProjetoUI"
import { abrirDocumentoDoProjeto, usePainel, vistasProjeto } from "./projeto-consultas"
import { ehTrabalho, useAcoesDeProjeto, useEstruturas, useFotos } from "./projetos"

export function CentroDoPainel() {
  return <MolduraDoProjeto titulo="projectPage.summary" acoes={<Acoes />}>{(id) => <Resumo id={id} />}</MolduraDoProjeto>
}

function Acoes() {
  const { t } = useTranslation()
  const { data: projeto } = useProjeto(useEstacao((s) => s.projetoId))
  const motivo = useMotivoDoModulo("calculo")
  const excluir = useApagarProjeto()
  const { exportar, renomear } = useAcoesDeProjeto()
  const [editando, editar] = useState(false)
  if (!projeto) return null
  return <div className="flex flex-wrap items-center gap-1.5">
    {editando ? <NomeEditavel nome={projeto.nome} className="w-80" aoSair={() => editar(false)} aoGravar={(nome) => renomear.mutate({ id: projeto.id, nome })} />
      : <Botao variante="fantasma" onClick={() => editar(true)}><Pencil size={14} aria-hidden />{t("shell.rename")}</Botao>}
    <Botao variante="fantasma" className="hover:text-err" disabled={excluir.pendente} onClick={() => excluir.apagar(projeto)} data-testid="excluir-projeto"><Trash2 size={14} aria-hidden />{t("delete.project")}</Botao>
    <Botao title={t("projects.backupHint")} disabled={exportar.isPending} onClick={() => exportar.mutate(projeto)} data-testid="exportar-projeto"><Download size={14} aria-hidden />{t("projects.export")}</Botao>
    <Botao variante="primario" disabled={!!motivo} title={motivo ?? undefined} onClick={() => useNovaMontagem.getState().abrir()} data-testid="nova-montagem"><FilePlus size={14} aria-hidden />{t("shell.newAssembly")}</Botao>
  </div>
}

function Resumo({ id }: { id: string }) {
  const { data: projeto, error } = useProjeto(id)
  const estruturas = useEstruturas()
  if (!projeto) return <EsperaProjeto erro={error} />
  const trabalhos = projeto.documentos.filter(ehTrabalho).sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em))
  // O projeto vazio também conta como estrutura no servidor; aqui ele ainda pode ser de qualquer área.
  const naSequencia = trabalhos.length > 0 && !!estruturas.data?.some((e) => e.projeto_id === id && e.na_sequencia)
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
    <div className="flex min-w-0 flex-col gap-4">
      {naSequencia && <CartaoDaSequencia />}
      {trabalhos.length > 0 && <Trabalhos projeto={projeto} trabalhos={trabalhos} />}
      <Comecar vazio={!trabalhos.length} semSequencia={!naSequencia} />
    </div>
    <Lateral id={id} />
  </div>
}

function Trabalhos({ projeto, trabalhos }: { projeto: Projeto; trabalhos: ResumoDeDocumento[] }) {
  const { t, i18n } = useTranslation()
  const recentes = useRecentes(undefined, projeto.id, 20).data
  const registros = useQuery({ queryKey: ["registros", projeto.id], queryFn: () => listarRegistros(projeto.id) })
  const modulos = useModulos().data
  const excluir = useApagarDocumento()
  const renomear = useRenomearDocumento()
  const { abrir: abrirMenu, menu } = useMenuDeContexto()
  const [editando, editar] = useState<string | null>(null)
  const ferramentaDe = (d: ResumoDeDocumento) => {
    const [modulo, ferramenta] = (vistasProjeto[d.tipo]?.replace("ferramenta:", "") ?? "").split("/")
    return tituloNoIdioma(modulos?.find((m) => m.id === modulo)?.ferramentas.find((f) => f.id === ferramenta)?.titulo) ?? t(`type.${d.tipo}`)
  }
  return <Quadro titulo={t("projectPage.works", { count: trabalhos.length })}>{menu}
    <div className="-m-4 overflow-x-auto"><table className="w-full text-left">
      <thead><tr className="text-[12px] text-muted">{["project.name", "projectPage.tool", "projectPage.result", "projectPage.record", "projects.updated"]
        .map((c) => <th key={c} scope="col" className="px-4 py-2 font-medium">{t(c)}</th>)}<th aria-hidden /></tr></thead>
      <tbody>{trabalhos.map((d) => {
        const r = recentes?.find((x) => x.id === d.id)
        const dele = registros.data?.filter((x) => x.documento_id === d.id) ?? []
        const registrado = dele.some((x) => x.situacao === "atual")
        const excluivel = podeExcluir(d.tipo)
        return <tr key={d.id} className="group cursor-pointer border-t border-line hover:bg-surface" onClick={() => abrirDocumentoDoProjeto(d)}
          onContextMenu={(e) => abrirMenu(e, [
            { rotulo: t("shell.open"), aoEscolher: () => abrirDocumentoDoProjeto(d) },
            { rotulo: t("shell.rename"), icone: <Pencil size={13} />, aoEscolher: () => editar(d.id) },
            ...(excluivel ? [{ rotulo: t(d.tipo === "formula" ? "delete.assembly" : "delete.document"), icone: <Trash2 size={13} />, perigo: true, desligado: excluir.pendente, aoEscolher: () => excluir.apagar(d) }] : []),
          ])}>
          <td className="max-w-md px-4 py-2 font-semibold">{editando === d.id
            ? <span onClick={(e) => e.stopPropagation()}><NomeEditavel nome={d.nome} className="w-72" aoSair={() => editar(null)} aoGravar={(nome) => renomear.mutate({ id: d.id, nome })} /></span>
            : <button type="button" className="block max-w-full truncate text-left hover:text-accent">{d.nome}</button>}</td>
          <td className="px-4 py-2 text-muted">{ferramentaDe(d)}</td>
          <td className={cx("px-4 py-2 font-medium tabular-nums", r?.atende == null ? "text-muted" : r.atende ? "text-ok" : "text-err")}>
            {r?.atende == null ? "—" : t(r.atende ? "area.passes" : "area.fails")}{r?.uso != null && ` ${r.uso.toLocaleString(i18n.language, { style: "percent" })}`}</td>
          <td className={cx("px-4 py-2", registrado ? "text-ok" : dele.length ? "text-warn" : "text-muted")}>{registrado ? t("projectPage.recorded") : dele.length ? t("docs.superseded") : "—"}</td>
          <td className="px-4 py-2 whitespace-nowrap text-muted">{quando(d.atualizado_em)}</td>
          <td className="pr-2 text-right">{excluivel && <BotaoIcone rotulo={t(d.tipo === "formula" ? "delete.assembly" : "delete.document")} data-testid={`excluir-documento-${d.id}`} disabled={excluir.pendente}
            onClick={(e) => { e.stopPropagation(); excluir.apagar(d) }} className="opacity-0 group-hover:opacity-100 hover:text-err focus-visible:opacity-100"><Trash2 size={14} /></BotaoIcone>}</td>
        </tr>
      })}</tbody>
    </table></div>
  </Quadro>
}

/** Um cálculo novo já nasce neste projeto: cada área abre com ele. */
function Comecar({ vazio, semSequencia }: { vazio: boolean; semSequencia: boolean }) {
  const { t } = useTranslation()
  const { irPara, definirPassoAPasso } = useEstacao()
  const modulos = useModulos().data ?? []
  const { liberada } = useSequencia()
  // Os cadernos de Cálculos não são de projeto.
  const areas = AREAS.filter((a) => a.id !== "calculos" && modulos.some((m) => m.liberado && m.areas.includes(a.id)))
  return <Quadro titulo={t(vazio ? "projectPage.begin" : "projectPage.newWork")} ajuda={t("projectPage.newWorkHelp")}>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2.5">
      {semSequencia && liberada && <button type="button" data-testid="passo-a-passo" onClick={() => { definirPassoAPasso(true); irPara(PAGINA_DA_SEQUENCIA) }}
        className="flex h-14 items-center gap-3 rounded-lg border border-line px-3 text-left hover:border-accent">
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><ListChecks size={17} /></span>
        <span className="font-semibold">{t("model.flow.title")}</span></button>}
      {areas.map((a) => <button key={a.id} type="button" onClick={() => irPara(vistaDaArea(a.id))} style={{ "--cor": a.cor } as CSSProperties}
        className="flex h-14 items-center gap-3 rounded-lg border border-line px-3 text-left hover:border-(--cor)"><Selo area={a} tamanho={32} /><span className="font-semibold">{t(`area.title.${a.id}`)}</span></button>)}
    </div>
  </Quadro>
}

function Lateral({ id }: { id: string }) {
  const { t, i18n } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const { data: painel, error } = usePainel(id)
  const foto = useFotos()(id)
  if (!painel) return <EsperaProjeto erro={error} />
  const contagens = objeto(painel.validacao.contagens), plano = painel.planejamento
  const bloqueios = Number(contagens.Bloqueio ?? 0)
  const feitas = painel.tarefas.filter((x) => x.status === "Concluído").length
  const linha = (nome: string, valor: string) => <div className="flex justify-between gap-3"><dt className="text-muted">{nome}</dt><dd className="text-right font-medium">{valor || "—"}</dd></div>
  return <aside className="flex min-w-0 flex-col gap-4">
    {foto && <img src={foto} alt="" className="aspect-[4/3] w-full rounded-[9px] border border-line bg-white object-cover" />}
    {painel.proximos_passos.length > 0 && <Quadro titulo={t("project.next")}>
      <ol className="flex flex-col gap-3">{painel.proximos_passos.map((p, i) => <li key={i}>
        <p className="font-semibold">{texto(p.titulo)}</p><p className="mb-1.5 text-[12px] text-muted">{texto(p.detalhe)}</p><Atalho pagina={p.pagina} /></li>)}</ol>
    </Quadro>}
    <Quadro titulo={t("project.planning")} acoes={<Botao variante="fantasma" onClick={() => irPara(SECAO.planejamento)}>{t("project.edit")}</Botao>}>
      <dl className="flex flex-col gap-1.5">
        {linha(t("project.deadline"), texto(plano.prazo) && new Date(`${texto(plano.prazo)}T12:00`).toLocaleDateString(i18n.language))}
        {linha(t("project.priority"), texto(plano.prioridade))}
        {linha(t("project.tasks"), painel.tarefas.length ? t("projectPage.doneOf", { feitas, total: painel.tarefas.length }) : "")}
        {linha(t("project.checklist"), Number(painel.resumo_checklist.total) ? t("projectPage.doneOf", { feitas: painel.resumo_checklist.concluidos, total: painel.resumo_checklist.total }) : "")}
      </dl>
    </Quadro>
    <Quadro titulo={t("projectPage.check")}>
      <p className={cx("font-semibold", bloqueios ? "text-warn" : "text-ok")}>{texto(painel.validacao.prontidao)}</p>
      <p className="mt-0.5 mb-2.5 text-muted">{Object.entries(contagens).filter(([, n]) => Number(n) > 0).map(([nome, n]) => `${nome}: ${texto(n)}`).join(" · ")}</p>
      <Botao onClick={() => irPara(SECAO.conferencia)}>{t("projectPage.seeCheck")}<ArrowRight size={14} aria-hidden /></Botao>
    </Quadro>
    <ErroProjeto erro={error} />
  </aside>
}
