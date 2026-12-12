import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { useEstacao } from "@/stores/workspace"

import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, Numero, PaginaProjeto, TabelaProjeto, Texto } from "../ProjetoUI"
import { pedido, rota, type Projetos } from "../projeto-consultas"
import { AtalhoDeBiblioteca, useDestino } from "./AtalhoDeBiblioteca"
import { caminhoBiblioteca, opcoes, useBiblioteca, useUnidades } from "./consultas"

type Opcoes = Projetos["OpcoesDoAssistente"]
type Avaliacao = Projetos["RoteiroDoAssistente"]
type Valores = Record<string, string | number>

export function CentroDoAssistente() {
  const { data, error } = useBiblioteca<Opcoes>("assistant")
  const id = useEstacao((s) => s.projetoId)
  const anterior = useQuery({
    queryKey: ["roteiro-assistido", id], enabled: !!id,
    queryFn: () => pedido<Avaliacao | null>(rota(id!, "assistant-plan"), "GET"),
  })
  const { t } = useTranslation()
  return <PaginaProjeto titulo="library.assistant">
    {anterior.data && <details className="rounded border border-line bg-panel p-3">
      <summary className="cursor-pointer font-medium">{t("library.savedPlan")}</summary>
      <Resumo avaliacao={anterior.data} />
    </details>}
    {data ? <Assistente opcoesDeRoteiro={data} /> : <EsperaProjeto erro={error} />}
  </PaginaProjeto>
}

function Assistente({ opcoesDeRoteiro }: { opcoesDeRoteiro: Opcoes }) {
  const { t } = useTranslation()
  const estacao = useEstacao()
  const consultas = useQueryClient()
  const unidades = useUnidades()
  const [etapa, setEtapa] = useState(1)
  const [nome, setNome] = useState("")
  const [descricao, setDescricao] = useState("")
  const [componente, setComponente] = useState("")
  const [objetivo, setObjetivo] = useState(opcoesDeRoteiro.objetivos[0] ?? "")
  const [dados, setDados] = useState(opcoesDeRoteiro.dados_disponiveis[0] ?? "")
  const [regime, setRegime] = useState(opcoesDeRoteiro.regimes[0] ?? "")
  const [valores, setValores] = useState<Valores>({})
  const [conferidos, setConferidos] = useState<string[]>([])
  const [avaliacao, setAvaliacao] = useState<Avaliacao | null>(null)
  const destino = useDestino(avaliacao?.rota.pagina ?? "")
  const argumentos = { objetivo, dados_disponiveis: dados, componente: componente || null }
  const avaliar = useMutation({
    mutationFn: (passo: number) => pedido<Avaliacao>(caminhoBiblioteca("assistant/evaluate"), "POST", {
      ...argumentos, valores: passo === 3 ? {} : valores,
    }),
    onSuccess: (resposta, passo) => { setAvaliacao(resposta); setEtapa(passo) },
  })
  const criar = useMutation({
    mutationFn: () => pedido<Projetos["ProjetoAssistido"]>(caminhoBiblioteca("assistant/projects"), "POST", {
      ...argumentos, nome, descricao, regime, conferidos, valores,
    }),
    onSuccess: async (r) => {
      await consultas.invalidateQueries({ queryKey: ["projetos"] })
      consultas.setQueryData(["roteiro-assistido", r.projeto.id], r.roteiro)
      estacao.abrirProjeto(r.projeto.id)
      estacao.irPara(destino.vista ?? "ferramenta:plataforma/painel_industrial")
    },
  })
  const proximo = () => {
    if (etapa === 1) setEtapa(2)
    else if (etapa < 4) avaliar.mutate(etapa + 1)
    else criar.mutate()
  }
  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); proximo() }}>
    <ol className="flex flex-wrap gap-3" aria-label={t("library.assistantSteps")}>
      {["define", "choose", "inputs", "review"].map((passo, i) => <li key={passo} aria-current={etapa === i + 1 ? "step" : undefined}
        className={etapa === i + 1 ? "font-semibold text-accent" : "text-muted"}>{i + 1}. {t(`library.assistant.${passo}`)}</li>)}
    </ol>
    {etapa === 1 && <div className={grade}>
      <Texto nome="project.name" valor={nome} mudar={setNome} necessario />
      <Escolha nome="project.componentes" valor={componente} mudar={setComponente}
        opcoes={[["", "—"], ...opcoes(opcoesDeRoteiro.componentes)]} />
      <Texto nome="project.descricao" valor={descricao} mudar={setDescricao} longo />
    </div>}
    {etapa === 2 && <div className={grade}>
      <Escolha nome="project.objetivo" valor={objetivo} mudar={(v) => { setObjetivo(v); setValores({}) }} opcoes={opcoes(opcoesDeRoteiro.objetivos)} />
      <Escolha nome="library.availableData" valor={dados} mudar={(v) => { setDados(v); setValores({}) }} opcoes={opcoes(opcoesDeRoteiro.dados_disponiveis)} />
      <Escolha nome="project.regime_operacao" valor={regime} mudar={setRegime} opcoes={[["", "—"], ...opcoes(opcoesDeRoteiro.regimes)]} />
    </div>}
    {etapa === 3 && avaliacao && <>
      <p className="font-medium">{avaliacao.rota.titulo}</p>
      <p>{avaliacao.rota.entrada}</p>
      <div className={grade}>{avaliacao.campos.map((c) => {
        const valor = valores[c.id] ?? c.padrao
        const lista = unidades.data?.find((x) => x.id === c.categoria)
        return <div className="space-y-1" key={c.id}>
          {typeof c.padrao === "number" ? <Numero nome={c.rotulo} valor={Number(valor)}
            mudar={(v) => setValores({ ...valores, [c.id]: v ?? 0 })} necessario />
            : c.opcoes?.length ? <Escolha nome={c.rotulo} valor={String(valor)} opcoes={c.opcoes}
              mudar={(v) => setValores({ ...valores, [c.id]: v })} necessario />
            : <Texto nome={c.rotulo} valor={String(valor)} mudar={(v) => setValores({ ...valores, [c.id]: v })} necessario />}
          {!!lista && <Escolha nome="library.unit" valor={String(valores[`${c.id}_unidade`] ?? c.unidade)}
            mudar={(v) => setValores({ ...valores, [`${c.id}_unidade`]: v })} opcoes={opcoes(lista.unidades)} />}
        </div>
      })}</div>
      <fieldset className="flex flex-wrap gap-3">
        <legend>{t("project.checklist")}</legend>
        {opcoesDeRoteiro.checklist.map((c) => <label className="flex items-center gap-1" key={c}>
          <input type="checkbox" checked={conferidos.includes(c)} onChange={(e) =>
            setConferidos(e.currentTarget.checked ? [...conferidos, c] : conferidos.filter((x) => x !== c))} /> {c}
        </label>)}
      </fieldset>
    </>}
    {etapa === 4 && avaliacao && <Resumo avaliacao={avaliacao} />}
    <div className="flex gap-2">
      <Botao disabled={etapa <= 1} onClick={() => setEtapa(etapa - 1)}>{t("library.prev")}</Botao>
      <Botao type="submit" variante="primario"
        disabled={avaliar.isPending || criar.isPending || (etapa === 1 && !nome.trim())}>
        {t(etapa === 4 ? "library.createProject" : "library.next")}
      </Botao>
    </div>
    <ErroProjeto erro={avaliar.error ?? criar.error} />
  </form>
}

function Resumo({ avaliacao }: { avaliacao: Avaliacao }) {
  return <>
    <Caixa nome="library.route">
      <p className="mb-2 font-medium">{avaliacao.rota.titulo}</p>
      <TabelaProjeto colunas={["project.name", "project.inputs", "project.outputs", "project.actions"]}
        linhas={avaliacao.sequencia.map((r) => [r.titulo, r.entrada, r.saida, <AtalhoDeBiblioteca pagina={r.pagina} />])} />
    </Caixa>
    {!!Object.keys(avaliacao.resumo).length && <Caixa nome="project.inputs">
      <TabelaProjeto colunas={["library.quantity", "project.value"]}
        linhas={Object.entries(avaliacao.resumo).map(([chave, valor]) => [chave, valor])} />
    </Caixa>}
  </>
}
