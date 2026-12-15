/**
 * Tanques e linhas no tempo (FL-003): a página `app_pages/tanques_e_linhas.py` do original, com as
 * quatro abas: o nível do tanque (e os vasos comunicantes), a temperatura do tanque, a partida da
 * linha e a água quente chegando num tubo frio. A conta refaz a cada mudança e toca no tocador do
 * original. Com projeto, cada cálculo é um documento (a aba escolhida é a que vai ao memorial).
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileText, Plus, Save, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { dadoDoCampo, DadosNoDesenho } from "@/components/DadosNoDesenho"
import { ComponenteOriginal } from "@/components/original/ComponenteOriginal"
import { TOCADOR } from "@/components/original/componentes"
import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { NumeroOpcional } from "@/modules/fluidos/pecas"
import {
  Ajuda, CampoEscolha, CampoNumero, GrupoComAjuda, Interruptor, linhaQueGoverna, Metrica, Opcoes, TabelaDeVerificacoes,
  useFormato, usoDaLinha, useVeredito,
} from "@/modules/metalica/comum"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { api, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

type S = components["schemas"]
type Entrada = S["EntradaDeTanques"]
type Nivel = S["EntradaDoNivel"]
type Termico = S["EntradaTermica"]
type Partida = S["EntradaDaPartida"]
type Tubo = S["EntradaDoTubo"]
/** Os campos que faltam o servidor completa com o padrão da página. */
type Tempo = Partial<S["TempoDoCalor"]>
type Catalogo = S["CatalogoDeTanques"]
type Calculos = S["TanquesDoProjeto"]
type Gravado = S["TanquesGravado"]
type Resultado = S["ResultadoDeTanques"]
type Atual = { id: string | null; nome: string; versao: number; registroIds: string[]; entrada: Entrada }

const K = "fluids.tanks"
const ABAS = ["nivel", "termico", "partida", "tubo"] as const
const UNIDADES = ["s", "min", "h"] as const
const TITULOS: Record<string, string> = {
  nivel: "secResultTank", vasos: "secResultVessels", termico: "secResultTank", partida: "secResultLine", tubo: "secResultPipe",
}
const daGravado = (r: Gravado): Atual => ({
  id: r.documento.id, nome: r.documento.nome, versao: r.documento.versao, registroIds: r.registro_ids ?? [], entrada: r.entrada,
})

export function CentroDosTanquesELinhas() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["tanques-e-linhas", "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/fluids/tanks-and-lines/catalog"), "project.readError"),
  })
  const calculos = useQuery({
    queryKey: ["tanques-e-linhas", projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/fluids/tanks-and-lines/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  const pronto = catalogo.data && (!projetoId || calculos.data)
  if (pronto) return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data!} calculos={calculos.data} />
  return <PaginaProjeto titulo={`${K}.title`}>
    <p className="max-w-4xl text-muted">{t(`${K}.subtitle`)}</p>
    <EsperaProjeto erro={catalogo.error ?? calculos.error} />
  </PaginaProjeto>
}

function Tela({ projetoId, catalogo, calculos }: { projetoId: string | null; catalogo: Catalogo; calculos: Calculos | undefined }) {
  const { t, i18n } = useTranslation()
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = calculos?.calculos ?? []
  const novo = (quantos: number): Atual => ({
    id: null, nome: t(`${K}.newName`, { numero: quantos + 1 }), versao: 0, registroIds: [], entrada: catalogo.padrao,
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const c = lista.find((x) => x.documento.id === pedido) ?? lista[0]
    return c ? daGravado(c) : novo(lista.length)
  })
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const trocar = (proximo: Atual) => {
    setAtual(proximo)
    setSujo(false)
    setMensagem("")
  }
  const podeSair = () => !sujo || window.confirm(t(`${K}.discard`, { nome: atual.nome }))
  useEffect(() => {
    const c = pedido ? lista.find((x) => x.documento.id === pedido) : undefined
    if (!c) return
    pedir(null)
    if (c.documento.id !== atual.id && podeSair()) trocar(daGravado(c))
  }, [pedido])

  const mudar = (parte: Partial<Entrada>) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  const e = atual.entrada
  const aba = e.aba ?? "nivel"
  const [calculada, setCalculada] = useState(e)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(e), 300)
    return () => window.clearTimeout(espera)
  }, [e])
  const conta = useQuery({
    queryKey: ["tanques-e-linhas", "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/fluids/tanks-and-lines/calculate", { body: calculada }), "project.readError"),
  })
  const r = conta.data

  const atualizar = () => Promise.all([["tanques-e-linhas", projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: e, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/fluids/tanks-and-lines/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/fluids/tanks-and-lines/projects/{projeto_id}", {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        }), "project.writeError")
    },
    onSuccess: (c) => {
      setAtual(daGravado(c))
      setSujo(false)
      setMensagem(t(`${K}.saved`, { versao: c.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE("/api/v1/fluids/tanks-and-lines/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.calculos[0] ? daGravado(restantes.calculos[0]) : novo(0))
      setMensagem(t(`${K}.deleted`))
      void atualizar()
    },
  })
  const registrar = useMutation({
    mutationFn: () => registrarDocumento(atual.id!, atual.versao),
    onSuccess: (itens) => {
      setAtual((a) => ({ ...a, registroIds: itens.map((i) => i.id) }))
      void atualizar()
    },
  })
  const memorial = useMutation({
    mutationFn: async (registroId: string) => {
      if (projetoId) baixarArquivo(await baixarTrecho(projetoId, registroId), "memorial-tanques-e-linhas.docx")
    },
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const veredito = useVeredito()
  const metricas = useMetricas(r)

  const barra = projetoId ? <section aria-label={t(`${K}.items`)} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <label htmlFor="tanques-escolhido" className="sr-only">{t(`${K}.item`)}</label>
    <select id="tanques-escolhido" className={cx(campo, "!w-56")} value={atual.id ?? ""} disabled={ocupado}
      onChange={(ev) => {
        const c = lista.find((x) => x.documento.id === ev.currentTarget.value)
        if (c && podeSair()) trocar(daGravado(c))
      }}>
      {!atual.id && <option value="">{t(`${K}.unsavedOption`, { nome: atual.nome })}</option>}
      {lista.map((x) => <option key={x.documento.id} value={x.documento.id}>
        {x.documento.nome} — {t(`${K}.tab.${x.resumo.aba}`)}
      </option>)}
    </select>
    <label htmlFor="tanques-nome" className="sr-only">{t(`${K}.name`)}</label>
    <input id="tanques-nome" className={cx(campo, "!w-44")} value={atual.nome} maxLength={120} onChange={(ev) => {
      const nome = ev.currentTarget.value
      setAtual((a) => ({ ...a, nome }))
      setSujo(true)
    }} />
    <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(novo(lista.length)) }}>
      <Plus size={13} />{t(`${K}.newItem`)}
    </Botao>
    {atual.id && <Botao disabled={ocupado} onClick={() => {
      if (window.confirm(t(`${K}.deleteConfirm`, { nome: atual.nome }))) apagar.mutate()
    }}><Trash2 size={13} />{t(`${K}.delete`)}</Botao>}
    <p role="status" className="text-muted">
      {mensagem || (atual.id
        ? t(sujo ? `${K}.versionDirty` : `${K}.version`, { versao: atual.versao })
        : t(`${K}.notSaved`))}
    </p>
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {r?.calculado && <Botao disabled={!atual.id || sujo || ocupado} onClick={() => registrar.mutate()}
        title={t(`${K}.help.registrar`)}>
        <FileText size={13} />{t(`${K}.registerThis`)}
      </Botao>}
      {atual.registroIds.length > 0 && <Botao disabled={memorial.isPending} onClick={() => memorial.mutate(atual.registroIds[0]!)}>
        <Download size={13} />{t(`${K}.word`)}
      </Botao>}
      <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
        <Save size={13} />{t(`${K}.save`)}
      </Botao>
    </div>
    {atual.registroIds.length > 0 && <p className="w-full text-ok">{t(`${K}.registered`, { versao: atual.versao })}</p>}
    <ErroProjeto erro={gravar.error ?? apagar.error ?? registrar.error ?? memorial.error} />
  </section> : <p className="min-w-0 flex-1 text-muted">{t(`${K}.noProject`)}</p>

  const linhas = r?.verificacoes ?? []
  const pior = linhas.length ? linhaQueGoverna(linhas) : undefined
  const situacao = linhas.find((l) => /^(não|nao|not)/i.test(String(l.status)))?.status
    ?? linhas.find((l) => /^(alerta|aten|warn)/i.test(String(l.status)))?.status ?? linhas[0]?.status
  const uso = pior ? usoDaLinha(pior) : -1
  const resposta = r?.calculado && <Resposta rotulo={t("screen.results")} desatualizada={conta.isPlaceholderData}
    {...(linhas.length ? veredito(String(situacao)) : { tom: "neutro" as const, veredito: t(`${K}.tab.${aba}`) })}
    aproveitamento={uso >= 0 ? uso : undefined} percentual={uso >= 0 ? `${Math.round(uso * 100)}%` : undefined}
    governa={pior && uso >= 0 ? t("screen.governsText", { nome: String(pior.nome) }) : undefined}
    metricas={metricas.slice(0, 4)} />

  // Sobre a animação: as medidas e condições que ela desenha, da aba aberta.
  const doDesenho = (x: object, mudarAba: (x: object) => void, campos: Array<[string, string, number] | false>) =>
    campos.flatMap((campo) => {
      if (!campo) return []
      const [chave, rotulo, padrao] = campo
      const valor = (x as Record<string, number | undefined>)[chave] ?? padrao
      return [dadoDoCampo(chave, t(`${K}.${rotulo}`), valor, (v) => mudarAba({ ...x, [chave]: v }), i18n.language)]
    })
  const noDesenho = () => {
    if (aba === "nivel") {
      const n = e.nivel ?? catalogo.padrao.nivel!
      const forma = n.forma ?? "vertical"
      const saida = n.saida ?? "orificio"
      return doDesenho(n, (nivel) => mudar({ nivel: nivel as typeof n }), [
        forma !== "horizontal" && ["altura_m", "height", 3], forma !== "retangular" && ["diametro_m", "diameter", 2],
        forma !== "vertical" && ["comprimento_m", "length", 3], forma === "retangular" && ["largura_m", "width", 2],
        ["nivel_m", "startLevel", 2.5], ["entrada_L_s", "inflow", 0], saida === "orificio" && ["furo_mm", "holeD", 50],
        (saida === "tubo" || saida === "vasos") && ["tubo_mm", "innerDmm", 50],
        saida === "bomba" && ["vazao_bomba_L_s", "pumpFlow", 5]])
    }
    if (aba === "termico") {
      const x = e.termico ?? catalogo.padrao.termico!
      return doDesenho(x, (termico) => mudar({ termico: termico as typeof x }), [
        ["volume_m3", "volume", 2], ["t_inicial", "tStart", 20], ["t_ar", "tAir", 20]])
    }
    if (aba === "partida") {
      const x = e.partida ?? catalogo.padrao.partida!
      return doDesenho(x, (partida) => mudar({ partida: partida as typeof x }), [
        ["comprimento_m", "length", 500], ["diametro_mm", "innerDmm", 102.3], ["desnivel_m", "drop", 20]])
    }
    const x = e.tubo ?? catalogo.padrao.tubo!
    return doDesenho(x, (tubo) => mudar({ tubo: tubo as typeof x }), [
      ["comprimento_m", "length", 30], ["diametro_mm", "innerDmm", 26.6], ["isolamento_mm", "insulation", 0],
      ["vazao_L_s", "flowLs", 0.1], ["t_entrada", "tWaterIn", 60]])
  }

  const dadosDaTela = <>
    {aba === "nivel" && <AbaDoNivel n={e.nivel ?? catalogo.padrao.nivel!} mudar={(nivel) => mudar({ nivel })} catalogo={catalogo} />}
    {aba === "termico" && <AbaTermica x={e.termico ?? catalogo.padrao.termico!} mudar={(termico) => mudar({ termico })} r={r} />}
    {aba === "partida" && <AbaDaPartida x={e.partida ?? catalogo.padrao.partida!} mudar={(partida) => mudar({ partida })} catalogo={catalogo} />}
    {aba === "tubo" && <AbaDoTubo x={e.tubo ?? catalogo.padrao.tubo!} mudar={(tubo) => mudar({ tubo })} catalogo={catalogo} />}
  </>

  const titulo = t(`${K}.${TITULOS[r?.vasos ? "vasos" : aba]}`)
  const abas: AbaDaTela[] = [
    { id: "resultados", titulo: t("screen.results"), conteudo:
      <Resultado r={r} titulo={titulo} erro={conta.isError ? conta.error : null} carregando={conta.isFetching} /> },
    ...(r?.calculado ? [{ id: "hipoteses", titulo: t(`${K}.assumptions`), conteudo:
      <ul className="max-w-4xl list-disc space-y-1 pl-5">{r.hipoteses?.map((h) => <li key={h}>{h}</li>)}</ul> }] : []),
  ]

  return <TelaDeCalculo
    titulo={<><h1>{t(`${K}.title`)}</h1><Ajuda texto={t(`${K}.subtitle`)} rotulo={t(`${K}.title`)} /></>}
    barra={barra} resposta={resposta} dados={dadosDaTela} abas={abas}>
    <div className="space-y-2">
      <div role="tablist" aria-label={t(`${K}.title`)} className="flex flex-wrap gap-1">
        {ABAS.map((a) => <Botao key={a} role="tab" aria-selected={aba === a} variante={aba === a ? "primario" : "normal"}
          onClick={() => mudar({ aba: a })}>{t(`${K}.tab.${a}`)}</Botao>)}
      </div>
      {conta.isError && <p className="rounded border border-err/50 p-2 text-err">{mensagemDoErro(conta.error)}</p>}
      {r?.erros?.map((x) => <p key={x} className="rounded border border-err/50 p-2 text-err">{x}</p>)}
      <DadosNoDesenho dados={noDesenho()} />
      {r?.cena && <div className={cx(conta.isFetching && "opacity-60")}>
        <ComponenteOriginal {...TOCADOR} rotulo="tocador-dos-tanques" dados={r.cena} />
      </div>}
    </div>
  </TelaDeCalculo>
}

/** Um campo de número preso a uma chave do objeto da aba. */
function useCampo<T extends object>(x: T, mudar: (x: T) => void) {
  const { t } = useTranslation()
  return (chave: keyof T & string, rotulo: string, ajuda: string, padrao: number, opcoes: { minimo?: number; maximo?: number; passo?: number } = {}) =>
    <CampoNumero key={chave} rotulo={t(`${K}.${rotulo}`)} ajuda={t(`${K}.help.${ajuda}`)}
      valor={(x[chave] as number | undefined) ?? padrao} {...opcoes}
      mudar={(v) => mudar({ ...x, [chave]: v })} />
}

function lista(itens: readonly string[], nome?: (v: string) => string): [string, string][] {
  return itens.map((v) => [v, nome ? nome(v) : v])
}

/** `_duracao` da página e a pergunta ao lado (o alvo), quando a aba tem pergunta. */
function CampoTempo({ tempo, mudar, alvo }: { tempo: Tempo; mudar: (t: Tempo) => void; alvo?: [string, string] }) {
  const { t } = useTranslation()
  return <div className="grid gap-3">
    <Opcoes rotulo={t(`${K}.duration`)} ajuda={t(`${K}.help.duracao_modo`)} valor={tempo.automatico === false ? "informar" : "auto"}
      mudar={(v) => mudar({ ...tempo, automatico: v === "auto" })} opcoes={["auto", "informar"]}
      nomeDe={(v) => t(v === "auto" ? `${K}.auto` : `${K}.enterTime`)} />
    {tempo.automatico === false ? <>
      <CampoNumero rotulo={t(`${K}.time`)} ajuda={t(`${K}.help.duracao`)} valor={tempo.duracao ?? 30} minimo={0.001} passo={5}
        mudar={(duracao) => mudar({ ...tempo, duracao })} />
      <CampoEscolha rotulo={t(`${K}.unit`)} ajuda={t(`${K}.help.duracao_unidade`)} valor={tempo.unidade ?? "min"}
        mudar={(v) => mudar({ ...tempo, unidade: v as Tempo["unidade"] })} opcoes={lista(UNIDADES)} />
    </> : null}
    {alvo && <NumeroOpcional rotulo={t(`${K}.${alvo[0]}`)} ajuda={t(`${K}.help.${alvo[1]}`)} valor={tempo.alvo ?? null}
      mudar={(v) => mudar({ ...tempo, alvo: v })} />}
  </div>
}

function AbaDoNivel({ n, mudar, catalogo }: { n: Nivel; mudar: (n: Nivel) => void; catalogo: Catalogo }) {
  const { t } = useTranslation()
  const c = useCampo(n, mudar)
  const forma = n.forma ?? "vertical"
  const saida = n.saida ?? "orificio"
  return <>
    <GrupoComAjuda titulo={t(`${K}.secTank`)} ajuda={t(`${K}.help.sec_tanque`)}>
      <div className="grid gap-3">
        <CampoEscolha rotulo={t(`${K}.shape`)} ajuda={t(`${K}.help.forma`)} valor={forma}
          mudar={(v) => mudar({ ...n, forma: v as Nivel["forma"] })}
          opcoes={lista(["vertical", "retangular", "horizontal"], (v) => t(`${K}.shape.${v}`))} />
        {forma !== "horizontal" && c("altura_m", "height", "altura", 3, { minimo: 0.01, passo: 0.5 })}
        {forma !== "retangular" && c("diametro_m", "diameter", "diametro", 2, { minimo: 0.01, passo: 0.5 })}
        {forma !== "vertical" && c("comprimento_m", "length", "comprimento", 3, { minimo: 0.01, passo: 0.5 })}
        {forma === "retangular" && c("largura_m", "width", "largura", 2, { minimo: 0.01, passo: 0.5 })}
        {c("nivel_m", "startLevel", "nivel_inicial", 2.5, { minimo: 0, passo: 0.1 })}
        {c("entrada_L_s", "inflow", "entrada", 0, { minimo: 0, passo: 0.5 })}
      </div>
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secOutlet`)} ajuda={t(`${K}.help.sec_saida`)}>
      <div className="grid gap-3">
        <CampoEscolha rotulo={t(`${K}.outlet`)} ajuda={t(`${K}.help.saida`)} valor={saida}
          mudar={(v) => mudar({ ...n, saida: v as Nivel["saida"] })}
          opcoes={lista(["orificio", "tubo", "bomba", "nenhuma", "vasos"], (v) => t(`${K}.outlet.${v}`))} />
        {saida === "orificio" && <>
          {c("furo_mm", "holeD", "d_saida", 50, { minimo: 0.1, passo: 5 })}
          {c("cd", "cd", "cd", 0.61, { minimo: 0.01, maximo: 1, passo: 0.01 })}
        </>}
        {(saida === "tubo" || saida === "vasos") && <>
          {c("tubo_mm", "innerDmm", "d_saida", 50, { minimo: 0.1, passo: 5 })}
          {c("tubo_m", "length", "l_tubo", 10, { minimo: 0.01, passo: 1 })}
          <CampoEscolha rotulo={t(`${K}.material`)} ajuda={t(`${K}.help.material_tubo`)} valor={n.material ?? catalogo.materiais_tubo[0]!}
            mudar={(material) => mudar({ ...n, material })} opcoes={lista(catalogo.materiais_tubo)} />
          {c("k_local", "sumK", "k_tubo", 0.5, { minimo: 0, passo: 0.1 })}
          {saida === "tubo" && c("desnivel_m", "pipeDrop", "desnivel", 1, { passo: 0.5 })}
          <CampoEscolha rotulo={t(`${K}.liquid`)} ajuda={t(`${K}.help.fluido`)} valor={n.fluido ?? catalogo.fluidos[0]!}
            mudar={(fluido) => mudar({ ...n, fluido })} opcoes={lista(catalogo.fluidos)} />
        </>}
        {saida === "bomba" && c("vazao_bomba_L_s", "pumpFlow", "q_bomba", 5, { minimo: 0, passo: 0.5 })}
      </div>
    </GrupoComAjuda>
    {saida === "vasos" && <GrupoComAjuda titulo={t(`${K}.secTank2`)} ajuda={t(`${K}.help.sec_tanque2`)}>
      <div className="grid gap-3">
        {c("diametro2_m", "diameter", "d2", 1.5, { minimo: 0.01, passo: 0.5 })}
        {c("altura2_m", "height", "h2", 3, { minimo: 0.01, passo: 0.5 })}
        {c("nivel2_m", "startLevel", "nivel2", 0.3, { minimo: 0, passo: 0.1 })}
        {c("cota2_m", "bottom2", "cota2", 0, { passo: 0.5 })}
      </div>
    </GrupoComAjuda>}
    <GrupoComAjuda titulo={t(`${K}.secTime`)} ajuda={t(`${K}.help.sec_tempo`)}>
      <CampoTempo tempo={n.tempo ?? {}} mudar={(tempo) => mudar({ ...n, tempo: tempo as S["TempoDoCalor"] })}
        alvo={["targetLevel", "alvo_nivel"]} />
    </GrupoComAjuda>
  </>
}

function AbaTermica({ x, mudar, r }: { x: Termico; mudar: (x: Termico) => void; r: Resultado | undefined }) {
  const { t } = useTranslation()
  const f = useFormato()
  const c = useCampo(x, mudar)
  const agua = x.agua ?? true
  const aquecimento = x.aquecimento ?? "potencia"
  return <>
    <GrupoComAjuda titulo={t(`${K}.secLiquid`)} ajuda={t(`${K}.help.sec_termico`)}>
      <div className="grid gap-3">
        {c("volume_m3", "volume", "volume", 2, { minimo: 0.0001, passo: 0.5 })}
        <CampoEscolha rotulo={t(`${K}.liquid`)} ajuda={t(`${K}.help.liquido`)} valor={agua ? "agua" : "informar"}
          mudar={(v) => mudar({ ...x, agua: v === "agua" })} opcoes={lista(["agua", "informar"], (v) => t(`${K}.liquid.${v}`))} />
        {agua
          ? <p className="self-end text-[11px] text-muted">{r?.agua && t(`${K}.water`, { rho: f(r.agua.rho, 1), cp: f(r.agua.cp, 0), t: f(r.agua.t, 1) })}</p>
          : <div className="grid gap-3">
            {c("rho", "rhoLabel", "rho", 870, { minimo: 0.01 })}
            {c("cp", "cpLabel", "cp_liquido", 2000, { minimo: 0.01 })}
          </div>}
        {c("t_inicial", "tStart", "t_inicial", 20, { passo: 5 })}
      </div>
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secHeating`)} ajuda={t(`${K}.help.sec_termico`)}>
      <div className="grid gap-3">
        <div className="grid content-start gap-3">
          <CampoEscolha rotulo={t(`${K}.heating`)} ajuda={t(`${K}.help.aquecimento`)} valor={aquecimento}
            mudar={(v) => mudar({ ...x, aquecimento: v as Termico["aquecimento"] })}
            opcoes={lista(["potencia", "serpentina", "nenhum"], (v) => t(`${K}.heating.${v}`))} />
          {aquecimento === "potencia" && c("potencia_kW", "power", "potencia", 30, { passo: 1 })}
          {aquecimento === "serpentina" && <>
            {c("ua_serpentina", "uaCoil", "ua_serpentina", 800, { minimo: 0, passo: 50 })}
            {c("t_serpentina", "tSteam", "t_serpentina", 120, { passo: 5 })}
          </>}
        </div>
        <div className="grid content-start gap-3">
          {c("ua_parede", "uaWall", "ua_perda", 30, { minimo: 0, passo: 5 })}
          {c("t_ar", "tAir", "t_ambiente", 20, { passo: 5 })}
        </div>
        <div className="grid content-start gap-3">
          {c("vazao_kg_s", "flowKg", "vazao_termica", 0, { minimo: 0, passo: 0.05 })}
          {c("t_entrada", "tIn", "t_entrada", 20, { passo: 5 })}
        </div>
        {aquecimento !== "nenhum" && <NumeroOpcional rotulo={t(`${K}.thermostat`)} ajuda={t(`${K}.help.termostato`)}
          valor={x.termostato === undefined ? 60 : x.termostato} mudar={(termostato) => mudar({ ...x, termostato })} />}
      </div>
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secTime`)} ajuda={t(`${K}.help.sec_tempo`)}>
      <CampoTempo tempo={x.tempo ?? {}} mudar={(tempo) => mudar({ ...x, tempo: tempo as S["TempoDoCalor"] })}
        alvo={["targetTemp", "alvo_temperatura"]} />
    </GrupoComAjuda>
  </>
}

function AbaDaPartida({ x, mudar, catalogo }: { x: Partida; mudar: (x: Partida) => void; catalogo: Catalogo }) {
  const { t } = useTranslation()
  const c = useCampo(x, mudar)
  const evento = x.evento ?? "valvula"
  const comBomba = x.com_bomba?.[evento] ?? evento === "bomba"
  return <>
    <GrupoComAjuda titulo={t(`${K}.secLine`)} ajuda={t(`${K}.help.sec_linha`)}>
      <div className="grid gap-3">
        {c("comprimento_m", "length", "l_linha", 500, { minimo: 0.01, passo: 10 })}
        {c("diametro_mm", "innerDmm", "d_linha", 102.3, { minimo: 0.1, passo: 5 })}
        <CampoEscolha rotulo={t(`${K}.material`)} ajuda={t(`${K}.help.material_linha`)} valor={x.material ?? catalogo.materiais_tubo[0]!}
          mudar={(material) => mudar({ ...x, material })} opcoes={lista(catalogo.materiais_tubo)} />
        {c("k_local", "sumK", "k_linha", 2, { minimo: 0, passo: 0.5 })}
        {c("desnivel_m", "drop", "desnivel_linha", 20, { passo: 1 })}
        <CampoEscolha rotulo={t(`${K}.liquid`)} ajuda={t(`${K}.help.fluido`)} valor={x.fluido ?? catalogo.fluidos[0]!}
          mudar={(fluido) => mudar({ ...x, fluido })} opcoes={lista(catalogo.fluidos)} />
        <CampoEscolha rotulo={t(`${K}.event`)} ajuda={t(`${K}.help.evento`)} valor={evento}
          mudar={(v) => mudar({ ...x, evento: v as Partida["evento"] })} opcoes={lista(["valvula", "bomba"], (v) => t(`${K}.event.${v}`))} />
        {c("t_manobra", "tManoeuvre", "t_manobra", 10, { minimo: 0, passo: 1 })}
        {c("k_valvula", "kValve", "k_valvula", 0.17, { minimo: 0, passo: 0.1 })}
        {c("celeridade", "waveSpeed", "celeridade", 1000, { minimo: 1, passo: 50 })}
      </div>
      <Interruptor rotulo={t(`${K}.pumpInLine`)} ajuda={t(`${K}.help.bomba`)} ligado={comBomba}
        mudar={(v) => mudar({ ...x, com_bomba: { ...(x.com_bomba ?? {}), [evento]: v } })} />
      {comBomba && <div className="grid gap-3">
        {c("h0_m", "h0", "h0", 40, { minimo: 0, passo: 5 })}
        {c("qmax_L_s", "qmax", "qmax", 30, { minimo: 0, passo: 5 })}
      </div>}
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secTimeOnly`)} ajuda={t(`${K}.help.sec_tempo`)}>
      <CampoTempo tempo={x.tempo ?? {}} mudar={(tempo) => mudar({ ...x, tempo: tempo as S["TempoDoCalor"] })} />
    </GrupoComAjuda>
  </>
}

function AbaDoTubo({ x, mudar, catalogo }: { x: Tubo; mudar: (x: Tubo) => void; catalogo: Catalogo }) {
  const { t } = useTranslation()
  const c = useCampo(x, mudar)
  const tempo: Tempo = x.tempo ?? {}
  return <>
    <GrupoComAjuda titulo={t(`${K}.secPipe`)} ajuda={t(`${K}.help.sec_tubo`)}>
      <div className="grid gap-3">
        {c("comprimento_m", "length", "l_tubo_quente", 30, { minimo: 0.01, passo: 5 })}
        {c("diametro_mm", "innerDmm", "d_tubo_quente", 26.6, { minimo: 0.1, passo: 1 })}
        {c("parede_mm", "wall", "parede", 2.9, { minimo: 0.01, passo: 0.5 })}
        <CampoEscolha rotulo={t(`${K}.wallMaterial`)} ajuda={t(`${K}.help.material_parede`)}
          valor={x.material ?? catalogo.materiais_parede[0]!} mudar={(material) => mudar({ ...x, material })}
          opcoes={lista(catalogo.materiais_parede)} />
        {c("vazao_L_s", "flowLs", "vazao_tubo", 0.1, { minimo: 0.0001, passo: 0.05 })}
        {c("isolamento_mm", "insulation", "isolamento", 0, { minimo: 0, passo: 5 })}
        {c("k_isolamento", "kInsulation", "k_isolamento", 0.04, { minimo: 0.001, passo: 0.005 })}
        {c("h_externo", "hOut", "h_externo", 10, { minimo: 0.01, passo: 1 })}
        {c("t_ar", "tAir", "t_ambiente_tubo", 20, { passo: 5 })}
        {c("t_inicial", "tPipe", "t_inicial_tubo", 20, { passo: 5 })}
        {c("t_entrada", "tWaterIn", "t_entrada_tubo", 60, { passo: 5 })}
      </div>
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secTime`)} ajuda={t(`${K}.help.sec_tempo`)}>
      <CampoTempo tempo={tempo} mudar={(novo) => mudar({ ...x, tempo: novo as S["TempoDoCalor"] })} alvo={["targetOutlet", "alvo_tubo"]} />
      {tempo.alvo != null && <div className="grid gap-3">
        <NumeroOpcional rotulo={t(`${K}.deadline`)} ajuda={t(`${K}.help.prazo_tubo`)} valor={x.prazo ?? null}
          mudar={(prazo) => mudar({ ...x, prazo })} />
        <CampoEscolha rotulo={t(`${K}.unit`)} ajuda={t(`${K}.help.duracao_unidade`)} valor={x.prazo_unidade ?? "min"}
          mudar={(v) => mudar({ ...x, prazo_unidade: v as Tubo["prazo_unidade"] })} opcoes={lista(UNIDADES)} />
      </div>}
    </GrupoComAjuda>
  </>
}

/** A ajuda de cada métrica (a chave da métrica -> a ajuda da página). */
const AJUDAS: Record<string, string> = {
  evento_vazio: "res_tempo", evento_cheio: "res_tempo", evento_estavel: "res_tempo", tempo_mostrado: "res_tempo",
  nivel_fim: "res_nivel_final", equilibrio_nivel: "res_equilibrio", alvo_nivel: "res_alvo_nivel", saida_max: "res_saida_max",
  equaliza_vasos: "res_equaliza", nivel_igual: "res_nivel_igual", diferenca0: "res_diferenca0", vazao_max: "res_vazao_max",
  t_fim: "res_t_final", termostato: "res_t_equilibrio", equilibrio_t: "res_t_equilibrio", tau: "res_tau",
  alvo_t: "res_alvo_temperatura", estabiliza: "res_estabiliza_tanque", q_final: "res_q_final", t95: "res_t95", t99: "res_t99",
  onda: "res_onda", transito: "res_transito", permanente: "res_permanente", alvo_saida: "res_alvo_tubo", volume: "res_volume",
  estabiliza_saida: "res_estabiliza_tubo",
}

/** Os números do resultado, já com o nome e o valor para mostrar. */
function useMetricas(r: Resultado | undefined) {
  const { t } = useTranslation()
  const f = useFormato()
  return (r?.calculado ? r.metricas ?? [] : []).map((m) => ({
    chave: m.chave,
    rotulo: t(`${K}.m.${m.chave}`, { alvo: m.alvo == null ? "" : f(m.alvo, m.chave === "alvo_nivel" ? 2 : 1) }),
    valor: m.codigo ? t(`${K}.v.${m.codigo}`) : m.texto,
  }))
}

function Resultado({ r, titulo, erro, carregando }: { r: Resultado | undefined; titulo: string; erro: unknown; carregando: boolean }) {
  const { t } = useTranslation()
  const f = useFormato()
  const metricas = useMetricas(r)
  return <div className="space-y-2">
    <h2 className="flex items-center gap-1 font-semibold">{titulo}<Ajuda texto={t(`${K}.help.sec_resultado`)} rotulo={titulo} /></h2>
    {erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : !r
      ? <p className="text-muted">{t(`${K}.calculating`)}</p>
      : <div className={cx("space-y-3", carregando && "opacity-60")} data-testid="resultado-dos-tanques">
        {r.erros?.map((e) => <p key={e} role="alert" className="rounded border border-err/50 p-2 text-err">{e}</p>)}
        {r.calculado && <>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
            {metricas.map((m) => <Metrica key={m.chave} ajuda={t(`${K}.help.${AJUDAS[m.chave] ?? "res_tempo"}`)}
              rotulo={m.rotulo} valor={m.valor} />)}
          </div>
          {r.nao_chega && <p className="rounded border border-warn/50 p-2 text-warn">
            {t(`${K}.notReached`, { alvo: f(r.nao_chega.alvo, 1), permanente: f(r.nao_chega.permanente, 1) })}
          </p>}
          {r.avisos?.map((a) => <p key={a} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
          {(r.verificacoes?.length ?? 0) > 0 && <TabelaDeVerificacoes linhas={r.verificacoes ?? []} />}
        </>}
      </div>}
  </div>
}
