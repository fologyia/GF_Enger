import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { useContaAtual } from "@/modules/contas/contexto"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { abrirSecaoSalva, baixarEmissao, criarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, Numero, PaginaProjeto, TabelaProjeto, Texto, texto } from "../ProjetoUI"
import { pedido, type Projetos } from "../projeto-consultas"
import { caminhoBiblioteca, normalizarBusca, opcoes, useBiblioteca } from "./consultas"

type Tipo = "profiles" | "materials"
type Item = Projetos["ItemCatalogo"]
type Valores = Record<string, unknown>

export function CentroDosPerfis() { return <Catalogo tipo="profiles" /> }
export function CentroDosMateriais() { return <Catalogo tipo="materials" /> }

function Catalogo({ tipo }: { tipo: Tipo }) {
  const perfil = tipo === "profiles"
  const { data, error } = useBiblioteca<Projetos["CatalogoPublico"]>(`catalogs/${tipo}`)
  return <PaginaProjeto titulo={perfil ? "library.profiles" : "library.materialCatalog"}>
    {data ? <Editor tipo={tipo} catalogo={data} /> : <EsperaProjeto erro={error} />}
  </PaginaProjeto>
}

function valorNaTabela(dado: unknown) {
  return typeof dado === "number" ? new Intl.NumberFormat(idiomaAtual(), { maximumSignificantDigits: 8 }).format(dado)
    : Array.isArray(dado) ? dado.map(texto).join(" · ") : texto(dado)
}

function Editor({ tipo, catalogo }: { tipo: Tipo; catalogo: Projetos["CatalogoPublico"] }) {
  const { t } = useTranslation()
  const { conta } = useContaAtual()
  const cliente = useQueryClient()
  const { projetoId, abrirAba } = useEstacao()
  const [busca, setBusca] = useState("")
  const [grupo, setGrupo] = useState("")
  const [aplicacao, setAplicacao] = useState("")
  const [pagina, setPagina] = useState(0)
  const [selecionado, selecionar] = useState("")
  const [edicao, setEdicao] = useState<Valores | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const [origem, setOrigem] = useState("")
  const [tabela, setTabela] = useState("")
  const perfil = tipo === "profiles"
  const raiz = caminhoBiblioteca(`catalogs/${tipo}`)
  const salvo = catalogo.itens.find((p) => p.nome === selecionado)
  const filtrados = catalogo.itens.filter((p) =>
    (!grupo || p.grupo === grupo) && (!aplicacao || (Array.isArray(p.dados.aplicacoes) && p.dados.aplicacoes.includes(aplicacao))) &&
    normalizarBusca(p.nome).includes(normalizarBusca(busca)))
  const paginas = Math.max(1, Math.ceil(filtrados.length / 25))
  const atual = Math.min(pagina, paginas - 1)
  const mudarFiltro = (funcao: (valor: string) => void) => (valor: string) => { funcao(valor); setPagina(0) }
  const gravar = useMutation({
    mutationFn: (operacao: { url: string; metodo: string; dados?: unknown }) =>
      pedido<Projetos["ResultadoCatalogo"] | undefined>(operacao.url, operacao.metodo, operacao.dados),
    onSuccess: async (dado, operacao) => {
      if (operacao.metodo === "DELETE") { selecionar(""); setConfirmar(false); setEdicao(null) }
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
  const colunas = perfil ? ["area_mm2", "ix_mm4", "iy_mm4", "massa_kg_m"] : ["Sy_MPa", "Sut_MPa", "alongamento_pct"]
  return <>
    <div className={grade}>
      <Texto nome="library.searchName" valor={busca} mudar={mudarFiltro(setBusca)} />
      <Escolha nome={perfil ? "library.family" : "library.category"} valor={grupo} mudar={mudarFiltro(setGrupo)}
        opcoes={[["", t("library.all")], ...opcoes(catalogo.grupos)]} />
      {!perfil && <Escolha nome="library.application" valor={aplicacao} mudar={mudarFiltro(setAplicacao)}
        opcoes={[["", t("library.all")], ...opcoes(catalogo.aplicacoes ?? [])]} />}
    </div>
    {!!catalogo.criterios?.length && <p>{t("library.criteria")} {catalogo.criterios.join(" · ")}</p>}
    {!!Object.keys(catalogo.colisoes ?? {}).length && <details className="text-warn">
      <summary>{t("library.duplicates")}</summary>
      <ul className="list-disc pl-4">{Object.entries(catalogo.colisoes ?? {}).map(([nome, criterios]) =>
        <li key={nome}>{nome} · {criterios.join(" · ")}</li>)}</ul>
    </details>}
    <Caixa nome="library.entries">
      <p aria-live="polite" className="mb-2 text-muted">{t("library.filteredCount", { count: filtrados.length, total: catalogo.itens.length })}</p>
      <TabelaProjeto colunas={["project.name", perfil ? "library.family" : "library.category", "project.source", ...colunas.map((c) => `library.field.${c}`)]}
        linhas={filtrados.slice(atual * 25, atual * 25 + 25).map((p) => [
          <Botao onClick={() => { selecionar(p.nome); setConfirmar(false) }} aria-pressed={p.nome === selecionado}>{p.nome}</Botao>,
          p.grupo, p.origem, ...colunas.map((c) => valorNaTabela(p.dados[c])),
        ])} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Botao disabled={atual <= 0} onClick={() => setPagina(atual - 1)}>{t("library.prev")}</Botao>
        <span>{atual + 1} / {paginas}</span>
        <Botao disabled={atual >= paginas - 1} onClick={() => setPagina(atual + 1)}>{t("library.next")}</Botao>
        <Botao disabled={exportar.isPending} onClick={() => exportar.mutate()}>{t("library.downloadCsv")}</Botao>
      </div>
    </Caixa>
    {salvo && <Caixa nome="library.details">
      <h3 className="font-semibold">{salvo.nome}</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <dl className="grid gap-1">
          {catalogo.campos.map((campo) => valorNaTabela(salvo.dados[campo.id]) && <div key={campo.id}
            className="flex justify-between gap-2 border-b border-line py-1">
            <dt>{t(`library.field.${campo.id}`, { defaultValue: campo.rotulo })}</dt>
            <dd>{valorNaTabela(salvo.dados[campo.id])} {campo.unidade}</dd>
          </div>)}
        </dl>
        {perfil && <img key={salvo.nome} className="desenho-no-tema w-full rounded bg-white" alt={t("library.profileDrawing", { nome: salvo.nome })}
          src={`${caminhoBiblioteca("profile-drawing")}?nome=${encodeURIComponent(salvo.nome)}&v=${encodeURIComponent(texto(salvo.dados.atualizado_em))}`} />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {salvo.desenho && <Botao disabled={!projetoId || abrirDesenho.isPending} onClick={() => abrirDesenho.mutate(salvo)}>
          {t("library.openDrawing")}
        </Botao>}
        {administrador && <>
          <Botao onClick={() => setEdicao({ ...salvo.dados, nome: t("library.copyName", { nome: salvo.nome }) })}>
            {t("library.copy")}
          </Botao>
          {salvo.editavel && !salvo.desenho && <>
            <Botao onClick={() => setEdicao({ ...salvo.dados })}>{t("project.edit")}</Botao>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.currentTarget.checked)} /> {t("library.confirmDelete")}
            </label>
            <Botao disabled={!confirmar || gravar.isPending} onClick={() =>
              gravar.mutate({ url: `${raiz}?nome=${encodeURIComponent(salvo.nome)}`, metodo: "DELETE" })}>
              {t("project.remove")}
            </Botao>
          </>}
        </>}
      </div>
    </Caixa>}
    {administrador && <>
      <Caixa nome="library.manage">
        {edicao ? <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault()
          const dados = Object.fromEntries(catalogo.campos.flatMap((c) => edicao[c.id] == null ? [] : [[c.id, edicao[c.id]]]))
          gravar.mutate({ url: raiz, metodo: "PUT", dados: { dados } })
        }}>
          <div className={grade}>{catalogo.campos.map((c) => {
            const chave = `library.field.${c.id}`
            const nome = t(chave, { defaultValue: c.rotulo }) + (c.unidade ? ` (${c.unidade})` : "")
            const editar = (valor: unknown) => setEdicao({ ...edicao, [c.id]: valor })
            if (c.id === "categoria") return <Escolha key={c.id} nome={nome} valor={texto(edicao[c.id])}
              opcoes={opcoes(catalogo.grupos)} mudar={editar} necessario />
            if (c.tipo === "numero") return <Numero key={c.id} nome={nome} valor={edicao[c.id] as number | undefined}
              mudar={editar} minimo={0} necessario={c.obrigatorio} />
            return <Texto key={c.id} nome={nome} longo={c.tipo === "longo"} necessario={c.obrigatorio}
              valor={valorNaTabela(edicao[c.id])} mudar={(valor) => editar(c.tipo === "lista" ? valor.split(/\s*[,;·]\s*/).filter(Boolean) : valor)} />
          })}</div>
          <div className="flex gap-2">
            <Botao type="submit" variante="primario" disabled={gravar.isPending}>{t("library.saveEntry")}</Botao>
            <Botao onClick={() => setEdicao(null)}>{t("project.cancel")}</Botao>
          </div>
        </form> : <Botao onClick={() => setEdicao(perfil ? {} : { categoria: "aco" })}>{t("library.newEntry")}</Botao>}
      </Caixa>
      <Caixa nome="library.batch">
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault()
          gravar.mutate({ url: `${raiz}/batch`, metodo: "POST", dados: { origem, tabela } })
        }}>
          <Texto nome="library.batchSource" necessario valor={origem} mudar={setOrigem} />
          <Texto nome="library.batchTable" longo necessario valor={tabela} mudar={setTabela} />
          <p className="break-words font-mono text-muted">{catalogo.campos.map((campo) => campo.id).join(", ")}</p>
          <Botao type="submit" disabled={gravar.isPending}>{t("library.importTable")}</Botao>
        </form>
      </Caixa>
    </>}
    {gravar.data && <Caixa nome="project.result">
      <p role="status">{t("library.savedCount", { count: gravar.data.cadastrados.length })}</p>
      {(gravar.data.avisos ?? []).map((aviso) => <p className="text-warn" key={aviso}>{aviso}</p>)}
      {(gravar.data.rejeitados ?? []).map(([nome, erro], i) => <p key={i} className="text-err">{nome} · {erro}</p>)}
    </Caixa>}
    <ErroProjeto erro={gravar.error ?? exportar.error ?? abrirDesenho.error} />
  </>
}
