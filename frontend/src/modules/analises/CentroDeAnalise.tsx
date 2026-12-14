import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { Resultados } from "@/modules/maquinas/Resultados"
import { Caixa, ErroProjeto, Escolha, PaginaProjeto, TabelaProjeto, Texto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { listarRegistros, mensagemDoErro } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { Circulos } from "./Circulos"
import { Fadiga, Sensibilidade, Tensoes, padroes } from "./formularios"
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
  const [enviado, enviar] = useState<Valor | null>(null)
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

  const previa = useQuery({
    queryKey: ["previa-analise", ferramenta, enviado],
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
    if (mohr && chave === "theta" && valor !== null && pronto) enviar({ origem, entrada: { ...entrada, theta: valor } })
  }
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
  const r = previa.data
  const podeSalvar = !!r && pronto && !previa.isFetching && !previa.error
  const sujo = documento && (JSON.stringify(documento.pedido.entrada) !== JSON.stringify(entrada)
    || (documento.pedido.origem ?? undefined) !== origem || nome.trim() !== documento.documento.nome)

  return <PaginaProjeto titulo={titulos[ferramenta]}>
    {projeto && <Caixa nome="analysis.projectDocuments">
      <div className="flex flex-wrap items-end gap-2">
        <Escolha nome="analysis.openDocument" valor={documento?.documento.id ?? ""} mudar={abrir}
          opcoes={[["", t("analysis.newAnalysis")], ...(lista.data ?? []).map((d): [string, string] => [d.documento.id, d.documento.nome])]} />
        <Texto nome="analysis.documentName" valor={nome} mudar={nomear} />
        <Botao disabled={!podeSalvar || salvar.isPending} onClick={() => salvar.mutate(false)}>{t("analysis.saveNew")}</Botao>
        {documento && <>
          <Botao disabled={!podeSalvar || !sujo || salvar.isPending} onClick={() => salvar.mutate(true)}>{t("analysis.update")}</Botao>
          <RegistrarNoProjeto projetoId={projeto} documentoId={documento.documento.id} versao={documento.documento.versao}
            motivo={sujo ? t("analysis.saveBeforeRecord") : undefined} />
        </>}
      </div>
      <ErroProjeto erro={lista.error ?? salvar.error} />
    </Caixa>}
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className="min-w-0 space-y-3">
        {sens ? <Sensibilidade entrada={entrada} mudar={mudar} modelos={modelos.data ?? []}
          origens={origens.data ?? []} origem={origem} selecionar={selecionar} trocarModelo={trocarModelo} />
          : fadiga ? <Fadiga entrada={entrada} mudar={mudar} /> : <Tensoes entrada={entrada} mudar={mudar} mohr={mohr} />}
        <ErroProjeto erro={modelos.error ?? origens.error} />
        <Botao variante="primario" disabled={previa.isFetching || sens && !modelos.data}
          onClick={() => { if (pronto) void previa.refetch(); else enviar(dados) }}>
          {t(sens ? "analysis.runSensitivity" : "analysis.calculate")}
        </Botao>
      </div>
      <div className="min-w-0 space-y-3">
        {previa.isFetching && <p role="status" className="text-muted">{t("analysis.calculating")}</p>}
        <ErroProjeto erro={previa.error} />
        {r && !previa.error && <>
          {!pronto && <p role="status" className="text-muted">{t("analysis.previousResult")}</p>}
          <Circulos circulos={r.circulos} marcadores={r.marcadores} />
          <Resultados r={{ ...r, zonas: [], envios: [] }} />
          <div className="flex flex-wrap gap-2">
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
          </div>
          <ErroProjeto erro={exportar.error} />
        </>}
        {!!cenarios.length && <Caixa nome="analysis.scenarios">
          <TabelaProjeto colunas={["analysis.scenarioTitle", "analysis.status", "analysis.comparison"]}
            linhas={cenarios.map(({ nome: n, resultado }) => [n, resultado.status,
              resultado.metricas.slice(0, 5).map((m) => m.rotulo + " " + (m.valor ?? "—") + " " + m.unidade).join(" · ")])} />
          <Botao className="mt-2" onClick={() => comparar([])}>{t("analysis.clearComparison")}</Botao>
        </Caixa>}
      </div>
    </div>
  </PaginaProjeto>
}
