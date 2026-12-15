import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, EntradaDeArquivo } from "@/components/ui"
import { ErroDaApi } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, PaginaProjeto, TabelaProjeto, Texto, texto } from "../ProjetoUI"
import { pedido, useEdicaoProjeto, usePainel, type Projetos } from "../projeto-consultas"
import { caminhoBiblioteca, normalizarBusca, opcoes, useBiblioteca } from "./consultas"

type Biblioteca = Projetos["BibliotecaNormativa"]
type PDF = Projetos["ArquivoDeNorma"]
type Referencia = Projetos["ReferenciaNormativa"]

export function CentroDasNormas() {
  const { data, error } = useBiblioteca<Biblioteca>("standards")
  return <PaginaProjeto titulo="library.standards">
    {data ? <Normas biblioteca={data} /> : <EsperaProjeto erro={error} />}
  </PaginaProjeto>
}

function Normas({ biblioteca }: { biblioteca: Biblioteca }) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const id = useEstacao((s) => s.projetoId)
  const painel = usePainel(id)
  const vincular = useEdicaoProjeto(id ?? "", "normas-projeto")
  const [vista, setVista] = useState("catalog")
  const [filtro, setFiltro] = useState("")
  const [segmento, setSegmento] = useState("")
  const [norma, setNorma] = useState(biblioteca.catalogo[0]?.id ?? "")
  const [pdf, setPdf] = useState("")
  const [pagina, setPagina] = useState(1)
  const [busca, setBusca] = useState("")
  const [escolhidos, setEscolhidos] = useState<File[]>([])
  const [confirmar, setConfirmar] = useState(false)
  const raiz = caminhoBiblioteca("standards")
  const ficheiro = biblioteca.arquivos.find((a) => a.id === pdf)
  const filtroNormalizado = normalizarBusca(filtro)
  const visiveis = biblioteca.catalogo.filter((r) => (!segmento || r.segmento === segmento) &&
    normalizarBusca([r.codigo, r.titulo, r.aplicacao, ...r.modulos, ...(r.palavras_chave ?? [])].join(" ")).includes(filtroNormalizado))
  const ficha = visiveis.find((n) => n.id === norma) ?? visiveis[0]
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
    onSuccess: (ultimo) => { setEscolhidos([]); if (ultimo) { setPdf(ultimo.id); setPagina(1) } },
  })
  const remover = useMutation({
    mutationFn: (idPdf: string) => pedido(`${raiz}/pdfs/${idPdf}`, "DELETE"),
    onSuccess: () => { setPdf(""); setConfirmar(false); return refresh() },
  })
  const procurar = useMutation({
    mutationFn: () => pedido<Projetos["ResultadoDeBusca"][]>(`${raiz}/search`, "POST", {
      consulta: busca, segmentos: segmento ? [segmento] : [],
    }),
  })
  const abrir = (idPdf: string, n = 1) => { setPdf(idPdf); setPagina(n); setConfirmar(false); setVista("pdfs") }
  const jaVinculada = painel.data?.cadastro.normas?.some((x) => texto(x.codigo).toLocaleLowerCase() === ficha?.codigo.toLocaleLowerCase())
  return <>
    <nav className="flex flex-wrap gap-2" aria-label={t("project.sections")}>
      {["catalog", "pdfs", "search"].map((v) => <Botao key={v} aria-pressed={vista === v}
        variante={vista === v ? "primario" : "normal"} onClick={() => setVista(v)}>{t(`library.standard.${v}`)}</Botao>)}
    </nav>
    {vista !== "pdfs" && <Escolha nome="library.segment" valor={segmento} mudar={setSegmento}
      opcoes={[["", t("library.all")], ...opcoes(biblioteca.segmentos)]} />}
    {vista === "catalog" && <>
      <div className={grade}>
        <Texto nome="library.searchReference" valor={filtro} mudar={setFiltro} />
        <Escolha nome="library.reference" valor={ficha?.id ?? ""} mudar={setNorma}
          opcoes={visiveis.map((n) => [n.id, `${n.codigo} · ${n.titulo}`])} />
      </div>
      {ficha ? <Ficha referencia={ficha} /> : <p className="text-muted">{t("project.noItems")}</p>}
      {ficha && <Botao disabled={!id || !painel.data || !!jaVinculada || vincular.isPending}
        onClick={() => vincular.mutate({ subrota: "normative-references", metodo: "POST",
          corpo: { versao: painel.data?.documento?.versao ?? 0, norma_id: ficha.id } })}>
        {t(jaVinculada ? "library.referenceLinked" : "library.linkReference")}
      </Botao>}
      <ErroProjeto erro={vincular.error} />
    </>}
    {vista === "pdfs" && <>
      <Caixa nome="library.myPdfs">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault()
          if (escolhidos.length) carregar.mutate(escolhidos)
        }}>
          <div className="grid gap-1">
            <span>{t("library.choosePdf")}</span>
            <EntradaDeArquivo rotulo={t("library.choosePdf")} accept=".pdf,application/pdf" multiple
              onChange={(e) => setEscolhidos([...e.currentTarget.files ?? []])} />
          </div>
          <Botao type="submit" disabled={!escolhidos.length || carregar.isPending}>{t("library.uploadPdf")}</Botao>
        </form>
        <TabelaProjeto colunas={["project.name", "library.reference", "library.pages", "library.textCoverage"]}
          linhas={biblioteca.arquivos.map((a) => [<Botao onClick={() => abrir(a.id)}>{a.nome}</Botao>, a.codigo, a.paginas,
            `${Math.round(a.cobertura * 100)}%`])} />
        {!!Object.entries(biblioteca.duplicados).length && <p className="text-warn">
          {t("library.possibleDuplicates", { nomes: Object.values(biblioteca.duplicados).map((n) => n.join(" / ")).join(" · ") })}
        </p>}
      </Caixa>
      {ficheiro && <Caixa nome="library.viewer">
        <p className="font-medium">{ficheiro.nome}</p>
        {ficheiro.necessita_ocr && <p className="text-warn">{t("library.lowCoverage")}</p>}
        <div className="my-2 flex flex-wrap items-center gap-2">
          <a href={`${raiz}/pdfs/${ficheiro.id}#page=${pagina}`} target="_blank" rel="noreferrer"
            className="text-accent underline">{t("library.openPdf")}</a>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.currentTarget.checked)} /> {t("library.confirmDelete")}
          </label>
          <Botao disabled={!confirmar || remover.isPending} onClick={() => remover.mutate(ficheiro.id)}>{t("project.remove")}</Botao>
        </div>
        <iframe key={`${ficheiro.id}/${pagina}`} src={`${raiz}/pdfs/${ficheiro.id}#page=${pagina}`}
          className="h-[64vh] w-full rounded border border-line bg-white" title={ficheiro.nome} />
      </Caixa>}
      <ErroProjeto erro={carregar.error ?? remover.error} />
    </>}
    {vista === "search" && <Caixa nome="library.searchPdfs">
      <form className="mb-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); procurar.mutate() }}>
        <Texto nome="library.searchTerm" necessario valor={busca} mudar={setBusca} />
        <Botao type="submit" disabled={busca.trim().length < 2 || procurar.isPending}>{t("library.search")}</Botao>
      </form>
      {procurar.data && <TabelaProjeto colunas={["project.name", "library.page", "library.snippet"]}
        linhas={procurar.data.map((a) => [
          <Botao onClick={() => abrir(a.arquivo_id, a.pagina)}>{a.nome}</Botao>, a.pagina, a.trecho,
        ])} />}
      <ErroProjeto erro={procurar.error} />
    </Caixa>}
  </>
}

function Ficha({ referencia: n }: { referencia: Referencia }) {
  const { t } = useTranslation()
  return <Caixa nome="library.reference">
    <h2 className="text-sm font-semibold">{n.codigo} · {n.titulo}</h2>
    <p className="my-1">{n.aplicacao}</p>
    <p><strong>{t("library.whenToConsult")}</strong> {n.quando_consultar}</p>
    <ul className="list-disc py-2 pl-5">{n.pontos_chave.map((p) => <li key={p}>{p}</li>)}</ul>
    <p className="text-warn">{n.nota_edicao}</p>
    {/^(https?):\/\//.test(n.fonte_url) && <a href={n.fonte_url} target="_blank" rel="noreferrer"
      className="mt-2 inline-block text-accent underline">{t("library.officialSource")}</a>}
  </Caixa>
}
