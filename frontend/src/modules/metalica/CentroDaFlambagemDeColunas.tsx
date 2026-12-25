/**
 * Flambagem de colunas (EM-002): a página `app_pages/flambagem_colunas.py` do original, desenhada
 * por `components/column_ui.py`. A conta refaz a cada mudança, como lá; com um projeto aberto, cada
 * coluna é um documento (gravar, registrar, Word) e a escolha do material vê os materiais dele.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { TOptions } from "i18next"
import { ArrowLeftRight, Download, Eraser, Fence, FileText, Info, Pin, Plus, Save, Trash2, X } from "lucide-react"
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { create } from "zustand"

import { TextoMarcado } from "@/components/Tex"
import { Botao, cx, Dica } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { usePreenchimento } from "@/modules/metalica/preenchimento"
import { AtalhoDeBiblioteca } from "@/modules/plataforma/bibliotecas/AtalhoDeBiblioteca"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { Caixa, type EdicaoNoDesenho } from "@/components/DesenhoEditavel"
import { ListaDeValores, Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { api, baixarEmissao, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import {
  Ajuda, Bloco, CampoEscolha, CampoNumero, CampoTexto, corDoStatus, Interruptor, Marcador, Metrica, Opcoes,
  TabelaDeVerificacoes, TituloComAjuda, useFormato, useStatus, useVeredito, GrupoComAjuda,
} from "./comum"

type S = components["schemas"]
type Entrada = S["EntradaDaColuna"]
type Catalogo = S["CatalogoDaColuna"]
type Colunas = S["ColunasDoProjeto"]
type Gravada = S["ColunaGravada"]
type Resultado = S["ResultadoDaColuna"]
type Figura = S["FiguraDaColuna"]
type Cota = S["CotaNaFigura"]["chave"]
type Travamento = S["TravamentoDaColuna"]
type Parede = S["ParedeDaColuna"]
type Material = S["MaterialDaColuna"]
type Atual = { id: string | null; nome: string; versao: number; registroId: string | null; entrada: Entrada }
type Mudar = (parte: Partial<Entrada>) => void
type Consulta = { projeto?: string }
type Props = { e: Entrada; mudar: Mudar; catalogo: Catalogo; r: Resultado | undefined }
type Numero = number | string | null | undefined
type Cenario = {
  secao: string; norma: string; lx: number; ly: number; status: string; aproveitamento: number | null
  ncrd: number | null; governa: string
}

const URL = "/api/v1/steel/column-buckling"
const MAX_CENARIOS = 4
const NBR2008 = "NBR8800_2008"
const AISC = "AISC360_16_LRFD"
/** Os tipos de seção da página (`TIPOS_SECAO`); o catálogo traz a lista na ordem de lá. */
const TIPO = {
  catalogo: "Perfil de aço (catálogo)",
  composta: "Perfil composto (2 cantoneiras ou 2 perfis U)",
  circular: "Barra circular maciça",
  retangular: "Barra retangular maciça",
  tuboCircular: "Tubo circular",
  tuboRetangular: "Tubo retangular",
  I: "Perfil I (por dimensões)",
  U: "Perfil U (por dimensões)",
  direta: "Área e raio de giração",
  generica: "Seção genérica (propriedades)",
} as const
/** A parede que a página põe numa linha nova (`index=3` da lista de paredes). */
const PAREDE_NOVA: Parede = { tipo: "AL · grupo 4 — mesa de perfil laminado", b: 50, t: 8, n: 1, kc: 0.5 }
const CASAS_PAREDES: Record<string, number> = {
  "b (mm)": 1, "t (mm)": 2, "b/t": 1, "(b/t) lim": 1, "Q_s": 3, "b_ef (mm)": 1,
}
const CASAS_ESPACADORES: Record<string, number> = { "ℓ (mm)": 0, "ℓ/r_mín": 1, "N_e,m/N_e,o": 3, "N_c,Rd (kN)": 1 }

/**
 * O que a página guarda na sessão do navegador e não no projeto: os cenários fixados para comparar
 * e a comparação de normas aberta. Some ao recarregar, como lá.
 */
const useSessao = create<{
  cenarios: Cenario[]; comparacao: boolean
  fixar: (c: Cenario) => void; limpar: () => void; verComparacao: (v: boolean) => void
}>()((set) => ({
  cenarios: [], comparacao: false,
  fixar: (c) => set((s) => ({ cenarios: [...s.cenarios, c].slice(-MAX_CENARIOS) })),
  limpar: () => set({ cenarios: [] }),
  verComparacao: (comparacao) => set({ comparacao }),
}))

const daGravada = (coluna: Gravada): Atual => ({
  id: coluna.documento.id, nome: coluna.documento.nome, versao: coluna.documento.versao,
  registroId: coluna.registro_id ?? null, entrada: coluna.entrada,
})

/** O `round` do Python (metade para o par): a primeira linha de travamento sai na mesma altura. */
function arredondar(valor: number): number {
  const inteiro = Math.round(valor)
  return Math.abs(valor % 1) === 0.5 && inteiro % 2 !== 0 ? inteiro - 1 : inteiro
}

const meioDaAltura = (L: number): Travamento => ({ altura_mm: arredondar(L / 2), trava_x: true, trava_y: true, descricao: "" })

function useTextos() {
  const { t, i18n } = useTranslation()
  return {
    c: (chave: string, valores?: TOptions) => t(`steel.column.${chave}`, valores ?? {}),
    rotulo: (chave: string, valores?: TOptions) => t(`steel.column.field.${chave}`, valores ?? {}),
    ajuda: (chave: string) => t(`steel.column.help.${chave}`),
    /** Os valores do motor (tipos de seção, apoios, categorias): em inglês, a tradução de cada um. */
    opt: (valor: string) => t(`steel.column.opt.${valor}`, { defaultValue: valor }),
    /** O `:g` do Python, na língua da tela. */
    g: (valor: number) => new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 6, useGrouping: false })
      .format(valor),
  }
}

function usePercentual() {
  const formato = useFormato()
  // `formatar_percentual` do núcleo: sem valor, "—"; infinito, "∞".
  return (valor: Numero) => valor == null ? "—" : typeof valor === "string" || !Number.isFinite(valor)
    ? "∞" : `${formato(100 * valor, 0)}%`
}

const rico = (texto: string) => <span className="whitespace-pre-line"><TextoMarcado texto={texto} /></span>

export function CentroDaFlambagemDeColunas() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["flambagem-de-colunas", "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/steel/column-buckling/catalog"), "project.readError"),
  })
  const colunas = useQuery({
    queryKey: ["flambagem-de-colunas", projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/steel/column-buckling/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  const pronto = catalogo.data && (!projetoId || colunas.data)
  if (pronto) return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data!} colunas={colunas.data} />
  return <PaginaProjeto titulo="steel.column.title">
    <p className="text-muted">{t("steel.column.subtitle")}</p>
    <EsperaProjeto erro={catalogo.error ?? colunas.error} />
  </PaginaProjeto>
}

/** Os campos cujo padrão vem de outro campo e que acompanham o padrão (`_acompanhar_padrao`). */
type Acompanhado = "Lz" | "mf_e_x" | "mf_e_y"

function Tela({ projetoId, catalogo, colunas }: { projetoId: string | null; catalogo: Catalogo; colunas: Colunas | undefined }) {
  const { t } = useTranslation()
  const status = useStatus()
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = colunas?.colunas ?? []
  const nova = (quantas: number): Atual => ({
    id: null, nome: t("steel.column.newName", { numero: quantas + 1 }), versao: 0, registroId: null, entrada: catalogo.padrao,
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const coluna = lista.find((c) => c.documento.id === pedido) ?? lista[0]
    return coluna ? daGravada(coluna) : nova(lista.length)
  })
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const padroesVistos = useRef<Partial<Record<Acompanhado, number>>>({})
  const trocar = (proxima: Atual) => {
    setAtual(proxima)
    setSujo(false)
    setMensagem("")
    padroesVistos.current = {}
  }
  const podeSair = () => !sujo || window.confirm(t("steel.column.discard", { nome: atual.nome }))

  // A coluna que o explorador pediu com a tela já aberta. Um pedido de outro projeto fica para a
  // tela desse projeto, que monta em seguida.
  useEffect(() => {
    const coluna = pedido ? lista.find((c) => c.documento.id === pedido) : undefined
    if (!coluna) return
    pedir(null)
    if (coluna.documento.id !== atual.id && podeSair()) trocar(daGravada(coluna))
  }, [pedido])

  const mudar: Mudar = (parte) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  const [calculada, setCalculada] = useState(atual.entrada)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(atual.entrada), 250)
    return () => window.clearTimeout(espera)
  }, [atual.entrada])
  const consulta: Consulta = projetoId ? { projeto: projetoId } : {}
  const sufixo = projetoId ? `?projeto=${encodeURIComponent(projetoId)}` : ""
  const conta = useQuery({
    queryKey: ["flambagem-de-colunas", "conta", projetoId, calculada], placeholderData: keepPreviousData, retry: false,
    staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/steel/column-buckling/calculate", {
      body: calculada, params: { query: consulta },
    }), "project.readError"),
  })

  // L_z e o "e" da mão-francesa voltam ao padrão quando o padrão muda (a meia altura do perfil, o
  // maior comprimento destravado), como na página; da primeira vez nada é tocado.
  useEffect(() => {
    if (!conta.data) return
    const padroes = conta.data.padroes
    const voltar: Partial<Entrada> = {}
    const acompanhar = (chave: Acompanhado, aberto: boolean) => {
      if (!aberto) return
      const anterior = padroesVistos.current[chave]
      if (anterior !== undefined && anterior !== padroes[chave] && atual.entrada[chave] != null) voltar[chave] = null
      padroesVistos.current[chave] = padroes[chave]
    }
    acompanhar("Lz", calculada.kz_ativar)
    acompanhar("mf_e_x", calculada.mf_incluir && calculada.mf_eixo === "x")
    acompanhar("mf_e_y", calculada.mf_incluir && calculada.mf_eixo === "y")
    if (Object.keys(voltar).length) mudar(voltar)
  }, [conta.data])

  const atualizar = () => Promise.all([["flambagem-de-colunas", projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: atual.entrada, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/steel/column-buckling/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/steel/column-buckling/projects/{projeto_id}", {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        }), "project.writeError")
    },
    onSuccess: (coluna) => {
      trocar(daGravada(coluna))
      setMensagem(t("steel.column.saved", { versao: coluna.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE("/api/v1/steel/column-buckling/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.colunas[0] ? daGravada(restantes.colunas[0]) : nova(0))
      setMensagem(t("steel.column.deleted"))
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
  const memorial = useMutation({
    mutationFn: async () => {
      if (projetoId && atual.registroId) {
        baixarArquivo(await baixarTrecho(projetoId, atual.registroId), "memorial-flambagem-de-coluna.docx")
      }
    },
  })
  const enviar = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calculada) }
  const csv = useMutation({
    mutationFn: async () => baixarArquivo(await baixarEmissao(`${URL}/csv${sufixo}`, enviar), "flambagem_colunas.csv"),
  })
  const word = useMutation({
    mutationFn: async () => baixarArquivo(await baixarEmissao(`${URL}/report/docx${sufixo}`, enviar),
      "flambagem_coluna_dados.docx"),
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const resultado = conta.isError ? undefined : conta.data
  const materiais = [...(colunas?.materiais ?? []), ...catalogo.materiais]
  const props = { e: atual.entrada, mudar, catalogo, r: resultado }
  const formato = useFormato()
  const percentual = usePercentual()
  const veredito = useVeredito()
  const [vista, setVista] = useState<"coluna" | "curva">("coluna")
  const barra = projetoId ? <section aria-label={t("steel.column.columns")} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <label htmlFor="coluna-escolhida" className="sr-only">{t("steel.column.column")}</label>
    <select id="coluna-escolhida" className={cx(campo, "!w-56")} value={atual.id ?? ""} disabled={ocupado}
      onChange={(e) => {
        const coluna = lista.find((c) => c.documento.id === e.currentTarget.value)
        if (coluna && podeSair()) trocar(daGravada(coluna))
      }}>
      {!atual.id && <option value="">{t("steel.column.unsavedOption", { nome: atual.nome })}</option>}
      {lista.map((c) => <option key={c.documento.id} value={c.documento.id}>
        {c.documento.nome} — {c.resumo.secao} · {status(c.resumo.status)}
      </option>)}
    </select>
    <label htmlFor="coluna-nome" className="sr-only">{t("steel.column.name")}</label>
    <input id="coluna-nome" className={cx(campo, "!w-44")} value={atual.nome} maxLength={120} onChange={(e) => {
      const nome = e.currentTarget.value
      setAtual((a) => ({ ...a, nome }))
      setSujo(true)
    }} />
    <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(nova(lista.length)) }}>
      <Plus size={13} />{t("steel.column.newColumn")}
    </Botao>
    {atual.id && <Botao disabled={ocupado} onClick={() => {
      if (window.confirm(t("steel.column.deleteConfirm", { nome: atual.nome }))) apagar.mutate()
    }}><Trash2 size={13} />{t("steel.column.delete")}</Botao>}
    <p role="status" className="text-muted">
      {mensagem || (atual.id
        ? t(sujo ? "steel.column.versionDirty" : "steel.column.version", { versao: atual.versao })
        : t("steel.column.notSaved"))}
    </p>
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <Botao disabled={!atual.id || sujo || ocupado} onClick={() => registrar.mutate()}
        title={!atual.id || sujo ? t("steel.column.saveFirst") : undefined}>
        {t("steel.column.registerButton")}
      </Botao>
      {atual.registroId && !sujo && <Botao disabled={memorial.isPending} onClick={() => memorial.mutate()}>
        <FileText size={13} />{t("steel.column.word")}
      </Botao>}
      {resultado && <Dica texto={rico(t("steel.column.help.btn_word"))}>
        <Botao disabled={word.isPending} onClick={() => word.mutate()}><FileText size={13} />{t("steel.column.wordButton")}</Botao>
      </Dica>}
      <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
        <Save size={13} />{t("steel.column.save")}
      </Botao>
    </div>
    {atual.id && !sujo && atual.registroId && <p role="status" className="w-full text-ok">
      {t("steel.column.registeredVersion", { versao: atual.versao })}
    </p>}
    <ErroProjeto erro={gravar.error ?? apagar.error ?? registrar.error ?? memorial.error ?? word.error} />
  </section> : <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <p className="text-muted">{t("steel.column.noProject")}</p>
    {resultado && <Botao className="ml-auto" disabled={word.isPending} onClick={() => word.mutate()}>
      <FileText size={13} />{t("steel.column.wordButton")}
    </Botao>}
    <ErroProjeto erro={word.error} />
  </div>

  const comp = resultado?.compressao
  const resposta = resultado && <Resposta rotulo={t("steel.column.results")} desatualizada={conta.isPlaceholderData}
    {...veredito(resultado.status)}
    aproveitamento={typeof resultado.aproveitamento_maximo === "number" ? resultado.aproveitamento_maximo : undefined}
    percentual={percentual(resultado.aproveitamento_maximo)}
    governa={<TextoMarcado texto={t("steel.column.governs", { governante: resultado.governante })} />}
    metricas={[
      ...(comp ? [{ rotulo: "N_c,Rd", valor: `${formato(comp.Nc_Rd, 2)} kN` }] : []),
      { rotulo: "N_Sd", valor: `${formato(resultado.N_Sd_kN, 2)} kN` },
      { rotulo: "λ máx", valor: formato(Math.max(resultado.lambda_x, resultado.lambda_y), 1) },
      ...(resultado.espacadores && resultado.espacadores_adotados != null ? [{
        rotulo: t("steel.column.metric.spacers"),
        valor: t("steel.column.spacersValue", {
          q: resultado.espacadores.quantidade, l: formato(resultado.espacadores.espacamento_mm, 0),
        }),
      }] : []),
    ]}>
    {resultado.contencao && <BotaoDaContencao contencao={resultado.contencao} />}
  </Resposta>

  const dadosDaTela = <>
    <SecaoMaterial {...props} materiais={materiais} />
    <SecaoDaColuna {...props} />
    <SecaoComprimentos {...props} />
    {atual.entrada.tipo_secao === TIPO.composta && <SecaoEspacadores {...props} />}
    <SecaoEsforcos {...props} />
    <SecaoMaoFrancesa {...props} />
    <SecaoAnglo {...props} />
  </>

  const abas: AbaDaTela[] = !resultado ? [] : [
    { id: "verificacoes", titulo: t("steel.column.checks"), contagem: resultado.verificacoes.length, conteudo: <div className="space-y-2">
      <TabelaDeVerificacoes linhas={resultado.verificacoes}
        maximo={typeof resultado.aproveitamento_maximo === "number" ? resultado.aproveitamento_maximo : undefined} />
      <Dica texto={rico(t("steel.column.help.btn_csv"))}>
        <Botao disabled={csv.isPending} onClick={() => csv.mutate()}><Download size={13} />{t("steel.column.csv")}</Botao>
      </Dica>
      <ErroProjeto erro={csv.error} />
    </div> },
    { id: "resultados", titulo: t("screen.allValues"), conteudo: <Resultados r={resultado} e={calculada} catalogo={catalogo} /> },
    { id: "comparar", titulo: t("screen.compare"), conteudo: <div className="space-y-4">
      <CompararNormas e={calculada} consulta={consulta} />
      <div className="space-y-2">
        <TituloComAjuda titulo={t("steel.column.scenarios")} ajuda={t("steel.column.help.reg_comparar")} nivel={3} />
        <Cenarios atual={{
          secao: resultado.secao.nome.slice(0, 40),
          norma: (catalogo.normas.find((n) => n.valor === calculada.norma)?.rotulo ?? calculada.norma).split(" (")[0] ?? calculada.norma,
          lx: arredondar(resultado.comprimentos.Lx_mm), ly: arredondar(resultado.comprimentos.Ly_mm),
          status: resultado.status, aproveitamento: resultado.aproveitamento_maximo,
          ncrd: resultado.compressao?.Nc_Rd ?? null, governa: resultado.governante.slice(0, 40),
        }} />
      </div>
    </div> },
    { id: "regras", titulo: t("screen.assumptions"), conteudo: <div className="space-y-3">
      <p className="max-w-4xl text-muted"><TextoMarcado texto={t("steel.column.intro")} /></p>
      <Regras e={calculada} catalogo={catalogo} />
      <div role="note" className="space-y-1 rounded border border-warn/50 p-3 text-warn">
        <p className="font-semibold">{t("steel.column.outOfScope")}</p>
        <ul className="list-disc pl-5">{catalogo.textos.fora_do_escopo.map((item, i) => <li key={i}><TextoMarcado texto={item} /></li>)}</ul>
      </div>
      <p><TextoMarcado texto={t("steel.column.helpText")} /></p>
      <AtalhoDeBiblioteca pagina="app_pages/guia_geral.py" />
      <p className="text-muted">{t("steel.column.finalCaption")}</p>
    </div> },
  ]

  return <TelaDeCalculo
    titulo={<><h1>{t("steel.column.title")}</h1>
      <Ajuda texto={t("steel.column.subtitle")} rotulo={t("steel.column.title")} /></>}
    barra={barra} resposta={resposta} dados={dadosDaTela} abas={abas}>
    <div className="flex h-full min-h-72 flex-col gap-2">
      {conta.isError && <div role="alert" className="rounded border border-err/50 p-3 whitespace-pre-line text-err">
        {mensagemDoErro(conta.error)}
      </div>}
      {resultado && resultado.bloqueios.length > 0 && <div role="note" className="space-y-1 rounded border border-err/50 p-2 text-err">
        <p><TextoMarcado texto={t("steel.column.blocked")} /></p>
        <ul className="list-disc pl-5">{resultado.bloqueios.map((motivo, i) => <li key={i}><TextoMarcado texto={motivo} /></li>)}</ul>
      </div>}
      {resultado?.avisos.map((aviso, i) => <Aviso key={i} texto={aviso} />)}
      {resultado && <Desenhos e={atual.entrada} mudar={mudar} catalogo={catalogo} calculada={calculada} consulta={consulta}
        curvas={resultado.curvas} vista={vista} setVista={setVista} />}
    </div>
  </TelaDeCalculo>
}

// ---------------------------------------------------------------------------------------------
// Peças da tela
// ---------------------------------------------------------------------------------------------

function Aviso({ texto, erro = false }: { texto: string; erro?: boolean }) {
  return <p role="note" className={cx("whitespace-pre-line rounded border p-2", erro ? "border-err/50 text-err" : "border-warn/50 text-warn")}>
    <TextoMarcado texto={texto} />
  </p>
}

/** O `st.expander` do original. */
function Expansor({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <details className="rounded border border-line">
    <summary className="cursor-pointer select-none px-3 py-2 font-medium">{titulo}</summary>
    <div className="space-y-2.5 px-3 pb-3">{children}</div>
  </details>
}

function Tabela({ colunas, linhas, rotulo }: { colunas: ReactNode[]; linhas: ReactNode[][]; rotulo?: string }) {
  return <div className="overflow-x-auto">
    <table className="w-full text-left" aria-label={rotulo}>
      <thead><tr>{colunas.map((coluna, i) => <th key={i} scope="col" className="px-2 py-1 align-bottom font-medium text-muted">
        {coluna}
      </th>)}</tr></thead>
      <tbody>{linhas.map((linha, i) => <tr key={i} className="border-t border-line">
        {linha.map((dado, j) => <td key={j} className="px-2 py-1.5 align-top tabular-nums">{dado}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

/** As tabelas que o motor monta (paredes, espaçadores), com as casas da página em cada coluna. */
function TabelaDoMotor({ tabela, casas, rotulo }: { tabela: S["TabelaDaColuna"]; casas: Record<string, number>; rotulo: string }) {
  const x = useTextos()
  const formato = useFormato()
  const celula = (valor: number | string | boolean | null | undefined, coluna: string) => {
    if (valor == null) return "—"
    if (typeof valor === "boolean") return x.opt(valor ? "sim" : "não")
    if (typeof valor === "string") return x.opt(valor)
    const casa = casas[coluna]
    if (casa != null) return formato(valor, casa)
    return Number.isInteger(valor) ? String(valor) : formato(valor, 3)
  }
  return <Tabela rotulo={rotulo} colunas={tabela.colunas.map((c) => x.opt(c))}
    linhas={tabela.linhas.map((linha) => linha.map((valor, j) => celula(valor, tabela.colunas[j] ?? "")))} />
}

function FiguraDaColuna({ figura, edicoes }: {
  figura: Figura
  /** O que cada cota da figura (`figura.cotas`) abre para editar. */
  edicoes?: Partial<Record<Cota, EdicaoNoDesenho>>
}) {
  const { t } = useTranslation()
  const [aberta, setAberta] = useState<Cota | null>(null)
  const quadro = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!aberta) return
    const fora = (ev: PointerEvent) => { if (!quadro.current?.contains(ev.target as Node)) setAberta(null) }
    document.addEventListener("pointerdown", fora)
    return () => document.removeEventListener("pointerdown", fora)
  }, [aberta])
  const cotas = edicoes ? (figura.cotas ?? []).filter((c) => edicoes[c.chave]) : []
  const aqui = cotas.find((c) => c.chave === aberta)
  const razao = figura.largura_px / figura.altura_px || 1
  return <figure className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-1">
    {/* O quadro tem exatamente o tamanho da imagem, para os botões caírem em cima das cotas. */}
    <div className="flex min-h-0 flex-1 items-center justify-center [container-type:size]">
      <div ref={quadro} className="relative [container-type:inline-size]"
        style={{ width: `min(100cqw, calc(100cqh * ${razao}), ${figura.largura_px * 1.5}px)` }}>
        <img src={figura.png} alt={figura.titulo} className="desenho-no-tema block h-auto w-full rounded bg-white" />
        {/* A letra cresce com a imagem (cqw), para o botão cobrir o texto que ela já traz. */}
        {cotas.map((c) => <button key={c.chave} type="button" aria-label={t("drawing.edit", { nome: c.texto })}
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-accent bg-panel px-1.5 py-px leading-tight whitespace-nowrap text-accent hover:bg-accent-soft"
          style={{ left: `${100 * c.x}%`, top: `${100 * c.y}%`, fontSize: `max(10px, ${1100 / figura.largura_px}cqw)` }}
          onClick={() => setAberta(c.chave)}>{c.texto}</button>)}
        {aqui && <Caixa key={aqui.chave} edicao={edicoes![aqui.chave]!} x={aqui.x} y={aqui.y} fechar={() => setAberta(null)} />}
      </div>
    </div>
    {figura.legenda && <figcaption className="mx-auto max-w-2xl text-center text-muted">{figura.legenda}</figcaption>}
  </figure>
}

// ---------------------------------------------------------------------------------------------
// 1. Norma e material
// ---------------------------------------------------------------------------------------------

function SecaoMaterial({ e, mudar, catalogo, r, materiais }: Props & { materiais: Material[] }) {
  const x = useTextos()
  const formato = useFormato()
  const escolhido = materiais.find((m) => m.valor === e.material_escolha)
  // `Sy_MPa` vazio ou zero: a página usa 250 MPa.
  const fyPadrao = escolhido?.fy_MPa || 250
  const nome = (m: Material) => m.valor.startsWith("projeto::")
    ? x.rotulo("materialProject", { rotulo: m.rotulo.replace(/^Projeto · /, "") })
    : x.rotulo("materialCatalog", { nome: m.valor.slice("catalogo::".length) })
  const referencia = r?.referencia_do_material
  return <GrupoComAjuda titulo={x.c("sec.material")} ajuda={x.ajuda("sec_1")}>
    <div className="grid gap-3">
      <CampoEscolha rotulo={x.rotulo("norma")} ajuda={x.ajuda("norma")} valor={e.norma} mudar={(norma) => mudar({ norma })}
        opcoes={catalogo.normas.map((n) => [n.valor, n.rotulo])} />
      <CampoEscolha rotulo={x.rotulo("material")} ajuda={x.ajuda("material")} valor={escolhido ? escolhido.valor : "manual"}
        mudar={(material_escolha) => mudar({ material_escolha, fy: null })}
        opcoes={[["manual", x.rotulo("materialManual")], ...materiais.map((m): [string, string] => [m.valor, nome(m)])]} />
      {e.norma === AISC
        ? <Metrica rotulo={x.c("factorPhi")} ajuda={x.ajuda("m_resistencia")} valor={formato(0.9, 2)} />
        : <Metrica rotulo={x.c("factorGamma")} ajuda={x.ajuda("m_resistencia")} valor={formato(1 / catalogo.gamma_a1, 3)} />}
    </div>
    <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("fy")} ajuda={x.ajuda("fy")} valor={e.fy ?? fyPadrao} minimo={0.001} passo={10}
        mudar={(fy) => mudar({ fy })} />
      <CampoNumero rotulo={x.rotulo("E")} ajuda={x.ajuda("E")} valor={e.E} minimo={0.001} passo={1000} mudar={(E) => mudar({ E })} />
      <CampoNumero rotulo={x.rotulo("G")} ajuda={x.ajuda("G")} valor={e.G} minimo={0.001} passo={1000} mudar={(G) => mudar({ G })} />
    </div>
    {escolhido && referencia && <p className="text-muted">
      {x.c("fyReference", { fy: formato(referencia.fy_MPa, 0), observacao: referencia.observacao })}
    </p>}
  </GrupoComAjuda>
}

// ---------------------------------------------------------------------------------------------
// 2. Seção da coluna
// ---------------------------------------------------------------------------------------------

function SecaoDaColuna({ e, mudar, catalogo, r }: Props) {
  const x = useTextos()
  const formato = useFormato()
  const s = r?.secao
  return <GrupoComAjuda titulo={x.c("sec.secao")} ajuda={x.ajuda("sec_2")}>
    <div className="grid gap-3">
      <CampoEscolha rotulo={x.rotulo("tipoSecao")} ajuda={x.ajuda("tipo_secao")} valor={e.tipo_secao}
        mudar={(tipo_secao) => mudar({ tipo_secao })} opcoes={catalogo.tipos_de_secao.map((v) => [v, x.opt(v)])} />
    </div>
    <CamposDaSecao e={e} mudar={mudar} catalogo={catalogo} />
    {s && <>
      <p className="flex items-center gap-1 text-muted"><Info size={13} aria-hidden />{s.nome}</p>
      <div className="flex flex-wrap gap-2">
        <Metrica rotulo={x.c("metric.area")} ajuda={x.ajuda("m_area")} valor={`${formato(s.A, 0)} mm²`} />
        <Metrica rotulo="rx" ajuda={x.ajuda("m_rx")} valor={`${formato(s.rx, 1)} mm`} />
        <Metrica rotulo="ry" ajuda={x.ajuda("m_ry")} valor={`${formato(s.ry, 1)} mm`} />
        <Metrica rotulo="J" ajuda={x.ajuda("m_J")} valor={`${formato(s.J / 1e3, 1)} ×10³ mm⁴`} />
      </div>
      {s.composta && <>
        <div className="flex flex-wrap gap-2">
          <Metrica rotulo={x.c("metric.rmin")} ajuda={x.ajuda("cmp_m_rmin")} valor={`${formato(s.r_min ?? 0, 1)} mm`} />
          <Metrica rotulo="K_i" ajuda={x.ajuda("cmp_m_ki")} valor={formato(s.k_i ?? 0, 2)} />
          {!!s.y0 && <Metrica rotulo={x.c("metric.y0")} ajuda={x.ajuda("cmp_m_y0")} valor={`${formato(s.y0, 1)} mm`} />}
        </div>
        <p className="text-muted">{x.c("compositeCaption")}</p>
      </>}
      {s.generica && s.aviso && <Aviso texto={s.aviso} />}
    </>}
    {e.tipo_secao === TIPO.generica && <>
      <Marcador rotulo={x.rotulo("confirma")} ajuda={x.ajuda("confirma_compacta")} marcado={e.confirma}
        mudar={(confirma) => mudar({ confirma })} />
      {!e.confirma && <p role="note" className="rounded border border-accent/40 p-2">{x.c("genericInfo")}</p>}
    </>}
  </GrupoComAjuda>
}

function CamposDaSecao({ e, mudar, catalogo }: Omit<Props, "r">) {
  const x = useTextos()
  const numero = (chave: string, ajuda: string, valor: number, mudarValor: (v: number) => void, passo?: number, minimo = 0.001) =>
    <CampoNumero rotulo={x.rotulo(chave)} ajuda={x.ajuda(ajuda)} valor={valor} minimo={minimo} passo={passo} mudar={mudarValor} />
  switch (e.tipo_secao) {
    case TIPO.composta: {
      const cantoneiras = catalogo.arranjos_de_cantoneira.includes(e.cmp_arranjo)
      return <>
        <div className="grid gap-3">
          <CampoEscolha rotulo={x.rotulo("arranjo")} ajuda={x.ajuda("cmp_arranjo")} valor={e.cmp_arranjo}
            mudar={(cmp_arranjo) => mudar({ cmp_arranjo })} opcoes={catalogo.arranjos.map((v) => [v, x.opt(v)])} />
          {cantoneiras
            ? <CampoEscolha rotulo={x.rotulo("cantoneira")} ajuda={x.ajuda("cmp_cantoneira")} valor={e.cmp_cantoneira}
              mudar={(cmp_cantoneira) => mudar({ cmp_cantoneira })}
              opcoes={catalogo.cantoneiras.map((v) => [v, x.opt(v)])} />
            : <CampoEscolha rotulo={x.rotulo("perfilU")} ajuda={x.ajuda("cmp_u")} valor={e.cmp_u ?? catalogo.perfis_u[0] ?? ""}
              mudar={(cmp_u) => mudar({ cmp_u })} opcoes={catalogo.perfis_u.map((v) => [v, v])} />}
          {numero("afastamento", "cmp_s", e.cmp_s, (cmp_s) => mudar({ cmp_s }), 0.5, 0)}
        </div>
        {cantoneiras && e.cmp_cantoneira === catalogo.cantoneira_informada && <div className="grid gap-3">
          {numero("abaA", "cmp_a", e.cmp_a, (cmp_a) => mudar({ cmp_a }), 5)}
          {numero("abaB", "cmp_b", e.cmp_b, (cmp_b) => mudar({ cmp_b }), 5)}
          {numero("espessura", "cmp_t", e.cmp_t, (cmp_t) => mudar({ cmp_t }), 0.5)}
        </div>}
      </>
    }
    case TIPO.catalogo:
      return <div className="grid gap-3">
        <CampoEscolha rotulo={x.rotulo("perfil")} ajuda={x.ajuda("perfil")} valor={e.perfil ?? catalogo.perfis[0] ?? ""}
          mudar={(perfil) => mudar({ perfil })} opcoes={catalogo.perfis.map((v) => [v, v])} />
        <Interruptor rotulo={x.rotulo("soldado")} ajuda={x.ajuda("soldado")} ligado={e.soldado} mudar={(soldado) => mudar({ soldado })} />
      </div>
    case TIPO.circular:
      return <div className="grid gap-3">{numero("circD", "dim_d_circ", e.circ_d, (circ_d) => mudar({ circ_d }), 5)}</div>
    case TIPO.retangular:
      return <div className="grid gap-3">
        {numero("retB", "dim_b_ret", e.ret_b, (ret_b) => mudar({ ret_b }), 5)}
        {numero("retH", "dim_h_ret", e.ret_h, (ret_h) => mudar({ ret_h }), 5)}
      </div>
    case TIPO.tuboCircular:
      return <div className="grid gap-3">
        {numero("tcD", "dim_D_tubo", e.tc_D, (tc_D) => mudar({ tc_D }), 5)}
        {numero("espessura", "dim_t_tubo", e.tc_t, (tc_t) => mudar({ tc_t }), 0.5)}
      </div>
    case TIPO.tuboRetangular:
      return <div className="grid gap-3">
        {numero("trB", "dim_B_tr", e.tr_B, (tr_B) => mudar({ tr_B }), 5)}
        {numero("trH", "dim_H_tr", e.tr_H, (tr_H) => mudar({ tr_H }), 5)}
        {numero("espessura", "dim_t_tr", e.tr_t, (tr_t) => mudar({ tr_t }), 0.5)}
      </div>
    case TIPO.I:
    case TIPO.U: {
      const I = e.tipo_secao === TIPO.I
      const soldado = I ? e.soldado_I : e.soldado_U
      return <>
        <div className="grid gap-3">
          {numero("perfilD", "dim_d_perfil", I ? e.I_d : e.U_d, (d) => mudar(I ? { I_d: d } : { U_d: d }), 5)}
          {numero("perfilBf", "dim_bf", I ? e.I_bf : e.U_bf, (bf) => mudar(I ? { I_bf: bf } : { U_bf: bf }), 5)}
          {numero("perfilTf", "dim_tf", I ? e.I_tf : e.U_tf, (tf) => mudar(I ? { I_tf: tf } : { U_tf: tf }), 0.5)}
          {numero("perfilTw", "dim_tw", I ? e.I_tw : e.U_tw, (tw) => mudar(I ? { I_tw: tw } : { U_tw: tw }), 0.5)}
        </div>
        <Interruptor rotulo={x.rotulo("soldado")} ajuda={x.ajuda("soldado")} ligado={soldado}
          mudar={(v) => mudar(I ? { soldado_I: v } : { soldado_U: v })} />
        {soldado ? <p className="text-muted">{x.c("idealizedWelded")}</p> : <Aviso texto={x.c("idealizedRolled")} />}
      </>
    }
    case TIPO.direta:
      return <>
        <div className="grid gap-3">
          {numero("area", "direta_A", e.direta_A, (direta_A) => mudar({ direta_A }), 50)}
          {numero("rx", "direta_rx", e.direta_rx, (direta_rx) => mudar({ direta_rx }), 1)}
          <Marcador rotulo={x.rotulo("mesmoRaio")} ajuda={x.ajuda("direta_mesmo_raio")} marcado={e.direta_mesmo_raio}
            mudar={(direta_mesmo_raio) => mudar(direta_mesmo_raio
              ? { direta_mesmo_raio } : { direta_mesmo_raio, direta_ry: e.direta_ry ?? e.direta_rx })} />
        </div>
        {!e.direta_mesmo_raio && <div className="grid gap-3">
          {numero("ry", "direta_ry", e.direta_ry ?? e.direta_rx, (direta_ry) => mudar({ direta_ry }), 1)}
        </div>}
        <div className="grid gap-3">
          {numero("cx", "direta_cx", e.direta_cx, (direta_cx) => mudar({ direta_cx }), 1, 0)}
          {numero("cy", "direta_cy", e.direta_cy, (direta_cy) => mudar({ direta_cy }), 1, 0)}
        </div>
      </>
    default:
      return <SecaoGenerica e={e} mudar={mudar} catalogo={catalogo} />
  }
}

function SecaoGenerica({ e, mudar, catalogo }: Omit<Props, "r">) {
  const x = useTextos()
  // Os rótulos da seção genérica são símbolos (I_x, C_w, W_x...), iguais nas duas línguas.
  const propriedade = (rotulo: string, ajuda: string, valor: number, mudarValor: (v: number) => void, minimo?: number) =>
    <CampoNumero rotulo={rotulo} ajuda={x.ajuda(ajuda)} valor={valor} minimo={minimo} mudar={mudarValor} />
  const paredes = e.paredes ?? []
  return <>
    <div className="grid gap-3">
      <CampoTexto rotulo={x.rotulo("genNome")} ajuda={x.ajuda("gen_nome")} valor={e.gen_nome} maximo={120}
        mudar={(gen_nome) => mudar({ gen_nome })} />
    </div>
    <div className="grid gap-3">
      {propriedade(x.rotulo("area"), "gen_A", e.gen_A, (gen_A) => mudar({ gen_A }), 0.001)}
      {propriedade("I_x (mm⁴)", "gen_Ix", e.gen_Ix, (gen_Ix) => mudar({ gen_Ix }), 0.001)}
      {propriedade("I_y (mm⁴)", "gen_Iy", e.gen_Iy, (gen_Iy) => mudar({ gen_Iy }), 0.001)}
    </div>
    <div className="grid gap-3">
      {propriedade("J (mm⁴)", "gen_J", e.gen_J, (gen_J) => mudar({ gen_J }), 0)}
      {propriedade("C_w (mm⁶)", "gen_Cw", e.gen_Cw, (gen_Cw) => mudar({ gen_Cw }), 0)}
      {propriedade("x₀ (mm)", "gen_x0", e.gen_x0, (gen_x0) => mudar({ gen_x0 }))}
      {propriedade("y₀ (mm)", "gen_y0", e.gen_y0, (gen_y0) => mudar({ gen_y0 }))}
    </div>
    <div className="grid gap-3">
      {propriedade("W_x (mm³)", "gen_Wx", e.gen_Wx, (gen_Wx) => mudar({ gen_Wx }), 0)}
      {propriedade("W_y (mm³)", "gen_Wy", e.gen_Wy, (gen_Wy) => mudar({ gen_Wy }), 0)}
      {propriedade("Z_x (mm³)", "gen_Zx", e.gen_Zx, (gen_Zx) => mudar({ gen_Zx }), 0)}
      {propriedade("Z_y (mm³)", "gen_Zy", e.gen_Zy, (gen_Zy) => mudar({ gen_Zy }), 0)}
    </div>
    <Interruptor rotulo={x.rotulo("genTorcao")} ajuda={x.ajuda("gen_torcao")} ligado={e.gen_torcao}
      mudar={(gen_torcao) => mudar({ gen_torcao })} />
    <TituloComAjuda titulo={x.rotulo("paredes")} ajuda={x.ajuda("paredes")} nivel={3} />
    <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("nParedes")} ajuda={x.ajuda("par_quantidade")} valor={paredes.length} minimo={0} maximo={6}
        passo={1} mudar={(n) => {
          const quantas = Math.max(0, Math.min(6, Math.trunc(n)))
          mudar({ paredes: [...paredes, ...Array.from({ length: 6 }, () => PAREDE_NOVA)].slice(0, quantas) })
        }} />
    </div>
    {paredes.map((parede, indice) => {
      const i = indice + 1
      const trocar = (parte: Partial<Parede>) => mudar({ paredes: paredes.map((p, j) => j === indice ? { ...p, ...parte } : p) })
      const grupo = catalogo.paredes.find((p) => p.rotulo === parede.tipo)?.grupo
      return <div key={indice} className="grid gap-3">
        <CampoEscolha rotulo={x.rotulo("paredeTipo", { i })} ajuda={x.ajuda("par_tipo")} valor={parede.tipo}
          mudar={(tipo) => trocar({ tipo })} opcoes={catalogo.paredes.map((p) => [p.rotulo, x.opt(p.rotulo)])} />
        <CampoNumero rotulo={x.rotulo("paredeB", { i })} ajuda={x.ajuda("par_b")} valor={parede.b} minimo={0.001}
          mudar={(b) => trocar({ b })} />
        <CampoNumero rotulo={x.rotulo("paredeT", { i })} ajuda={x.ajuda("par_t")} valor={parede.t} minimo={0.001}
          mudar={(t) => trocar({ t })} />
        <CampoNumero rotulo={x.rotulo("paredeN", { i })} ajuda={x.ajuda("par_n")} valor={parede.n} minimo={1} passo={1}
          mudar={(n) => trocar({ n: Math.max(1, Math.trunc(n)) })} />
        {grupo === 5 && <CampoNumero rotulo={x.rotulo("paredeKc", { i })} ajuda={x.ajuda("par_kc")} valor={parede.kc}
          minimo={0.35} maximo={0.76} passo={0.01} mudar={(kc) => trocar({ kc })} />}
      </div>
    })}
  </>
}

// ---------------------------------------------------------------------------------------------
// 3. Comprimentos e apoio
// ---------------------------------------------------------------------------------------------

function SecaoComprimentos({ e, mudar, catalogo, r }: Props) {
  const x = useTextos()
  const formato = useFormato()
  const apoioDe = (eixo: "x" | "y") => eixo === "x" ? e.apoio_x : e.apoio_y
  const kDe = (eixo: "x" | "y") => eixo === "x" ? e.kx_manual : e.ky_manual
  // `_deslocavel`: balanço ou translação (Tabela E.1 d a f), ou K informado maior que 1.
  const deslocavel = (eixo: "x" | "y") => !!catalogo.apoios.find((a) => a.rotulo === apoioDe(eixo))?.deslocavel
    || (apoioDe(eixo) === catalogo.apoio_manual && kDe(eixo) > 1)
  const planos = (["x", "y"] as const).filter(deslocavel)
  const c = r?.comprimentos
  const mudarL = (L: number) => mudar(comAltura(e, L))
  return <GrupoComAjuda titulo={x.c("sec.comprimentos")} ajuda={x.ajuda("sec_3")}>
    <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("L")} ajuda={x.ajuda("L_total")} valor={e.L} minimo={0.001} passo={100} mudar={mudarL} />
      <div className="grid content-end">
        <Interruptor rotulo={x.rotulo("travAtivar")} ajuda={x.ajuda("trav_ativar")} ligado={e.trav_ativar}
          mudar={(trav_ativar) => mudar(trav_ativar
            ? { trav_ativar, travamentos: e.travamentos ?? [meioDaAltura(e.L)] } : { trav_ativar })} />
        {!e.trav_ativar && <Interruptor rotulo={x.rotulo("mesmoL")} ajuda={x.ajuda("mesmo_L")} ligado={e.mesmo_L}
          mudar={(mesmo_L) => mudar(mesmo_L ? { mesmo_L } : { mesmo_L, Lx: e.Lx ?? e.L, Ly: e.Ly ?? e.L })} />}
      </div>
    </div>
    {e.trav_ativar && <TabelaDeTravamentos linhas={e.travamentos ?? []} mudar={(travamentos) => mudar({ travamentos })} />}
    {!e.trav_ativar && !e.mesmo_L && <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("Lx")} ajuda={x.ajuda("Lx")} valor={e.Lx ?? e.L} minimo={0.001} passo={100}
        mudar={(Lx) => mudar({ Lx })} />
      <CampoNumero rotulo={x.rotulo("Ly")} ajuda={x.ajuda("Ly")} valor={e.Ly ?? e.L} minimo={0.001} passo={100}
        mudar={(Ly) => mudar({ Ly })} />
    </div>}
    <Interruptor rotulo={x.rotulo("kRecomendado")} ajuda={x.ajuda("k_recomendado")} ligado={e.k_recomendado}
      mudar={(k_recomendado) => mudar({ k_recomendado })} />
    <div className="grid gap-3">
      {(["x", "y"] as const).map((eixo) => <div key={eixo} className="grid content-start gap-3">
        <CampoEscolha rotulo={x.rotulo("apoio", { eixo })} ajuda={x.ajuda(`apoio_${eixo}`)} valor={apoioDe(eixo)}
          mudar={(apoio) => mudar(eixo === "x" ? { apoio_x: apoio } : { apoio_y: apoio })}
          opcoes={[...catalogo.apoios.map((a) => a.rotulo), catalogo.apoio_manual].map((v) => [v, x.opt(v)])} />
        {apoioDe(eixo) === catalogo.apoio_manual && <CampoNumero rotulo={x.rotulo("kManual", { eixo })}
          ajuda={x.ajuda(`K${eixo}_manual`)} valor={kDe(eixo)} minimo={0.01} passo={0.05}
          mudar={(k) => mudar(eixo === "x" ? { kx_manual: k } : { ky_manual: k })} />}
      </div>)}
    </div>
    {e.trav_ativar && c && <Trechos c={c} />}
    {c && <p className="text-muted"><TextoMarcado texto={x.c("kl", {
      kx: formato(c.kx, 2), lx: formato(c.Lx_mm, 0), klx: formato(c.kx * c.Lx_mm, 0),
      ky: formato(c.ky, 2), ly: formato(c.Ly_mm, 0), kly: formato(c.ky * c.Ly_mm, 0),
      origem: x.c(e.k_recomendado ? "klRecommended" : "klTheoretical"), trecho: e.trav_ativar ? x.c("klSegment") : "",
    })} /></p>}
    {planos.length > 0 && <>
      <Interruptor rotulo={x.rotulo("segundaOrdem")} ajuda={x.ajuda("segunda_ordem")} ligado={e.segunda_ordem}
        mudar={(segunda_ordem) => mudar({ segunda_ordem })} />
      <p className="text-muted">{x.c("sway", {
        planos: planos.map((eixo) => x.c("swayAbout", { eixo })).join(x.c("swayAnd")),
        efeito: x.c(e.segunda_ordem ? "swaySecondOrder" : "swayFirstOrder"),
      })}</p>
    </>}
    <Interruptor rotulo={x.rotulo("kzAtivar")} ajuda={x.ajuda("kz_ativar")} ligado={e.kz_ativar} mudar={(kz_ativar) => mudar({ kz_ativar })} />
    {e.kz_ativar && <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("Kz")} ajuda={x.ajuda("Kz")} valor={e.Kz} minimo={0.01} passo={0.05} mudar={(Kz) => mudar({ Kz })} />
      <CampoNumero rotulo={x.rotulo("Lz")} ajuda={x.ajuda("Lz")} valor={e.Lz ?? r?.padroes.Lz ?? e.L} minimo={0.001} passo={100}
        mudar={(Lz) => mudar({ Lz })} />
    </div>}
  </GrupoComAjuda>
}

/** Altura que pode ficar vazia: a linha sem altura fica de fora da conta, como na tabela da página. */
function AlturaDoTravamento({ valor, mudar, rotulo }: { valor: number | null; mudar: (v: number | null) => void; rotulo: string }) {
  const [texto, setTexto] = useState(valor == null ? "" : String(valor))
  const [anterior, setAnterior] = useState(valor)
  if (valor !== anterior) {
    setAnterior(valor)
    if ((texto === "" ? null : Number(texto)) !== valor) setTexto(valor == null ? "" : String(valor))
  }
  return <input className={cx(campo, "min-w-24")} type="number" inputMode="decimal" min={0} step={10} value={texto}
    aria-label={rotulo} onChange={(ev) => {
      const digitado = ev.currentTarget.value
      const numero = ev.currentTarget.valueAsNumber
      setTexto(digitado)
      if (digitado === "") mudar(null)
      else if (Number.isFinite(numero)) mudar(numero)
    }} />
}

function TabelaDeTravamentos({ linhas, mudar }: { linhas: Travamento[]; mudar: (linhas: Travamento[]) => void }) {
  const x = useTextos()
  const trocar = (indice: number, parte: Partial<Travamento>) =>
    mudar(linhas.map((linha, j) => j === indice ? { ...linha, ...parte } : linha))
  const cabecalho = (chave: string, ajuda: string) => <th scope="col" className="px-2 py-1 align-bottom font-medium text-muted">
    <span className="inline-flex items-center gap-1">{x.rotulo(chave)}<Ajuda texto={x.ajuda(ajuda)} rotulo={x.rotulo(chave)} /></span>
  </th>
  return <div className="space-y-1.5">
    <div className="overflow-x-auto">
      <table className="w-full text-left" aria-label={x.c("braces")}>
        <thead><tr>
          {cabecalho("travAltura", "trav_altura")}{cabecalho("travX", "trav_x")}{cabecalho("travY", "trav_y")}
          {cabecalho("travQue", "trav_que")}<th scope="col" />
        </tr></thead>
        <tbody>{linhas.map((linha, indice) => {
          const i = indice + 1
          return <tr key={indice} className="border-t border-line">
            <td className="px-2 py-1"><AlturaDoTravamento valor={linha.altura_mm ?? null} rotulo={`${x.rotulo("travAltura")} — ${i}`}
              mudar={(altura_mm) => trocar(indice, { altura_mm })} /></td>
            <td className="px-2 py-1"><input type="checkbox" className="h-3.5 w-3.5 accent-accent" checked={linha.trava_x}
              aria-label={`${x.rotulo("travX")} — ${i}`} onChange={(ev) => trocar(indice, { trava_x: ev.currentTarget.checked })} /></td>
            <td className="px-2 py-1"><input type="checkbox" className="h-3.5 w-3.5 accent-accent" checked={linha.trava_y}
              aria-label={`${x.rotulo("travY")} — ${i}`} onChange={(ev) => trocar(indice, { trava_y: ev.currentTarget.checked })} /></td>
            <td className="px-2 py-1"><input className={cx(campo, "min-w-40")} value={linha.descricao} maxLength={200}
              aria-label={`${x.rotulo("travQue")} — ${i}`} onChange={(ev) => trocar(indice, { descricao: ev.currentTarget.value })} /></td>
            <td className="px-2 py-1"><button type="button" className="rounded p-1 text-muted hover:text-err"
              aria-label={x.c("removeBrace", { i })} onClick={() => mudar(linhas.filter((_, j) => j !== indice))}>
              <X size={13} aria-hidden />
            </button></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <Botao disabled={linhas.length >= 50}
      onClick={() => mudar([...linhas, { altura_mm: null, trava_x: true, trava_y: true, descricao: "" }])}>
      <Plus size={13} />{x.c("addBrace")}
    </Botao>
  </div>
}

/** Os trechos de cada eixo, com o K de cada um e o que governa (`_mostrar_trechos`). */
function Trechos({ c }: { c: Resultado["comprimentos"] }) {
  const x = useTextos()
  const formato = useFormato()
  return <div className="space-y-1.5">
    {c.fora.map((aviso, i) => <Aviso key={i} texto={aviso} />)}
    {c.trechos && <Tabela colunas={[x.c("segments.axis"), x.c("segments.range"), "L (mm)", "K", "K·L (mm)", x.c("segments.how"),
      x.c("segments.governs")]} linhas={c.trechos.map((t) => [
      x.c("segments.axisValue", { eixo: t.eixo }), x.c("segments.rangeValue", { de: formato(t.de_mm, 0), ate: formato(t.ate_mm, 0) }),
      formato(t.comprimento_mm, 0), formato(t.k, 2), formato(t.kl_mm, 0), t.como, t.governa ? x.c("segments.yes") : "",
    ])} />}
    {c.trechos?.some((t) => t.pela_coluna_inteira) && <p className="text-muted">{x.c("segments.wholeColumn")}</p>}
  </div>
}

// ---------------------------------------------------------------------------------------------
// 3.1 Espaçadores da barra composta
// ---------------------------------------------------------------------------------------------

function SecaoEspacadores({ e, mudar, catalogo, r }: Props) {
  const x = useTextos()
  const formato = useFormato()
  const esp = r?.espacadores
  return <GrupoComAjuda fechado titulo={x.c("sec.composta")} ajuda={x.ajuda("sec_composta")}>
    <div className="grid gap-3">
      <CampoEscolha rotulo={x.rotulo("ligacao")} ajuda={x.ajuda("cmp_ligacao")} valor={e.cmp_ligacao}
        mudar={(cmp_ligacao) => mudar({ cmp_ligacao })} opcoes={catalogo.ligacoes.map((v) => [v, x.opt(v)])} />
      <CampoEscolha rotulo={x.rotulo("pontas")} ajuda={x.ajuda("cmp_pontas")} valor={e.cmp_pontas}
        mudar={(cmp_pontas) => mudar({ cmp_pontas })} opcoes={catalogo.pontas.map((v) => [v, x.opt(v)])} />
    </div>
    <Interruptor rotulo={x.rotulo("cmpAuto")} ajuda={x.ajuda("cmp_auto")} ligado={e.cmp_auto} mudar={(cmp_auto) => mudar({ cmp_auto })} />
    {!e.cmp_auto && <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("cmpN")} ajuda={x.ajuda("cmp_n")} valor={e.cmp_n} minimo={catalogo.espacadores_minimos}
        maximo={100} passo={1} mudar={(n) => mudar({ cmp_n: Math.trunc(n) })} />
    </div>}
    {esp && <>
      <div className="flex flex-wrap gap-2">
        <Metrica rotulo={x.c("metric.lmax")} ajuda={x.ajuda("cmp_m_max")} valor={`${formato(esp.espacamento_maximo_mm, 0)} mm`} />
        <Metrica rotulo={x.c("metric.minSpacers")} ajuda={x.ajuda("cmp_m_min")} valor={String(esp.quantidade_minima)} />
        <Metrica rotulo={x.c("metric.ell")} ajuda={x.ajuda("cmp_m_ell")} valor={`${formato(esp.espacamento_mm, 0)} mm`} />
        <Metrica rotulo={x.c("metric.ellR")} ajuda={x.ajuda("cmp_m_esbeltez")}
          valor={`${formato(esp.esbeltez_da_peca, 1)} ≤ ${formato(esp.limite_da_peca, 1)}`} />
        <Metrica rotulo="N_e,m/N_e,o" ajuda={x.ajuda("cmp_m_fator")} valor={formato(esp.fator_de_reducao, 3)} />
      </div>
      <p className="text-muted">{esp.formula_da_reducao}</p>
      {esp.espacamento_sem_reducao_mm != null && esp.fator_de_reducao < 1 && <p className="text-muted">
        {x.c("noReduction", { l: formato(esp.espacamento_sem_reducao_mm, 0) })}
      </p>}
      {!esp.atende_o_limite && <Aviso erro texto={x.c("missingSpacers", {
        q: esp.quantidade, l: formato(esp.espacamento_mm, 0), max: formato(esp.espacamento_maximo_mm, 0), min: esp.quantidade_minima,
      })} />}
      {esp.pede_pontas_rigidas && !esp.pontas_rigidas && <Aviso erro texto={x.c("rigidEnds")} />}
    </>}
  </GrupoComAjuda>
}

// ---------------------------------------------------------------------------------------------
// 4. Esforços solicitantes de cálculo
// ---------------------------------------------------------------------------------------------

function SecaoEsforcos({ e, mudar, catalogo, r }: Props) {
  const x = useTextos()
  const formato = useFormato()
  const carga = r?.carga
  const informarCb = e.cb_modo === catalogo.modos_de_cb[0]
  return <GrupoComAjuda titulo={x.c("sec.esforcos")} ajuda={x.ajuda("sec_4")}>
    <Opcoes rotulo={x.rotulo("modoCarga")} ajuda={x.ajuda("modo_carga")} valor={e.modo_carga} deLado
      mudar={(modo_carga) => mudar({ modo_carga })} opcoes={catalogo.modos_de_carga} nomeDe={x.opt} />
    {e.modo_carga === catalogo.modos_de_carga[0] ? <>
      <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("ng")} ajuda={x.ajuda("ng")} valor={e.ng} minimo={0} passo={5} mudar={(ng) => mudar({ ng })} />
        <CampoEscolha rotulo={x.rotulo("catG")} ajuda={x.ajuda("cat_g")} valor={e.cat_g} mudar={(cat_g) => mudar({ cat_g })}
          opcoes={catalogo.categorias_permanente.map((o) => [o.rotulo, x.opt(o.rotulo)])} />
      </div>
      <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("nq")} ajuda={x.ajuda("nq")} valor={e.nq} minimo={0} passo={5} mudar={(nq) => mudar({ nq })} />
        <CampoEscolha rotulo={x.rotulo("catQ")} ajuda={x.ajuda("cat_q")} valor={e.cat_q} mudar={(cat_q) => mudar({ cat_q })}
          opcoes={catalogo.categorias_variavel.map((o) => [o.rotulo, x.opt(o.rotulo)])} />
      </div>
      {carga && carga.gamma_g != null && carga.gamma_q != null && <p className="text-muted"><TextoMarcado texto={x.c("nsdCaption", {
        gg: formato(carga.gamma_g, 2), ng: formato(carga.permanente_kN ?? 0, 1), gq: formato(carga.gamma_q, 2),
        nq: formato(carga.variavel_kN ?? 0, 1), nsd: formato(carga.N_Sd_kN, 2),
      })} /></p>}
    </> : <div className="grid gap-3">
      <CampoNumero rotulo={x.rotulo("nsd")} ajuda={x.ajuda("nsd")} valor={e.nsd} minimo={0} passo={5} mudar={(nsd) => mudar({ nsd })} />
    </div>}
    <p><TextoMarcado texto={x.c("bending")} /></p>
    <div className="grid gap-3">
      {(["x", "y"] as const).map((eixo) => <CamposDeFlexao key={eixo} eixo={eixo} e={e} mudar={mudar} catalogo={catalogo} />)}
    </div>
    <Expansor titulo={x.c("ltb")}>
      <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("Lb")} ajuda={x.ajuda("Lb")} valor={e.Lb} minimo={0} passo={100} mudar={(Lb) => mudar({ Lb })} />
        <CampoEscolha rotulo={x.rotulo("cbModo")} ajuda={x.ajuda("cb_modo")} valor={e.cb_modo} mudar={(cb_modo) => mudar({ cb_modo })}
          opcoes={catalogo.modos_de_cb.map((v) => [v, x.opt(v)])} />
      </div>
      {informarCb ? <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("cb")} ajuda={x.ajuda("cb")} valor={e.cb} minimo={1} maximo={3} passo={0.05} mudar={(cb) => mudar({ cb })} />
      </div> : <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("cbMmax")} ajuda={x.ajuda("cb_Mmax")} valor={e.cb_Mmax} minimo={0.001} passo={1}
          mudar={(cb_Mmax) => mudar({ cb_Mmax })} />
        <CampoNumero rotulo={x.rotulo("cbMA")} ajuda={x.ajuda("cb_MA")} valor={e.cb_MA} minimo={0} passo={1} mudar={(cb_MA) => mudar({ cb_MA })} />
        <CampoNumero rotulo={x.rotulo("cbMB")} ajuda={x.ajuda("cb_MB")} valor={e.cb_MB} minimo={0} passo={1} mudar={(cb_MB) => mudar({ cb_MB })} />
        <CampoNumero rotulo={x.rotulo("cbMC")} ajuda={x.ajuda("cb_MC")} valor={e.cb_MC} minimo={0} passo={1} mudar={(cb_MC) => mudar({ cb_MC })} />
      </div>}
    </Expansor>
    <Expansor titulo={x.c("enteredMrd")}>
      <div className="grid gap-3">
        {(["x", "y"] as const).map((eixo) => {
          const ativo = eixo === "x" ? e.mrd_x_ativar : e.mrd_y_ativar
          return <div key={eixo} className="grid content-start gap-2">
            <Interruptor rotulo={x.rotulo("mrdAtivar", { eixo })} ajuda={x.ajuda(`mrd_${eixo}_ativar`)} ligado={ativo}
              mudar={(v) => mudar(eixo === "x" ? { mrd_x_ativar: v } : { mrd_y_ativar: v })} />
            {ativo && <CampoNumero rotulo={x.rotulo("mrd", { eixo })} ajuda={x.ajuda(`mrd_${eixo}`)} minimo={0.001} passo={5}
              valor={eixo === "x" ? e.mrd_x : e.mrd_y} mudar={(v) => mudar(eixo === "x" ? { mrd_x: v } : { mrd_y: v })} />}
          </div>
        })}
      </div>
    </Expansor>
  </GrupoComAjuda>
}

function CamposDeFlexao({ eixo, e, mudar, catalogo }: Omit<Props, "r"> & { eixo: "x" | "y" }) {
  const x = useTextos()
  const emX = eixo === "x"
  const diagrama = emX ? e.diag_x : e.diag_y
  return <div className="grid content-start gap-3">
    <CampoNumero rotulo={x.rotulo("momento", { eixo })} ajuda={x.ajuda(emX ? "Mx" : "My")} valor={emX ? e.Mx : e.My} minimo={0}
      passo={1} mudar={(m) => mudar(emX ? { Mx: m } : { My: m })} />
    <CampoNumero rotulo={x.rotulo("excentricidade", { eixo })} ajuda={x.ajuda(emX ? "ex" : "ey")} valor={emX ? e.ex : e.ey}
      minimo={0} passo={1} mudar={(v) => mudar(emX ? { ex: v } : { ey: v })} />
    <CampoEscolha rotulo={x.rotulo("diagrama", { eixo })} ajuda={x.ajuda(`diagrama_${eixo}`)} valor={diagrama}
      mudar={(d) => mudar(emX ? { diag_x: d } : { diag_y: d })} opcoes={catalogo.diagramas.map((v) => [v, x.opt(v)])} />
    {diagrama === catalogo.diagramas[1] && <CampoNumero rotulo={x.rotulo("razao", { eixo })} ajuda={x.ajuda(`razao_${eixo}`)}
      valor={emX ? e.razao_x : e.razao_y} minimo={-1} maximo={1} passo={0.1}
      mudar={(v) => mudar(emX ? { razao_x: v } : { razao_y: v })} />}
  </div>
}

// ---------------------------------------------------------------------------------------------
// 5. Mão-francesa
// ---------------------------------------------------------------------------------------------

function SecaoMaoFrancesa({ e, mudar, catalogo, r }: Props) {
  const x = useTextos()
  const formato = useFormato()
  const apoio = catalogo.apoios.find((a) => a.rotulo === (e.mf_eixo === "x" ? e.apoio_x : e.apoio_y))
  const vinculoDoApoio = apoio?.vinculo_da_mao_francesa
  const mf = r?.mao_francesa
  const excentricidade = (e.mf_eixo === "x" ? e.mf_e_x : e.mf_e_y) ?? (e.mf_eixo === "x" ? r?.padroes.mf_e_x : r?.padroes.mf_e_y) ?? 0
  return <GrupoComAjuda fechado titulo={x.c("sec.maoFrancesa")} ajuda={x.ajuda("sec_5")}>
    <p className="text-muted">{x.c("kneeBraceCaption")}</p>
    <Interruptor rotulo={x.rotulo("mfIncluir")} ajuda={x.ajuda("mf_incluir")} ligado={e.mf_incluir}
      mudar={(mf_incluir) => mudar(mf_incluir
        ? { mf_incluir, mf_altura: Math.min(e.mf_altura ?? Math.min(e.L, 800), e.L) } : { mf_incluir })} />
    {e.mf_incluir && <>
      <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("mfForca")} ajuda={x.ajuda("mf_forca")} valor={e.mf_forca} minimo={0} passo={1}
          mudar={(mf_forca) => mudar({ mf_forca })} />
        <CampoEscolha rotulo={x.rotulo("mfGamma")} ajuda={x.ajuda("mf_gamma")} valor={e.mf_gamma} mudar={(mf_gamma) => mudar({ mf_gamma })}
          opcoes={catalogo.majoracoes_da_mao_francesa.map((o) => [o.rotulo, x.opt(o.rotulo)])} />
        <CampoNumero rotulo={x.rotulo("mfAngulo")} ajuda={x.ajuda("mf_angulo")} valor={e.mf_angulo} minimo={1} maximo={89} passo={5}
          mudar={(mf_angulo) => mudar({ mf_angulo })} />
        <CampoNumero rotulo={x.rotulo("mfAltura")} ajuda={x.ajuda("mf_altura")} valor={Math.min(e.mf_altura ?? Math.min(e.L, 800), e.L)}
          minimo={Math.min(1, e.L)} maximo={e.L} passo={50} mudar={(mf_altura) => mudar({ mf_altura })} />
      </div>
      <div className="grid gap-3">
        <CampoEscolha rotulo={x.rotulo("mfEixo")} ajuda={x.ajuda("mf_eixo")} valor={e.mf_eixo} mudar={(mf_eixo) => mudar({ mf_eixo })}
          opcoes={[["x", "x"], ["y", "y"]]} />
        {vinculoDoApoio
          ? <CampoTexto rotulo={x.rotulo("mfVinculo")} ajuda={x.ajuda("mf_vinculo_do_apoio")} valor={x.opt(vinculoDoApoio)} />
          : <CampoEscolha rotulo={x.rotulo("mfVinculo")} ajuda={x.ajuda("mf_vinculo")} valor={e.mf_vinculo}
            mudar={(mf_vinculo) => mudar({ mf_vinculo })} opcoes={catalogo.vinculos_da_mao_francesa.map((v) => [v, x.opt(v)])} />}
        <CampoNumero rotulo={x.rotulo("mfExc")} ajuda={x.ajuda("mf_exc")} valor={excentricidade} minimo={0} passo={1}
          mudar={(v) => mudar(e.mf_eixo === "x" ? { mf_e_x: v } : { mf_e_y: v })} />
        <Marcador rotulo={x.rotulo("mfSomarV")} ajuda={x.ajuda("mf_somar_v")} marcado={e.mf_somar_v}
          mudar={(mf_somar_v) => mudar({ mf_somar_v })} />
      </div>
      {mf && <>
        <div className="flex flex-wrap gap-2">
          <Metrica rotulo="F_Sd" valor={`${formato(mf.forca_calculo_kN, 2)} kN`}
            ajuda={`${x.ajuda("mf_metrica")} ${x.c("kneeForceHelp", { f: formato(mf.forca_kN, 2), g: formato(mf.gamma, 2) })}`} />
          <Metrica rotulo={x.c("metric.H")} ajuda={x.ajuda("mf_metrica")} valor={`${formato(mf.H_kN, 2)} kN`} />
          <Metrica rotulo={x.c("metric.V")} ajuda={x.ajuda("mf_metrica")} valor={`${formato(mf.V_kN, 2)} kN`} />
          <Metrica rotulo={x.c("metric.kneeMoment", { eixo: mf.eixo })} ajuda={`${x.ajuda("mf_metrica")} ${mf.expressao}`}
            valor={`${formato(mf.momento_kNm, 3)} kN·m`} />
        </div>
        <p className="text-muted">{x.c("kneeMoment", {
          expressao: mf.expressao, H: formato(mf.H_kN, 2), a: formato(mf.altura_no_mm, 0), L: formato(mf.comprimento_mm, 0),
          MH: formato(mf.momento_H_kNm, 3), eixo: mf.eixo,
          ve: mf.momento_excentricidade_kNm > 0 ? x.c("kneeVe", {
            V: formato(mf.V_kN, 2), e: formato(mf.excentricidade_mm, 1), Me: formato(mf.momento_excentricidade_kNm, 3),
          }) : "",
        })}</p>
      </>}
    </>}
  </GrupoComAjuda>
}

// ---------------------------------------------------------------------------------------------
// Desenhos e 6. Critério Anglo
// ---------------------------------------------------------------------------------------------

/** As cotas do desenho da coluna em pé que se editam ali: a altura e o destravado em cada plano. */
function useCotasDaColuna(e: Entrada, mudar: Mudar, catalogo: Catalogo): Partial<Record<Cota, EdicaoNoDesenho>> {
  const x = useTextos()
  const mm = { minimo: 0.001, passo: 100 }
  const plano = (eixo: "x" | "y"): EdicaoNoDesenho => {
    const apoio = eixo === "x" ? e.apoio_x : e.apoio_y
    const campos: EdicaoNoDesenho["campos"] = []
    // Com travamentos informados o destravado sai deles; só o apoio muda aqui.
    if (!e.trav_ativar) campos.push({
      rotulo: x.rotulo(eixo === "x" ? "Lx" : "Ly"), valor: (e.mesmo_L ? null : eixo === "x" ? e.Lx : e.Ly) ?? e.L, ...mm,
      mudar: (v: number) => mudar({
        // O outro plano fica com o comprimento que já tinha.
        mesmo_L: false, ...(eixo === "x"
          ? { Lx: v, Ly: e.mesmo_L ? e.L : (e.Ly ?? e.L) } : { Ly: v, Lx: e.mesmo_L ? e.L : (e.Lx ?? e.L) }),
      }),
    })
    campos.push({
      rotulo: x.rotulo("apoio", { eixo }), valor: apoio,
      opcoes: [...catalogo.apoios.map((a) => a.rotulo), catalogo.apoio_manual].map((v): [string, string] => [v, x.opt(v)]),
      mudar: (v: string) => mudar(eixo === "x" ? { apoio_x: v } : { apoio_y: v }),
    })
    if (apoio === catalogo.apoio_manual) campos.push({
      rotulo: x.rotulo("kManual", { eixo }), valor: eixo === "x" ? e.kx_manual : e.ky_manual, minimo: 0.01, passo: 0.05,
      mudar: (k: number) => mudar(eixo === "x" ? { kx_manual: k } : { ky_manual: k }),
    })
    return { titulo: x.c("swayAbout", { eixo }), casa: () => false, campos }
  }
  return {
    L: {
      titulo: x.rotulo("L"), casa: () => false,
      campos: [{ rotulo: x.rotulo("L"), valor: e.L, ...mm, mudar: (L: number) => mudar(comAltura(e, L)) }],
    },
    x: plano("x"), y: plano("y"),
  }
}

// A altura do nó da mão-francesa não passa do comprimento da coluna (como a página faz).
const comAltura = (e: Entrada, L: number): Partial<Entrada> =>
  ({ L, ...(e.mf_incluir && e.mf_altura != null && e.mf_altura > L ? { mf_altura: L } : {}) })

function Desenhos({ e, mudar, catalogo, calculada, consulta, curvas, vista, setVista }: {
  e: Entrada; mudar: Mudar; catalogo: Catalogo; calculada: Entrada; consulta: Consulta; curvas: Figura[]
  vista: "coluna" | "curva"; setVista: (v: "coluna" | "curva") => void
}) {
  const x = useTextos()
  const { t } = useTranslation()
  const id = useId()
  const desenhos = useQuery({
    queryKey: ["flambagem-de-colunas", "desenhos", consulta.projeto ?? null, calculada], 
    placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/steel/column-buckling/drawings", {
      body: calculada, params: { query: consulta },
    }), "project.readError"),
  })
  const mostrar = curvas.length > 0 ? vista : "coluna"
  const cotas = useCotasDaColuna(e, mudar, catalogo)
  return <section aria-label={x.c("sec.desenhos")} className="flex min-h-72 flex-1 flex-col gap-2">
    <div className="flex flex-wrap items-center gap-3">
      {curvas.length > 0 && <div className="flex gap-1">
        <Botao aria-pressed={mostrar === "coluna"} variante={mostrar === "coluna" ? "primario" : "normal"}
          onClick={() => setVista("coluna")}>{t("screen.drawing")}</Botao>
        <Botao aria-pressed={mostrar === "curva"} variante={mostrar === "curva" ? "primario" : "normal"}
          onClick={() => setVista("curva")}>{x.c("curve")}</Botao>
      </div>}
      {mostrar === "coluna" && <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-muted">{x.rotulo("giro")}</label>
        <Ajuda texto={x.ajuda("giro_secao")} rotulo={x.rotulo("giro")} />
        <input id={id} type="range" min={-180} max={180} step={5} value={e.giro} className="w-40 accent-accent"
          onChange={(ev) => mudar({ giro: ev.currentTarget.valueAsNumber })} />
        <span className="tabular-nums">{e.giro}°</span>
      </div>}
    </div>
    <div className={cx("flex min-h-72 flex-1 items-stretch justify-center gap-3 transition-opacity",
      mostrar === "coluna" && desenhos.isPlaceholderData && "opacity-60")}>
      {mostrar === "curva" ? curvas.map((figura, i) => <FiguraDaColuna key={i} figura={figura} />)
        : desenhos.data && <>
          <FiguraDaColuna figura={desenhos.data.secao} />
          <FiguraDaColuna figura={desenhos.data.coluna} edicoes={cotas} />
        </>}
    </div>
    <ErroProjeto erro={desenhos.error} />
  </section>
}

function SecaoAnglo({ e, mudar, r }: Props) {
  const x = useTextos()
  const anglo = r?.anglo
  return <GrupoComAjuda fechado titulo={x.c("sec.anglo")} ajuda={x.ajuda("sec_6")}>
    {r && (anglo ? <>
      <div className="flex flex-wrap gap-2">
        <Metrica rotulo={x.c("metric.anglo")} ajuda={x.ajuda("anglo_espessura_auto")} valor={`${x.g(anglo.espessura_mm)} mm`} />
      </div>
      <p className="text-muted">{x.c("angloCategory", { categoria: x.opt(anglo.rotulo), minimo: x.g(anglo.minimo_mm) })}</p>
    </> : <p className="text-muted">{x.c("angloNone")}</p>)}
    <Expansor titulo={x.c("angloOther")}>
      <div className="grid gap-3">
        <CampoNumero rotulo={x.rotulo("espChapa")} ajuda={x.ajuda("anglo_chapa")} valor={e.esp_chapa} minimo={0} passo={0.5}
          mudar={(esp_chapa) => mudar({ esp_chapa })} />
        <CampoNumero rotulo={x.rotulo("espCantoneira")} ajuda={x.ajuda("anglo_cantoneira")} valor={e.esp_cantoneira} minimo={0}
          passo={0.5} mudar={(esp_cantoneira) => mudar({ esp_cantoneira })} />
        <CampoNumero rotulo={x.rotulo("espPlaca")} ajuda={x.ajuda("anglo_placa")} valor={e.esp_placa} minimo={0} passo={0.5}
          mudar={(esp_placa) => mudar({ esp_placa })} />
      </div>
    </Expansor>
  </GrupoComAjuda>
}

// ---------------------------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------------------------

function Resultados({ r, e, catalogo }: { r: Resultado; e: Entrada; catalogo: Catalogo }) {
  const x = useTextos()
  const formato = useFormato()
  return <div className="space-y-3">
    <Resumo r={r} e={e} />
    <ListaDeValores titulo={x.rotulo("dadosUsados")} itens={[
      [x.rotulo("norma"), catalogo.normas.find((n) => n.valor === e.norma)?.rotulo ?? e.norma],
      [x.rotulo("tipoSecao"), x.opt(e.tipo_secao)], [x.c("sec.secao"), r.secao.nome],
      ["A (mm²)", formato(r.secao.A, 0)], ["rx (mm)", formato(r.secao.rx, 1)], ["ry (mm)", formato(r.secao.ry, 1)],
      ["Lx (mm)", formato(r.comprimentos.Lx_mm, 0)], ["Ly (mm)", formato(r.comprimentos.Ly_mm, 0)],
      [x.rotulo("E"), formato(e.E, 0)], ["N_Sd (kN)", formato(r.N_Sd_kN, 2)],
    ]} />
    {r.paredes && <Bloco titulo={x.c("walls")} ajuda={x.ajuda("res_paredes")}>
      <TabelaDoMotor tabela={r.paredes} casas={CASAS_PAREDES} rotulo={x.c("walls")} />
      <p className="text-muted">{x.c("wallsCaption")}</p>
    </Bloco>}
    {r.opcoes_de_espacadores && <Bloco titulo={x.c("spacersTable")} ajuda={x.ajuda("res_espacadores")}>
      <TabelaDoMotor tabela={r.opcoes_de_espacadores} casas={CASAS_ESPACADORES} rotulo={x.c("spacersTable")} />
      <p className="text-muted">{x.c("spacersCaption")}</p>
    </Bloco>}
    {r.travamentos_exigidos.length > 0 && <Bloco titulo={x.c("bracing")} ajuda={x.ajuda("res_travamentos")}>
      <Tabela rotulo={x.c("bracing")} colunas={["eixo", "n", "L", "F", "S"].map((c) => x.c(`bracingCol.${c}`))}
        linhas={r.travamentos_exigidos.map((l) => [x.c("bracingAxis", { eixo: l.eixo }), l.travamentos, l.maior_trecho_mm,
          formato(l.forca_kN, 2), formato(l.rigidez_kN_mm, 3)])} />
      <p className="text-muted">{x.c("bracingCaption")}</p>
    </Bloco>}
  </div>
}

function Resumo({ r, e }: { r: Resultado; e: Entrada }) {
  const x = useTextos()
  const formato = useFormato()
  const status = useStatus()
  const percentual = usePercentual()
  const comp = r.compressao
  // `_fmt` da página: sem valor, "—"; infinito, "∞" (sem unidade).
  const fmt = (valor: Numero, casas = 3, unidade = "") =>
    valor == null ? "—" : typeof valor === "string" ? valor : `${formato(valor, casas)}${unidade}`
  const selo = x.c("statusBadge", { status: status(r.status) })
  return <Bloco titulo={x.c("summary")} ajuda={x.ajuda("res_resumo")}>
    <div className="flex items-center gap-1.5">
      <span className={cx("rounded border border-current px-2 py-0.5 font-semibold", corDoStatus(r.status))}>{selo}</span>
      <Ajuda texto={x.ajuda("res_status")} rotulo={selo} />
    </div>
    <div className="flex flex-wrap gap-2">
      <Metrica rotulo={x.c("metric.utilization")} ajuda={x.ajuda("res_aproveitamento")} valor={percentual(r.aproveitamento_maximo)} />
      {comp && <Metrica rotulo="N_c,Rd" ajuda={x.ajuda("res_nc")} valor={`${formato(comp.Nc_Rd, 2)} kN`} />}
      <Metrica rotulo="N_Sd" ajuda={x.ajuda("res_nsd")} valor={`${formato(r.N_Sd_kN, 2)} kN`} />
    </div>
    <div className="flex flex-wrap gap-2">
      <Metrica rotulo="λx = Kx·Lx/rx" ajuda={x.ajuda("res_lx")} valor={formato(r.lambda_x, 1)} />
      <Metrica rotulo="λy = Ky·Ly/ry" ajuda={x.ajuda("res_ly")} valor={formato(r.lambda_y, 1)} />
      {comp && <>
        <Metrica rotulo={x.c("metric.ne")} ajuda={`${x.ajuda("res_ne")}\n\n${x.c("governingMode", { modo: comp.modo })}`}
          valor={`${formato(comp.Ne, 1)} kN`} />
        <Metrica rotulo="χ" ajuda={x.ajuda("res_chi")} valor={formato(comp.chi, 3)} />
        <Metrica rotulo={e.norma === NBR2008 ? "Q = Q_s·Q_a" : "A_ef/A_g"} ajuda={x.ajuda("res_q")} valor={formato(comp.Q, 3)} />
      </>}
      {r.espacadores && r.espacadores_adotados != null && <Metrica rotulo={x.c("metric.spacers")} ajuda={x.ajuda("res_n_espacadores")}
        valor={x.c("spacersValue", { q: r.espacadores.quantidade, l: formato(r.espacadores.espacamento_mm, 0) })} />}
    </div>
    {r.flexao.length > 0 && <div className="flex flex-wrap gap-2">
      {r.flexao.map((f) => <Fragment key={f.eixo}>
        <Metrica rotulo={x.c("metric.b1", { eixo: f.eixo })} ajuda={x.ajuda("res_b1")} valor={fmt(f.b1)} />
        {f.b2 !== 1 && <Metrica rotulo={x.c("metric.b2", { eixo: f.eixo })} ajuda={x.ajuda("res_b2")} valor={fmt(f.b2)} />}
        <Metrica rotulo={x.c("metric.amplified", { eixo: f.eixo })} ajuda={x.ajuda("res_b1")} valor={fmt(f.amplificado_kNm, 3, " kN·m")} />
        <Metrica rotulo={x.c("metric.mrd", { eixo: f.eixo })} ajuda={x.ajuda("res_mrd")}
          valor={fmt(f.mrd_kNm, 3, f.da_norma ? " kN·m" : ` kN·m ${x.c("entered")}`)} />
      </Fragment>)}
      {r.indice_interacao != null && <Metrica rotulo={x.c("metric.interaction")} ajuda={x.ajuda("res_interacao")}
        valor={fmt(r.indice_interacao)} />}
    </div>}
    <p><TextoMarcado texto={x.c("governs", { governante: r.governante })} /></p>
  </Bloco>
}

function CompararNormas({ e, consulta }: { e: Entrada; consulta: Consulta }) {
  const x = useTextos()
  const formato = useFormato()
  const status = useStatus()
  const ver = useSessao((s) => s.comparacao)
  const setVer = useSessao((s) => s.verComparacao)
  const comparacao = useQuery({
    queryKey: ["flambagem-de-colunas", "normas", consulta.projeto ?? null, e], enabled: ver,
    placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/steel/column-buckling/compare", { body: e, params: { query: consulta } }),
      "project.readError"),
  })
  const n = (valor: number | null | undefined, casas: number) => valor == null ? "—" : formato(valor, casas)
  return <>
    <Dica texto={rico(x.ajuda("btn_comparar"))}>
      <Botao className="w-full justify-center" aria-pressed={ver} onClick={() => setVer(!ver)}>
        <ArrowLeftRight size={13} />{x.c("compare")}
      </Botao>
    </Dica>
    {ver && comparacao.data && <section aria-label={x.c("compareTitle")}
      className={cx("space-y-1.5 rounded border border-line p-3", comparacao.isPlaceholderData && "opacity-60")}>
      <p className="font-semibold">{x.c("compareTitle")}</p>
      <Tabela rotulo={x.c("compareTitle")} colunas={[x.c("compareCol.norma"), x.c("compareCol.status"), x.c("compareCol.aproveitamento"),
        x.c("compareCol.governa"), "N_c,Rd (kN)", x.c("compareCol.q"), "χ", "M_x,Rd (kN·m)", "M_y,Rd (kN·m)",
        x.c("compareCol.interacao"), x.c("compareCol.observacao")]}
      linhas={comparacao.data.map((item) => [
        item.rotulo, <span className={corDoStatus(item.status)}>{status(item.status)}</span>,
        n(item.aproveitamento_max == null ? null : 100 * item.aproveitamento_max, 0), item.governante, n(item.Nc_Rd_kN, 1),
        n(item.fator_Q, 3), n(item.chi, 3), n(item.MRd_x_kNm, 1), n(item.MRd_y_kNm, 1), n(item.indice_interacao, 3), item.erro,
      ])} />
      <p className="text-muted">{x.c("compareCaption")}</p>
    </section>}
    {ver && <ErroProjeto erro={comparacao.error} />}
  </>
}

function Regras({ e, catalogo }: { e: Entrada; catalogo: Catalogo }) {
  const x = useTextos()
  const textos = catalogo.textos
  const lista = (itens: ReactNode[]) => <ul className="list-disc space-y-0.5 pl-5">{itens.map((item, i) => <li key={i}>{item}</li>)}</ul>
  const primeiraMaiuscula = (texto: string) => texto.slice(0, 1).toUpperCase() + texto.slice(1)
  return <>
    <Bloco titulo={x.c("rules")} ajuda={x.ajuda("res_regras")}>
      <p className="font-semibold">{x.c("rulesB1")}</p>
      {lista(textos.regras_b1.map((regra) => <TextoMarcado texto={regra} />))}
      <p className="font-semibold">{x.c("rulesLtb")}</p>
      {lista(Object.entries(textos.explicacao_flt).map(([norma, texto]) => norma === e.norma
        ? <strong>{texto}</strong> : <TextoMarcado texto={texto} />))}
      <p className="text-muted">{x.c("rulesLtbCaption")}</p>
      {e.tipo_secao === TIPO.composta && <>
        <p className="font-semibold">{x.c("rulesComposite")}</p>
        {lista(textos.regras_composta.map((regra) => <TextoMarcado texto={regra} />))}
      </>}
      <p className="font-semibold">{x.c("rulesAnglo")}</p>
      {lista(textos.espessuras_anglo.map((item) => `${primeiraMaiuscula(x.opt(item.rotulo))}: ${x.g(item.minimo_mm)} mm`))}
    </Bloco>
    {e.norma === NBR2008 && <Expansor titulo={x.c("checked2008")}>
      {lista(textos.conferidos_nbr8800_2008.map((item) => <TextoMarcado texto={item} />))}
    </Expansor>}
  </>
}

function Cenarios({ atual }: { atual: Cenario }) {
  const x = useTextos()
  const formato = useFormato()
  const status = useStatus()
  const percentual = usePercentual()
  const cenarios = useSessao((s) => s.cenarios)
  const fixar = useSessao((s) => s.fixar)
  const limpar = useSessao((s) => s.limpar)
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <Dica texto={x.c("pinHelp", { max: MAX_CENARIOS })}>
        <Botao onClick={() => fixar(atual)}><Pin size={13} />{x.c("pin")}</Botao>
      </Dica>
      {cenarios.length > 0 && <Dica texto={x.c("clearHelp")}>
        <Botao onClick={limpar}><Eraser size={13} />{x.c("clearScenarios")}</Botao>
      </Dica>}
    </div>
    {cenarios.length > 0 && <>
      <p className="text-muted">{x.c("scenariosCaption", { n: cenarios.length, max: MAX_CENARIOS })}</p>
      <Tabela rotulo={x.c("scenarios")} colunas={[x.c("scenarioCol.cenario"), x.c("scenarioCol.secao"), x.c("scenarioCol.norma"),
        "Lx (mm)", "Ly (mm)", x.c("scenarioCol.status"), x.c("scenarioCol.aproveitamento"), "N_c,Rd (kN)", x.c("scenarioCol.governa")]}
      linhas={cenarios.map((c, i) => [`#${i + 1}`, c.secao, c.norma, formato(c.lx, 0), formato(c.ly, 0),
        <span className={corDoStatus(c.status)}>{status(c.status)}</span>, percentual(c.aproveitamento),
        c.ncrd == null ? "—" : formato(c.ncrd, 2), c.governa])} />
    </>}
  </div>
}

/** "Verificar a barra de travamento": abre a Contenção lateral já com N_Sd, o maior trecho e o
 * número de travamentos (o que o original deixa na sessão antes do `switch_page`). */
function BotaoDaContencao({ contencao }: { contencao: NonNullable<Resultado["contencao"]> }) {
  const x = useTextos()
  const irPara = useEstacao((s) => s.irPara)
  return <Botao title={x.ajuda("btn_travamento")} onClick={() => {
    usePreenchimento.getState().preencher("contencao_lateral", { ...contencao })
    irPara("ferramenta:metalica/contencao_lateral")
  }}><Fence size={13} />{x.c("bracingButton")}</Botao>
}
