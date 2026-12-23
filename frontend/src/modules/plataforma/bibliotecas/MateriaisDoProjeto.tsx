import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { CampoDeBusca } from "@/modules/inicio/pecas"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { EscolherProjeto } from "../EscolherProjeto"
import { Quadro } from "../MolduraDoProjeto"
import { ErroProjeto, Escolha, EsperaProjeto, grade, Numero, objeto, TabelaProjeto, Texto, texto } from "../ProjetoUI"
import { pedido, rota, useEdicaoProjeto, type Projetos } from "../projeto-consultas"
import { normalizarBusca, opcoes } from "./consultas"
import { MolduraDaBiblioteca } from "./Moldura"

type Dados = Projetos["MateriaisDoProjeto"]
type Material = Projetos["MaterialDoProjeto"]
type Propriedades = NonNullable<Material["propriedades"]>
type Formulario = Pick<Material, "nome" | "origem_tipo"> & Partial<Omit<Material, "id" | "origem_registro" | "avaliacao">>
const inicial: Formulario = { nome: "", origem_tipo: "Valor típico / estimativa" }

/** Alguns rótulos já trazem a unidade. */
const rotuloComUnidade = (rotulo: string, unidade: string) => rotulo.endsWith(`(${unidade})`) ? rotulo : `${rotulo} (${unidade})`

export function CentroDosMateriaisDoProjeto() {
  const id = useEstacao((s) => s.projetoId)
  const consulta = useQuery({
    queryKey: ["materiais-do-projeto", id], enabled: !!id,
    queryFn: () => pedido<Dados>(rota(id!, "project-materials"), "GET"),
  })
  const nome = useProjeto(id).data?.nome
  const { t } = useTranslation()
  if (!id) return <EscolherProjeto titulo={t("library.projectMaterials")} />
  return <MolduraDaBiblioteca titulo="library.projectMaterials" ajuda="libraryPage.about.doProjeto" acoes={<span className="text-muted">{nome}</span>}>
    {consulta.data ? <Editor key={id} id={id} dados={consulta.data} /> : <EsperaProjeto erro={consulta.error} />}
  </MolduraDaBiblioteca>
}

function Editor({ id, dados }: { id: string; dados: Dados }) {
  const { t } = useTranslation()
  const [referencia, setReferencia] = useState("")
  const [busca, setBusca] = useState("")
  const [alvo, setAlvo] = useState("")
  const [comparar, setComparar] = useState<string[]>([])
  const [referenciaComparada, setReferenciaComparada] = useState("")
  const [material, setMaterial] = useState<Formulario>(inicial)
  const acao = useEdicaoProjeto(id, "materiais-do-projeto")
  const versao = dados.documento?.versao ?? 0
  const controles = ["nome", "familia", "condicao", "forma_produto", "fonte", "documento", "edicao", "pagina_clausula",
    "lote", "data_verificacao", "responsavel_verificacao", "aplicabilidade", "observacoes"] as const
  const lista = dados.materiais.filter((x) => normalizarBusca(x.nome).includes(normalizarBusca(busca)))
  const editado = dados.materiais.find((x) => x.id === alvo)
  const referencias = dados.referencia.map((r) => ({
    id: `referencia/${texto(r.id)}`, nome: texto(r.nome), avaliacao: objeto(r.avaliacao),
    propriedades: objeto(r.propriedades), fonte: texto(r.fonte), origem_tipo: texto(r.origem_tipo),
  }))
  const registros = [...dados.materiais, ...referencias].filter((x) => comparar.includes(x.id))
  const alternar = (id_: string, incluir: boolean) =>
    setComparar((atual) => incluir ? [...new Set([...atual, id_])].slice(0, 3) : atual.filter((i) => i !== id_))
  const varrer = (x: Material) => {
    const { id: idMaterial, origem_registro, avaliacao, ...campos } = x
    void origem_registro; void avaliacao
    setAlvo(idMaterial); setMaterial(campos)
  }
  const novo = () => { setAlvo(""); setReferencia(""); setMaterial(inicial) }
  const atual = alvo ? `project-materials/${alvo}` : "project-materials"
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
    <Quadro titulo={t("library.materialRecords")} acoes={dados.materiais.length > 5 && <CampoDeBusca rotulo={t("library.searchName")} valor={busca} mudar={setBusca} className="w-60" />}>
      <TabelaProjeto colunas={["project.name", "library.materialTrust", "project.source", "project.actions"]}
        linhas={lista.map((m) => [
          m.nome, texto(m.avaliacao.nivel), m.fonte,
          <div className="flex flex-wrap items-center gap-2">
            <Botao onClick={() => varrer(m)}>{t("project.edit")}</Botao>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={comparar.includes(m.id)} disabled={!comparar.includes(m.id) && comparar.length >= 3}
                onChange={(e) => alternar(m.id, e.currentTarget.checked)} /> {t("project.compare")}
            </label>
          </div>,
        ])} />
      <div className="my-2 flex flex-wrap items-end gap-2">
        <Escolha nome="library.compareReference" valor={referenciaComparada} mudar={setReferenciaComparada}
          opcoes={[["", "—"], ...referencias.filter((r) => !comparar.includes(r.id)).map((r): [string, string] => [r.id, r.nome])]} />
        <Botao disabled={!referenciaComparada || comparar.length >= 3} onClick={() => {
          alternar(referenciaComparada, true); setReferenciaComparada("")
        }}>{t("project.compare")}</Botao>
        {registros.filter((m) => m.id.startsWith("referencia/")).map((m) => <Botao key={m.id}
          onClick={() => alternar(m.id, false)}>{t("library.removeComparison", { nome: m.nome })}</Botao>)}
      </div>
      {!!registros.length && <TabelaProjeto colunas={["library.quantity", ...registros.map((m) => m.nome)]}
        linhas={[
          ...dados.campos.map((campo) => [
            rotuloComUnidade(t(`library.field.${campo.id}`, { defaultValue: campo.rotulo }), campo.unidade),
            ...registros.map((m) => texto(objeto(m.propriedades)[campo.id]) || "—"),
          ]),
          [t("library.materialTrust"), ...registros.map((m) => texto(m.avaliacao.nivel))],
          [t("project.source"), ...registros.map((m) => m.fonte || m.origem_tipo)],
        ]} />}
    </Quadro>
    <Quadro titulo={t(alvo ? "library.editMaterial" : "library.newMaterial")}>
      {editado && <div className="mb-2 space-y-1">
        <p className="font-medium">{texto(editado.avaliacao.nivel)}</p>
        {Object.entries(editado.avaliacao).filter(([chave, valor]) => chave !== "nivel" && Array.isArray(valor))
          .flatMap(([, valor]) => (valor as unknown[]).filter((v) => typeof v === "string")).map((nota, i) =>
            <p className="text-warn" key={i}>{texto(nota)}</p>)}
      </div>}
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        acao.mutate({ subrota: atual, metodo: alvo ? "PUT" : "POST", corpo: { versao, material } }, { onSuccess: novo })
      }}>
        <Escolha nome="library.copyReference" valor={referencia} mudar={(v) => {
          setReferencia(v)
          const ref = dados.referencia.find((r) => texto(r.nome) === v)
          if (!ref) return
          setMaterial({
            ...material, nome: texto(ref.nome), familia: texto(ref.familia), condicao: texto(ref.condicao),
            propriedades: objeto(ref.propriedades) as Propriedades, origem_tipo: "Valor típico / estimativa",
          })
        }} opcoes={[["", "—"], ...opcoes(dados.referencia.map((m) => texto(m.nome)))]} />
        <div className={grade}>
          <Escolha nome="library.sourceKind" valor={material.origem_tipo} opcoes={opcoes(dados.tipos_origem)}
            mudar={(origem_tipo) => setMaterial({ ...material, origem_tipo })} />
          {controles.map((c) => <Texto key={c} nome={`library.field.${c}`}
            longo={c === "aplicabilidade" || c === "observacoes"} tipo={c === "data_verificacao" ? "date" : "text"}
            necessario={c === "nome"} valor={material[c]} mudar={(valor) => setMaterial({ ...material, [c]: valor })} />)}
          {dados.campos.map((c) => <Numero key={c.id}
            nome={rotuloComUnidade(t(`library.field.${c.id}`, { defaultValue: c.rotulo }), c.unidade)}
            valor={material.propriedades?.[c.id as keyof Propriedades]}
            mudar={(valor) => setMaterial({ ...material, propriedades: { ...material.propriedades, [c.id]: valor } })} />)}
        </div>
        {!!dados.componentes.length && <fieldset>
          <legend>{t("project.componentes")}</legend>
          <div className="flex flex-wrap gap-2">{dados.componentes.map((c) => <label className="flex items-center gap-1" key={c.id}>
            <input type="checkbox" checked={material.vinculacoes?.includes(c.id) ?? false} onChange={(e) => {
              const atuais = material.vinculacoes ?? []
              setMaterial({ ...material, vinculacoes: e.currentTarget.checked ? [...atuais, c.id] : atuais.filter((x) => x !== c.id) })
            }} /> {c.nome}
          </label>)}</div>
        </fieldset>}
        <div className="flex flex-wrap items-center gap-2">
          <Botao type="submit" variante="primario" disabled={acao.isPending}>{t("library.saveMaterial")}</Botao>
          {alvo && <>
            <Botao onClick={novo}>{t("project.cancel")}</Botao>
            <Botao disabled={acao.isPending} onClick={() => window.confirm(t("libraryPage.deleteAsk", { nome: material.nome })) &&
              acao.mutate({ subrota: `${atual}?versao=${versao}`, metodo: "DELETE" }, { onSuccess: novo })}>{t("project.remove")}</Botao>
          </>}
        </div>
      </form>
      <ErroProjeto erro={acao.error} />
    </Quadro>
  </div>
}
