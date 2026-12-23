/** O andamento do projeto: planejamento, tarefas, checklist e revisões, cada um na sua tela. */
import { useQuery } from "@tanstack/react-query"
import { Pencil, Plus } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone, cx } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { api, dados } from "@/services/api"
import { useRascunho } from "@/stores/rascunhos"

import { MolduraDoProjeto, Quadro } from "./MolduraDoProjeto"
import { campo, ErroProjeto, Escolha, EsperaProjeto, grade, Numero, TabelaProjeto, Texto, texto } from "./ProjetoUI"
import { pedido, rota, useEdicaoProjeto, usePainel, type Projetos } from "./projeto-consultas"

type Painel = Projetos["PainelDoProjeto"]
type Contexto = { id: string; painel: Painel }
const v = (p: Painel) => p.documento?.versao ?? 0
const opcoes = (valores: string[]): [string, string][] => valores.map((x) => [x, x])
const dataCurta = (dia: unknown) => (texto(dia) ? new Date(`${texto(dia)}T12:00`).toLocaleDateString(idiomaAtual()) : "—")

const tela = (titulo: string, ajuda: string, Parte: (p: Contexto) => ReactNode) => {
  function ComPainel({ id }: { id: string }) {
    const { data, error } = usePainel(id)
    return data ? <Parte id={id} painel={data} /> : <EsperaProjeto erro={error} />
  }
  return () => <MolduraDoProjeto titulo={titulo} ajuda={ajuda}>{(id) => <ComPainel key={id} id={id} />}</MolduraDoProjeto>
}
export const CentroDoPlanejamento = tela("project.planning", "projectPage.planningHelp", Planejamento)
export const CentroDasTarefas = tela("project.tasks", "projectPage.tasksHelp", Tarefas)
export const CentroDoChecklist = tela("project.checklist", "projectPage.checklistHelp", Checklist)
export const CentroDasRevisoes = tela("project.revisions", "projectPage.revisionsHelp", Revisoes)

const prioridades = ["Alta", "Média", "Baixa"]
const estadosTarefa = ["A fazer", "Em execução", "Em revisão", "Bloqueado", "Concluído"]
const estadosChecklist = ["Aberto", "Em andamento", "Concluído", "Não aplicável"]

function Planejamento({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const { valor: plano, mudar, mudado, descartar } = useRascunho(`planejamento:${id}`, painel.planejamento as Projetos["Planejamento"])
  const edicao = useEdicaoProjeto(id, "planejamento")
  return <Quadro titulo={t("project.planning")}><form className="space-y-4" onSubmit={(e) => {
    e.preventDefault()
    edicao.mutate({ subrota: "planning", metodo: "PUT", corpo: { versao: v(painel), planejamento: plano } }, { onSuccess: descartar })
  }}>
    <div className={grade}>
      <Escolha nome="project.priority" opcoes={[["", "—"], ...opcoes(prioridades)]} valor={plano.prioridade} mudar={(prioridade) => mudar({ ...plano, prioridade })} />
      <Texto nome="project.start" tipo="date" valor={plano.inicio} mudar={(inicio) => mudar({ ...plano, inicio })} />
      <Texto nome="project.deadline" tipo="date" valor={plano.prazo} mudar={(prazo) => mudar({ ...plano, prazo })} />
      <Numero nome="project.hours" valor={plano.horas_previstas} minimo={0} mudar={(horas_previstas) => mudar({ ...plano, horas_previstas })} />
      <Numero nome="project.progress" valor={plano.progresso_manual} minimo={0} maximo={100} mudar={(progresso_manual) => mudar({ ...plano, progresso_manual })} />
      <Texto nome="project.discipline" valor={plano.disciplina} mudar={(disciplina) => mudar({ ...plano, disciplina })} />
      <Texto nome="project.designers" valor={plano.projetistas} mudar={(projetistas) => mudar({ ...plano, projetistas })} />
    </div>
    <div className="flex items-center gap-3">
      <Botao type="submit" variante="primario" disabled={edicao.isPending || !mudado}>{t("project.savePlanning")}</Botao>
      {mudado && <span className="text-warn">{t("projectData.unsaved")}</span>}
    </div>
    <ErroProjeto erro={edicao.error} />
  </form></Quadro>
}

/** Os itens à esquerda, com a situação trocada ali mesmo; o item escolhido, ou um novo, à direita. */
function ItensComFicha({ titulo, itens, nome, estados, alvo, editar, trocar, ocupado, ficha, tituloDaFicha, vazio, acoes }: {
  titulo: string; itens: Record<string, unknown>[]; nome: "titulo" | "item"; estados: string[]; alvo: string; editar: (x: Record<string, unknown>) => void
  trocar: (x: Record<string, unknown>, status: string) => void; ocupado: boolean; ficha: ReactNode; tituloDaFicha: string; vazio: string; acoes?: ReactNode
}) {
  const { t } = useTranslation()
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
    <Quadro titulo={titulo} acoes={acoes}>
      {!itens.length ? <p className="text-muted">{vazio}</p> : <ul className="-my-2 divide-y divide-line">{itens.map((x) => {
        const feito = x.status === "Concluído" || x.status === "Não aplicável"
        return <li key={texto(x.id)} className={cx("flex flex-wrap items-center gap-3 py-2", alvo === x.id && "-mx-4 bg-accent-soft px-4")}>
          <select aria-label={`${t("project.status")}: ${texto(x[nome])}`} disabled={ocupado} value={texto(x.status)} onChange={(e) => trocar(x, e.currentTarget.value)} className={cx(campo, "!w-36 shrink-0")}>
            {[...new Set([texto(x.status), ...estados])].map((s) => <option key={s}>{s}</option>)}</select>
          <span className={cx("min-w-48 flex-1 font-medium", feito && "text-muted line-through")}>{texto(x[nome])}</span>
          <span className="w-32 truncate text-muted">{texto(x.responsavel) || "—"}</span>
          <span className="w-24 text-right text-muted tabular-nums">{dataCurta(x.prazo)}</span>
          <BotaoIcone rotulo={t("project.edit")} onClick={() => editar(x)}><Pencil size={14} /></BotaoIcone>
        </li>
      })}</ul>}
    </Quadro>
    <Quadro titulo={tituloDaFicha}>{ficha}</Quadro>
  </div>
}

const tarefaVazia: Projetos["Tarefa"] = {
  titulo: "", prioridade: "Média", status: "A fazer", descricao: "", responsavel: "",
  inicio: "", prazo: "", peso: 1, entregavel_id: "",
}
function lerTarefa(x: Record<string, unknown>) {
  const { titulo, prioridade, status, descricao, responsavel, inicio, prazo, horas_previstas, horas_realizadas, peso, entregavel_id } = x
  return { titulo, prioridade, status, descricao, responsavel, inicio, prazo, horas_previstas, horas_realizadas, peso, entregavel_id } as Projetos["Tarefa"]
}
const ficha = "grid grid-cols-2 gap-3 [&>label:first-child]:col-span-2"

function Tarefas({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const [alvo, setAlvo] = useState("")
  const [tarefa, setTarefa] = useState(tarefaVazia)
  const edicao = useEdicaoProjeto(id, "tarefas")
  const limpar = () => { setAlvo(""); setTarefa(tarefaVazia) }
  const gravar = (qual: string, corpo: Projetos["Tarefa"], depois?: () => void) =>
    edicao.mutate({ subrota: qual ? `tasks/${qual}` : "tasks", metodo: qual ? "PUT" : "POST", corpo: { versao: v(painel), tarefa: corpo } }, { onSuccess: depois })
  return <><ItensComFicha titulo={t("project.tasks")} itens={painel.tarefas} nome="titulo" estados={estadosTarefa} alvo={alvo} ocupado={edicao.isPending} vazio={t("projectPage.noTasks")}
    editar={(x) => { setAlvo(texto(x.id)); setTarefa(lerTarefa(x)) }} trocar={(x, status) => gravar(texto(x.id), { ...lerTarefa(x), status }, () => { if (alvo === x.id) limpar() })}
    tituloDaFicha={t(alvo ? "projectPage.editTask" : "projectPage.newTask")}
    ficha={<form onSubmit={(e) => { e.preventDefault(); gravar(alvo, tarefa, limpar) }} className="space-y-3">
      <div className={ficha}>
        <Texto nome="project.taskName" necessario valor={tarefa.titulo} mudar={(titulo) => setTarefa({ ...tarefa, titulo })} />
        <Texto nome="project.responsavel" valor={tarefa.responsavel} mudar={(responsavel) => setTarefa({ ...tarefa, responsavel })} />
        <Texto nome="project.deadline" tipo="date" valor={tarefa.prazo} mudar={(prazo) => setTarefa({ ...tarefa, prazo })} />
        <Escolha nome="project.priority" opcoes={opcoes(prioridades)} valor={tarefa.prioridade} mudar={(prioridade) => setTarefa({ ...tarefa, prioridade })} />
        <Escolha nome="project.status" opcoes={opcoes(estadosTarefa)} valor={tarefa.status} mudar={(status) => setTarefa({ ...tarefa, status })} />
      </div>
      <details open={alvo ? true : undefined}><summary className="cursor-pointer text-muted">{t("projectPage.moreFields")}</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Texto nome="project.start" tipo="date" valor={tarefa.inicio} mudar={(inicio) => setTarefa({ ...tarefa, inicio })} />
          <Numero nome="project.weight" valor={tarefa.peso ?? 1} minimo={0} mudar={(peso) => setTarefa({ ...tarefa, peso: peso ?? 1 })} />
          <Numero nome="project.hours" valor={tarefa.horas_previstas} minimo={0} mudar={(horas_previstas) => setTarefa({ ...tarefa, horas_previstas })} />
          <Numero nome="project.spent" valor={tarefa.horas_realizadas} minimo={0} mudar={(horas_realizadas) => setTarefa({ ...tarefa, horas_realizadas })} />
          <Texto nome="project.details" longo valor={tarefa.descricao} mudar={(descricao) => setTarefa({ ...tarefa, descricao })} />
        </div></details>
      <Acoes alvo={alvo} ocupado={edicao.isPending} gravar={t(alvo ? "project.saveTask" : "project.addTask")} cancelar={limpar}
        remover={() => edicao.mutate({ subrota: `tasks/${alvo}?versao=${v(painel)}`, metodo: "DELETE" }, { onSuccess: limpar })} />
    </form>} />
    <ErroProjeto erro={edicao.error} /></>
}

function Acoes({ alvo, ocupado, gravar, cancelar, remover }: { alvo: string; ocupado: boolean; gravar: string; cancelar: () => void; remover: () => void }) {
  const { t } = useTranslation()
  return <div className="flex gap-2">
    <Botao type="submit" variante="primario" disabled={ocupado}>{!alvo && <Plus size={14} aria-hidden />}{gravar}</Botao>
    {alvo && <><Botao onClick={cancelar}>{t("project.cancel")}</Botao>
      <Botao variante="fantasma" className="ml-auto hover:text-err" disabled={ocupado} onClick={remover}>{t("project.remove")}</Botao></>}
  </div>
}

const itemVazio: Projetos["ItemChecklist"] = {
  item: "", status: "Aberto", categoria: "", responsavel: "", prazo: "", observacao: "",
}
const lerItem = (x: Record<string, unknown>) => Object.fromEntries(Object.keys(itemVazio).map((c) => [c, texto(x[c])])) as Projetos["ItemChecklist"]

function Checklist({ id, painel }: Contexto) {
  const { t } = useTranslation()
  const [alvo, setAlvo] = useState("")
  const [item, setItem] = useState(itemVazio)
  const [modelo, setModelo] = useState("")
  const edicao = useEdicaoProjeto(id, "checklist")
  const limpar = () => { setAlvo(""); setItem(itemVazio) }
  const gravar = (qual: string, corpo: Projetos["ItemChecklist"], depois?: () => void) =>
    edicao.mutate({ subrota: qual ? `checklist/${qual}` : "checklist", metodo: qual ? "PUT" : "POST", corpo: { versao: v(painel), item: corpo } }, { onSuccess: depois })
  return <><ItensComFicha titulo={t("project.checklist")} itens={painel.checklist} nome="item" estados={estadosChecklist} alvo={alvo} ocupado={edicao.isPending} vazio={t("projectPage.noChecks")}
    acoes={<form className="flex items-center gap-2" onSubmit={(e) => {
      e.preventDefault()
      edicao.mutate({ subrota: "checklist/templates", metodo: "POST", corpo: { versao: v(painel), modelo } })
    }}>
      <select aria-label={t("project.template")} required value={modelo} onChange={(e) => setModelo(e.currentTarget.value)} className={cx(campo, "!w-64")}>
        <option value="">{t("projectPage.pickTemplate")}</option>{painel.modelos_checklist.map((m) => <option key={texto(m.id)} value={texto(m.id)}>{texto(m.nome)}</option>)}</select>
      <Botao type="submit" disabled={edicao.isPending || !modelo}>{t("project.applyTemplate")}</Botao>
    </form>}
    editar={(x) => { setAlvo(texto(x.id)); setItem(lerItem(x)) }} trocar={(x, status) => gravar(texto(x.id), { ...lerItem(x), status }, () => { if (alvo === x.id) limpar() })}
    tituloDaFicha={t(alvo ? "projectPage.editCheck" : "projectPage.newCheck")}
    ficha={<form className="space-y-3" onSubmit={(e) => { e.preventDefault(); gravar(alvo, item, limpar) }}>
      <div className={ficha}>
        <Texto nome="project.checkName" necessario valor={item.item} mudar={(nome) => setItem({ ...item, item: nome })} />
        <Texto nome="project.category" valor={item.categoria} mudar={(categoria) => setItem({ ...item, categoria })} />
        <Escolha nome="project.status" opcoes={opcoes(estadosChecklist)} valor={item.status} mudar={(status) => setItem({ ...item, status })} />
        <Texto nome="project.responsavel" valor={item.responsavel} mudar={(responsavel) => setItem({ ...item, responsavel })} />
        <Texto nome="project.deadline" tipo="date" valor={item.prazo} mudar={(prazo) => setItem({ ...item, prazo })} />
        <Texto nome="project.details" longo valor={item.observacao} mudar={(observacao) => setItem({ ...item, observacao })} />
      </div>
      <Acoes alvo={alvo} ocupado={edicao.isPending} gravar={t(alvo ? "project.saveCheck" : "project.addCheck")} cancelar={limpar}
        remover={() => edicao.mutate({ subrota: `checklist/${alvo}?versao=${v(painel)}`, metodo: "DELETE" }, { onSuccess: limpar })} />
    </form>} />
    <ErroProjeto erro={edicao.error} /></>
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
  return <Quadro titulo={t("project.revisions")}><div className="space-y-4">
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
  </div></Quadro>
}
