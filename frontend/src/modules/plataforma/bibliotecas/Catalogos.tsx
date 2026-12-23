import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowDown, ArrowUp, Copy, Download, ListPlus, PenTool, Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { useContaAtual } from "@/modules/contas/contexto"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { combina } from "@/modules/inicio/areas"
import { CampoDeBusca } from "@/modules/inicio/pecas"
import { abrirSecaoSalva, baixarEmissao, criarDocumento } from "@/services/api"
import { useEscolha } from "@/stores/escolhas"
import { useEstacao } from "@/stores/workspace"

import { campo as CAMPO, ErroProjeto, Escolha, EsperaProjeto, Numero, Texto, texto } from "../ProjetoUI"
import { pedido, type Projetos } from "../projeto-consultas"
import { caminhoBiblioteca, opcoes, useBiblioteca } from "./consultas"
import { ListaEFicha, MolduraDaBiblioteca } from "./Moldura"

type Tipo = "profiles" | "materials"
type Item = Projetos["ItemCatalogo"]
type Valores = Record<string, unknown>

export function CentroDosPerfis() { return <Catalogo tipo="profiles" /> }
export function CentroDosMateriais() { return <Catalogo tipo="materials" /> }

function Catalogo({ tipo }: { tipo: Tipo }) {
  const { data, error } = useBiblioteca<Projetos["CatalogoPublico"]>(`catalogs/${tipo}`)
  return data ? <Editor tipo={tipo} catalogo={data} /> : <MolduraDaBiblioteca titulo={TITULO[tipo]}><EsperaProjeto erro={error} /></MolduraDaBiblioteca>
}

const TITULO = { profiles: "library.profiles", materials: "library.materialCatalog" }
const COLUNAS = { profiles: ["altura_mm", "massa_kg_m", "area_mm2", "ix_mm4", "iy_mm4"], materials: ["Sy_MPa", "Sut_MPa", "alongamento_pct"] }

/** O catálogo guarda 0 quando o alongamento não foi informado. */
const dadoDoItem = (item: Item, campo: string) => campo === "alongamento_pct" && !item.dados[campo] ? null : item.dados[campo]

function valorNaTabela(dado: unknown, algarismos = 8) {
  return typeof dado === "number" ? new Intl.NumberFormat(idiomaAtual(), { maximumSignificantDigits: algarismos }).format(dado)
    : Array.isArray(dado) ? dado.map(texto).join(" · ") : texto(dado)
}

function Editor({ tipo, catalogo }: { tipo: Tipo; catalogo: Projetos["CatalogoPublico"] }) {
  const { t } = useTranslation()
  const { conta } = useContaAtual()
  const cliente = useQueryClient()
  const { projetoId, abrirAba } = useEstacao()
  const [busca, setBusca] = useEscolha(`busca:${tipo}`)
  const [grupo, setGrupo] = useEscolha(`grupo:${tipo}`)
  const [aplicacao, setAplicacao] = useEscolha(`aplicacao:${tipo}`)
  const [selecionado, selecionar] = useEscolha(tipo)
  /** Coluna e sentido: a primeira vez vai do maior para o menor nos números. */
  const [ordem, setOrdem] = useState<{ coluna: string; desce: boolean } | null>(null)
  const [edicao, setEdicao] = useState<Valores | null>(null)
  const [emLote, setEmLote] = useState(false)
  const [origem, setOrigem] = useState("")
  const [tabela, setTabela] = useState("")
  const perfil = tipo === "profiles"
  const raiz = caminhoBiblioteca(`catalogs/${tipo}`)
  const nomeDoGrupo = (g: string) => t(`libraryPage.category.${g}`, { defaultValue: g })
  const filtrados = catalogo.itens.filter((p) =>
    (!grupo || p.grupo === grupo) && (!aplicacao || (Array.isArray(p.dados.aplicacoes) && p.dados.aplicacoes.includes(aplicacao))) && combina(p.nome, busca))
  if (ordem) {
    const valor = (p: Item) => ordem.coluna === "nome" ? p.nome : dadoDoItem(p, ordem.coluna)
    filtrados.sort((a, b) => {
      const [x, y] = [valor(a), valor(b)]
      // Sem o valor fica no fim nos dois sentidos.
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
      return (typeof x === "number" && typeof y === "number" ? x - y : texto(x).localeCompare(texto(y), "pt-BR", { numeric: true })) * (ordem.desce ? -1 : 1)
    })
  }
  const salvo = catalogo.itens.find((p) => p.nome === selecionado) ?? filtrados[0]
  const gravar = useMutation({
    mutationFn: (operacao: { url: string; metodo: string; dados?: unknown }) =>
      pedido<Projetos["ResultadoCatalogo"] | undefined>(operacao.url, operacao.metodo, operacao.dados),
    onSuccess: async (dado, operacao) => {
      if (operacao.metodo === "DELETE") { selecionar(""); setEdicao(null) }
      if (operacao.metodo === "PUT" && dado?.cadastrados[0]) {
        selecionar(dado.cadastrados[0]); setEdicao(null)
      }
      await cliente.invalidateQueries({ queryKey: ["biblioteca", `catalogs/${tipo}`] })
    },
  })
  const exportar = useMutation({
    mutationFn: () => baixarEmissao(`${raiz}/csv`),
    onSuccess: (blob) => baixarArquivo(blob, perfil ? "catalogo-perfis.csv" : "catalogo-materiais.csv"),
  })
  const abrirDesenho = useMutation({
    mutationFn: async (item: Item) => {
      if (!projetoId) return
      const dados = await abrirSecaoSalva(item.nome)
      const doc = await criarDocumento(projetoId, "section", item.nome, {
        formato: "gbenger-studio/secao/v1", esboco: dados.esboco, configuracoes: dados.configuracoes,
      })
      await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
      abrirAba({ documentoId: doc.id, projetoId, tipo: "section", nome: doc.nome })
    },
  })
  const administrador = conta.papel === "admin"
  const colunas = COLUNAS[tipo]
  const rotulo = (id: string) => t(`library.field.${id}`, { defaultValue: catalogo.campos.find((c) => c.id === id)?.rotulo ?? id })
  const cabecalho = (coluna: string, nome: string, numero = false) => <th key={coluna} scope="col"
    aria-sort={ordem?.coluna === coluna ? (ordem.desce ? "descending" : "ascending") : undefined} className={cx("sticky top-0 bg-panel p-0 font-medium", numero && "text-right")}>
    <button type="button" title={t("libraryPage.sortBy", { nome })} className="inline-flex items-center gap-1 px-3 py-2.5 hover:text-text"
      onClick={() => setOrdem(ordem?.coluna === coluna ? (ordem.desce === numero ? { coluna, desce: !numero } : null) : { coluna, desce: numero })}>
      {nome}{ordem?.coluna === coluna && (ordem.desce ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />)}</button></th>
  const escolher = (nome: string) => { selecionar(nome); setEdicao(null); setEmLote(false); gravar.reset() }

  const lista = <table className="w-full text-left">
    <thead className="text-[12px] text-muted shadow-[0_1px_0_var(--line)]"><tr>{cabecalho("nome", t("project.name"))}{cabecalho(perfil ? "familia" : "categoria", t(perfil ? "library.family" : "library.category"))}
      {colunas.map((c) => cabecalho(c, rotulo(c), true))}</tr></thead>
    <tbody>{filtrados.map((p) => <tr key={p.nome} onClick={() => escolher(p.nome)}
      className={cx("cursor-pointer border-t border-line", p.nome === salvo?.nome ? "bg-accent-soft" : "hover:bg-surface")}>
      <td className="px-3 py-1.5"><button type="button" aria-pressed={p.nome === salvo?.nome} className={cx("text-left font-semibold", p.nome === salvo?.nome && "text-accent")}>{p.nome}</button></td>
      <td className="px-3 py-1.5 text-muted">{nomeDoGrupo(p.grupo)}</td>
      {colunas.map((c) => <td key={c} className="px-3 py-1.5 text-right tabular-nums">{valorNaTabela(dadoDoItem(p, c), 5) || "—"}</td>)}
    </tr>)}</tbody>
  </table>

  const formulario = edicao && <form className="space-y-4 p-5" aria-label={t("library.manage")} onSubmit={(e) => {
    e.preventDefault()
    const dados = Object.fromEntries(catalogo.campos.flatMap((c) => edicao[c.id] == null ? [] : [[c.id, edicao[c.id]]]))
    gravar.mutate({ url: raiz, metodo: "PUT", dados: { dados } })
  }}>
    <h2 className="text-[16px] font-semibold">{t("library.manage")}</h2>
    <div className="grid gap-3 sm:grid-cols-2">{catalogo.campos.map((c) => {
      const nome = t(`library.field.${c.id}`, { defaultValue: c.rotulo }).replace(/ \([^)]*\)$/, "") + (c.unidade ? ` (${c.unidade})` : "")
      const editar = (valor: unknown) => setEdicao({ ...edicao, [c.id]: valor })
      if (c.id === "categoria") return <Escolha key={c.id} nome={nome} valor={texto(edicao[c.id])}
        opcoes={catalogo.grupos.map((g) => [g, nomeDoGrupo(g)])} mudar={editar} necessario />
      if (c.tipo === "numero") return <Numero key={c.id} nome={nome} valor={edicao[c.id] as number | undefined}
        mudar={editar} minimo={0} necessario={c.obrigatorio} />
      return <Texto key={c.id} nome={nome} longo={c.tipo === "longo"} necessario={c.obrigatorio}
        valor={valorNaTabela(edicao[c.id])} mudar={(valor) => editar(c.tipo === "lista" ? valor.split(/\s*[,;·]\s*/).filter(Boolean) : valor)} />
    })}</div>
    <div className="flex gap-2">
      <Botao type="submit" variante="primario" disabled={gravar.isPending}>{t("library.saveEntry")}</Botao>
      <Botao onClick={() => setEdicao(null)}>{t("project.cancel")}</Botao>
    </div>
  </form>

  const lote = <form className="space-y-4 p-5" aria-label={t("library.batch")} onSubmit={(e) => {
    e.preventDefault()
    gravar.mutate({ url: `${raiz}/batch`, metodo: "POST", dados: { origem, tabela } })
  }}>
    <h2 className="text-[16px] font-semibold">{t("library.batch")}</h2>
    <div className="grid gap-3"><Texto nome="library.batchSource" necessario valor={origem} mudar={setOrigem} />
      <Texto nome="library.batchTable" longo necessario valor={tabela} mudar={setTabela} /></div>
    <p className="font-mono text-[12px] break-words text-muted">{catalogo.campos.map((campo) => campo.id).join(", ")}</p>
    <div className="flex gap-2"><Botao type="submit" variante="primario" disabled={gravar.isPending}>{t("library.importTable")}</Botao>
      <Botao onClick={() => setEmLote(false)}>{t("project.cancel")}</Botao></div>
  </form>

  const ficha = salvo && <article className="p-5" aria-label={t("library.details")}>
    <h2 className="text-[18px] leading-tight font-semibold">{salvo.nome}</h2>
    <p className="mt-0.5 text-muted">{nomeDoGrupo(salvo.grupo)}</p>
    {perfil && <img key={salvo.nome} className="desenho-no-tema mx-auto my-4 max-h-72 w-full object-contain" alt={t("library.profileDrawing", { nome: salvo.nome })}
      src={`${caminhoBiblioteca("profile-drawing")}?nome=${encodeURIComponent(salvo.nome)}&v=${encodeURIComponent(texto(salvo.dados.atualizado_em))}`} />}
    <div className="my-3 flex flex-wrap items-center gap-2 empty:hidden">
      {salvo.desenho && <Botao disabled={!projetoId || abrirDesenho.isPending} title={projetoId ? undefined : t("projects.choose")} onClick={() => abrirDesenho.mutate(salvo)}><PenTool size={13} aria-hidden />{t("library.openDrawing")}</Botao>}
      {administrador && <Botao onClick={() => setEdicao({ ...salvo.dados, nome: t("library.copyName", { nome: salvo.nome }) })}><Copy size={13} aria-hidden />{t("library.copy")}</Botao>}
      {administrador && salvo.editavel && !salvo.desenho && <>
        <Botao onClick={() => setEdicao({ ...salvo.dados })}><Pencil size={13} aria-hidden />{t("project.edit")}</Botao>
        <Botao disabled={gravar.isPending} onClick={() => { if (window.confirm(t("libraryPage.deleteAsk", { nome: salvo.nome })))
          gravar.mutate({ url: `${raiz}?nome=${encodeURIComponent(salvo.nome)}`, metodo: "DELETE" }) }}><Trash2 size={13} aria-hidden />{t("project.remove")}</Botao>
      </>}
    </div>
    <dl>{catalogo.campos.filter((c) => c.id !== "nome" && valorNaTabela(dadoDoItem(salvo, c.id))).map((c) => {
      const longo = c.tipo !== "numero"
      return <div key={c.id} className={cx("border-t border-line py-1.5", !longo && "flex items-baseline justify-between gap-3")}>
        <dt className="text-muted">{rotulo(c.id).replace(/ \([^)]*\)$/, "")}</dt>
        <dd className={longo ? "leading-snug" : "text-right font-medium tabular-nums"}>{c.id === "categoria" ? nomeDoGrupo(texto(salvo.dados[c.id])) : valorNaTabela(salvo.dados[c.id])} {c.unidade && <span className="font-normal text-muted">{c.unidade}</span>}</dd>
      </div>
    })}</dl>
  </article>

  return <MolduraDaBiblioteca fixa titulo={TITULO[tipo]} ajuda={perfil ? "libraryPage.about.perfis" : "libraryPage.about.materiais"} acoes={<div className="flex flex-wrap gap-2">
    <Botao className="h-9" disabled={exportar.isPending} aria-label={t("library.downloadCsv")} onClick={() => exportar.mutate()}><Download size={14} aria-hidden />CSV</Botao>
    {administrador && <><Botao className="h-9" onClick={() => { setEmLote(true); setEdicao(null); gravar.reset() }}><ListPlus size={14} aria-hidden />{t("library.batch")}</Botao>
      <Botao variante="primario" className="h-9" onClick={() => { setEdicao(perfil ? {} : { categoria: "aco" }); setEmLote(false); gravar.reset() }}><Plus size={14} aria-hidden />{t("library.newEntry")}</Botao></>}
  </div>}>
    <div className="flex flex-wrap items-center gap-3">
      <CampoDeBusca rotulo={t("library.searchName")} valor={busca} mudar={setBusca} className="w-full sm:w-80" />
      <select aria-label={t(perfil ? "library.family" : "library.category")} value={grupo} onChange={(e) => setGrupo(e.target.value)} className={cx(CAMPO, "h-9 !w-auto max-w-72 !bg-panel")}>
        <option value="">{t(perfil ? "libraryPage.allFamilies" : "libraryPage.allCategories")}</option>{catalogo.grupos.map((g) => <option key={g} value={g}>{nomeDoGrupo(g)}</option>)}</select>
      {!perfil && <select aria-label={t("library.application")} value={aplicacao} onChange={(e) => setAplicacao(e.target.value)} className={cx(CAMPO, "h-9 !w-auto max-w-80 !bg-panel")}>
        <option value="">{t("libraryPage.anyUse")}</option>{opcoes(catalogo.aplicacoes ?? []).map(([a]) => <option key={a} value={a}>{a}</option>)}</select>}
      <p aria-live="polite" className="text-muted">{t("library.filteredCount", { count: filtrados.length, total: catalogo.itens.length })}</p>
      {!!catalogo.criterios?.length && <details className="ml-auto text-[12px] text-muted"><summary className="cursor-pointer">{t("library.criteria")}</summary><ul className="max-w-xl list-disc pl-4">{catalogo.criterios.map((c) => <li key={c}>{c}</li>)}</ul></details>}
    </div>
    {!!Object.keys(catalogo.colisoes ?? {}).length && <details className="text-warn">
      <summary>{t("library.duplicates")}</summary>
      <ul className="list-disc pl-4">{Object.entries(catalogo.colisoes ?? {}).map(([nome, criterios]) =>
        <li key={nome}>{nome} · {criterios.join(" · ")}</li>)}</ul>
    </details>}
    {gravar.data && <div role="status" className="rounded-md border border-line bg-panel px-4 py-2">
      <p>{t("library.savedCount", { count: gravar.data.cadastrados.length })}</p>
      {(gravar.data.avisos ?? []).map((aviso) => <p className="text-warn" key={aviso}>{aviso}</p>)}
      {(gravar.data.rejeitados ?? []).map(([nome, erro], i) => <p key={i} className="text-err">{nome} · {erro}</p>)}
    </div>}
    <ErroProjeto erro={gravar.error ?? exportar.error ?? abrirDesenho.error} />
    <ListaEFicha lista={filtrados.length ? lista : <p className="p-4 text-muted">{t("libraryPage.nothing", { busca })}</p>} ficha={formulario || (emLote ? lote : ficha)} />
  </MolduraDaBiblioteca>
}
