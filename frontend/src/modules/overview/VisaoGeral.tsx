/**
 * Os projetos: achar, abrir e criar. Cada um aparece com a foto do trabalho dele; a lista em linhas traz prazo, prioridade
 * e responsável. "Exportar" grava o projeto inteiro num arquivo .gbenger.json; "Importar" (ou soltar o arquivo aqui)
 * restaura como projeto novo, sem tocar nos que já existem.
 */
import type { QueryClient } from "@tanstack/react-query"
import { ArrowRight, CalendarClock, ClipboardList, Download, Ellipsis, FileText, Folder, FolderPlus, LayoutGrid, Pencil, Rows3, Trash2, TriangleAlert, Upload } from "lucide-react"
import { useRef, useState, type CSSProperties, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"

import { NomeEditavel, useMenuDeContexto } from "@/components/MenuDeContexto"
import { useSoltar } from "@/components/soltar"
import { Botao, BotaoIcone, cx } from "@/components/ui"
import { idiomaAtual, traduzir } from "@/idioma"
import { quando } from "@/lib/quando"
import { combina } from "@/modules/inicio/areas"
import { CampoDeBusca, GRADE_DE_FOTOS } from "@/modules/inicio/pecas"
import { CartaoDoProjeto, useAviso } from "@/modules/plataforma/CartaoDoProjeto"
import { SECAO, Situacao } from "@/modules/plataforma/MolduraDoProjeto"
import { abrirDocumentoDoProjeto, abrirPaginaDoProjeto } from "@/modules/plataforma/projeto-consultas"
import { ORDENS, ordenar, useAcoesDeProjeto, useListaDeProjetos, type Ordem, type ProjetoNaLista } from "@/modules/plataforma/projetos"
import { texto } from "@/modules/plataforma/ProjetoUI"
import { criarDocumento, criarProjeto, mensagemDoErro } from "@/services/api"
import { useApagarProjeto } from "@/services/apagar"
import { useEstacao, type Modulo } from "@/stores/workspace"

type Estacao = ReturnType<typeof useEstacao.getState>

/** Cria uma montagem no projeto aberto (ou num projeto novo, se não houver) e abre em aba. */
export async function criarMontagem(estacao: Estacao, cliente: QueryClient, nome?: string, parte = "solidos", modo?: string) {
  let projetoId = estacao.projetoId
  if (!projetoId) {
    const projeto = await criarProjeto(traduzir("projects.anonymous"))
    projetoId = projeto.id
    estacao.abrirProjeto(projetoId)
  }
  const doc = await criarDocumento(projetoId, "formula", nome ?? traduzir("projects.initialAssembly"),
    { ...(parte === "solidos" ? {} : { parte }), ...(modo ? { modo } : {}) })
  await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
  await cliente.invalidateQueries({ queryKey: ["projetos"] })
  estacao.abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
}

/** Quatro filas numa tela de 1920; o resto abre a pedido. */
const A_VISTA = 28

function useLembrado<T extends string>(chave: string, padrao: T, valores: readonly T[]) {
  const [valor, mudar] = useState<T>(() => {
    try { return valores.find((v) => v === localStorage.getItem(chave)) ?? padrao } catch { return padrao }
  })
  return [valor, (novo: T) => {
    mudar(novo)
    try { localStorage.setItem(chave, novo) } catch { /* sem onde guardar, vale até sair */ }
  }] as const
}

/** O lugar em que a pendência se resolve. */
function lugarDaPendencia(n: Record<string, unknown>): Modulo {
  if (n.tipo === "Checklist vencido") return SECAO.checklist
  if (n.aba === "tarefas") return SECAO.tarefas
  if (n.aba === "resumo") return SECAO.planejamento
  return texto(n.pagina).includes("central_validacao") ? SECAO.conferencia : SECAO.resumo
}

function Atencao({ carteira }: { carteira: ReturnType<typeof useListaDeProjetos>["carteira"]["data"] }) {
  const { t } = useTranslation()
  const pendencias = carteira?.notificacoes ?? [], agenda = carteira?.agenda ?? []
  const nomes = new Map(carteira?.projetos.map((p) => [p.id, texto(p.nome)]))
  if (!pendencias.length && !agenda.length) return null
  const linha = "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-surface"
  return <div className="grid gap-4 lg:grid-cols-2">
    {pendencias.length > 0 && <section aria-label={t("projectList.attention")} className="rounded-[9px] border border-line bg-panel p-3">
      <h2 className="mb-1 flex items-center gap-2 px-2 font-semibold"><TriangleAlert size={15} aria-hidden className="text-warn" />{t("projectList.attention")}</h2>
      <ul className="max-h-44 overflow-y-auto">{pendencias.map((n, i) => <li key={i}><button type="button" className={linha} onClick={() => abrirPaginaDoProjeto(texto(n.projeto_id), lugarDaPendencia(n))}>
        <span className="min-w-0 flex-1 truncate">{texto(n.mensagem)}</span>
        <span className="max-w-56 shrink-0 truncate text-muted">{nomes.get(n.projeto_id) ?? texto(n.origem)}</span><ArrowRight size={14} aria-hidden className="shrink-0 text-muted" />
      </button></li>)}</ul>
    </section>}
    {agenda.length > 0 && <section aria-label={t("projectList.agenda")} className="rounded-[9px] border border-line bg-panel p-3">
      <h2 className="mb-1 flex items-center gap-2 px-2 font-semibold"><CalendarClock size={15} aria-hidden className="text-muted" />{t("projectList.agenda")}</h2>
      <ul className="max-h-44 overflow-y-auto">{agenda.map((a, i) => <li key={i}><button type="button" className={linha} onClick={() => abrirPaginaDoProjeto(texto(a.projeto_id), SECAO.tarefas)}>
        <span className="min-w-0 flex-1 truncate">{texto(a.titulo)}</span><span className="max-w-56 shrink-0 truncate text-muted">{nomes.get(a.projeto_id) ?? texto(a.projeto)}</span>
        <span className={cx("shrink-0", a.prazo_situacao === "Vencido" ? "text-err" : "text-muted")}>{texto(a.prazo_situacao)}</span>
      </button></li>)}</ul>
    </section>}
  </div>
}

const dataCurta = (dia: string) => (dia ? new Date(`${dia}T12:00`).toLocaleDateString(idiomaAtual()) : "—")

function EmLinhas({ projetos, acoes }: { projetos: ProjetoNaLista[]; acoes: (e: MouseEvent, p: ProjetoNaLista) => void }) {
  const { t } = useTranslation()
  const aviso = useAviso()
  return <div className="overflow-x-auto rounded-[9px] border border-line bg-panel">
    <table className="w-full text-left" data-testid="projetos-em-linhas">
      <thead><tr className="text-[12px] text-muted">{["projectList.project", "project.cliente", "project.status", "project.priority", "project.deadline", "project.progress", "project.responsavel", "projectList.works", "projects.updated"]
        .map((c) => <th key={c} scope="col" className="px-3 py-2 font-medium">{t(c)}</th>)}<th aria-hidden /></tr></thead>
      <tbody>{projetos.map((p) => {
        const problema = aviso(p), progresso = p.linha.progresso
        return <tr key={p.id} className="cursor-pointer border-t border-line hover:bg-surface" onClick={() => abrirPaginaDoProjeto(p.id)} onContextMenu={(e) => acoes(e, p)}>
          <td className="max-w-96 px-3 py-1.5"><button type="button" className="block max-w-full truncate text-left font-semibold hover:text-accent">{p.nome}</button></td>
          <td className="max-w-56 truncate px-3 py-1.5 text-muted">{[texto(p.linha.codigo), texto(p.linha.cliente)].filter(Boolean).join(" · ") || "—"}</td>
          <td className="px-3 py-1.5"><Situacao nome={texto(p.linha.status)} /></td>
          <td className="px-3 py-1.5">{texto(p.linha.prioridade) || "—"}</td>
          <td className="px-3 py-1.5 whitespace-nowrap">{dataCurta(texto(p.linha.prazo))}{problema && <span className={cx("ml-2 rounded-full border px-1.5 text-[11.5px]", problema.cor)}>{problema.texto}</span>}</td>
          <td className="px-3 py-1.5 tabular-nums">{progresso == null ? "—" : t("project.percent", { numero: progresso })}</td>
          <td className="max-w-40 truncate px-3 py-1.5">{texto(p.linha.responsavel) || "—"}</td>
          <td className="px-3 py-1.5 tabular-nums">{p.trabalhos.length}</td>
          <td className="px-3 py-1.5 whitespace-nowrap text-muted">{quando(p.atualizadoEm)}</td>
          <td className="pr-2 text-right"><BotaoIcone rotulo={t("projectList.actions")} aria-description={p.nome} onClick={(e) => acoes(e, p)}><Ellipsis size={15} /></BotaoIcone></td>
        </tr>
      })}</tbody>
    </table>
  </div>
}

export function CentroDaVisaoGeral() {
  const { t } = useTranslation()
  const { lista, carteira, carregando, erro } = useListaDeProjetos()
  const { criar, importar, exportar, renomear } = useAcoesDeProjeto()
  const excluir = useApagarProjeto()
  const { abrir: abrirMenu, menu } = useMenuDeContexto()
  const [busca, buscar] = useState("")
  const [nome, setNome] = useState("")
  const [todos, mostrarTodos] = useState(false)
  const [renomeando, definirRenomeando] = useState<ProjetoNaLista | null>(null)
  const [modo, mudarModo] = useLembrado("gbenger-studio:projetos-modo", "cartoes", ["cartoes", "linhas"] as const)
  const [ordem, mudarOrdem] = useLembrado<Ordem>("gbenger-studio:projetos-ordem", "alterado", ORDENS)
  const arquivo = useRef<HTMLInputElement>(null)
  const { sobre, lugar } = useSoltar((arquivos) => { if (arquivos[0]) importar.mutate(arquivos[0]) }, ".json")

  const achados = ordenar(lista, ordem).filter((p) =>
    combina([p.nome, ...["codigo", "cliente", "responsavel", "status"].map((c) => texto(p.linha[c])), ...p.trabalhos.map((d) => d.nome)].join(" "), busca))
  const vistos = todos || busca ? achados : achados.slice(0, A_VISTA)
  const acoes = (e: MouseEvent, p: ProjetoNaLista) => abrirMenu(e, [
    { rotulo: t("shell.open"), icone: <Folder size={13} />, aoEscolher: () => abrirPaginaDoProjeto(p.id) },
    { rotulo: t("projectPage.data"), icone: <ClipboardList size={13} />, aoEscolher: () => abrirPaginaDoProjeto(p.id, SECAO.dados) },
    { rotulo: t("projectPage.report"), icone: <FileText size={13} />, aoEscolher: () => abrirPaginaDoProjeto(p.id, SECAO.memorial) },
    { rotulo: t("shell.rename"), icone: <Pencil size={13} />, aoEscolher: () => definirRenomeando(p) },
    { rotulo: t("projects.export"), icone: <Download size={13} />, aoEscolher: () => exportar.mutate(p) },
    { rotulo: t("delete.project"), icone: <Trash2 size={13} />, perigo: true, desligado: excluir.pendente, aoEscolher: () => excluir.apagar(p.projeto) },
  ])
  const alternar = (qual: typeof modo, rotulo: string, Icone: typeof Rows3) =>
    <BotaoIcone rotulo={t(rotulo)} ativo={modo === qual} onClick={() => mudarModo(qual)}><Icone size={16} /></BotaoIcone>

  return <div className={cx("h-full overflow-y-auto", sobre && "bg-accent-soft")} style={{ "--cor": "var(--accent)" } as CSSProperties} data-testid="lista-de-projetos" {...lugar}>
    {menu}
    <div className="mx-auto flex max-w-[2300px] flex-col gap-4 px-6.5 py-4.5 text-[13px]">
      <header className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
        <span aria-hidden className="grid size-[42px] shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Folder size={22} /></span>
        <div className="min-w-0 flex-1"><h1 className="text-[21px] leading-tight font-semibold tracking-tight">{t("shell.projects")}</h1>
          <p className="text-muted">{t(sobre ? "projectList.dropNow" : "projectList.help")}</p></div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (nome.trim()) criar.mutate(nome.trim()) }}>
          <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} placeholder={t("projects.newName")} aria-label={t("projects.newName")} data-testid="nome-do-projeto"
            className="h-9 w-64 rounded-md border border-line bg-panel px-3 outline-none focus:border-accent" />
          <Botao type="submit" variante="primario" className="h-9 px-3.5 text-[13px]" disabled={!nome.trim() || criar.isPending} data-testid="criar-projeto"><FolderPlus size={15} aria-hidden />{t("projectList.create")}</Botao>
        </form>
        <Botao className="h-9 px-3 text-[13px]" disabled={importar.isPending} onClick={() => arquivo.current?.click()} data-testid="importar-projeto" title={t("projects.importHint")}><Upload size={15} aria-hidden />{t("projects.import")}</Botao>
        <input ref={arquivo} type="file" accept=".json,application/json" className="hidden" data-testid="arquivo-de-projeto" onChange={(e) => {
          const escolhido = e.target.files?.[0]
          e.target.value = ""
          if (escolhido) importar.mutate(escolhido)
        }} />
      </header>
      {!busca && <Atencao carteira={carteira.data} />}
      {lista.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <CampoDeBusca rotulo={t("projectList.search")} valor={busca} mudar={buscar} className="w-full sm:w-[25rem]" />
        <span className="ml-2 text-muted">{t("area.projects", { count: achados.length })}</span>
        <label className="ml-auto flex items-center gap-2 text-muted">{t("projectList.sort")}
          <select value={ordem} onChange={(e) => mudarOrdem(e.target.value as Ordem)} className="h-8 rounded-md border border-line bg-panel px-2 text-text outline-none focus:border-accent">
            {ORDENS.map((o) => <option key={o} value={o}>{t(`projectList.order.${o}`)}</option>)}
          </select></label>
        <div className="flex rounded-md border border-line bg-panel p-px">{alternar("cartoes", "projectList.cards", LayoutGrid)}{alternar("linhas", "projectList.rows", Rows3)}</div>
      </div>}
      {renomeando && <div className="flex items-center gap-2 rounded-md border border-accent bg-panel px-3 py-2">{t("projectList.renaming")}
        <NomeEditavel nome={renomeando.nome} className="w-96" aoSair={() => definirRenomeando(null)} aoGravar={(novo) => renomear.mutate({ id: renomeando.id, nome: novo })} /></div>}
      {carregando && <p role="status" className="text-muted">{t("projects.loading")}</p>}
      {erro && <p role="alert" className="text-err">{t("projects.apiUnavailable", { erro: mensagemDoErro(erro) })}</p>}
      {!carregando && !erro && !lista.length && <div className="rounded-[9px] border-[1.5px] border-dashed border-line px-6 py-14 text-center">
        <p className="text-[15px] font-semibold">{t("projects.noProjects")}</p><p className="mt-1 text-muted">{t("projectList.first")}</p></div>}
      {lista.length > 0 && !achados.length && <p className="text-muted">{t("projectList.none", { busca })}</p>}
      {vistos.length > 0 && (modo === "linhas" ? <EmLinhas projetos={vistos} acoes={acoes} /> : <ul className={GRADE_DE_FOTOS} data-testid="projetos">
        {vistos.map((p) => <CartaoDoProjeto key={p.id} p={p} abrir={() => abrirPaginaDoProjeto(p.id)} onContextMenu={(e) => acoes(e, p)}>
          <div className="flex h-9 items-center gap-1 border-t border-line pr-1.5 pl-3 text-[12px]">
            {p.trabalhos[0] ? <button type="button" title={t("projectList.lastWork")} onClick={() => abrirDocumentoDoProjeto(p.trabalhos[0]!)}
              className="flex min-w-0 items-center gap-1.5 text-accent hover:underline"><span className="truncate">{p.trabalhos[0].nome}</span><ArrowRight size={14} aria-hidden className="shrink-0" /></button>
              : <span className="text-muted">{t("projectList.noWork")}</span>}
            <BotaoIcone rotulo={t("projectList.actions")} aria-description={p.nome} className="ml-auto shrink-0" onClick={(e) => acoes(e, p)}><Ellipsis size={15} /></BotaoIcone>
          </div>
        </CartaoDoProjeto>)}
      </ul>)}
      {achados.length > vistos.length && <div><Botao onClick={() => mostrarTodos(true)}>{t("structures.all", { count: achados.length })}</Botao></div>}
      {modo === "linhas" && !busca && !!carteira.data?.equipe.length && <details className="rounded-[9px] border border-line bg-panel px-4 py-2.5">
        <summary className="cursor-pointer font-semibold">{t("project.team")}</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2 xl:grid-cols-4">{carteira.data.equipe.map((x) => <li key={texto(x.responsavel)}><strong>{texto(x.responsavel)}</strong>{" "}
          <span className="text-muted">{t("projectList.teamLine", { tarefas: texto(x.tarefas), atrasadas: texto(x.atrasadas), horas: texto(x.horas_previstas) })}</span></li>)}</ul>
      </details>}
    </div>
  </div>
}
