import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileUp } from "lucide-react"
import { lazy, Suspense, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { Orientacao } from "@/components/cena-3d/Cena3D"
import { Botao, EntradaDeArquivo } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { Caixa, campo, ErroProjeto, Escolha, EsperaProjeto, grade, objeto, PaginaProjeto, TabelaProjeto, Texto, texto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { Grupo, Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { idiomaAtual } from "@/idioma"
import { baixarWordDaCena } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { CentroDoModelo3D } from "./CentroDoModelo3D"
import { SequenciaDoModelo } from "./SequenciaDoModelo"
import { Diagnostico, ParametrosDaVerificacao, SinteseDaVerificacao, TabelaDasBarras } from "./VerificacaoDasBarras"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))

type Vista = Required<Projetos["VistaModelo"]>
type Resultado = Required<Projetos["ConsultaModelo"]>
type Opcoes = Projetos["Opcoes"]
type Robot = Projetos["ConferenciaRobot"]
type Alteracao = Omit<Projetos["Alteracao"], "versao">

const TIPOS = {
  esforcos_modelo: "model_forces", reacoes_nas_bases: "model_reactions", colunas_do_modelo: "model_columns",
  sensores_do_modelo: "model_sensors", modelo_3d: "model_view", lista_de_material: "model_bom",
}
type Consulta = keyof typeof TIPOS | "nomes_das_barras"
export type FerramentaModelo = Consulta | "origem_do_modelo" | "enviar_do_robot"
const OPCOES: Opcoes = { estados: [], caso: "", base_pilares: "Rotulada (pino)", recomendar: true,
  eixos: "fundação", cor: "tipo", rotulos: false, cargas: false, reacoes: true, perfis: true,
  guardas: true, chapas: true, simplificar_escadas: false, grupos_ocultos: [], barra: "", direcao_vento: 0,
  familia_servico: "", limite_horizontal: "", limite_vertical: "" }

function chaves(id: string) {
  return [["modelo", id], ["projeto", id], ["painel-projeto", id], ["registros", id]]
}

export function CentroDoModelo({ ferramenta }: { ferramenta: FerramentaModelo }) {
  const id = useEstacao((s) => s.projetoId)
  const [exemplo, mostrarExemplo] = useState(false)
  const rota = "/api/v1/modelo/projects/" + (id ?? "")
  const consulta = useQuery({
    queryKey: ["modelo", id], queryFn: () => pedido<Vista>(rota, "GET"), enabled: !!id,
  })
  if (ferramenta === "modelo_3d" && (!id || exemplo)) {
    return <div className="flex h-full min-h-0 flex-col">
      {id && <div className="px-3 pt-2"><AtalhoExemplo mudar={() => mostrarExemplo(false)} /></div>}
      <div className="min-h-0 flex-1"><CentroDoModelo3D /></div>
    </div>
  }
  return id && consulta.data
    ? <Editor key={id + "/" + ferramenta} id={id} rota={rota} ferramenta={ferramenta}
      vista={consulta.data} exemplo={() => mostrarExemplo(true)} />
    : <PaginaProjeto titulo={"model." + ferramenta}><EsperaProjeto id={id} erro={consulta.error} /></PaginaProjeto>
}

function AtalhoExemplo({ mudar }: { mudar: () => void }) {
  const { t } = useTranslation()
  return <Botao onClick={mudar}>{t("model.projectScene")}</Botao>
}

function Editor({ id, rota, ferramenta, vista, exemplo }: {
  id: string; rota: string; ferramenta: FerramentaModelo; vista: Vista; exemplo: () => void
}) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const versao = vista.documento?.versao ?? 0
  const [opcoes, editarOpcoes] = useState<Opcoes>(OPCOES)
  const orientacao = useRef<Orientacao | null>(null)
  const consulta = ferramenta === "origem_do_modelo" || ferramenta === "enviar_do_robot" ? null : ferramenta
  const mostrarRobot = ferramenta === "enviar_do_robot" && vista.origem === "Robot" && !!vista.robot
  const destinoConsulta = mostrarRobot ? "modelo_3d" : ferramenta
  const resultado = useQuery({
    queryKey: ["consulta-modelo", id, destinoConsulta, vista.fontes, opcoes],
    queryFn: () => pedido<Resultado>(rota + "/consult/" + destinoConsulta, "POST", opcoes),
    enabled: (!!consulta || mostrarRobot) && !!vista.documento,
  })
  const atualizar = (salvo: Vista) => {
    cliente.setQueryData(["modelo", id], salvo)
    void Promise.all(chaves(id).slice(1).map((queryKey) => cliente.invalidateQueries({ queryKey })))
  }
  const alterar = useMutation({
    mutationFn: (dados: Alteracao) => pedido<Vista>(rota, "PUT", { ...dados, versao }),
    onSuccess: atualizar,
  })
  const salvar = useMutation({
    mutationFn: () => pedido<Vista>(rota + "/consult/" + ferramenta, "PUT", {
      versao: registrado?.versao ?? 0, fontes: vista.fontes, opcoes: { ...opcoes, ...orientacao.current },
    }),
    onSuccess: atualizar,
  })
  const arquivo = useMutation({
    mutationFn: async (nome: string) => {
      const resposta = await fetch(rota + "/files/" + ferramenta + "/" + encodeURIComponent(nome), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opcoes),
      })
      if (!resposta.ok) throw new Error(t("model.downloadError"))
      baixarArquivo(await resposta.blob(), nome)
    },
  })
  const dados = resultado.data
  const tipo = consulta && consulta !== "nomes_das_barras" ? TIPOS[consulta] : null
  const word = useMutation({
    mutationFn: async () => {
      if (!dados?.cena) return
      baixarArquivo(await baixarWordDaCena({ cena: dados.cena.cena, ...orientacao.current }), "modelo-3d.docx")
    },
  })
  const registrado = tipo ? vista.resultados[tipo] : undefined
  const antigo = !!tipo && vista.desatualizados.includes(tipo)
  const disponibilizar = tipo && dados?.tem_registro
  const casos = vista.origem === "Robot" ? vista.codigos_robot
    : [...new Set([...vista.casos_solidworks, ...(consulta === "modelo_3d" ? vista.casos_plano : [])])]
  const servico = objeto(dados?.edicao.servico)
  const alterarOpcao = <K extends keyof Opcoes,>(chave: K, valor: Opcoes[K]) =>
    editarOpcoes((antes) => ({ ...antes, [chave]: valor }))

  const erros = <ErroProjeto erro={alterar.error || salvar.error || arquivo.error || resultado.error || word.error} />
  const avisosDaFonte = vista.avisos.length > 0 &&
    <ul className="text-warn">{vista.avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>

  // Origem do modelo e envio do Robot só importam e escolhem: não têm resposta nem tabelas de cálculo.
  if (!consulta) {
    return <PaginaProjeto titulo={"model." + ferramenta}>
      <SequenciaDoModelo projetoId={id} vista={vista} ferramenta={ferramenta} />
      {erros}
      {avisosDaFonte}
      {ferramenta === "origem_do_modelo" && <Origem vista={vista} alterar={alterar.mutate} />}
      {ferramenta === "enviar_do_robot" && <Envio rota={rota} versao={versao} tipo="robot" atualizar={atualizar} />}
      {mostrarRobot && <p className="font-medium">{vista.robot} · {vista.revisao_robot} ·
        {" " + t("model.sourceCounts", { bars: vista.barras_robot, cases: vista.casos_robot })}</p>}
      {dados && <Desenhos dados={dados} orientar={(v) => { orientacao.current = v }} />}
      {dados?.tabelas?.filter((tab) => tab.linhas.length > 0).map((tab) =>
        <Caixa key={tab.titulo} nome={tab.titulo}><Tabela tab={tab} /></Caixa>)}
    </PaginaProjeto>
  }

  const robo = vista.origem === "Robot"
  // O diagnóstico do SolidWorks já está na tela, com as correções: não se repete nas abas.
  const tabelas = dados?.tabelas?.filter((tab) => tab.linhas.length > 0
    && !(dados.edicao.diagnostico && tab.titulo === "model.diagnostics")) ?? []
  const temOpcoes = !["nomes_das_barras", "sensores_do_modelo", "lista_de_material"].includes(consulta) && !!vista.documento

  const barra = <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {disponibilizar && <Botao onClick={() => salvar.mutate()} disabled={salvar.isPending || resultado.isFetching}>
      {t("model.saveCalculation")}
    </Botao>}
    {registrado && <RegistrarNoProjeto projetoId={id} documentoId={registrado.id} versao={registrado.versao}
      motivo={antigo ? t("model.outdated") : undefined} />}
    {consulta === "modelo_3d" && dados?.cena &&
      <Botao onClick={() => word.mutate()} disabled={word.isPending}>{t("scene.word")}</Botao>}
    {consulta === "modelo_3d" && <Botao onClick={exemplo}>{t("model.openExample")}</Botao>}
    <div className="ml-auto flex flex-wrap gap-2">{dados?.exportacoes?.map((nome) => (
      <Botao key={nome} disabled={arquivo.isPending} onClick={() => arquivo.mutate(nome)}><Download size={14} /> {nome}</Botao>
    ))}</div>
  </div>

  const resposta = dados && (tabelas.length > 0 || dados.cena) && <Resposta rotulo={t("screen.results")}
    tom={antigo ? "alerta" : "neutro"} veredito={t(antigo ? "model.outdated" : "model.calculated")}
    desatualizada={resultado.isFetching}
    metricas={[
      { rotulo: t("model.source"), valor: robo ? "Robot" : "SolidWorks" },
      { rotulo: t("model.bars"), valor: String(robo ? vista.barras_robot : vista.barras_solidworks) },
      { rotulo: t("model.cases"), valor: String(robo ? vista.casos_robot : vista.casos_solidworks.length) },
    ].filter((m) => m.valor !== "0")} />

  const dadosDaTela = <>
    {temOpcoes && (
      <Grupo titulo={t("model.options")}>
          {(consulta === "esforcos_modelo" || consulta === "colunas_do_modelo") && (
            <fieldset className="grid gap-1">
              <legend className="text-muted">{t("model.limitStates")}</legend>
              {vista.estados.map((estado) => (
                <Marcacao key={estado} nome={estado} valor={opcoes.estados?.length ? opcoes.estados.includes(estado) : estado === vista.estados[0]}
                  mudar={(v) => {
                    const base = opcoes.estados?.length ? opcoes.estados : vista.estados.slice(0, 1)
                    alterarOpcao("estados", v ? [...base, estado] : base.filter((e) => e !== estado))
                  }} />
              ))}
            </fieldset>
          )}
          {casos.length > 0 && consulta !== "colunas_do_modelo" && <Escolha nome="model.case" valor={opcoes.caso}
            opcoes={[["", t("model.defaultCase")], ...casos.map((c): [string, string] => [c, c])]}
            mudar={(v) => alterarOpcao("caso", v)} />}
          {consulta === "reacoes_nas_bases" && <Escolha nome="model.axes" valor={opcoes.eixos}
            opcoes={[["fundação", t("model.foundationAxes")], ["modelo", t("model.modelAxes")]]}
            mudar={(v) => alterarOpcao("eixos", v as Opcoes["eixos"])} />}
          {consulta === "colunas_do_modelo" && <>
            <Escolha nome="model.columnBase" valor={opcoes.base_pilares}
              opcoes={[["Rotulada (pino)", t("model.pinned")], ["Engastada", t("model.fixed")]]}
              mudar={(v) => alterarOpcao("base_pilares", v as Opcoes["base_pilares"])} />
            <Marcacao nome="model.recommend" valor={!!opcoes.recomendar} mudar={(v) => alterarOpcao("recomendar", v)} />
          </>}
          {consulta === "modelo_3d" && <>
            {vista.origem === "SolidWorks" && <>
              <Escolha nome="model.colorBy" valor={opcoes.cor}
                opcoes={["tipo", "perfil", "normal", "utilizacao", "vento", "unica"].map((v) => [v, t("model.color." + v)])}
                mudar={(v) => alterarOpcao("cor", v as Opcoes["cor"])} />
              {opcoes.cor === "vento" && <Escolha nome="model.windDirection" valor={String(opcoes.direcao_vento)}
                opcoes={[0, 45, 90, 135, 180, 225, 270, 315].map((a) => [String(a), a + "°"])}
                mudar={(v) => alterarOpcao("direcao_vento", Number(v) as Opcoes["direcao_vento"])} />}
              <Marcacao nome="model.floorPlates" valor={opcoes.chapas} mudar={(v) => alterarOpcao("chapas", v)} />
              <Marcacao nome="model.guardrails" valor={opcoes.guardas} mudar={(v) => alterarOpcao("guardas", v)} />
              <Marcacao nome="model.simplifyStairs" valor={opcoes.simplificar_escadas} mudar={(v) => alterarOpcao("simplificar_escadas", v)} />
              <fieldset className="grid gap-1">
                <legend className="text-muted">{t("model.showGroups")}</legend>
                {(["Pilar", "Viga", "Contraventamento"] as const).map((grupo) =>
                  <Marcacao key={grupo} nome={"model.group." + grupo} valor={!opcoes.grupos_ocultos?.includes(grupo)}
                    mudar={(v) => {
                      const ocultos = opcoes.grupos_ocultos ?? []
                      alterarOpcao("grupos_ocultos", v ? ocultos.filter((g) => g !== grupo) : [...ocultos, grupo])
                    }} />
                )}
              </fieldset>
            </>}
            {!!lista(dados?.edicao.barras_cena).length && <Escolha nome="model.highlightMember" valor={opcoes.barra}
              opcoes={[["", "—"], ...lista(dados?.edicao.barras_cena).map((v): [string, string] => [texto(v), texto(v)])]}
              mudar={(v) => alterarOpcao("barra", v)} />}
            <Marcacao nome="model.labels" valor={!!opcoes.rotulos} mudar={(v) => alterarOpcao("rotulos", v)} />
            <Marcacao nome="model.profiles" valor={!!opcoes.perfis} mudar={(v) => alterarOpcao("perfis", v)} />
            <Marcacao nome="model.showLoads" valor={!!opcoes.cargas} mudar={(v) => alterarOpcao("cargas", v)} />
            <Marcacao nome="model.showReactions" valor={!!opcoes.reacoes} mudar={(v) => alterarOpcao("reacoes", v)} />
          </>}
          {consulta === "esforcos_modelo" && Object.keys(servico).length > 0 && <>
            <Escolha nome="model.serviceCases" valor={opcoes.familia_servico}
              opcoes={[["", t("model.defaultCase")], ...Object.entries(objeto(servico.familias)).map(([k, v]): [string, string] => [k, texto(v)])]}
              mudar={(v) => alterarOpcao("familia_servico", v)} />
            {([["limite_horizontal", "horizontais"], ["limite_vertical", "verticais"]] as const).map(([chave, fonte]) => (
              <Escolha key={chave} nome={"model." + chave} valor={opcoes[chave]}
                opcoes={[["", t("model.defaultCase")], ...lista(servico[fonte]).map((v): [string, string] => [texto(v), texto(v)])]}
                mudar={(v) => alterarOpcao(chave, v)} />
            ))}
          </>}
      </Grupo>
    )}
    {!!dados && consulta === "nomes_das_barras" && vista.geometria && <Grupo titulo={t("model.options")}>
      <Escolha nome="model.level" valor={opcoes.nivel == null ? "" : String(opcoes.nivel)}
        opcoes={[["", t("model.allLevels")], ...lista(dados.edicao.niveis).map((n, i): [string, string] => [String(i), String(n)])]}
        mudar={(v) => alterarOpcao("nivel", v === "" ? null : Number(v))} />
    </Grupo>}
  </>

  const abas: AbaDaTela[] = tabelas.length
    ? tabelas.map((tab) => ({ id: tab.titulo, titulo: t(tab.titulo), contagem: tab.linhas.length, conteudo: <Tabela tab={tab} /> }))
    : [{ id: "vazio", titulo: t("screen.results"), conteudo:
      <p className="text-muted">{t(dados?.cena ? "model.noTables" : "model.noData")}</p> }]

  return <TelaDeCalculo titulo={<h1>{t("model." + ferramenta)}</h1>} barra={barra} resposta={resposta || undefined}
    dados={dadosDaTela} abas={abas}>
    <div className="space-y-3">
      <SequenciaDoModelo projetoId={id} vista={vista} ferramenta={ferramenta}
        verificacao={consulta === "esforcos_modelo" && dados?.edicao.verificacao ? objeto(dados.edicao.verificacao) : undefined}
        diagnostico={consulta === "esforcos_modelo" && dados?.edicao.diagnostico ? objeto(dados.edicao.diagnostico) : undefined} />
      {erros}
      {avisosDaFonte}
      {antigo && <p className="text-warn">{t("model.outdated")}</p>}
      {resultado.isFetching && <p role="status" className="text-muted">{t("model.calculating")}</p>}
      {dados && <Desenhos dados={dados} orientar={(v) => { orientacao.current = v }} />}
      {((consulta === "esforcos_modelo" && vista.origem !== "Robot") || consulta === "nomes_das_barras") &&
        <Envio rota={rota} versao={versao} tipo="solidworks" atualizar={atualizar} />}
      {consulta === "nomes_das_barras" && vista.geometria && <Envio rota={rota} versao={versao} tipo="renomeacao" atualizar={atualizar} />}
      {consulta === "sensores_do_modelo" && <Envio rota={rota} versao={versao} tipo="sensores" atualizar={atualizar} />}
      {consulta === "lista_de_material" && <Envio rota={rota} versao={versao} tipo="lista" atualizar={atualizar} />}
      {!!dados && consulta === "nomes_das_barras" && vista.geometria &&
        <Nomes key={versao} dados={dados} salvar={alterar.mutate} pendente={alterar.isPending} />}
      {!!dados && consulta === "esforcos_modelo" && !!dados.edicao.diagnostico &&
        <Diagnostico dados={objeto(dados.edicao.diagnostico)} pendente={alterar.isPending}
          corrigir={(acao) => alterar.mutate({ acao_diagnostico: acao })} />}
      {!!dados && consulta === "esforcos_modelo" && !!lista(dados.edicao.membros).length && <>
        <TabelaDasBarras key={"barras-" + versao} edicao={dados.edicao} pendente={alterar.isPending}
          situacao={objeto(objeto(dados.edicao.verificacao).situacao)}
          salvar={(membros) => alterar.mutate({ membros })}
          sugerir={"sugestoes" in dados.edicao ? () => alterar.mutate({ aplicar_sugestoes: true }) : undefined} />
        <ParametrosDaVerificacao key={"parametros-" + versao} edicao={dados.edicao} pendente={alterar.isPending}
          salvar={alterar.mutate} />
        {!!dados.edicao.verificacao && <SinteseDaVerificacao key={"sintese-" + versao} dados={objeto(dados.edicao.verificacao)} />}
      </>}
      {consulta === "esforcos_modelo" && !!dados?.edicao.robot &&
        <CasosRobot key={"robot-" + versao} dados={objeto(dados.edicao.robot)} estados={vista.estados}
          plano={vista.casos_plano} salvar={alterar.mutate} pendente={alterar.isPending} />}
      {!!dados && consulta === "lista_de_material" && !!lista(dados.edicao.itens).length &&
        <EdicaoDeLinhas key={versao} nome="model.editMaterials" linhas={lista(dados.edicao.itens)}
          salvar={(itens) => alterar.mutate({ itens })} pendente={alterar.isPending} />}
      {!!dados && consulta === "sensores_do_modelo" && !!dados.edicao.sensores &&
        <EdicaoDeLinhas key={versao} nome="model.editSensors" linhas={lista(objeto(dados.edicao.sensores).sensores)}
          campos={["nome", "grandeza", "unidade", "limite", "direcao"]}
          salvar={(sensores) => alterar.mutate({ ajustes_sensores: { ...objeto(dados.edicao.sensores), sensores } })}
          pendente={alterar.isPending} />}
    </div>
  </TelaDeCalculo>
}

function Tabela({ tab }: { tab: Resultado["tabelas"][number] }) {
  const { t } = useTranslation()
  return <>
    <TabelaProjeto colunas={tab.colunas} linhas={tab.linhas.slice(0, 300).map((linha) => linha.map(celula))} />
    {tab.linhas.length > 300 && <p className="text-muted">{t("model.previewRows", { count: tab.linhas.length })}</p>}
  </>
}

function Marcacao({ nome, valor, mudar }: { nome: string; valor: boolean; mudar: (v: boolean) => void }) {
  const { t } = useTranslation()
  return <label className="flex items-center gap-2">
    <input type="checkbox" checked={valor} onChange={(e) => mudar(e.currentTarget.checked)} />{t(nome)}
  </label>
}

function Origem({ vista, alterar }: { vista: Vista; alterar: (dados: Alteracao) => void }) {
  const { t } = useTranslation()
  const navegar = useEstacao((s) => s.irPara)
  return <>
    <Caixa nome="model.activeSource">
      <div className="flex flex-wrap items-center gap-3">
        <strong>{vista.origem === "Robot" ? "Autodesk Robot" : "SolidWorks Simulation"}</strong>
        <Escolha nome="model.verticalAxis" valor={vista.eixo} opcoes={["Y", "Z"].map((e) => [e, e])}
          mudar={(e) => alterar({ eixo: e as Vista["eixo"] })} />
      </div>
    </Caixa>
    <div className="grid gap-3 sm:grid-cols-2">
      <Caixa nome="SolidWorks Simulation">
        <p className="mb-2 text-muted">{t("model.sourceCounts", { bars: vista.barras_solidworks, cases: vista.casos_solidworks.length })}</p>
        {vista.geometria && <p className="mb-2">{vista.geometria}</p>}
        <div className="flex flex-wrap gap-2">
          <Botao onClick={() => navegar("ferramenta:modelo/esforcos_modelo")}>{t("model.importSolidWorks")}</Botao>
          {vista.origem !== "SolidWorks" && <Botao onClick={() => alterar({ origem: "SolidWorks" })}>{t("model.useSource")}</Botao>}
        </div>
      </Caixa>
      <Caixa nome="Autodesk Robot">
        <p className="mb-2 text-muted">{t("model.sourceCounts", { bars: vista.barras_robot, cases: vista.casos_robot })}</p>
        {vista.robot && <p className="mb-2">{vista.robot} · {vista.revisao_robot}</p>}
        <div className="flex flex-wrap gap-2">
          <Botao onClick={() => navegar("ferramenta:modelo/enviar_do_robot")}>{t("model.enviar_do_robot")}</Botao>
          {vista.robot && vista.origem !== "Robot" && <Botao onClick={() => alterar({ origem: "Robot" })}>{t("model.useSource")}</Botao>}
        </div>
      </Caixa>
    </div>
    <Caixa nome="model.geometryFromLoads">
      <div className="flex flex-wrap gap-2">
        <Botao onClick={() => alterar({ geometria_de: "frame_loads" })}>{t("loads.cargas_esqueleto")}</Botao>
        <Botao onClick={() => alterar({ geometria_de: "open_wind" })}>{t("loads.vento_estrutura_aberta")}</Botao>
        <Botao onClick={() => alterar({ geometria_de: "load_plan" })}>{t("loads.plano_cargas")}</Botao>
      </div>
    </Caixa>
  </>
}

function Envio({ rota, versao, tipo, atualizar }: {
  rota: string; versao: number; tipo: string; atualizar: (vista: Vista) => void
}) {
  const { t } = useTranslation()
  const [arquivos, setArquivos] = useState<File[]>([])
  const [caso, setCaso] = useState("")
  const [nome, setNome] = useState("")
  const [revisao, setRevisao] = useState("")
  const [unidade, setUnidade] = useState("mm")
  const [config, setConfig] = useState<Record<string, string | boolean>>({})
  const [tabelas, setTabelas] = useState<Record<string, string>>({})
  const [conferencia, conferida] = useState<Robot>()
  const robo = tipo === "robot"
  const envio = useMutation({
    mutationFn: (prever: boolean) => {
      const corpo = new FormData()
      arquivos.forEach((f) => corpo.append("arquivos", f))
      corpo.append("versao", String(versao))
      corpo.append("prever", String(prever))
      corpo.append("opcoes_robot", JSON.stringify({ unidades: config, tabelas }))
      Object.entries({ caso, nome, revisao, unidade }).forEach(([k, v]) => corpo.append(k, v))
      return pedido<Vista | Robot>(rota + "/import/" + tipo, "POST", corpo)
    },
    onSuccess: (resposta) => {
      if ("completa" in resposta) conferida(resposta)
      else {
        atualizar(resposta)
        conferida(undefined)
        setArquivos([])
      }
    },
  })
  return <Caixa nome={"model.upload." + tipo}>
    <div className={grade}>
      <div className="grid gap-1 text-muted">
        {t("model.files")}
        <EntradaDeArquivo rotulo={t("model.files")} multiple={robo || tipo === "solidworks"}
          accept={robo ? ".xlsx,.csv,.txt,.htm,.html,.rtf" : ".csv,.json,.txt"}
          key={versao} onChange={(e) => { setArquivos(Array.from(e.currentTarget.files ?? [])); conferida(undefined) }} />
      </div>
      {tipo === "solidworks" && <Texto nome="model.caseOverride" valor={caso} mudar={setCaso} />}
      {tipo === "lista" && <Escolha nome="model.lengthUnit" valor={unidade}
        opcoes={["mm", "cm", "m", "in"].map((u) => [u, u])} mudar={setUnidade} />}
      {robo && <>
        <Texto nome="model.modelName" valor={nome} mudar={setNome} />
        <Texto nome="model.revision" valor={revisao} mudar={setRevisao} />
      </>}
    </div>
    {robo && conferencia && <div className="mt-2 space-y-2">
      <TabelaProjeto colunas={["model.item", "model.status", "model.file", "model.details"]}
        linhas={conferencia.tabelas.map((linha) => [linha.rotulo, linha.estado, linha.fonte, linha.mensagem].map(celula))} />
      <div className={grade}>
        {Object.entries(conferencia.unidades).map(([chave, valores]) => (
          <Escolha key={chave} nome={"model.robotUnit." + chave} valor={String(config[chave] ?? valores[0])}
            opcoes={valores.map((u): [string, string] => [u, u])} mudar={(v) => setConfig((c) => ({ ...c, [chave]: v }))} />
        ))}
        <Marcacao nome="model.decimalComma" valor={Boolean(config.decimal_virgula ?? conferencia.decimal_virgula)}
          mudar={(v) => setConfig((c) => ({ ...c, decimal_virgula: v }))} />
        {Object.entries(conferencia.alternativas).filter(([, opcoes]) => opcoes.length > 0).map(([tipo, opcoes]) => (
          <Escolha key={tipo} nome={tipo} valor={tabelas[tipo] ?? ""}
            opcoes={[["", t("model.defaultCase")], ...opcoes.map((o): [string, string] => [o, o])]}
            mudar={(v) => setTabelas((antes) => ({ ...antes, [tipo]: v }))} />
        ))}
      </div>
      <ul className="text-warn">{conferencia.avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>
    </div>}
    <div className="mt-2 flex flex-wrap gap-2">
      {robo && <Botao disabled={!arquivos.length || envio.isPending} onClick={() => envio.mutate(true)}>{t("model.checkFiles")}</Botao>}
      <Botao variante="primario" disabled={!arquivos.length || envio.isPending || (robo && !conferencia?.completa)}
        onClick={() => envio.mutate(false)}>
        <FileUp size={14} /> {envio.isPending ? t("model.uploading") : t("model.import")}
      </Botao>
      {tipo === "solidworks" && <a className="self-center text-accent underline" href="/api/v1/modelo/macros/casos">
        {t("model.macroCases")}
      </a>}
      {tipo === "lista" && <a className="self-center text-accent underline" href="/api/v1/modelo/macros/lista">
        {t("model.macroList")}
      </a>}
    </div>
    <ErroProjeto erro={envio.error} />
  </Caixa>
}

function Desenhos({ dados, orientar }: { dados: Resultado; orientar: (vista: Orientacao) => void }) {
  const { t } = useTranslation()
  return <>
    {(dados.avisos?.length ?? 0) > 0 && <ul className="text-warn">{dados.avisos?.map((a, i) => <li key={i}>{a}</li>)}</ul>}
    {dados.cena && <div className="h-[max(20rem,calc(66vh-200px))]">
      <Suspense fallback={<p role="status">{t("scene.widgetLoading")}</p>}>
        <Cena3D dados={dados.cena} aoOrientar={orientar} />
      </Suspense>
    </div>}
    {Object.entries(dados.imagens_2d ?? {}).map(([titulo, url]) => (
      <Caixa key={titulo} nome={titulo}><img className="mx-auto max-h-[max(20rem,calc(66vh-200px))] max-w-full" src={url} alt={t(titulo)} /></Caixa>
    ))}
  </>
}

function lista(valor: unknown): unknown[] {
  return Array.isArray(valor) ? valor : []
}

function CasosRobot({ dados, estados, plano, salvar, pendente }: {
  dados: Record<string, unknown>; estados: string[]; plano: string[]
  salvar: (v: Alteracao) => void; pendente: boolean
}) {
  const { t } = useTranslation()
  const [origem, escolher] = useState(texto(dados.origem))
  const [casos, editar] = useState(() => lista(dados.casos).map(objeto))
  const analises = lista(dados.analises).map(texto)
  const alterar = (i: number, campo: string, v: string) =>
    editar((antes) => antes.map((linha, j) => j === i ? { ...linha, [campo]: v } : linha))
  return <Caixa nome="model.robotCases">
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      salvar({ dados_robot: { origem, casos: Object.fromEntries(casos.map((c) => [texto(c.codigo), c])) } })
    }}>
      <Escolha nome="model.combinationSource" opcoes={[["Robot", "Autodesk Robot"], ["Toolkit", t("loads.plano_cargas")]]}
        valor={origem} mudar={escolher} />
      <div className="max-h-72 overflow-auto">
        <TabelaProjeto colunas={["model.case", "model.analysis", "model.limitStates", "loads.plano_cargas"]}
          linhas={casos.map((c, i) => {
            const combinacao = c.tipo === "Combinações"
            const alterarCampo = (nome: string, campo: string, opcoes: string[]) => (
              <Escolha nome={nome} valor={texto(c[campo])}
                opcoes={[["", "—"], ...opcoes.filter(Boolean).map((o): [string, string] => [o, o])]}
                mudar={(v) => alterar(i, campo, v)} />
            )
            return [
              [texto(c.codigo), texto(c.nome)].filter(Boolean).join(" · "),
              alterarCampo("model.analysis", "analise", analises),
              combinacao && alterarCampo("model.limitStates", "estado", estados),
              !combinacao && alterarCampo("loads.plano_cargas", "codigo_plano", plano),
            ]
          })} />
      </div>
      <Botao type="submit" disabled={pendente}>{t("model.saveSettings")}</Botao>
    </form>
  </Caixa>
}

function celula(valor: unknown): ReactNode {
  if (typeof valor === "number") return valor.toLocaleString(idiomaAtual(), { maximumFractionDigits: 6 })
  if (typeof valor === "boolean") return String(valor)
  return texto(valor)
}

function Nomes({ dados, salvar, pendente }: { dados: Resultado; salvar: (v: Alteracao) => void; pendente: boolean }) {
  const { t } = useTranslation()
  const edicao = dados.edicao ?? {}
  const nomes = objeto(edicao.nomes)
  const [manuais, editar] = useState(objeto(nomes.a_mao))
  const [refazer, setRefazer] = useState(Boolean(nomes.refazer))
  const [ocultos, setOcultos] = useState(lista(nomes.sem_troca).map(String))
  const [papeis, setPapeis] = useState(objeto(nomes.papeis))
  const [perfis, setPerfis] = useState(objeto(nomes.perfis))
  const catalogo: [string, string][] = [["", "—"], ...lista(edicao.perfis).map((v): [string, string] => [texto(v), texto(v)])]
  const selecoes = lista(edicao.papeis).map((v): [string, string] => [texto(objeto(v).id), texto(objeto(v).rotulo)])
  return <Caixa nome="model.editNames">
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      salvar({ nomes: { ...nomes, a_mao: manuais, sem_troca: ocultos, refazer, papeis, perfis } })
    }}>
      <Marcacao nome="model.renameAll" valor={refazer} mudar={setRefazer} />
      <div className="max-h-72 overflow-auto">
        <TabelaProjeto colunas={["model.member", "model.role", "model.newName", "model.keepName"]}
          linhas={lista(edicao.corpos).map((item) => {
            const linha = objeto(item)
            const corpo = texto(linha.corpo)
            return [corpo, <Escolha nome="model.role" valor={texto(papeis[corpo] ?? linha.papel)} opcoes={selecoes}
              mudar={(v) => {
                setPapeis((antes) => ({ ...antes, [corpo]: v }))
                editar((antes) => ({ ...antes, [corpo]: "" }))
              }} />, <input className={campo} aria-label={t("model.nameOf", { member: corpo })}
              placeholder={texto(linha.nome)} value={texto(manuais[corpo])} onChange={(e) => {
                const v = e.currentTarget.value
                editar((antes) => ({ ...antes, [corpo]: v }))
              }} />, <Marcacao nome={corpo} valor={ocultos.includes(corpo)}
                mudar={(v) => setOcultos((antes) => v ? [...antes, corpo] : antes.filter((n) => n !== corpo))} />]
          })} />
      </div>
      {!!lista(edicao.itens).length && <div className="max-h-72 overflow-auto">
        <TabelaProjeto colunas={["model.item", "model.field.perfil"]} linhas={lista(edicao.itens).map((valor) => {
          const item = objeto(valor)
          const id = texto(item.item)
          return [id + " · " + texto(item.descricao),
            <Escolha nome="model.field.perfil" valor={texto(perfis[id] ?? item.perfil)} opcoes={catalogo}
              mudar={(v) => setPerfis((antes) => ({ ...antes, [id]: v }))} />]
        })} />
      </div>}
      <Botao type="submit" disabled={pendente}>{t("model.saveSettings")}</Botao>
    </form>
  </Caixa>
}

function EdicaoDeLinhas({ nome, linhas, campos, salvar, pendente }: {
  nome: string; linhas: unknown[]; campos?: string[]; salvar: (v: Record<string, unknown>[]) => void; pendente: boolean
}) {
  const { t } = useTranslation()
  const [dados, editar] = useState(() => linhas.map(objeto))
  const colunas = (campos ?? Object.keys(dados[0] ?? {})).filter((c) => dados.some((d) => c in d))
  return <details className="rounded border border-line p-2">
    <summary className="cursor-pointer font-medium">{t(nome)}</summary>
    <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); salvar(dados) }}>
      <div className="max-h-72 overflow-auto">
        <TabelaProjeto colunas={colunas.map((c) => t("model.field." + c, { defaultValue: c }))}
          linhas={dados.map((linha, i) => colunas.map((c) => {
            const original = objeto(linhas[i])[c]
            if (c === "barra" || c === "nome" || (original && typeof original === "object")) return celula(linha[c])
            const numerico = typeof original === "number" || ["lx_m", "ly_m", "lb_m", "Largura (mm)", "Espessura (mm)", "Massa unitária"].includes(c)
            return <input className={campo + " min-w-24"} aria-label={t("model.field." + c, { defaultValue: c }) + " " + (i + 1)}
              value={texto(linha[c])} type={numerico ? "number" : "text"} step={numerico ? "any" : undefined}
              onChange={(e) => {
                const v = e.currentTarget.value
                editar((antes) => antes.map((item, j) => i === j ? { ...item, [c]: numerico ? (v === "" ? null : Number(v)) : v } : item))
              }} />
          }))} />
      </div>
      <Botao type="submit" disabled={pendente}>{t("model.saveSettings")}</Botao>
    </form>
  </details>
}
