import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { dados, api, type Projeto } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, Numero, objeto, PaginaProjeto, PaineisProjeto, TabelaProjeto, Texto, texto } from "./ProjetoUI"
import { pedido, rota, useCarteira, useEdicaoProjeto, usePainel, type Projetos } from "./projeto-consultas"

type Painel = Projetos["PainelDoProjeto"]
type Contexto = { id: string; painel: Painel }
const v = (p: Painel) => p.documento?.versao ?? 0
const opcoes = (valores: string[]): [string, string][] => valores.map((x) => [x, x])

export function ListaDaCarteira({ resumida = false }: { resumida?: boolean }) {
  const { t } = useTranslation()
  const consulta = useCarteira()
  const estacao = useEstacao()
  const [filtro, setFiltro] = useState("")
  if (!consulta.data) return <EsperaProjeto erro={consulta.error} />
  const abrir = (id: string) => {
    estacao.abrirProjeto(id)
    if (!resumida) estacao.irPara("ferramenta:plataforma/gestao_projetos")
  }
  const linhas = consulta.data.projetos.filter((p) =>
    [p.nome, p.codigo, p.cliente, p.responsavel, p.status].some((x) => texto(x).toLocaleLowerCase().includes(filtro.toLocaleLowerCase())))
  return <Caixa nome={resumida ? "project.priorities" : "project.allProjects"}>
    {!resumida && <Texto nome="project.filter" valor={filtro} mudar={setFiltro} />}
    <TabelaProjeto colunas={["project.name", "project.priority", "project.deadline", "project.status", "project.progress"]}
      linhas={linhas.slice(0, resumida ? 5 : undefined).map((p) => [
        resumida ? texto(p.nome) : <Botao onClick={() => abrir(texto(p.id))}>{texto(p.nome)}</Botao>,
        texto(p.prioridade), texto(p.prazo) || "—", texto(p.status),
        p.progresso == null ? "—" : t("project.percent", { numero: p.progresso }),
      ])} />
  </Caixa>
}

export function CentroDaCarteira() {
  const id = useEstacao((s) => s.projetoId)
  const { data: projeto } = useProjeto(id)
  const { data, error } = usePainel(id)
  const carteira = useCarteira()
  return <PaginaProjeto titulo="project.portfolio">
    <ListaDaCarteira />
    {!!carteira.data?.equipe.length && <Caixa nome="project.team">
      <TabelaProjeto colunas={["project.responsavel", "project.tasks", "project.overdue", "project.hours"]}
        linhas={carteira.data.equipe.map((x) => [texto(x.responsavel), texto(x.tarefas), texto(x.atrasadas), texto(x.horas_previstas)])} />
    </Caixa>}
    {id && data && projeto ? <>
      <h2 className="text-base font-semibold">{projeto.nome}</h2>
      <PaineisProjeto key={id} paineis={[
        ["project.identity", <Cadastro key={v(data)} id={id} painel={data} projeto={projeto} />],
        ["project.planning", <Planejamento key={v(data)} id={id} painel={data} />],
        ["project.tasks", <Tarefas id={id} painel={data} />],
        ["project.checklist", <Checklist id={id} painel={data} />],
        ["project.revisions", <Revisoes id={id} painel={data} />],
      ]} />
    </> : <EsperaProjeto id={id} erro={error} />}
  </PaginaProjeto>
}

function Cadastro({ id, painel, projeto }: Contexto & { projeto: Projeto }) {
  const { t } = useTranslation()
  const [cadastro, setCadastro] = useState(painel.cadastro)
  const [identidade, setIdentidade] = useState({ nome: projeto.nome, descricao: projeto.descricao, responsavel: projeto.responsavel })
  const edicao = useEdicaoProjeto(id, "cadastro")
  const campos = ["codigo", "cliente", "unidade_industrial", "area", "tag_equipamento",
    "tipo_projeto", "processo", "regime_operacao", "verificador", "aprovador", "objetivo"] as const
  const criterios = objeto(cadastro.criterios_projeto)
  const editarCriterio = (grupo: string, chave: string, valor: unknown) => setCadastro({
    ...cadastro, criterios_projeto: { ...criterios, [grupo]: { ...objeto(criterios[grupo]), [chave]: valor } },
  })
  return <form className="space-y-4" onSubmit={(e) => {
    e.preventDefault()
    edicao.mutate({ subrota: "project-data", metodo: "PUT", corpo: { versao: v(painel), ...identidade, cadastro } })
  }}>
    <div className={grade}>
      {(["nome", "descricao", "responsavel"] as const).map((chave) =>
        <Texto key={chave} nome={chave === "nome" ? "project.name" : `project.${chave}`} longo={chave === "descricao"} necessario={chave === "nome"}
          valor={identidade[chave]} mudar={(valor) => setIdentidade({ ...identidade, [chave]: valor })} />)}
      {campos.map((chave) => <Texto key={chave} nome={`project.${chave}`}
      valor={cadastro[chave]} longo={chave === "objetivo"} mudar={(valor) => setCadastro({ ...cadastro, [chave]: valor })} />)}</div>
    <Caixa nome="project.designInputs">
      <div className={grade}>{["referencias_desenho", "base_carregamentos", "condicoes_operacao", "criterio_aceitacao", "vida_requerida", "limitacoes"].map((chave) =>
        <Texto key={chave} nome={`project.${chave}`} longo valor={cadastro.base_projeto?.[chave]}
          mudar={(valor) => setCadastro({ ...cadastro, base_projeto: { ...cadastro.base_projeto, [chave]: valor } })} />)}</div>
    </Caixa>
    <Caixa nome="project.criteria"><div className={grade}>
      {["fator_seguranca_minimo", "utilizacao_maxima", "probabilidade_nao_atendimento_max_pct"].map((chave) =>
        <Numero key={chave} nome={`project.${chave}`} valor={Number(objeto(criterios.seguranca)[chave] ?? 0)}
          minimo={0} mudar={(valor) => editarCriterio("seguranca", chave, valor)} />)}
      {["norma_principal", "edicao", "criterio_aceitacao", "observacoes"].map((chave) =>
        <Texto key={chave} nome={`project.${chave}`} valor={texto(objeto(criterios.normativo)[chave])}
          mudar={(valor) => editarCriterio("normativo", chave, valor)} />)}
      {["temperatura_projeto_C", "pressao_projeto_bar", "vida_util_anos"].map((chave) =>
        <Numero key={chave} nome={`project.${chave}`}
          valor={objeto(criterios.operacao)[chave] as number | null} mudar={(valor) => editarCriterio("operacao", chave, valor)} />)}
    </div></Caixa>
    <LinhasDeCadastro nome="componentes" dados={cadastro.componentes ?? []}
      mudar={(componentes) => setCadastro({ ...cadastro, componentes })}
      campos={["tag", "descricao", "servico", "material", "fonte_material", "desenho", "criticidade"]} />
    <LinhasDeCadastro nome="normas" dados={cadastro.normas ?? []} mudar={(normas) => setCadastro({ ...cadastro, normas })}
      campos={["codigo", "edicao", "escopo", "obrigatoria", "conferida", "fonte"]} />
    <LinhasDeCadastro nome="documentos_entrada" dados={cadastro.documentos_entrada ?? []}
      mudar={(documentos_entrada) => setCadastro({ ...cadastro, documentos_entrada })}
      campos={["codigo", "titulo", "tipo", "revisao", "data", "emitente", "situacao", "observacao"]} />
    <Caixa nome="project.configuracao_memorial"><div className={grade}>
      {["sistema", "vinculos", "acoes", "combinacoes", "modelo", "servico", "validacao"].map((chave) =>
        <Texto key={chave} nome={`project.report.${chave}`} longo
          valor={texto(objeto(cadastro.configuracao_memorial?.contexto_estrutural)[chave]
            || (chave === "sistema" ? objeto(cadastro.configuracao_memorial?.contexto_estrutural).geometria : ""))}
          mudar={(valor) => setCadastro({ ...cadastro, configuracao_memorial: {
            ...cadastro.configuracao_memorial,
            contexto_estrutural: { ...objeto(cadastro.configuracao_memorial?.contexto_estrutural), [chave]: valor },
          } })} />)}
    </div></Caixa>
    <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t("project.saveIdentity")}</Botao>
    <ErroProjeto erro={edicao.error} />
  </form>
}

function LinhasDeCadastro({ nome, dados, campos, mudar }: {
  nome: string; dados: Record<string, unknown>[]; campos: string[]; mudar: (dados: Record<string, unknown>[]) => void
}) {
  const { t } = useTranslation()
  return <Caixa nome={`project.${nome}`}>
    <div className="space-y-2">
      {dados.map((linha, i) => <fieldset key={texto(linha.id) || i} className="rounded border border-line p-2">
        <legend className="px-1 text-muted">{texto(linha.tag || linha.codigo || linha.descricao) || t("project.newRow")}</legend>
        <div className={grade}>{campos.map((chave) => {
          const editar = (valor: unknown) => mudar(dados.map((x, indice) => indice === i ? { ...x, [chave]: valor } : x))
          if (chave === "obrigatoria" || chave === "conferida") {
            return <label key={chave} className="flex items-center gap-2">
              <input type="checkbox" checked={!!linha[chave]} onChange={(e) => editar(e.currentTarget.checked)} />
              {t(`project.column.${chave}`)}
            </label>
          }
          if (chave === "criticidade" || chave === "situacao") {
            const valores = chave === "criticidade" ? ["Baixa", "Média", "Alta", "Crítica"]
              : ["Aguardando recebimento", "Recebido", "Vigente", "Superado", "Cancelado"]
            return <Escolha key={chave} nome={`project.column.${chave}`} valor={texto(linha[chave])}
              opcoes={[["", "—"], ...opcoes(valores)]} mudar={editar} />
          }
          return <Texto nome={`project.column.${chave}`} key={chave} tipo={chave === "data" ? "date" : "text"}
            valor={texto(linha[chave])} mudar={editar}
            necessario={chave === "codigo" || chave === "tag" || (chave === "descricao" && nome === "componentes")} />
        })}</div>
        <Botao className="mt-2" onClick={() => mudar(dados.filter((_, j) => j !== i))}>{t("project.remove")}</Botao>
      </fieldset>)}
      <Botao onClick={() => mudar([...dados, { id: crypto.randomUUID() }])}>{t("project.addRow")}</Botao>
    </div>
  </Caixa>
}

const prioridades = ["Alta", "Média", "Baixa"]
const estadosTarefa = ["A fazer", "Em execução", "Em revisão", "Bloqueado", "Concluído"]
const estadosChecklist = ["Aberto", "Em andamento", "Concluído", "Não aplicável"]

function Planejamento({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const [dados, setDados] = useState(painel.planejamento as Projetos["Planejamento"])
  const edicao = useEdicaoProjeto(id, "planejamento")
  return <form className="space-y-3" onSubmit={(e) => {
    e.preventDefault()
    edicao.mutate({ subrota: "planning", metodo: "PUT", corpo: { versao: v(painel), planejamento: dados } })
  }}>
    <div className={grade}>
      <Escolha nome="project.priority" opcoes={opcoes(prioridades)} valor={dados.prioridade} mudar={(prioridade) => setDados({ ...dados, prioridade })} />
      <Texto nome="project.start" tipo="date" valor={dados.inicio} mudar={(inicio) => setDados({ ...dados, inicio })} />
      <Texto nome="project.deadline" tipo="date" valor={dados.prazo} mudar={(prazo) => setDados({ ...dados, prazo })} />
      <Numero nome="project.hours" valor={dados.horas_previstas} minimo={0} mudar={(horas_previstas) => setDados({ ...dados, horas_previstas })} />
      <Numero nome="project.progress" valor={dados.progresso_manual} minimo={0} maximo={100} mudar={(progresso_manual) => setDados({ ...dados, progresso_manual })} />
      <Texto nome="project.discipline" valor={dados.disciplina} mudar={(disciplina) => setDados({ ...dados, disciplina })} />
      <Texto nome="project.designers" valor={dados.projetistas} mudar={(projetistas) => setDados({ ...dados, projetistas })} />
    </div>
    <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t("project.savePlanning")}</Botao>
    <ErroProjeto erro={edicao.error} />
  </form>
}

const tarefaVazia: Projetos["Tarefa"] = {
  titulo: "", prioridade: "Média", status: "A fazer", descricao: "", responsavel: "",
  inicio: "", prazo: "", peso: 1, entregavel_id: "",
}

function Tarefas({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const [alvo, setAlvo] = useState("")
  const [tarefa, setTarefa] = useState(tarefaVazia)
  const edicao = useEdicaoProjeto(id, "tarefas")
  const limpar = () => { setAlvo(""); setTarefa(tarefaVazia) }
  return <div className="space-y-4">
    <TabelaProjeto colunas={["project.name", "project.status", "project.responsavel", "project.deadline", "project.actions"]}
      linhas={painel.tarefas.map((x) => [texto(x.titulo), texto(x.status), texto(x.responsavel), texto(x.prazo),
        <Botao onClick={() => {
          setAlvo(texto(x.id))
          const { titulo, prioridade, status, descricao, responsavel, inicio, prazo, horas_previstas, horas_realizadas, peso, entregavel_id } = x
          setTarefa({ titulo, prioridade, status, descricao, responsavel, inicio, prazo, horas_previstas, horas_realizadas,
            peso, entregavel_id } as Projetos["Tarefa"])
        }}>{t("project.edit")}</Botao>,
      ])} />
    <form onSubmit={(e) => {
      e.preventDefault()
      edicao.mutate({ subrota: alvo ? `tasks/${alvo}` : "tasks", metodo: alvo ? "PUT" : "POST",
        corpo: { versao: v(painel), tarefa } }, { onSuccess: limpar })
    }} className="space-y-3">
      <div className={grade}>
        <Texto nome="project.taskName" necessario valor={tarefa.titulo} mudar={(titulo) => setTarefa({ ...tarefa, titulo })} />
        <Texto nome="project.responsavel" valor={tarefa.responsavel} mudar={(responsavel) => setTarefa({ ...tarefa, responsavel })} />
        <Escolha nome="project.status" opcoes={opcoes(estadosTarefa)} valor={tarefa.status} mudar={(status) => setTarefa({ ...tarefa, status })} />
        <Escolha nome="project.priority" opcoes={opcoes(prioridades)} valor={tarefa.prioridade} mudar={(prioridade) => setTarefa({ ...tarefa, prioridade })} />
        <Texto nome="project.start" tipo="date" valor={tarefa.inicio} mudar={(inicio) => setTarefa({ ...tarefa, inicio })} />
        <Texto nome="project.deadline" tipo="date" valor={tarefa.prazo} mudar={(prazo) => setTarefa({ ...tarefa, prazo })} />
        <Numero nome="project.hours" valor={tarefa.horas_previstas} minimo={0} mudar={(horas_previstas) => setTarefa({ ...tarefa, horas_previstas })} />
        <Numero nome="project.spent" valor={tarefa.horas_realizadas} minimo={0} mudar={(horas_realizadas) => setTarefa({ ...tarefa, horas_realizadas })} />
        <Numero nome="project.weight" valor={tarefa.peso ?? 1} minimo={0} mudar={(peso) => setTarefa({ ...tarefa, peso: peso ?? 1 })} />
        <Texto nome="project.details" longo valor={tarefa.descricao} mudar={(descricao) => setTarefa({ ...tarefa, descricao })} />
      </div>
      <div className="flex gap-2">
        <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t(alvo ? "project.saveTask" : "project.addTask")}</Botao>
        {alvo && <>
          <Botao onClick={limpar}>{t("project.cancel")}</Botao>
          <Botao disabled={edicao.isPending} onClick={() =>
            edicao.mutate({ subrota: `tasks/${alvo}?versao=${v(painel)}`, metodo: "DELETE" }, { onSuccess: limpar })}>
            {t("project.remove")}</Botao>
        </>}
      </div>
    </form>
    <ErroProjeto erro={edicao.error} />
  </div>
}

const itemVazio: Projetos["ItemChecklist"] = {
  item: "", status: "Aberto", categoria: "", responsavel: "", prazo: "", observacao: "",
}

function Checklist({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const [alvo, setAlvo] = useState("")
  const [item, setItem] = useState(itemVazio)
  const [modelo, setModelo] = useState("")
  const edicao = useEdicaoProjeto(id, "checklist")
  const limpar = () => { setAlvo(""); setItem(itemVazio) }
  return <div className="space-y-4">
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      edicao.mutate({ subrota: "checklist/templates", metodo: "POST", corpo: { versao: v(painel), modelo } })
    }}>
      <Escolha nome="project.template" valor={modelo} mudar={setModelo} necessario opcoes={[
        ["", "—"], ...painel.modelos_checklist.map((m): [string, string] => [texto(m.id), texto(m.nome)]),
      ]} />
      <Botao type="submit" disabled={edicao.isPending}>{t("project.applyTemplate")}</Botao>
    </form>
    <TabelaProjeto colunas={["project.name", "project.status", "project.responsavel", "project.deadline", "project.actions"]}
      linhas={painel.checklist.map((x) => [texto(x.item), texto(x.status), texto(x.responsavel), texto(x.prazo),
        <Botao onClick={() => {
          setAlvo(texto(x.id))
          const { item, categoria, responsavel, status, prazo, observacao } = x
          setItem({ item: texto(item), categoria: texto(categoria), responsavel: texto(responsavel),
            status: texto(status), prazo: texto(prazo), observacao: texto(observacao) })
        }}>{t("project.edit")}</Botao>,
      ])} />
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      edicao.mutate({ subrota: alvo ? `checklist/${alvo}` : "checklist", metodo: alvo ? "PUT" : "POST",
        corpo: { versao: v(painel), item } }, { onSuccess: limpar })
    }}>
      <div className={grade}>
        <Texto nome="project.checkName" necessario valor={item.item} mudar={(nome) => setItem({ ...item, item: nome })} />
        <Texto nome="project.category" valor={item.categoria} mudar={(categoria) => setItem({ ...item, categoria })} />
        <Texto nome="project.responsavel" valor={item.responsavel} mudar={(responsavel) => setItem({ ...item, responsavel })} />
        <Escolha nome="project.status" opcoes={opcoes(estadosChecklist)} valor={item.status} mudar={(status) => setItem({ ...item, status })} />
        <Texto nome="project.deadline" tipo="date" valor={item.prazo} mudar={(prazo) => setItem({ ...item, prazo })} />
        <Texto nome="project.details" longo valor={item.observacao} mudar={(observacao) => setItem({ ...item, observacao })} />
      </div>
      <div className="flex gap-2">
        <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t(alvo ? "project.saveCheck" : "project.addCheck")}</Botao>
        {alvo && <>
          <Botao onClick={limpar}>{t("project.cancel")}</Botao>
          <Botao disabled={edicao.isPending} onClick={() =>
            edicao.mutate({ subrota: `checklist/${alvo}?versao=${v(painel)}`, metodo: "DELETE" }, { onSuccess: limpar })}>
            {t("project.remove")}</Botao>
        </>}
      </div>
    </form>
    <ErroProjeto erro={edicao.error} />
  </div>
}

function Revisoes({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const [motivo, setMotivo] = useState("")
  const [numero, setNumero] = useState<number | null>(null)
  const documento = painel.documento
  const historico = useQuery({
    queryKey: ["historico-projeto", documento?.id, documento?.versao], enabled: !!documento,
    queryFn: () => dados(api.GET("/api/v1/documents/{documento_id}/revisions", {
      params: { path: { documento_id: documento!.id } },
    }), "project.readError"),
  })
  const comparacao = useQuery({
    queryKey: ["comparacao-projeto", id, numero, documento?.versao], enabled: numero !== null,
    queryFn: () => pedido<{ diferencas: { campo: string; tipo: string; antes: string; depois: string }[] }>(
      rota(id, `project-revisions/${numero}/compare`), "GET"),
  })
  const edicao = useEdicaoProjeto(id, "revisao")
  return <div className="space-y-3">
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      edicao.mutate({ subrota: "project-revisions", metodo: "POST", corpo: { versao: v(painel), motivo } },
        { onSuccess: () => setMotivo("") })
    }}>
      <Texto nome="project.reason" valor={motivo} mudar={setMotivo} necessario />
      <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t("project.recordRevision")}</Botao>
    </form>
    <TabelaProjeto colunas={["project.version", "project.reason", "project.actions"]} linhas={(historico.data ?? []).map((r) => [
      r.numero, r.motivo, <Botao onClick={() => setNumero(r.numero)}>{t("project.compare")}</Botao>,
    ])} />
    {comparacao.data && <>
      <TabelaProjeto colunas={["project.name", "project.status", "project.before", "project.after"]}
        linhas={comparacao.data.diferencas.map((x) => [x.campo, x.tipo, x.antes, x.depois])} />
      <Botao disabled={edicao.isPending || !motivo.trim()} onClick={() => edicao.mutate({
        subrota: "project-revisions/restore", metodo: "POST", corpo: { versao: v(painel), numero, motivo },
      }, { onSuccess: () => { setNumero(null); setMotivo("") } })}>{t("project.restore")}</Botao>
    </>}
    <ErroProjeto erro={edicao.error ?? historico.error ?? comparacao.error} />
  </div>
}
