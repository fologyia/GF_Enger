/** Os dados do projeto em blocos, com a barra de gravar sempre à vista. O que se escreve não se perde ao trocar de tela. */
import { Plus, Trash2 } from "lucide-react"
import { useRef } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone } from "@/components/ui"
import type { Projeto } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useRascunho } from "@/stores/rascunhos"
import { useEstacao } from "@/stores/workspace"

import { MolduraDoProjeto, Quadro, SECAO } from "./MolduraDoProjeto"
import { campo, ErroProjeto, EsperaProjeto, Numero, objeto, Texto, texto } from "./ProjetoUI"
import { useEdicaoProjeto, usePainel, type Projetos } from "./projeto-consultas"

type Painel = Projetos["PainelDoProjeto"]
const grade = "grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
const largos = "grid gap-3 lg:grid-cols-2 [&>*]:!col-span-1"

export function CentroDosDados() {
  return <MolduraDoProjeto titulo="projectPage.data" ajuda="projectPage.dataHelp">{(id) => <Dados id={id} />}</MolduraDoProjeto>
}

function Dados({ id }: { id: string }) {
  const { data: projeto } = useProjeto(id)
  const { data, error } = usePainel(id)
  return data && projeto ? <Formulario key={id} id={id} painel={data} projeto={projeto} /> : <EsperaProjeto erro={error} />
}

const BLOCOS = ["identity", "process", "base", "criteria", "components", "standards", "inputs"] as const

function Formulario({ id, painel, projeto }: { id: string; painel: Painel; projeto: Projeto }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const lugares = useRef<Partial<Record<(typeof BLOCOS)[number], HTMLDivElement | null>>>({})
  const { valor, mudado, mudar, descartar } = useRascunho(`dados:${id}`, {
    identidade: { nome: projeto.nome, descricao: projeto.descricao, responsavel: projeto.responsavel }, cadastro: painel.cadastro,
  })
  const { identidade, cadastro } = valor
  const setCadastro = (novo: typeof cadastro) => mudar({ ...valor, cadastro: novo })
  const edicao = useEdicaoProjeto(id, "cadastro")
  const criterios = objeto(cadastro.criterios_projeto)
  const criterio = (grupo: string, chave: string, v: unknown) => setCadastro({
    ...cadastro, criterios_projeto: { ...criterios, [grupo]: { ...objeto(criterios[grupo]), [chave]: v } },
  })
  const doCadastro = (chaves: readonly ("codigo" | "cliente" | "unidade_industrial" | "area" | "tag_equipamento" | "tipo_projeto" | "processo" | "regime_operacao" | "verificador" | "aprovador" | "objetivo")[], longo = false) =>
    chaves.map((chave) => <Texto key={chave} nome={`project.${chave}`} longo={longo} valor={cadastro[chave]} mudar={(v) => setCadastro({ ...cadastro, [chave]: v })} />)
  const daIdentidade = (chave: keyof typeof identidade, longo = false) =>
    <Texto nome={chave === "nome" ? "project.name" : `project.${chave}`} longo={longo} necessario={chave === "nome"} valor={identidade[chave]}
      mudar={(v) => mudar({ ...valor, identidade: { ...identidade, [chave]: v } })} />
  const bloco = (nome: (typeof BLOCOS)[number], conteudo: React.ReactNode) =>
    <div ref={(e) => { lugares.current[nome] = e }} className="scroll-mt-4"><Quadro titulo={t(`projectData.${nome}`)} ajuda={t(`projectData.${nome}Help`)}>{conteudo}</Quadro></div>

  return <form className="flex flex-col gap-4" onSubmit={(e) => {
    e.preventDefault()
    // Os textos do memorial são de outra tela: vale o que está gravado, não o do rascunho.
    edicao.mutate({ subrota: "project-data", metodo: "PUT", corpo: { versao: painel.documento?.versao ?? 0, ...identidade,
      cadastro: { ...cadastro, configuracao_memorial: painel.cadastro.configuracao_memorial } } }, { onSuccess: descartar })
  }}>
    <div className="flex flex-wrap gap-1.5">{BLOCOS.map((b) => <button key={b} type="button" onClick={() => lugares.current[b]?.scrollIntoView({ behavior: "smooth" })}
      className="h-8 rounded-full border border-line px-3 text-muted hover:border-accent hover:text-text">{t(`projectData.${b}`)}</button>)}</div>
    {bloco("identity", <div className="flex flex-col gap-3">
      <div className={grade}>{daIdentidade("nome")}{doCadastro(["codigo", "cliente", "tipo_projeto", "unidade_industrial", "area", "tag_equipamento"])}</div>
      <div className={grade}>{daIdentidade("responsavel")}{doCadastro(["verificador", "aprovador"])}</div>
      <div className={largos}>{doCadastro(["objetivo"], true)}{daIdentidade("descricao", true)}</div>
    </div>)}
    {bloco("process", <div className={grade}>
      {doCadastro(["processo", "regime_operacao"])}
      {["temperatura_projeto_C", "pressao_projeto_bar", "vida_util_anos"].map((chave) =>
        <Numero key={chave} nome={`project.${chave}`} valor={objeto(criterios.operacao)[chave] as number | null} mudar={(v) => criterio("operacao", chave, v)} />)}
    </div>)}
    {bloco("base", <div className={largos}>{["referencias_desenho", "base_carregamentos", "condicoes_operacao", "criterio_aceitacao", "vida_requerida", "limitacoes"].map((chave) =>
      <Texto key={chave} nome={`project.${chave}`} longo valor={cadastro.base_projeto?.[chave]}
        mudar={(v) => setCadastro({ ...cadastro, base_projeto: { ...cadastro.base_projeto, [chave]: v } })} />)}</div>)}
    {bloco("criteria", <div className={grade}>
      {["fator_seguranca_minimo", "utilizacao_maxima", "probabilidade_nao_atendimento_max_pct"].map((chave) =>
        <Numero key={chave} nome={`project.${chave}`} valor={Number(objeto(criterios.seguranca)[chave] ?? 0)} minimo={0} mudar={(v) => criterio("seguranca", chave, v)} />)}
      {["norma_principal", "edicao", "criterio_aceitacao", "observacoes"].map((chave) =>
        <Texto key={chave} nome={`project.${chave}`} valor={texto(objeto(criterios.normativo)[chave])} mudar={(v) => criterio("normativo", chave, v)} />)}
    </div>)}
    {bloco("components", <Linhas dados={cadastro.componentes ?? []} necessarios={["tag", "descricao"]} mudar={(componentes) => setCadastro({ ...cadastro, componentes })}
      campos={["tag", "descricao", "servico", "material", "fonte_material", "desenho", "criticidade"]} />)}
    {bloco("standards", <Linhas dados={cadastro.normas ?? []} necessarios={["codigo"]} mudar={(normas) => setCadastro({ ...cadastro, normas })}
      campos={["codigo", "edicao", "escopo", "fonte", "obrigatoria", "conferida"]} />)}
    {bloco("inputs", <Linhas dados={cadastro.documentos_entrada ?? []} necessarios={["codigo"]} mudar={(documentos_entrada) => setCadastro({ ...cadastro, documentos_entrada })}
      campos={["codigo", "titulo", "tipo", "revisao", "data", "emitente", "situacao", "observacao"]} />)}
    <p className="text-muted">{t("projectData.reportTexts")} <button type="button" className="text-accent hover:underline" onClick={() => irPara(SECAO.memorial)}>{t("projectPage.report")}</button></p>
    <div className="sticky bottom-0 z-10 -mx-6 -mb-5 flex flex-wrap items-center gap-3 border-t border-line bg-panel px-6 py-3">
      <Botao type="submit" variante="primario" className="h-8 px-4" disabled={edicao.isPending || !mudado}>{t("project.saveIdentity")}</Botao>
      {mudado && <Botao variante="fantasma" disabled={edicao.isPending} onClick={descartar}>{t("projectData.discard")}</Botao>}
      <span role="status" className={mudado ? "text-warn" : "text-muted"}>{t(edicao.isPending ? "vars.saving" : mudado ? "projectData.unsaved" : "projectData.saved")}</span>
      <ErroProjeto erro={edicao.error} />
    </div>
  </form>
}

function Linhas({ dados, campos, necessarios, mudar }: {
  dados: Record<string, unknown>[]; campos: string[]; necessarios: string[]; mudar: (dados: Record<string, unknown>[]) => void
}) {
  const { t } = useTranslation()
  return <div className="flex flex-col items-start gap-3">
    {dados.length > 0 && <div className="w-full overflow-x-auto"><table className="w-full min-w-[60rem] text-left">
      <thead><tr>{campos.map((c) => <th key={c} scope="col" className="px-1 pb-1.5 text-[12px] font-medium text-muted">{t(`project.column.${c}`)}</th>)}<th aria-hidden /></tr></thead>
      <tbody>{dados.map((linha, i) => {
        const editar = (chave: string, v: unknown) => mudar(dados.map((x, j) => (j === i ? { ...x, [chave]: v } : x)))
        return <tr key={texto(linha.id) || i}>{campos.map((chave) => <td key={chave} className="px-1 py-1">
          {chave === "obrigatoria" || chave === "conferida"
            ? <input type="checkbox" aria-label={t(`project.column.${chave}`)} checked={!!linha[chave]} onChange={(e) => editar(chave, e.currentTarget.checked)} />
            : chave === "criticidade" || chave === "situacao"
              ? <select className={campo} aria-label={t(`project.column.${chave}`)} value={texto(linha[chave])} onChange={(e) => editar(chave, e.currentTarget.value)}>
                {["", ...(chave === "criticidade" ? ["Baixa", "Média", "Alta", "Crítica"] : ["Aguardando recebimento", "Recebido", "Vigente", "Superado", "Cancelado"])]
                  .map((o) => <option key={o} value={o}>{o || "—"}</option>)}</select>
              : <input className={campo} aria-label={t(`project.column.${chave}`)} type={chave === "data" ? "date" : "text"} required={necessarios.includes(chave)}
                value={texto(linha[chave])} onChange={(e) => editar(chave, e.currentTarget.value)} />}
        </td>)}
          <td><BotaoIcone rotulo={t("project.remove")} className="hover:text-err" onClick={() => mudar(dados.filter((_, j) => j !== i))}><Trash2 size={14} /></BotaoIcone></td></tr>
      })}</tbody>
    </table></div>}
    <Botao onClick={() => mudar([...dados, { id: crypto.randomUUID() }])}><Plus size={14} aria-hidden />{t("project.addRow")}</Botao>
  </div>
}
