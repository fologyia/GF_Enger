import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query"
import { Download, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { CartaoDoResultado, DesenhoDoResultado, Hipoteses, TabelasDoResultado } from "@/modules/maquinas/Resultados"
import { campo, ErroProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, useAtenderPedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { listarRegistros, mensagemDoErro } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { Circulos } from "./Circulos"
import { Fadiga, Incertezas, Sensibilidade, Tensoes, padroes } from "./formularios"
import { abrirAnalise, useRepasseAnalise, type Entrada, type FerramentaAnalise } from "./repasse"

const rota = "/api/v1/analysis"
const titulos: Record<FerramentaAnalise, string> = {
  analise_estatica: "analysis.static", circulo_mohr: "analysis.mohr",
  analise_fadiga: "analysis.fatigue", analise_sensibilidade: "analysis.sensitivity",
}
type Valor = Projetos["PedidoAnalise"]
type Resultado = Projetos["ResultadoAnalise"]
type Documento = Projetos["AnaliseGravada"]

export function CentroDeAnalise({ ferramenta }: { ferramenta: FerramentaAnalise }) {
  const { t } = useTranslation()
  const cache = useQueryClient()
  const projeto = useEstacao((s) => s.projetoId)
  const [entrada, editar] = useState<Entrada>(padroes[ferramenta])
  const [origem, setOrigem] = useState<string>()
  // A tela abre calculada com os valores iniciais, menos quando outra já mandou os dela.
  const [enviado, enviar] = useState<Valor | null>(() =>
    useRepasseAnalise.getState().atual?.ferramenta === ferramenta ? null : { entrada: padroes[ferramenta] })
  const [documento, setDocumento] = useState<Documento>()
  const [nome, nomear] = useState("")
  const [cenarios, comparar] = useState<{ nome: string; resultado: Resultado }[]>([])
  const atual = useRepasseAnalise((s) => s.atual)
  const sens = ferramenta === "analise_sensibilidade"
  const fadiga = ferramenta === "analise_fadiga"
  const mohr = ferramenta === "circulo_mohr"
  const caminho = rota + "/" + ferramenta
  const baseDoc = caminho + "/projects/" + projeto
  const chaveDoc = ["documentos-analise", ferramenta, projeto]
  const dados: Valor = { entrada, origem }
  /** Um campo apagado, ainda sem o valor novo: a conta espera. */
  const incompleta = Object.values(entrada).includes(null)
  const pronto = enviado !== null && JSON.stringify(dados) === JSON.stringify(enviado)

  useEffect(() => {
    if (atual?.ferramenta !== ferramenta) return
    const valores = { ...padroes[ferramenta], ...atual.entrada }
    editar(valores)
    setOrigem(atual.origem)
    setDocumento(undefined)
    nomear("")
    enviar({ entrada: valores, origem: atual.origem })
    useRepasseAnalise.setState({ atual: null })
  }, [atual, ferramenta])

  // Mudar um dado refaz a conta sozinha, sem tirar o desenho anterior da tela.
  useEffect(() => {
    if (pronto || incompleta || atual?.ferramenta === ferramenta) return
    const espera = window.setTimeout(() => enviar({ entrada, origem }), 500)
    return () => window.clearTimeout(espera)
  }, [entrada, origem, pronto, incompleta])
  const previa = useQuery({
    queryKey: ["previa-analise", ferramenta, enviado],
    placeholderData: keepPreviousData,
    queryFn: () => pedido<Resultado>(caminho + "/preview", "POST", enviado),
    enabled: !!enviado, retry: false,
  })
  const registros = useQuery({
    queryKey: ["registros", projeto], enabled: !!projeto && mohr && !!documento,
    queryFn: () => listarRegistros(projeto!),
  })
  const registro = registros.data?.find((r) => r.documento_id === documento?.documento.id && r.situacao === "atual")
  const modelos = useQuery({
    queryKey: ["modelos-sensibilidade"], enabled: sens,
    queryFn: () => pedido<Projetos["ModeloSensibilidade"][]>(rota + "/sensitivity/models", "GET"),
  })
  const origens = useQuery({
    queryKey: ["origens-sensibilidade", projeto], enabled: sens && !!projeto,
    queryFn: () => pedido<Projetos["OrigemSensibilidade"][]>(rota + "/projects/" + projeto + "/sensitivity/sources", "GET"),
  })
  const lista = useQuery({
    queryKey: chaveDoc, enabled: !!projeto, queryFn: () => pedido<Documento[]>(baseDoc, "GET"),
  })
  const salvar = useMutation({
    mutationFn: (atualizar: boolean) => pedido<Documento>(
      atualizar && documento ? baseDoc + "/" + documento.documento.id : baseDoc, atualizar ? "PUT" : "POST",
      { ...dados, versao: atualizar ? documento?.documento.versao : 0, nome: nome.trim() || previa.data?.titulo || t(titulos[ferramenta]) },
    ),
    onSuccess: (d) => {
      setDocumento(d)
      nomear(d.documento.nome)
      void cache.invalidateQueries({ queryKey: chaveDoc })
      void cache.invalidateQueries({ queryKey: ["projetos"] })
      void cache.invalidateQueries({ queryKey: ["ligacoes-fea"] })
    },
  })
  const exportar = useMutation({
    mutationFn: async (formato: "pdf" | "docx" | "csv") => {
      const resposta = await fetch(caminho + "/report/" + formato, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados),
      })
      if (!resposta.ok) throw new Error(mensagemDoErro(await resposta.json()))
      baixarArquivo(await resposta.blob(), ferramenta + "." + formato)
    },
  })
  const mudar = (chave: string, valor: unknown) => {
    editar((e) => ({ ...e, [chave]: valor }))
    if (mohr && chave === "theta" && valor !== null && pronto) enviar({ entrada: { ...entrada, theta: valor }, origem })
  }
  const noDesenho = sens || fadiga ? [] : ([["sigma_x_MPa", "σx", "MPa"], ["sigma_y_MPa", "σy", "MPa"], ["tau_xy_MPa", "τxy", "MPa"],
    ...(entrada.estado === "espacial"
      ? [["sigma_z_MPa", "σz", "MPa"], ["tau_xz_MPa", "τxz", "MPa"], ["tau_yz_MPa", "τyz", "MPa"]]
      : [["theta", "θ", "°"]])] as const).flatMap(([chave, nome, unidade]) => {
    const valor = entrada[chave]
    if (typeof valor !== "number") return []
    const titulo = unidade === "°" ? t("analysis.angle") : `${nome} (${unidade})`
    return [{
      titulo, texto: `${nome} = ${valor}${unidade === "°" ? "°" : " " + unidade}`, casa: () => false,
      campos: [{ rotulo: titulo, valor, ...(unidade === "°" ? { minimo: -180, maximo: 180 } : {}),
        mudar: (v: number) => editar((e) => ({ ...e, [chave]: v })) }],
    }]
  })
  function trocarModelo(id: string) {
    editar((e) => ({ ...e, modelo_id: id, nominais: {}, incertezas: {}, criterio: undefined }))
    setOrigem(undefined)
  }
  function selecionar(id: string) {
    const r = origens.data?.find((v) => v.id === id)
    if (!r) { setOrigem(undefined); return }
    trocarModelo(r.modelo_id)
    editar((e) => ({ ...e, nominais: r.nominais }))
    setOrigem(id)
  }
  function abrir(id: string) {
    const d = lista.data?.find((v) => v.documento.id === id)
    setDocumento(d)
    nomear(d?.documento.nome ?? "")
    if (!d) return
    editar({ ...padroes[ferramenta], ...d.pedido.entrada })
    setOrigem(d.pedido.origem ?? undefined)
    enviar({ entrada: { ...padroes[ferramenta], ...d.pedido.entrada }, origem: d.pedido.origem ?? undefined })
  }
  useAtenderPedido(lista.data, (d) => { if (d.documento.id !== documento?.documento.id) abrir(d.documento.id) })
  const r = previa.data
  const podeSalvar = !!r && pronto && !previa.isFetching && !previa.error
  const sujo = documento && (JSON.stringify(documento.pedido.entrada) !== JSON.stringify(entrada)
    || (documento.pedido.origem ?? undefined) !== origem || nome.trim() !== documento.documento.nome)

  const barra = <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {projeto && <section aria-label={t("analysis.projectDocuments")} className="contents">
      <label htmlFor="analise-aberta" className="sr-only">{t("analysis.openDocument")}</label>
      <select id="analise-aberta" className={campo + " !w-56"} value={documento?.documento.id ?? ""} onChange={(e) => abrir(e.currentTarget.value)}>
        <option value="">{t("analysis.newAnalysis")}</option>
        {lista.data?.map((d) => <option key={d.documento.id} value={d.documento.id}>{d.documento.nome}</option>)}
      </select>
      <label htmlFor="analise-nome" className="sr-only">{t("analysis.documentName")}</label>
      <input id="analise-nome" className={campo + " !w-44"} placeholder={t("analysis.documentName")} value={nome}
        onChange={(e) => nomear(e.currentTarget.value)} />
      <Botao disabled={!podeSalvar || salvar.isPending} onClick={() => salvar.mutate(false)}>{t("analysis.saveNew")}</Botao>
      {documento && <>
        <Botao disabled={!podeSalvar || !sujo || salvar.isPending} onClick={() => salvar.mutate(true)}>{t("analysis.update")}</Botao>
        <RegistrarNoProjeto projetoId={projeto} documentoId={documento.documento.id} versao={documento.documento.versao}
          motivo={sujo ? t("analysis.saveBeforeRecord") : undefined} />
      </>}
    </section>}
    {r && !previa.error && <div className="ml-auto flex flex-wrap gap-2">
      <Botao disabled={!podeSalvar || exportar.isPending} onClick={() => exportar.mutate("docx")}>
        <Download size={14} /> Word
      </Botao>
      <Botao disabled={!podeSalvar || exportar.isPending} onClick={() => exportar.mutate("csv")}>
        <Download size={14} /> CSV
      </Botao>
      {fadiga && <Botao disabled={!podeSalvar || exportar.isPending} onClick={() => exportar.mutate("pdf")}>
        <Download size={14} /> PDF
      </Botao>}
      {mohr && entrada.estado === "plano" && <Botao disabled={!podeSalvar} onClick={() => abrirAnalise(
        "analise_estatica", Object.fromEntries(["sigma_x_MPa", "sigma_y_MPa", "tau_xy_MPa", "Sy_MPa", "Sut_MPa"]
          .filter((k) => entrada[k] != null).map((k) => [k, entrada[k]])), origem ?? (sujo ? undefined : registro?.id),
      )}>{t("analysis.sendStatic")}</Botao>}
      {(fadiga || ferramenta === "analise_estatica") && <Botao disabled={!podeSalvar} onClick={() => comparar((v) =>
        [...v, { nome: nome.trim() || t("analysis.scenario", { number: v.length + 1 }), resultado: r }])}>
        <Plus size={14} /> {t("analysis.compareScenario")}
      </Botao>}
    </div>}
    <ErroProjeto erro={lista.error ?? salvar.error ?? exportar.error} />
  </div>

  const completo = r && !previa.error ? { ...r, zonas: [], envios: [] } : null
  const modelo = sens ? modelos.data?.find((m) => m.id === entrada.modelo_id) : undefined

  const resposta = <>
    {completo && <CartaoDoResultado r={completo} desatualizado={!pronto || previa.isPlaceholderData} />}
    {completo && !documento && !origem && JSON.stringify(entrada) === JSON.stringify(padroes[ferramenta]) &&
      <p className="px-3 pb-1 text-muted">{t("screen.exampleValues")}</p>}
    <div className="p-2">
      <Botao variante="primario" className="w-full justify-center" disabled={previa.isFetching || sens && !modelos.data}
        onClick={() => { if (pronto) void previa.refetch(); else enviar(dados) }}>
        {t(sens ? "analysis.runSensitivity" : "analysis.calculate")}
      </Botao>
    </div>
  </>

  const dadosDaTela = <>
    {sens ? <Sensibilidade entrada={entrada} mudar={mudar} modelos={modelos.data ?? []}
      origens={origens.data ?? []} origem={origem} selecionar={selecionar} trocarModelo={trocarModelo} />
      : fadiga ? <Fadiga entrada={entrada} mudar={mudar} /> : <Tensoes entrada={entrada} mudar={mudar} mohr={mohr} />}
    <ErroProjeto erro={modelos.error ?? origens.error} />
  </>

  const abas: AbaDaTela[] = [
    { id: "resultados", titulo: t("screen.results"), conteudo: completo
      ? <TabelasDoResultado r={completo} /> : <p className="text-muted">{t("screen.notCalculated")}</p> },
    ...(modelo ? [{ id: "incertezas", titulo: t("analysis.uncertainties"), conteudo:
      <Incertezas entrada={entrada} mudar={mudar} modelo={modelo} /> }] : []),
    ...(cenarios.length ? [{ id: "cenarios", titulo: t("analysis.scenarios"), contagem: cenarios.length, conteudo: <div className="space-y-2">
      <TabelaProjeto colunas={["analysis.scenarioTitle", "analysis.status", "analysis.comparison"]}
        linhas={cenarios.map(({ nome: n, resultado }) => [n, resultado.status,
          resultado.metricas.slice(0, 5).map((m) => m.rotulo + " " + (m.valor ?? "—") + " " + m.unidade).join(" · ")])} />
      <Botao onClick={() => comparar([])}>{t("analysis.clearComparison")}</Botao>
    </div> }] : []),
    ...(completo && (completo.hipoteses.length || completo.referencias.length)
      ? [{ id: "hipoteses", titulo: t("machines.hypotheses"), conteudo: <Hipoteses r={completo} /> }] : []),
  ]

  return <TelaDeCalculo titulo={<h1>{t(titulos[ferramenta])}</h1>} barra={barra} resposta={resposta}
    dados={dadosDaTela} abas={abas}>
    <div className="space-y-3">
      {!completo && !previa.error && <p role="status" className="text-muted">{t("analysis.calculating")}</p>}
      <ErroProjeto erro={previa.error} />
      {completo && <>
        {!pronto && incompleta && <p role="status" className="text-muted">{t("analysis.previousResult")}</p>}
        {completo.alertas.map((a, i) => <p key={i} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
        <Circulos circulos={completo.circulos} marcadores={completo.marcadores} dados={noDesenho} />
        <DesenhoDoResultado r={completo} />
      </>}
    </div>
  </TelaDeCalculo>
}
