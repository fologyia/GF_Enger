/** Os materiais de verdade do projeto: a lista, a comparação embaixo dela e, ao lado, a ficha do escolhido ou o cadastro. */
import { useQuery } from "@tanstack/react-query"
import { Copy, Pencil, Plus, Trash2, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { combina } from "@/modules/inicio/areas"
import { CampoDeBusca } from "@/modules/inicio/pecas"
import { useProjeto } from "@/services/consultas"
import { useEscolha } from "@/stores/escolhas"
import { useEstacao } from "@/stores/workspace"

import { EscolherProjeto } from "../EscolherProjeto"
import { CAMPOS, Marca, ParteDoFormulario, PeDoFormulario, Preenchidos, useDescartar, type Cor } from "../FichaDoCadastro"
import { ErroProjeto, Escolha, EsperaProjeto, Numero, objeto, TabelaProjeto, Texto, texto } from "../ProjetoUI"
import { pedido, rota, useEdicaoProjeto, type Projetos } from "../projeto-consultas"
import { opcoes } from "./consultas"
import { ListaEFicha, MolduraDaBiblioteca } from "./Moldura"
import { usePreferenciasDaBiblioteca } from "./preferencias"

type Dados = Projetos["MateriaisDoProjeto"]
type Material = Projetos["MaterialDoProjeto"]
type Propriedades = NonNullable<Material["propriedades"]>
type Formulario = Pick<Material, "nome" | "origem_tipo"> & Partial<Omit<Material, "id" | "origem_registro" | "avaliacao">>

const NIVEL: Record<string, Cor> = { Confirmado: "ok", "Rastreável": "accent", Condicional: "warn" }
const QUEM = ["familia", "condicao", "forma_produto"] as const
const ORIGEM = ["fonte", "documento", "edicao", "pagina_clausula", "lote"] as const
const CONFERENCIA = ["data_verificacao", "responsavel_verificacao", "aplicabilidade", "observacoes"] as const

/** Alguns rótulos já trazem a unidade. */
const semUnidade = (rotulo: string) => rotulo.replace(/ \([^)]*\)$/, "")

function doMaterial({ id, origem_registro, avaliacao, ...campos }: Material): Formulario {
  void id; void origem_registro; void avaliacao
  return campos
}

export function CentroDosMateriaisDoProjeto() {
  const { t } = useTranslation()
  const id = useEstacao((s) => s.projetoId)
  const consulta = useQuery({
    queryKey: ["materiais-do-projeto", id], enabled: !!id,
    queryFn: () => pedido<Dados>(rota(id!, "project-materials"), "GET"),
  })
  if (!id) return <EscolherProjeto titulo={t("library.projectMaterials")} />
  return consulta.data ? <Editor key={id} id={id} dados={consulta.data} />
    : <MolduraDaBiblioteca titulo="library.projectMaterials" ajuda="libraryPage.about.doProjeto"><EsperaProjeto erro={consulta.error} /></MolduraDaBiblioteca>
}

function Editor({ id, dados }: { id: string; dados: Dados }) {
  const { t, i18n } = useTranslation()
  const projeto = useProjeto(id).data?.nome
  const { nome: eu } = usePreferenciasDaBiblioteca()
  const [busca, setBusca] = useState("")
  const [escolhido, escolher] = useEscolha(`materiais:${id}`)
  const [comparar, setComparar] = useState<string[]>([])
  /** O cadastro aberto; `alvo` vazio é um material novo. Sem nenhum material, a tela já abre no cadastro. */
  const vazio = (): Formulario => ({ nome: "", origem_tipo: "Valor típico / estimativa", ...(eu && { responsavel_verificacao: eu }) })
  const [edicao, setEdicao] = useState<{ alvo: string; material: Formulario; inicial: string } | null>(null)
  const [referencia, setReferencia] = useState("")
  const acao = useEdicaoProjeto(id, "materiais-do-projeto")
  const versao = dados.documento?.versao ?? 0
  const aberto = edicao ?? (dados.materiais.length ? null : { alvo: "", material: vazio(), inicial: JSON.stringify(vazio()) })
  const descartar = useDescartar(!!aberto && JSON.stringify(aberto.material) !== aberto.inicial)

  const numero = (valor: unknown) => typeof valor === "number" ? new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 6 }).format(valor) : ""
  const rotulo = (campo: string) => semUnidade(t(`library.field.${campo}`, { defaultValue: dados.campos.find((c) => c.id === campo)?.rotulo ?? campo }))
  const unidade = (campo: string) => { const u = dados.campos.find((c) => c.id === campo)?.unidade ?? ""; return u === "-" ? "" : u }
  const comUnidade = (campo: string) => rotulo(campo) + (unidade(campo) && ` (${unidade(campo)})`)
  const nivel = (m: { avaliacao: Record<string, unknown> }) => {
    const valor = texto(m.avaliacao.nivel)
    return <Marca cor={NIVEL[valor] ?? "neutra"}>{t(`record.trust.${valor}`, { defaultValue: valor })}</Marca>
  }
  const origem = (tipo: string) => t(`record.origin.${tipo}`, { defaultValue: tipo })

  const lista = dados.materiais.filter((m) => combina([m.nome, m.familia, m.fonte, m.lote].join(" "), busca))
  const ficha = dados.materiais.find((m) => m.id === escolhido) ?? lista[0]
  const referencias = dados.referencia.map((r) => ({
    id: `referencia/${texto(r.id)}`, nome: texto(r.nome), avaliacao: objeto(r.avaliacao),
    propriedades: objeto(r.propriedades), fonte: texto(r.fonte), origem_tipo: texto(r.origem_tipo),
  }))
  const lado = [...dados.materiais, ...referencias].filter((m) => comparar.includes(m.id))
  const alternar = (qual: string, incluir: boolean) =>
    setComparar((atual) => incluir ? [...new Set([...atual, qual])].slice(0, 3) : atual.filter((i) => i !== qual))

  const abrir = (alvo: string, material: Formulario) => { acao.reset(); setReferencia(""); setEdicao({ alvo, material, inicial: JSON.stringify(material) }) }
  const fechar = () => { acao.reset(); setEdicao(null) }
  const mudar = (campos: Partial<Formulario>) => aberto && setEdicao({ ...aberto, material: { ...aberto.material, ...campos } })
  const ver = (qual: string) => { if (descartar()) { escolher(qual); fechar() } }
  const partirDe = (nome: string) => {
    setReferencia(nome)
    const ref = dados.referencia.find((r) => texto(r.nome) === nome)
    if (ref) mudar({ nome: texto(ref.nome), familia: texto(ref.familia), condicao: texto(ref.condicao),
      propriedades: objeto(ref.propriedades) as Propriedades, origem_tipo: "Valor típico / estimativa" })
  }
  const gravar = () => {
    if (!aberto) return
    const { alvo, material } = aberto
    acao.mutate({ subrota: alvo ? `project-materials/${alvo}` : "project-materials", metodo: alvo ? "PUT" : "POST", corpo: { versao, material } }, {
      onSuccess: (resposta) => {
        const antes = new Set(dados.materiais.map((m) => m.id))
        escolher(alvo || ((resposta as Dados).materiais.find((m) => !antes.has(m.id))?.id ?? ""))
        setEdicao(null)
      },
    })
  }

  const tabela = <>
    {lista.length ? <table className="w-full text-left">
      <thead className="text-[12px] text-muted shadow-[0_1px_0_var(--line)]"><tr>
        {[["nome", t("project.name")], ["Sy_MPa", comUnidade("Sy_MPa")], ["Sut_MPa", comUnidade("Sut_MPa")], ["origem", t("project.source")], ["nivel", t("library.materialTrust")], ["comparar", t("project.compare")]]
          .map(([chave, nome]) => <th key={chave} scope="col" className={cx("sticky top-0 z-[1] bg-panel px-3 py-2.5 font-medium", chave!.endsWith("MPa") && "text-right")}>{nome}</th>)}
      </tr></thead>
      <tbody>{lista.map((m) => {
        const aqui = m.id === (aberto ? aberto.alvo : ficha?.id)
        return <tr key={m.id} onClick={() => ver(m.id)} className={cx("cursor-pointer border-t border-line", aqui ? "bg-accent-soft" : "hover:bg-surface")}>
          <td className="px-3 py-2"><button type="button" aria-pressed={aqui} className={cx("block text-left font-semibold", aqui && "text-accent")}>{m.nome}</button>
            <span className="text-[12px] text-muted">{[m.familia, m.forma_produto].filter(Boolean).join(" · ")}</span></td>
          {["Sy_MPa", "Sut_MPa"].map((c) => <td key={c} className="px-3 py-2 text-right tabular-nums">{numero(objeto(m.propriedades)[c]) || "—"}</td>)}
          <td className="px-3 py-2">{m.fonte || origem(m.origem_tipo)}{m.lote && <span className="block text-[12px] text-muted">{t("library.field.lote")} {m.lote}</span>}</td>
          <td className="px-3 py-2">{nivel(m)}</td>
          <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={t("record.compareThis", { nome: m.nome })} checked={comparar.includes(m.id)}
            disabled={!comparar.includes(m.id) && comparar.length >= 3} onChange={(e) => alternar(m.id, e.currentTarget.checked)} /></td>
        </tr>
      })}</tbody>
    </table> : <p className="p-4 text-muted">{t(dados.materiais.length ? "libraryPage.nothing" : "record.noMaterials", { busca })}</p>}

    <section aria-label={t("record.sideBySide")} className="border-t border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-1 text-[13.5px] font-semibold">{t("record.sideBySide")}</h2>
        {lado.map((m) => <button key={m.id} type="button" aria-label={t("library.removeComparison", { nome: m.nome })} onClick={() => alternar(m.id, false)}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[12px] hover:border-accent">{m.nome}<X size={12} aria-hidden /></button>)}
        <select aria-label={t("library.compareReference")} value="" disabled={comparar.length >= 3} onChange={(e) => alternar(e.target.value, true)}
          className="h-7 max-w-64 rounded border border-line bg-panel px-2 text-[12px] disabled:opacity-45">
          <option value="">{t("record.addReference")}</option>
          {referencias.filter((r) => !comparar.includes(r.id)).map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
        </select>
      </div>
      {!lado.length ? <p className="mt-2 text-muted">{t("record.compareHelp")}</p> : <div className="mt-3"><TabelaProjeto colunas={["library.quantity", ...lado.map((m) => m.nome)]} linhas={[
        ...dados.campos.filter((c) => lado.some((m) => typeof objeto(m.propriedades)[c.id] === "number"))
          .map((c) => [comUnidade(c.id), ...lado.map((m) => <span className="tabular-nums">{numero(objeto(m.propriedades)[c.id]) || "—"}</span>)]),
        [t("library.materialTrust"), ...lado.map((m) => nivel(m))],
        [t("project.source"), ...lado.map((m) => m.fonte || origem(m.origem_tipo))],
      ]} /></div>}
    </section>
  </>

  const formulario = aberto && <form className="flex min-h-full flex-col" aria-label={t(aberto.alvo ? "library.editMaterial" : "library.newMaterial")}
    onSubmit={(e) => { e.preventDefault(); gravar() }}>
    <header className="border-b border-line px-5 py-3.5"><h2 className="text-[16px] font-semibold">{t(aberto.alvo ? "library.editMaterial" : "library.newMaterial")}</h2>
      {!aberto.alvo && <div className="mt-2.5"><Escolha nome="library.copyReference" valor={referencia} mudar={partirDe}
        opcoes={[["", t("record.fromScratch")], ...opcoes(dados.referencia.map((m) => texto(m.nome)))]} /></div>}</header>
    <ParteDoFormulario titulo={t("record.part.material")}><div className={CAMPOS}>
      <Texto nome="library.field.nome" necessario valor={aberto.material.nome} mudar={(nome) => mudar({ nome })} />
      {QUEM.map((c) => <Texto key={c} nome={`library.field.${c}`} valor={aberto.material[c]} mudar={(v) => mudar({ [c]: v })} />)}
    </div></ParteDoFormulario>
    <ParteDoFormulario titulo={t("record.part.properties")} ajuda={t("record.part.propertiesHelp")}><div className={CAMPOS}>
      {dados.campos.map((c) => <Numero key={c.id} nome={comUnidade(c.id)} valor={aberto.material.propriedades?.[c.id as keyof Propriedades]}
        mudar={(v) => mudar({ propriedades: { ...aberto.material.propriedades, [c.id]: v } })} />)}
    </div></ParteDoFormulario>
    <ParteDoFormulario titulo={t("record.part.source")} ajuda={t("record.part.sourceHelp")}><div className={CAMPOS}>
      <Escolha nome="library.sourceKind" valor={aberto.material.origem_tipo} opcoes={dados.tipos_origem.map((o) => [o, origem(o)])} mudar={(origem_tipo) => mudar({ origem_tipo })} />
      {ORIGEM.map((c) => <Texto key={c} nome={`library.field.${c}`} valor={aberto.material[c]} mudar={(v) => mudar({ [c]: v })} />)}
    </div></ParteDoFormulario>
    <ParteDoFormulario titulo={t("record.part.check")} ajuda={t("record.part.checkHelp")} aberta={!!aberto.alvo}><div className={CAMPOS}>
      {CONFERENCIA.map((c) => <Texto key={c} nome={`library.field.${c}`} longo={c === "aplicabilidade" || c === "observacoes"} tipo={c === "data_verificacao" ? "date" : "text"}
        valor={aberto.material[c]} mudar={(v) => mudar({ [c]: v })} />)}
      {!!dados.componentes.length && <fieldset className="sm:col-span-2"><legend className="mb-1 text-muted">{t("record.usedIn")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">{dados.componentes.map((c) => <label className="flex items-center gap-1.5" key={c.id}>
          <input type="checkbox" checked={aberto.material.vinculacoes?.includes(c.id) ?? false} onChange={(e) => {
            const atuais = aberto.material.vinculacoes ?? []
            mudar({ vinculacoes: e.currentTarget.checked ? [...atuais, c.id] : atuais.filter((x) => x !== c.id) })
          }} />{c.nome}</label>)}</div></fieldset>}
    </div></ParteDoFormulario>
    <div className="flex-1" />
    <PeDoFormulario gravar={t("library.saveMaterial")} gravando={acao.isPending} cancelar={dados.materiais.length ? () => descartar() && fechar() : undefined}
      erro={acao.error && <ErroProjeto erro={acao.error} />} />
  </form>

  return <MolduraDaBiblioteca fixa titulo="library.projectMaterials" ajuda="libraryPage.about.doProjeto" acoes={<div className="flex items-center gap-3">
    <span className="text-muted">{projeto}</span>
    <Botao variante="primario" className="h-9" onClick={() => descartar() && abrir("", vazio())}><Plus size={14} aria-hidden />{t("record.newMaterial")}</Botao>
  </div>}>
    {dados.materiais.length > 5 && <div className="flex flex-wrap items-center gap-3"><CampoDeBusca rotulo={t("library.searchName")} valor={busca} mudar={setBusca} className="w-full sm:w-80" />
      <p aria-live="polite" className="text-muted">{t("library.filteredCount", { count: lista.length, total: dados.materiais.length })}</p></div>}
    <ListaEFicha lista={tabela} ficha={formulario || (ficha && <Ficha m={ficha} nivel={nivel(ficha)} numero={numero} rotulo={rotulo} unidade={unidade} origem={origem} dados={dados}
      erro={acao.error} editar={() => abrir(ficha.id, doMaterial(ficha))} copiar={() => abrir("", { ...doMaterial(ficha), nome: t("library.copyName", { nome: ficha.nome }) })}
      remover={() => window.confirm(t("libraryPage.deleteAsk", { nome: ficha.nome })) &&
        acao.mutate({ subrota: `project-materials/${ficha.id}?versao=${versao}`, metodo: "DELETE" }, { onSuccess: () => { alternar(ficha.id, false); escolher("") } })} />)} />
  </MolduraDaBiblioteca>
}

function Ficha({ m, nivel, numero, rotulo, unidade, origem, dados, erro, editar, copiar, remover }: {
  m: Material; nivel: ReactNode; numero: (v: unknown) => string; rotulo: (c: string) => string; unidade: (c: string) => string; origem: (t: string) => string
  dados: Dados; erro: unknown; editar: () => void; copiar: () => void; remover: () => void
}) {
  const { t, i18n } = useTranslation()
  const indice = Number(m.avaliacao.indice_rastreabilidade ?? 0)
  const pendencias = Array.isArray(m.avaliacao.pendencias) ? m.avaliacao.pendencias.map(texto) : []
  const com = dados.campos.filter((c) => numero(objeto(m.propriedades)[c.id]))
  const usado = dados.componentes.filter((c) => m.vinculacoes?.includes(c.id)).map((c) => c.nome)
  return <article className="flex flex-col gap-4 p-5" aria-label={t("library.details")}>
    <header><div className="flex flex-wrap items-center gap-2.5"><h2 className="text-[18px] leading-tight font-semibold">{m.nome}</h2>{nivel}</div>
      <p className="mt-0.5 text-muted">{[m.familia, m.condicao, m.forma_produto].filter(Boolean).join(" · ")}</p></header>
    <div className="flex flex-wrap gap-2">
      <Botao onClick={editar}><Pencil size={13} aria-hidden />{t("project.edit")}</Botao>
      <Botao onClick={copiar}><Copy size={13} aria-hidden />{t("library.copy")}</Botao>
      <Botao onClick={remover}><Trash2 size={13} aria-hidden />{t("project.remove")}</Botao>
    </div>
    <ErroProjeto erro={erro} />
    {com.length ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">{com.map((c) => <li key={c.id} className="rounded-md border border-line bg-surface px-3 py-2">
      <span className="block text-[11.5px] leading-tight text-muted">{rotulo(c.id)}</span>
      <span className="text-[16px] font-semibold tabular-nums">{numero(objeto(m.propriedades)[c.id])}</span> <span className="text-[12px] text-muted">{unidade(c.id)}</span>
    </li>)}</ul> : <p className="text-warn">{t("record.noProperties")}</p>}
    <section><h3 className="mb-1 font-semibold">{t("record.part.source")}</h3><Preenchidos dados={[
      [t("library.sourceKind"), origem(m.origem_tipo)], ...ORIGEM.map((c): [string, string] => [t(`library.field.${c}`), m[c] ?? ""]),
      [t("library.field.responsavel_verificacao"), m.responsavel_verificacao],
      [t("library.field.data_verificacao"), m.data_verificacao ? new Date(`${m.data_verificacao}T12:00`).toLocaleDateString(i18n.language) : ""],
      [t("library.field.aplicabilidade"), m.aplicabilidade], [t("record.usedIn"), usado.join(", ")], [t("library.field.observacoes"), m.observacoes],
    ]} /></section>
    <section><h3 className="mb-1.5 flex items-baseline justify-between gap-3 font-semibold">{t("record.trace")}<span className="font-normal text-muted tabular-nums">{t("record.traceOf", { indice })}</span></h3>
      <div role="img" aria-label={t("record.traceOf", { indice })} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={cx("h-full rounded-full", indice >= 70 ? "bg-ok" : indice >= 40 ? "bg-warn" : "bg-muted")} style={{ width: `${indice}%` }} /></div>
      {pendencias.length ? <><p className="mt-2.5">{t("record.missing")}</p><ul className="mt-0.5 list-disc pl-5 text-muted">{pendencias.map((p) => <li key={p}>{p}</li>)}</ul></>
        : <p className="mt-2.5 text-ok">{t("record.nothingMissing")}</p>}
      <p className="mt-2 text-[12px] text-muted">{texto(m.avaliacao.aviso)}</p></section>
  </article>
}
