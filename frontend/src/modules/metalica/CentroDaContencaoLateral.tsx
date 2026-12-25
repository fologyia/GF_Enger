/**
 * Contenção lateral (EM-010): a página `app_pages/contencao_lateral.py` do original. Força e rigidez mínimas do
 * travamento de pilares e vigas (NBR 8800:2025, 4.12): a barra de contenção (translação) ou a contenção de torção.
 * Os campos aparecem conforme o caso, como lá, e a conta refaz a cada mudança. A tela guarda o valor de todos, mesmo
 * os que o caso escolhido esconde; o servidor usa o padrão nos escondidos. Com projeto, cada contenção é um documento.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileText, Plus, Save, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { DadosNoDesenho, dadoDoCampo } from "@/components/DadosNoDesenho"
import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { Ajuda, CampoEscolha, CampoNumero, GrupoComAjuda, Interruptor, Opcoes, useVeredito } from "@/modules/metalica/comum"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { Resposta, TelaDeCalculo } from "@/modules/plataforma/TelaDeCalculo"
import { api, baixarEmissao, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import { ContencaoDesenhada, type CasoDeContencao } from "./ContencaoDesenhada"
import { usePreenchimento } from "./preenchimento"
import { abasDoResultadoPadrao } from "./ResultadoPadrao"

type S = components["schemas"]
type Entrada = Record<string, unknown>
/** O que o servidor recebe: ele valida os campos e completa os que faltarem com o padrão. */
type Completa = S["EntradaContencao"]
type Catalogo = S["CatalogoPadrao"]
type Gravada = S["CalculoPadraoGravado"]
type Atual = { id: string | null; nome: string; versao: number; registroId: string | null; entrada: Entrada }

const K = "steel.restraint"
const P = "steel.page"
const FERRAMENTA = "contencao_lateral"
const ARQUIVO = "memorial_contencao_lateral"
const ROTA = "/api/v1/steel/lateral-restraint"
const SITUACAO: Record<string, string> = { "ATENDE": "OK", "ATENDE COM RESSALVAS": "ALERTA", "NÃO ATENDE": "NÃO OK" }

const SOLDADO = "Soldado (informar)"
const [PILAR, TRANSLACAO, TORCAO, TORCAO_CONTINUA] = [
  "Pilar ou barra comprimida (translação)", "Viga — contenção de translação (mesa comprimida)",
  "Viga — contenção de torção (nodal)", "Viga — contenção de torção contínua",
] as const
const BETA_INFORMADO = "Rigidez à rotação informada"
const DESENHO: Record<string, CasoDeContencao> = { [PILAR]: "pilar", [TRANSLACAO]: "translacao", [TORCAO]: "torcao", [TORCAO_CONTINUA]: "continua" }
/** O que se muda nas etiquetas em cima do desenho. */
const MEDIDAS: Record<CasoDeContencao, string[]> = {
  pilar: ["N_Sd", "L_b", "n", "L_br", "angulo"], translacao: ["M_Sd", "L_b", "L_br", "angulo"], torcao: ["M_Sd", "L_b", "n", "L_vao"], continua: ["M_Sd", "L_b", "L_vao"],
}
const ROTULO: Record<string, string> = { N_Sd: "N_Sd (kN)", M_Sd: "M_Sd (kN·m)" }

const daGravada = (g: Gravada): Atual => ({
  id: g.documento.id, nome: g.documento.nome, versao: g.documento.versao, registroId: g.registro_ids?.[0] ?? null, entrada: g.entrada,
})

export function CentroDaContencaoLateral() {
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: [FERRAMENTA, "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/steel/lateral-restraint/catalog"), "project.readError"),
  })
  const gravadas = useQuery({
    queryKey: [FERRAMENTA, projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/steel/lateral-restraint/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  if (!catalogo.data || (projetoId && !gravadas.data)) {
    return <PaginaProjeto titulo={`${K}.title`}><EsperaProjeto erro={catalogo.error ?? gravadas.error} /></PaginaProjeto>
  }
  return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data} lista={gravadas.data?.calculos ?? []} />
}

function Tela({ projetoId, catalogo, lista }: { projetoId: string | null; catalogo: Catalogo; lista: Gravada[] }) {
  const { t, i18n } = useTranslation()
  const cliente = useQueryClient()
  const veredito = useVeredito()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const nova = (quantas: number, valores: Entrada = {}): Atual => ({
    id: null, nome: t(`${K}.newName`, { numero: quantas + 1 }), versao: 0, registroId: null, entrada: { ...catalogo.padrao, ...valores },
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const { ferramenta, valores } = usePreenchimento.getState()
    if (ferramenta === FERRAMENTA) return nova(lista.length, valores)
    const g = lista.find((c) => c.documento.id === pedido) ?? lista[0]
    return g ? daGravada(g) : nova(lista.length)
  })
  // O que a Flambagem mandou já está na tela: não vale para a próxima vez que ela abrir.
  useEffect(() => {
    const { ferramenta, preencher } = usePreenchimento.getState()
    if (ferramenta === FERRAMENTA) preencher(null)
  }, [])
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const trocar = (proxima: Atual) => {
    setAtual(proxima)
    setSujo(false)
    setMensagem("")
  }
  const podeSair = () => !sujo || window.confirm(t(`${P}.discard`, { nome: atual.nome }))
  useEffect(() => {
    const g = pedido ? lista.find((c) => c.documento.id === pedido) : undefined
    if (!g) return
    pedir(null)
    if (g.documento.id !== atual.id && podeSair()) trocar(daGravada(g))
  }, [pedido])

  const e = atual.entrada
  const mudar = (parte: Entrada) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  const [calculada, setCalculada] = useState(e)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(e), 300)
    return () => window.clearTimeout(espera)
  }, [e])
  const conta = useQuery({
    queryKey: [FERRAMENTA, "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/steel/lateral-restraint/calculate", { body: calculada as Completa }), "project.readError"),
  })

  const atualizar = () => Promise.all([[FERRAMENTA, projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: e as Completa, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/steel/lateral-restraint/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/steel/lateral-restraint/projects/{projeto_id}", {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        }), "project.writeError")
    },
    onSuccess: (g) => {
      trocar(daGravada(g))
      setMensagem(t(`${P}.saved`, { versao: g.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE("/api/v1/steel/lateral-restraint/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.calculos[0] ? daGravada(restantes.calculos[0]) : nova(0))
      setMensagem(t(`${P}.deleted`))
      void atualizar()
    },
  })
  const registrar = useMutation({
    mutationFn: () => registrarDocumento(atual.id!, atual.versao),
    onSuccess: (itens) => {
      setAtual((a) => ({ ...a, registroId: itens[0]?.id ?? null }))
      void atualizar()
    },
  })
  const baixar = useMutation({
    mutationFn: async (formato: "docx" | "pdf") => baixarArquivo(await baixarEmissao(`${ROTA}/report/${formato}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calculada),
    }), `${ARQUIVO}.${formato}`),
  })
  const wordDoRegistro = useMutation({
    mutationFn: async () => {
      if (projetoId && atual.registroId) baixarArquivo(await baixarTrecho(projetoId, atual.registroId), `${ARQUIVO}.docx`)
    },
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const r = conta.isError ? undefined : conta.data
  const resultado = r?.calculado ? r : undefined
  const desatualizada = conta.isPlaceholderData || calculada !== e
  const deExemplo = !atual.id && JSON.stringify(e) === JSON.stringify(catalogo.padrao)

  const barra = <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {projetoId ? <section aria-label={t(`${P}.items`)} className="contents">
      <label htmlFor="contencao-escolhida" className="sr-only">{t(`${P}.item`)}</label>
      <select id="contencao-escolhida" className={cx(campo, "!w-56")} value={atual.id ?? ""} disabled={ocupado}
        onChange={(ev) => {
          const g = lista.find((c) => c.documento.id === ev.currentTarget.value)
          if (g && podeSair()) trocar(daGravada(g))
        }}>
        {!atual.id && <option value="">{t(`${P}.unsavedOption`, { nome: atual.nome })}</option>}
        {lista.map((g) => <option key={g.documento.id} value={g.documento.id}>
          {g.documento.nome}{g.resumo ? ` — ${veredito(SITUACAO[g.resumo.situacao] ?? "").veredito}` : ""}
        </option>)}
      </select>
      <label htmlFor="contencao-nome" className="sr-only">{t(`${P}.name`)}</label>
      <input id="contencao-nome" className={cx(campo, "!w-44")} value={atual.nome} maxLength={120} onChange={(ev) => {
        const nome = ev.currentTarget.value
        setAtual((a) => ({ ...a, nome }))
        setSujo(true)
      }} />
      <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(nova(lista.length)) }}><Plus size={13} />{t(`${P}.newItem`)}</Botao>
      {atual.id && <Botao disabled={ocupado} onClick={() => {
        if (window.confirm(t(`${P}.deleteConfirm`, { nome: atual.nome }))) apagar.mutate()
      }}><Trash2 size={13} />{t(`${P}.delete`)}</Botao>}
      <p role="status" className="text-muted">
        {mensagem || (atual.id ? t(sujo ? `${P}.versionDirty` : `${P}.version`, { versao: atual.versao }) : t(`${P}.notSaved`))}
      </p>
    </section> : <p className="text-muted">{t(`${P}.noProject`)}</p>}
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <Botao disabled={!resultado || desatualizada || baixar.isPending} title={t(`${P}.help.btn_word`)} onClick={() => baixar.mutate("docx")}>
        <Download size={13} />{t(`${P}.word`)}
      </Botao>
      <Botao disabled={!resultado || desatualizada || baixar.isPending} title={t(`${P}.help.btn_pdf`)} onClick={() => baixar.mutate("pdf")}>
        <Download size={13} />{t("steel.reportPdf")}
      </Botao>
      {projetoId && <>
        <Botao disabled={!atual.id || sujo || ocupado} onClick={() => registrar.mutate()}
          title={t(!atual.id || sujo ? `${P}.saveFirst` : `${P}.help.sec_registrar`)}>{t(`${K}.registerThis`)}</Botao>
        {atual.registroId && !sujo && <Botao disabled={wordDoRegistro.isPending} onClick={() => wordDoRegistro.mutate()}>
          <FileText size={13} />{t(`${P}.wordRegistered`)}
        </Botao>}
        <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
          <Save size={13} />{t(`${P}.save`)}
        </Botao>
      </>}
    </div>
    {atual.registroId && !sujo && <p role="status" className="w-full text-ok">{t(`${P}.registered`, { versao: atual.versao })}</p>}
    <ErroProjeto erro={gravar.error ?? apagar.error ?? registrar.error ?? baixar.error ?? wordDoRegistro.error} />
  </div>

  const desenho = DESENHO[String(e.caso)] ?? "translacao"
  const medidas = MEDIDAS[desenho]
  const uso = resultado?.aproveitamento
  const resposta = resultado && <Resposta rotulo={t(`${P}.result`)} {...veredito(SITUACAO[resultado.situacao ?? ""] ?? "")} desatualizada={desatualizada}
    aproveitamento={uso === "∞" ? Infinity : uso} percentual={typeof uso === "number" ? `${Math.round(100 * uso)} %` : uso}
    governa={resultado.governa && t("screen.governsText", { nome: resultado.governa })}>
    <p role="status">{resultado.frase}</p>
    {deExemplo && <p className="text-muted">{t("screen.exampleValues")}</p>}
  </Resposta>

  return <TelaDeCalculo titulo={<><h1>{t(`${K}.title`)}</h1><Ajuda texto={t(`${K}.subtitle`)} rotulo={t(`${K}.title`)} /></>}
    barra={barra} resposta={resposta} abas={resultado ? abasDoResultadoPadrao(resultado, t) : []}
    dados={<Campos e={e} mudar={mudar} catalogo={catalogo} />}>
    {conta.isError && <p role="alert" className="text-err">{mensagemDoErro(conta.error)}</p>}
    {!!r?.erros?.length && <div role="alert" className="space-y-1">
      {r.erros.map((erro, i) => <p key={i} className="rounded border border-err/50 p-2 text-err">{erro}</p>)}
    </div>}
    {resultado && <DadosNoDesenho dados={medidas.map((nome) => ({ ...dadoDoCampo(nome, ROTULO[nome] ?? t(`${K}.field.${nome}`), Number(e[nome]),
      (v) => mudar({ [nome]: nome === "n" ? Math.round(v) : v }), i18n.language), minimo: nome === "angulo" ? 0 : 1, maximo: nome === "angulo" ? 89 : undefined }))} />}
    {resultado && <ContencaoDesenhada caso={desenho} entrada={e} />}
  </TelaDeCalculo>
}

function Campos({ e, mudar, catalogo }: { e: Entrada; mudar: (parte: Entrada) => void; catalogo: Catalogo }) {
  const { t } = useTranslation()
  const c = (chave: string) => t(`${K}.${chave}`)
  const ajuda = (nome: string) => t(`${K}.help.${nome}`)
  /** O nome de uma opção da lista do catálogo, pela posição (o valor do motor, se faltar). */
  const opcao = (lista: string, valor: string) => {
    const i = catalogo.opcoes[lista]?.indexOf(valor) ?? -1
    return i < 0 ? valor : t(`${K}.opt.${lista}.${i}`, { defaultValue: valor })
  }
  const texto = (nome: string) => String(e[nome])
  const numero = (rotulo: string, nome: string, opcoes: { minimo?: number; maximo?: number; passo?: number } = {}) =>
    <CampoNumero rotulo={rotulo} ajuda={ajuda(nome)} valor={Number(e[nome])} mudar={(v) => mudar({ [nome]: v })}
      minimo={opcoes.minimo ?? 0} maximo={opcoes.maximo ?? 1e7} passo={opcoes.passo ?? 1} />
  const inteiro = (rotulo: string, nome: string, maximo: number) =>
    <CampoNumero rotulo={rotulo} ajuda={ajuda(nome)} valor={Number(e[nome])} mudar={(v) => mudar({ [nome]: Math.round(v) })}
      minimo={1} maximo={maximo} passo={1} />
  const escolha = (rotulo: string, nome: string, valor = texto(nome)) =>
    <CampoEscolha rotulo={rotulo} ajuda={ajuda(nome)} valor={valor} mudar={(v) => mudar({ [nome]: v })}
      opcoes={(catalogo.opcoes[nome] ?? []).map((o) => [o, opcao(nome, o)])} />
  const chave = (nome: string) => <Interruptor rotulo={c(`field.${nome}`)} ajuda={ajuda(nome)} ligado={!!e[nome]} mudar={(v) => mudar({ [nome]: v })} />

  const caso = texto("caso")
  const familia = texto("familia")
  const bitolas = catalogo.opcoes[`perfil:${familia}`] ?? []
  const padrao = String(catalogo.padrao.perfil)
  const bitola = bitolas.includes(texto("perfil")) ? texto("perfil") : bitolas.includes(padrao) ? padrao : bitolas[0] ?? ""
  const torcao = caso === TORCAO || caso === TORCAO_CONTINUA
  const betaTipo = caso === TORCAO ? texto("beta_tipo") : String(catalogo.padrao.beta_tipo)

  return <>
    <GrupoComAjuda titulo={c("secCase")} ajuda={ajuda("sec_caso")}>
      {escolha(c("field.caso"), "caso")}
      <Opcoes rotulo={c("field.familia")} ajuda={ajuda("familia")} valor={familia} mudar={(v) => mudar({ familia: v })}
        opcoes={catalogo.opcoes.familia ?? []} nomeDe={(o) => opcao("familia", o)} />
      {familia === SOLDADO ? <>
        {numero("d (mm)", "d", { minimo: 1 })}
        {numero("b_f (mm)", "bf", { minimo: 1 })}
        {numero("t_f (mm)", "tf", { minimo: 0.5, passo: 0.5 })}
        {numero("t_w (mm)", "tw", { minimo: 0.5, passo: 0.5 })}
      </> : <CampoEscolha rotulo={c("field.perfil")} ajuda={ajuda("perfil")} valor={bitola} mudar={(v) => mudar({ perfil: v })}
        opcoes={bitolas.map((b) => [b, b])} />}
    </GrupoComAjuda>

    <GrupoComAjuda titulo={c("secForce")} ajuda={ajuda("sec_esforco")}>
      {caso === PILAR ? numero("N_Sd (kN)", "N_Sd", { minimo: 0.1, passo: 10 }) : numero("M_Sd (kN·m)", "M_Sd", { minimo: 0.1, passo: 5 })}
      {inteiro(c("field.barras"), "barras", 50)}
      {numero(c("field.L_b"), "L_b", { minimo: 1, passo: 100 })}
      {numero(c("field.L_q"), "L_q", { passo: 100 })}
      {caso !== TORCAO_CONTINUA && caso !== TRANSLACAO && inteiro(c("field.n"), "n", 50)}
      {caso === TRANSLACAO && chave("curvatura_reversa")}
      {torcao && numero(c("field.L_vao"), "L_vao", { minimo: 1, passo: 100 })}
      {torcao && numero("C_b", "Cb", { minimo: 1, maximo: 3, passo: 0.05 })}
      {caso === TORCAO && <>
        {numero(c("field.t_st"), "t_st", { passo: 0.5 })}
        {numero(c("field.b_st"), "b_st", { passo: 5 })}
        {chave("par_de_enrijecedores")}
      </>}
    </GrupoComAjuda>

    {torcao ? <GrupoComAjuda titulo={c("secTorsion")} ajuda={ajuda("sec_torcao")}>
      {caso === TORCAO && escolha(c("field.beta_tipo"), "beta_tipo", betaTipo)}
      {caso === TORCAO_CONTINUA || betaTipo === BETA_INFORMADO ? numero("β (kN·m/rad)", "beta", { minimo: 0.001, passo: 50 }) : <>
        {numero(c("field.I_transversal"), "I_transversal", { minimo: 1, passo: 1e6 })}
        {numero(c("field.S_transversal"), "S_transversal", { minimo: 1, passo: 100 })}
      </>}
      {numero(c("field.M_Rd_ligacao"), "M_Rd_ligacao")}
    </GrupoComAjuda> : <GrupoComAjuda titulo={c("secBar")} ajuda={ajuda("sec_barra")}>
      {escolha(c("field.trabalho"), "trabalho")}
      {escolha(c("field.aco_br"), "aco_br")}
      {numero(c("field.A_br"), "A_br", { minimo: 1, passo: 10 })}
      {numero(c("field.r_br"), "r_br", { minimo: 0.1, passo: 0.5 })}
      {numero(c("field.L_br"), "L_br", { minimo: 1, passo: 100 })}
      {numero(c("field.angulo"), "angulo", { maximo: 89, passo: 5 })}
      {numero(c("field.k_ligacao"), "k_ligacao")}
      {numero("γa1", "gama_a1", { minimo: 1, maximo: 2, passo: 0.05 })}
    </GrupoComAjuda>}
  </>
}
