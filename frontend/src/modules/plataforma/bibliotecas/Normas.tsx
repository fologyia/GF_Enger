import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Check, Link2, Search, Trash2 } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, EntradaDeArquivo } from "@/components/ui"
import { ErroDaApi } from "@/services/api"
import { combina } from "@/modules/inicio/areas"
import { CampoDeBusca } from "@/modules/inicio/pecas"
import { useProjeto } from "@/services/consultas"
import { useEscolha } from "@/stores/escolhas"
import { useEstacao } from "@/stores/workspace"

import { Quadro } from "../MolduraDoProjeto"
import { ErroProjeto, EsperaProjeto, TabelaProjeto, texto } from "../ProjetoUI"
import { pedido, useEdicaoProjeto, usePainel, type Projetos } from "../projeto-consultas"
import { caminhoBiblioteca, useBiblioteca } from "./consultas"
import { ItemDaBiblioteca, ListaEFicha, MolduraDaBiblioteca, Pilulas } from "./Moldura"

type Biblioteca = Projetos["BibliotecaNormativa"]
type PDF = Projetos["ArquivoDeNorma"]
type Referencia = Projetos["ReferenciaNormativa"]

export function CentroDasNormas() {
  const { data, error } = useBiblioteca<Biblioteca>("standards")
  return <MolduraDaBiblioteca fixa titulo="library.standards" ajuda="libraryPage.about.normas">
    {data ? <Normas biblioteca={data} /> : <EsperaProjeto erro={error} />}
  </MolduraDaBiblioteca>
}

function Normas({ biblioteca }: { biblioteca: Biblioteca }) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const id = useEstacao((s) => s.projetoId)
  const painel = usePainel(id)
  const projeto = useProjeto(id)
  const vincular = useEdicaoProjeto(id ?? "", "normas-projeto")
  const [vista, setVista] = useEscolha("standards:vista", "catalog")
  const [filtro, setFiltro] = useEscolha("busca:standards")
  const [segmento, setSegmento] = useState("")
  const [norma, setNorma] = useEscolha("standards")
  const [pdf, setPdf] = useState("")
  const [pagina, setPagina] = useState(1)
  const [busca, setBusca] = useState("")
  const raiz = caminhoBiblioteca("standards")
  const ficheiro = biblioteca.arquivos.find((a) => a.id === pdf)
  const visiveis = biblioteca.catalogo.filter((r) => (!segmento || r.segmento === segmento) &&
    combina([r.codigo, r.titulo, r.aplicacao, ...r.modulos, ...(r.palavras_chave ?? [])].join(" "), filtro))
  const segmentos = biblioteca.segmentos.filter((s) => visiveis.some((r) => r.segmento === s))
  // Sem escolha, a primeira da lista como ela aparece, por segmento.
  const ficha = visiveis.find((n) => n.id === norma) ?? visiveis.find((n) => n.segmento === segmentos[0])
  const refresh = () => cliente.invalidateQueries({ queryKey: ["biblioteca", "standards"] })
  const carregar = useMutation({
    mutationFn: async (arquivos: File[]) => {
      let ultimo: PDF | null = null
      for (const arquivo of arquivos) {
        const body = new FormData()
        body.set("arquivo", arquivo)
        const response = await fetch(`${raiz}/pdfs`, { method: "POST", body })
        const json: unknown = await response.json()
        if (!response.ok) throw new ErroDaApi(json, response.status, "project.writeError")
        ultimo = json as PDF
      }
      return ultimo
    },
    onSettled: () => refresh(),
    onSuccess: (ultimo) => { if (ultimo) { setPdf(ultimo.id); setPagina(1) } },
  })
  const remover = useMutation({
    mutationFn: (idPdf: string) => pedido(`${raiz}/pdfs/${idPdf}`, "DELETE"),
    onSuccess: () => { setPdf(""); return refresh() },
  })
  const procurar = useMutation({
    mutationFn: () => pedido<Projetos["ResultadoDeBusca"][]>(`${raiz}/search`, "POST", {
      consulta: busca, segmentos: segmento ? [segmento] : [],
    }),
  })
  const abrir = (idPdf: string, n = 1) => { setPdf(idPdf); setPagina(n); setVista("pdfs") }
  const vinculadas = new Set((painel.data?.cadastro.normas ?? []).map((x) => texto(x.codigo).toLocaleLowerCase()))
  const jaVinculada = !!ficha && vinculadas.has(ficha.codigo.toLocaleLowerCase())
  return <>
    <div className="flex flex-wrap items-center gap-3">
      <Pilulas nome={t("project.sections")} valor={vista} mudar={setVista}
        opcoes={[["catalog", t("library.standard.catalog"), biblioteca.catalogo.length], ["pdfs", t("library.standard.pdfs"), biblioteca.arquivos.length], ["search", t("library.standard.search")]]} />
      {vista === "catalog" && <CampoDeBusca rotulo={t("library.searchReference")} valor={filtro} mudar={setFiltro} className="w-full sm:w-80" />}
      {vista !== "pdfs" && <select aria-label={t("library.segment")} value={segmento} onChange={(e) => setSegmento(e.target.value)} className="h-9 rounded-md border border-line bg-panel px-2.5">
        <option value="">{t("libraryPage.allSegments")}</option>{biblioteca.segmentos.map((s) => <option key={s}>{s}</option>)}</select>}
    </div>
    <ErroProjeto erro={vincular.error ?? carregar.error ?? remover.error ?? procurar.error} />

    {vista === "catalog" && <ListaEFicha estreita lista={<div className="p-2">
      {!visiveis.length && <p className="p-2 text-muted">{t("libraryPage.nothing", { busca: filtro })}</p>}
      {segmentos.map((s) => <section key={s} aria-label={s} className="mb-2"><h2 className="px-2.5 py-1 text-[12px] font-semibold text-muted">{s}</h2>
        {visiveis.filter((r) => r.segmento === s).map((r) => <ItemDaBiblioteca key={r.id} escolhido={r.id === ficha?.id} escolher={() => setNorma(r.id)}>
          <span className="min-w-0 flex-1"><span className="block font-semibold">{r.codigo}</span><span className="block truncate text-[12px] text-muted">{r.titulo}</span></span>
          {vinculadas.has(r.codigo.toLocaleLowerCase()) && <Check size={14} aria-label={t("library.referenceLinked")} className="shrink-0 text-ok" />}
        </ItemDaBiblioteca>)}</section>)}
    </div>} ficha={ficha && <Ficha referencia={ficha} acao={<div className="flex flex-wrap items-center gap-3">
      <Botao variante={jaVinculada ? "normal" : "primario"} disabled={!id || !painel.data || jaVinculada || vincular.isPending}
        onClick={() => vincular.mutate({ subrota: "normative-references", metodo: "POST",
          corpo: { versao: painel.data?.documento?.versao ?? 0, norma_id: ficha.id } })}>
        {jaVinculada ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}{t(jaVinculada ? "library.referenceLinked" : "library.linkReference")}
      </Botao>
      <span className="text-[12px] text-muted">{id ? projeto.data?.nome : t("libraryPage.needsProject")}</span>
    </div>} />} />}

    {vista === "pdfs" && <ListaEFicha estreita lista={<div className="flex flex-col gap-3 p-3">
      <div><EntradaDeArquivo rotulo={t("library.choosePdf")} chamada={t(carregar.isPending ? "libraryPage.uploading" : "library.choosePdf")} accept=".pdf,application/pdf" multiple disabled={carregar.isPending}
        onChange={(e) => { const arquivos = [...e.currentTarget.files ?? []]; if (arquivos.length) carregar.mutate(arquivos) }} />
        <p className="mt-1.5 text-[12px] text-muted">{t("libraryPage.pdfHelp")}</p></div>
      {biblioteca.arquivos.map((a) => <ItemDaBiblioteca key={a.id} escolhido={a.id === ficheiro?.id} escolher={() => abrir(a.id)}>
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{a.nome}</span>
          <span className="block text-[12px] text-muted">{[a.codigo, t("libraryPage.pageCount", { count: a.paginas })].filter(Boolean).join(" · ")}</span></span>
        {a.necessita_ocr && <span className="text-[12px] text-warn">{Math.round(a.cobertura * 100)}%</span>}
      </ItemDaBiblioteca>)}
      {!!Object.entries(biblioteca.duplicados).length && <p className="text-warn">
        {t("library.possibleDuplicates", { nomes: Object.values(biblioteca.duplicados).map((n) => n.join(" / ")).join(" · ") })}
      </p>}
    </div>} ficha={ficheiro ? <div className="flex h-full min-h-[70vh] flex-col gap-2 p-3 lg:min-h-0">
      <div className="flex flex-wrap items-center gap-3"><p className="mr-auto font-semibold">{ficheiro.nome}</p>
        <a href={`${raiz}/pdfs/${ficheiro.id}#page=${pagina}`} target="_blank" rel="noreferrer" className="text-accent hover:underline">{t("library.openPdf")}</a>
        <Botao disabled={remover.isPending} onClick={() => { if (window.confirm(t("libraryPage.deleteAsk", { nome: ficheiro.nome }))) remover.mutate(ficheiro.id) }}><Trash2 size={13} aria-hidden />{t("project.remove")}</Botao></div>
      {ficheiro.necessita_ocr && <p className="text-warn">{t("library.lowCoverage")}</p>}
      <iframe key={`${ficheiro.id}/${pagina}`} src={`${raiz}/pdfs/${ficheiro.id}#page=${pagina}`} className="min-h-0 w-full flex-1 rounded border border-line bg-white" title={ficheiro.nome} />
    </div> : <p className="p-5 text-muted">{t(biblioteca.arquivos.length ? "libraryPage.pickPdf" : "libraryPage.noPdfs")}</p>} />}

    {vista === "search" && <div className="min-h-0 overflow-y-auto"><Quadro titulo={t("library.searchPdfs")}>
      <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); procurar.mutate() }}>
        <CampoDeBusca rotulo={t("library.searchTerm")} valor={busca} mudar={setBusca} className="w-full sm:w-96" />
        <Botao type="submit" variante="primario" className="h-9" disabled={busca.trim().length < 2 || procurar.isPending}><Search size={14} aria-hidden />{t("library.search")}</Botao>
      </form>
      {procurar.data && <TabelaProjeto colunas={["project.name", "library.page", "library.snippet"]}
        linhas={procurar.data.map((a) => [
          <button type="button" className="text-left font-semibold text-accent hover:underline" onClick={() => abrir(a.arquivo_id, a.pagina)}>{a.nome}</button>, a.pagina, a.trecho,
        ])} />}
    </Quadro></div>}
  </>
}

function Ficha({ referencia: n, acao }: { referencia: Referencia; acao: ReactNode }) {
  const { t } = useTranslation()
  return <article className="flex max-w-4xl flex-col gap-4 p-6 text-[13.5px] leading-relaxed" aria-label={t("library.reference")}>
    <header><p className="text-[12px] text-muted">{n.segmento}</p><h2 className="text-[19px] leading-tight font-semibold">{n.codigo}</h2><p className="mt-1 text-[14.5px]">{n.titulo}</p></header>
    {acao}
    <p>{n.aplicacao}</p>
    <div><h3 className="font-semibold">{t("library.whenToConsult")}</h3><p>{n.quando_consultar}</p></div>
    <div><h3 className="font-semibold">{t("libraryPage.keyPoints")}</h3><ul className="list-disc pl-5">{n.pontos_chave.map((p) => <li key={p}>{p}</li>)}</ul></div>
    <p className="rounded-md border border-warn/50 px-3 py-2 text-warn">{n.nota_edicao}</p>
    {/^(https?):\/\//.test(n.fonte_url) && <a href={n.fonte_url} target="_blank" rel="noreferrer" className="self-start text-accent hover:underline">{t("library.officialSource")}</a>}
  </article>
}
