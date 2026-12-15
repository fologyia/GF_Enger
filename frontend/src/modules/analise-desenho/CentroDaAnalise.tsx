import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FilePlus, FolderOpen, PencilRuler, Ruler, Save, Shapes, Trash2 } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useLarguraDoPainel } from "@/components/LarguraDoPainel"
import { Botao, Linha, Secao, Vazio } from "@/components/ui"
import { SemDocumento } from "@/modules/plataforma/SemDocumento"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"
import {
  abrirFundoDeEsboco, avaliarDesenho, baixarRelatorioDoDesenho, colarFundo, criarDocumento,
  camadasDoDxfNaAnalise, fontesDaAnalise, gravarDocumento, importarFundo, limiteDoEsboco, marcaNoMontador, obterDocumento,
} from "@/services/api"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import { figurasDoWord } from "./figuraNoWord"
import { DesenhoDaPeca } from "./figuras"
import { marcasNoFundoNovo } from "./lib/fundo"
import { comValor } from "./lib/marca"
import { acharVariante, type Familia, FichaDaPeca, OQueEIsto, PuxarDeEstruturas, type Variante, VinculosDaMarca } from "./PecaDaMarca"
import { PranchetaDeAnalise } from "./Prancheta"
import type { DadosDaPrancheta, EventosDaPrancheta } from "./prancheta/analise.js"

type Marca = components["schemas"]["Marca"]
type Analisada = components["schemas"]["MarcaAnalisada"]
type FundoImportado = components["schemas"]["FundoImportado"]
type Pedido = components["schemas"]["PedidoDeAnalise"]
type Estado = { fundo: Pedido["fundo"]; escala: number | null; marcas: Marca[] }
type Rascunho = { versao: number; estado: Estado; alterado: boolean }

const VAZIO: Estado = { fundo: null, escala: null, marcas: [] }
const FORMATO = "gbenger-studio/analise-desenho/v1"
/**
 * Correção do defeito 7 (parte 2): quem muda as marcas por fora (fundo novo, seleção pela lista,
 * exclusão) soma 1.000.000 à versão. A prancheta soma 1 a cada edição dela; com ``+ 1`` uma edição
 * que ainda não tinha chegado aqui empatava com a troca e a troca era ignorada.
 */
const POR_FORA = 1_000_000
const CAMPO = "w-full rounded border border-line bg-surface px-2 py-1.5 text-[12px]"

function letrasDoFundo(fundo: Pedido["fundo"]) {
  return Object.fromEntries((fundo?.medidas ?? []).flatMap((m) =>
    m.letra && typeof m.nome === "string" && typeof m.valor === "number" ? [[m.nome, m.valor]] : [],
  )) as Record<string, number>
}

export function CentroDaAnalise() {
  const { t } = useTranslation()
  const { abas, abaAtiva, projetoId, abrirAba } = useEstacao()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const aba = abas.find((a) => a.documentoId === abaAtiva && a.tipo === "drawing")
  const criar = useMutation({
    mutationFn: (id: string) => criarDocumento(id, "drawing", "Análise sobre desenho"),
    onSuccess: (doc) => {
      abrirAba({ documentoId: doc.id, tipo: "drawing", nome: doc.nome, projetoId: doc.projeto_id })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!aba) {
    return <SemDocumento titulo={t("drawing.noneOpen")} descricao={t("drawing.intro")} tipos={["drawing"]}
      icone={PencilRuler} rotuloDaLista={t("drawing.projectList")} listaVazia={t("drawing.noneInProject")}
      novo={{ rotulo: t("drawing.newDocument"), criar: () => projetoId && criar.mutate(projetoId), pendente: criar.isPending }} />
  }
  return <Analise key={aba.documentoId} documento={aba.documentoId} criando={criar.isPending} aoCriar={() => criar.mutate(aba.projetoId)} />
}

function Analise({ documento, criando, aoCriar }: { documento: string; criando: boolean; aoCriar: () => void }) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const chave = ["rascunho-da-analise", documento]
  const rascunho = useQuery({
    queryKey: chave, staleTime: Infinity, gcTime: Infinity,
    queryFn: async (): Promise<Rascunho> => {
      const doc = await obterDocumento(documento)
      const salvo = doc.conteudo as { formato?: string; estado?: Partial<Estado> }
      return { versao: doc.versao, estado: salvo.formato === FORMATO ? { ...VAZIO, ...salvo.estado } : VAZIO, alterado: false }
    },
  })
  const [versaoDaVista, definirVersaoDaVista] = useState(0)
  const [ajuste, definirAjuste] = useState(0)
  const largura = useLarguraDoPainel("analise", 320)
  const [selecionada, selecionar] = useState<string | null>(null)
  /** "O que é isto?" aberto para a marca (nova ou trocando a peça) e a ficha da peça com as cotas. */
  const [perguntar, definirPerguntar] = useState<string | null>(null)
  const [ficha, definirFicha] = useState<string | null>(null)
  const [pedido, definirPedido] = useState<DadosDaPrancheta["pedido"]>(null)
  const numeroDoPedido = useRef(0)
  const arquivo = useRef<HTMLInputElement>(null)
  const [pdf, definirPdf] = useState<{ arquivo: File; paginas: number; pagina: number } | null>(null)
  const [dxf, definirDxf] = useState<{ arquivo: File; camadas: string[]; marcadas: string[]; maximo?: number } | null>(null)
  const fontes = useQuery({ queryKey: ["fontes-da-analise"], queryFn: fontesDaAnalise })
  const estado = rascunho.data?.estado ?? VAZIO
  const { fundo, escala, marcas } = estado
  const fundoDaConta = fundo?.tipo === "esboco" ? { ...fundo, curvas: [] } : null
  const consulta = useQuery({
    queryKey: ["conta-da-analise", documento, marcas, fundoDaConta],
    queryFn: ({ signal }) => avaliarDesenho({ marcas, fundo: fundoDaConta }, signal),
    enabled: marcas.length > 0,
    placeholderData: (anterior) => anterior,
  })
  const resultados = new Map((consulta.data ?? []).map((a) => [a.marca.id, a]))
  const { abrirAba, abas } = useEstacao()
  const projetoDaAnalise = abas.find((a) => a.documentoId === documento)?.projetoId
  // "Abrir no Montador" (``_abrir_no_montador``). O original sobrescrevia a montagem aberta; aqui
  // a marca vira uma montagem nova no projeto, e o trabalho em andamento fica como estava.
  const levar = useMutation({
    mutationFn: async (marca: Marca) => {
      const levado = await marcaNoMontador({ marcas, fundo: fundoDaConta, marca: marca.id })
      const doc = await criarDocumento(projetoDaAnalise!, "formula", `Montagem — ${marca.nome || levado.modelo}`)
      abrirAba({ documentoId: doc.id, tipo: "formula", nome: doc.nome, projetoId: doc.projeto_id })
      await useFormulas.getState().carregar(doc.id)
      await useFormulas.getState().executar(doc.id, [{
        acao: "abrir_com_valores", nome: levado.modelo, valores: levado.valores, chave: levado.alvo,
        valor: levado.adotado ?? null,
      }], { historia: false })
      useFormulas.getState().definirOrigem(doc.id, { analise: documento, marca: marca.id, nome: marca.nome || levado.modelo })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  const atual = marcas.find((m) => m.id === selecionada)
  const selecionadaCalculada = selecionada ? resultados.get(selecionada) : undefined
  const emEdicao = atual && (!atual.analise || atual.analise === selecionadaCalculada?.marca.analise)
    ? selecionadaCalculada : undefined

  function mudar(alterar: (atual: Estado) => Estado) {
    consultas.setQueryData<Rascunho>(chave, (atual) => {
      if (!atual) return atual
      const novo = alterar(atual.estado)
      const igual = novo.fundo === atual.estado.fundo && novo.escala === atual.estado.escala
        && JSON.stringify(novo.marcas) === JSON.stringify(atual.estado.marcas)
      return igual ? atual : { ...atual, estado: novo, alterado: true }
    })
  }

  const salvar = useMutation({
    mutationFn: async () => {
      const atual = consultas.getQueryData<Rascunho>(chave)
      if (!atual) throw new Error(t("drawing.openingError"))
      const salvo = await gravarDocumento(documento, atual.versao, { formato: FORMATO, estado: atual.estado })
      consultas.setQueryData<Rascunho>(chave, (depois) => depois && ({
        ...depois, versao: salvo.versao, alterado: depois.estado !== atual.estado,
      }))
    },
    onSuccess: () => avisar("ok", t("drawing.saved")),
    onError: (erro) => avisar("erro", erro.message),
  })

  function trocarFundo(importado: FundoImportado) {
    mudar((atual) => ({
      ...atual, fundo: importado.fundo, escala: importado.escala ?? null,
      marcas: marcasNoFundoNovo(atual.marcas, atual.fundo, importado.fundo),
    }))
    definirPedido(null)
    definirVersaoDaVista((n) => n + POR_FORA)
    definirAjuste((n) => n + 1)
  }

  const abrir = useMutation({
    mutationFn: ({ arquivo, pagina, camadas }: { arquivo: File; pagina?: number; camadas?: string[] }) =>
      importarFundo(arquivo, pagina, camadas),
    onSuccess: (importado, entrada) => {
      trocarFundo(importado)
      definirPdf(importado.paginas && importado.pagina
        ? { arquivo: entrada.arquivo, paginas: importado.paginas, pagina: importado.pagina } : null)
      definirDxf(importado.camadas.length
        ? { arquivo: entrada.arquivo, camadas: importado.camadas, marcadas: importado.usadas } : null)
    },
    onError: async (erro, entrada) => {
      avisar("erro", erro.message)
      // DXF recusado (curvas demais): oferece as camadas para abrir só as da peça.
      if (!/\.dxf$/i.test(entrada.arquivo.name)) return
      try {
        const lidas = await camadasDoDxfNaAnalise(entrada.arquivo)
        definirDxf({ arquivo: entrada.arquivo, camadas: lidas.camadas, marcadas: entrada.camadas ?? lidas.camadas, maximo: lidas.maximo_de_curvas })
      } catch { definirDxf(null) }
    },
  })
  const daBiblioteca = useMutation({
    mutationFn: (entrada: { nome: string; letras?: Record<string, number> }) => abrirFundoDeEsboco(entrada.nome, entrada.letras),
    onSuccess: (importado, entrada) => {
      if (entrada.letras) mudar((atual) => ({ ...atual, fundo: importado.fundo }))
      else trocarFundo(importado)
      definirPdf(null)
      definirDxf(null)
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  const colar = useMutation({
    mutationFn: colarFundo,
    onSuccess: (importado) => { trocarFundo(importado); definirPdf(null); definirDxf(null) },
    onError: (erro) => avisar("erro", erro.message),
  })
  const word = useMutation({
    mutationFn: async () => {
      // A figura de cada peça, com as cotas, sai daqui, das contas mais novas; se não sair, o
      // Word vai sem ela.
      let figuras: Record<string, string> = {}
      try {
        figuras = await figurasDoWord(await avaliarDesenho({ marcas, fundo: fundoDaConta }))
      } catch {
        avisar("alerta", "As figuras das peças não puderam ser desenhadas: o Word sai sem elas.")
      }
      return baixarRelatorioDoDesenho({ ...estado, figuras })
    },
    onSuccess: (blob) => {
      const link = window.document.createElement("a")
      link.href = URL.createObjectURL(blob)
      link.download = "analise-sobre-desenho.docx"
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  function alterarMarca(id: string, alterar: (marca: Marca) => Marca) {
    mudar((atual) => ({ ...atual, marcas: atual.marcas.map((m) => {
      if (m.id !== id) return m
      const calculada = resultados.get(id)?.marca
      const base = !m.alvo && calculada && (!m.analise || m.analise === calculada.analise)
        ? { ...calculada, x: m.x, y: m.y, nome: m.nome ?? calculada.nome, nota: m.nota ?? calculada.nota }
        : m
      return alterar(base)
    }) }))
  }

  function redesenhar(letra: string, valor: number) {
    if (fundo?.secao && valor > 0 && !daBiblioteca.isPending) {
      daBiblioteca.mutate({ nome: fundo.secao, letras: { ...letrasDoFundo(fundo), [letra]: valor } })
    }
  }

  function aoEvento<K extends keyof EventosDaPrancheta>(evento: K, dados: EventosDaPrancheta[K]) {
    if (evento === "edicao") {
      const e = dados as EventosDaPrancheta["edicao"]
      const novas = e.marcas.filter((m) => !marcas.some((a) => a.id === m.id))
      if (novas.length === 1 && fontes.data?.familias?.length) definirPerguntar(novas[0]!.id)
      selecionar(e.selecionada)
      definirVersaoDaVista(e.versao)
      mudar((atual) => ({
        ...atual, escala: e.escala,
        marcas: e.marcas.map((m) => ({
          ...(atual.marcas.find((a) => a.id === m.id) ?? { nome: "", alvo: "", conferir: false, nota: "", variante: "" }), ...m,
        })),
      }))
    } else if (evento === "medida") {
      const e = dados as EventosDaPrancheta["medida"]
      definirPedido(null)
      if (!e.cancelar && e.id && e.chave && e.valor != null) {
        const { id, chave, valor } = e
        alterarMarca(id, (m) => comValor(m, chave, valor))
      }
    } else {
      colar.mutate((dados as EventosDaPrancheta["colar"]).imagem)
    }
  }

  const familias: Familia[] = fontes.data?.familias ?? []
  function escolherPeca(id: string, variante: Variante) {
    alterarMarca(id, (m) => ({ ...m, variante: variante.id, analise: variante.modelo, alvo: "", valores: {}, ligacoes: {}, conferir: false }))
    definirPerguntar(null)
    selecionar(id)
    definirVersaoDaVista((n) => n + POR_FORA)
    definirFicha(id)
  }
  function soNota(id: string) {
    alterarMarca(id, (m) => ({ ...m, variante: "", analise: fontes.data?.nota ?? m.analise, alvo: "", valores: {}, ligacoes: {}, conferir: false }))
    definirPerguntar(null)
  }
  const peca = emEdicao ? acharVariante(familias, emEdicao.marca.variante) : null
  const marcaPerguntada = marcas.find((m) => m.id === perguntar)

  if (!rascunho.data) return <Vazio titulo={t(rascunho.isError ? "drawing.failed" : "drawing.opening")}>{rascunho.error?.message}</Vazio>

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel p-1.5">
        <Botao disabled={criando} onClick={aoCriar}><FilePlus size={14} /> {t("drawing.new")}</Botao>
        <input hidden ref={arquivo} type="file" aria-label={t("drawing.backgroundFile")} accept="image/*,.pdf,.dxf" onChange={(e) => {
          const arquivo = e.currentTarget.files?.[0]
          if (arquivo) abrir.mutate({ arquivo })
          e.currentTarget.value = ""
        }} />
        <Botao disabled={abrir.isPending} onClick={() => arquivo.current?.click()}><FolderOpen size={14} /> {t("drawing.openBackground")}</Botao>
        {fundo && <span className="max-w-48 truncate px-1 text-[11px] text-muted" title={fundo.nome}>{fundo.nome}</span>}
        {pdf && <label className="text-[12px]">{t("drawing.page")} <select aria-label={t("drawing.pdfPage")} value={pdf.pagina}
          disabled={abrir.isPending} onChange={(e) => abrir.mutate({ arquivo: pdf.arquivo, pagina: Number(e.target.value) })}>
          {Array.from({ length: pdf.paginas }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
        </select></label>}
        {dxf && dxf.camadas.length > 0 && <details className="relative text-[12px]" data-testid="camadas-do-dxf">
          <summary className="cursor-pointer px-1">{t("drawing.layers", { selected: dxf.marcadas.length, total: dxf.camadas.length })}</summary>
          <div className="absolute z-10 mt-1 max-h-72 w-64 overflow-y-auto rounded border border-line bg-panel p-2 shadow">
            {dxf.maximo && <p className="mb-1 text-muted">{t("drawing.layerLimit", { count: dxf.maximo })}</p>}
            {dxf.camadas.map((camada) => <label key={camada} className="flex items-center gap-1">
              <input type="checkbox" checked={dxf.marcadas.includes(camada)} onChange={(e) => {
                const marcadas = e.currentTarget.checked ? [...dxf.marcadas, camada] : dxf.marcadas.filter((c) => c !== camada)
                definirDxf({ ...dxf, marcadas: dxf.camadas.filter((c) => marcadas.includes(c)) })
              }} />{camada}
            </label>)}
            <Botao className="mt-1" disabled={!dxf.marcadas.length || abrir.isPending}
              onClick={() => abrir.mutate({ arquivo: dxf.arquivo, camadas: dxf.marcadas })}>{t("drawing.openLayers")}</Botao>
          </div>
        </details>}
        {!!fontes.data?.esbocos.length && <select aria-label={t("drawing.savedSectionAsBackground")} className="h-7 rounded border border-line bg-surface px-1 text-[12px]"
          value="" disabled={daBiblioteca.isPending} onChange={(e) => daBiblioteca.mutate({ nome: e.target.value })}>
          <option value="" disabled>{t("drawing.savedSection")}</option>
          {fontes.data.esbocos.map((e) => <option key={e}>{e}</option>)}
        </select>}
        <Botao disabled={!marcas.length || word.isPending} onClick={() => word.mutate()}><Download size={14} /> Word</Botao>
        <Botao className="ml-auto" disabled={!rascunho.data.alterado || salvar.isPending} onClick={() => salvar.mutate()}><Save size={14} /> {t("drawing.save")}</Botao>
      </div>
      <div className="relative grid min-h-0 flex-1" style={{ gridTemplateColumns: `minmax(0,1fr) ${largura.largura}px` }}>
        <div className="flex min-h-0 min-w-0 flex-col p-2">
          <PranchetaDeAnalise aoEvento={aoEvento} dados={{
            fundo: fundo ?? null, escala, versao: versaoDaVista, ajustar: ajuste, selecionada, pedido,
            marcas: marcas.map((m, i) => ({ id: m.id, x: m.x, y: m.y, numero: i + 1,
              rotulo: resultados.get(m.id)?.rotulo ?? m.nome ?? t("drawing.mark", { number: i + 1 }),
              situacao: resultados.get(m.id)?.resultado.situacao ?? "falta" })),
          }} />
        </div>
        <aside className="min-h-0 overflow-y-auto border-l border-line bg-panel" aria-label={t("drawing.analysisMarks")}>
          {fundo?.tipo === "esboco" && <details className="border-b border-line px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-semibold">{t("drawing.backgroundVariables")}</summary>
            {Object.entries(letrasDoFundo(fundo)).map(([letra, valor]) => <CampoDeValor key={letra} rotulo={t("drawing.sketchVariable", { name: letra })}
              valor={valor} unidade="mm" desabilitado={daBiblioteca.isPending} aoConfirmar={(v) => { if (v != null) redesenhar(letra, v) }} />)}
          </details>}
          <Secao titulo={t("drawing.marks")}>
            {!marcas.length && <p className="text-[12px] text-muted">{t("drawing.placeMark")}</p>}
            <ul>{marcas.map((m, i) => (
              <li key={m.id}><Botao variante={m.id === selecionada ? "normal" : "fantasma"} className="h-auto min-h-7 w-full justify-start text-left"
                onClick={() => { selecionar(m.id); definirVersaoDaVista((n) => n + POR_FORA) }}>
                {resultados.get(m.id)?.rotulo ?? t("drawing.mark", { number: i + 1 })}
              </Botao></li>
            ))}</ul>
          </Secao>
          {consulta.isError && <p role="alert" className="p-3 text-[12px] text-err">{consulta.error.message}</p>}
          {emEdicao && fontes.data && <InspetorDaMarca
            key={`${emEdicao.marca.id}:${emEdicao.marca.analise}`} analisada={emEdicao} peca={peca}
            abrirFicha={() => definirFicha(emEdicao.marca.id)} escolherPeca={() => definirPerguntar(emEdicao.marca.id)}
            analises={fontes.data.analises} nota={fontes.data.nota} fundo={fundo}
            alterar={(mudar) => alterarMarca(emEdicao.marca.id, mudar)}
            apagar={() => {
              mudar((atual) => ({ ...atual, marcas: atual.marcas.filter((m) => m.id !== emEdicao.marca.id) }))
              selecionar(null); definirPedido(null); definirVersaoDaVista((n) => n + POR_FORA)
            }}
            medir={(chave, texto) => definirPedido({ n: ++numeroDoPedido.current, id: emEdicao.marca.id, chave, texto })}
            levar={() => levar.mutate(emEdicao.marca)} levando={levar.isPending}
          />}
          {emEdicao && fundo?.tipo === "esboco" && <BuscaDoEsboco
            key={JSON.stringify([emEdicao.marca, letrasDoFundo(fundo)])}
            marca={emEdicao.marca} fundo={fundo} ocupado={daBiblioteca.isPending} aplicar={redesenhar} />}
        </aside>
        {largura.puxador}
      </div>
      {marcaPerguntada && <OQueEIsto familias={familias} inicial={marcaPerguntada.variante}
        aoEscolher={(v) => escolherPeca(marcaPerguntada.id, v)} aoNota={() => soNota(marcaPerguntada.id)}
        aoFechar={() => definirPerguntar(null)} />}
      {!marcaPerguntada && ficha && emEdicao?.marca.id === ficha && peca && <FichaDaPeca
        analisada={emEdicao} familia={peca.familia} variante={peca.variante}
        alterar={(mudar) => alterarMarca(emEdicao.marca.id, mudar)}
        levar={() => levar.mutate(emEdicao.marca)} levando={levar.isPending}
        trocar={() => definirPerguntar(emEdicao.marca.id)} aoFechar={() => definirFicha(null)} />}
    </div>
  )
}

function BuscaDoEsboco({ marca, fundo, ocupado, aplicar }: {
  marca: Marca; fundo: NonNullable<Pedido["fundo"]>; ocupado: boolean; aplicar: (letra: string, valor: number) => void
}) {
  const [escolha, escolher] = useState("")
  const letras = letrasDoFundo(fundo)
  const ligadas = [...new Set(Object.values(marca.ligacoes ?? {}))].filter((l) => l in letras)
  const letra = escolha || ligadas[0]
  const busca = useMutation({
    mutationFn: (escolhida: string) => limiteDoEsboco({ marca, secao: fundo.secao, letras, letra: escolhida }),
  })
  if (!letra) return null
  return <Secao titulo="Limite pela seção de fundo">
    <label className="block text-[11px] text-muted">Letra do esboço
      <select className={CAMPO} value={letra} disabled={busca.isPending} onChange={(e) => { escolher(e.target.value); busca.reset() }}>
        {ligadas.map((l) => <option key={l}>{l}</option>)}
      </select>
    </label>
    <Botao className="mt-2" disabled={busca.isPending || ocupado} onClick={() => busca.mutate(letra)}>Achar pelo esboço</Botao>
    {busca.isError && <p role="alert" className="mt-1 text-[12px] text-err">{busca.error.message}</p>}
    {busca.data && <p className="mt-1 text-[12px]" role="status">{busca.data.texto}</p>}
    {busca.data?.seguro != null && <Botao className="mt-1" disabled={ocupado}
      onClick={() => { if (busca.data?.seguro != null) aplicar(busca.data.letra, busca.data.seguro) }}>
      Aplicar {busca.data.seguro.toLocaleString("pt-BR")} mm à seção
    </Botao>}
  </Secao>
}

function InspetorDaMarca({ analisada, peca, abrirFicha, escolherPeca, analises, nota, fundo, alterar, apagar, medir, levar, levando }: {
  analisada: Analisada; analises: string[]; nota: string; fundo: Pedido["fundo"]
  peca: { familia: Familia; variante: Variante } | null; abrirFicha: () => void; escolherPeca: () => void
  alterar: (mudar: (m: Marca) => Marca) => void
  apagar: () => void; medir: (chave: string, texto: string) => void
  levar: () => void; levando: boolean
}) {
  const { marca, resultado, campos } = analisada
  return (
    <>
      <Secao titulo="Peça">
        {peca ? <div className="flex gap-2">
          <button type="button" onClick={abrirFicha} title="Ver a figura e as cotas" className="shrink-0 rounded border border-line bg-surface hover:border-accent">
            <DesenhoDaPeca id={peca.variante.id} valores={marca.valores} className="h-16 w-28" />
          </button>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold" data-testid="peca-da-marca">{peca.familia.nome} · {peca.variante.nome}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              <Botao variante="primario" onClick={abrirFicha} data-testid="abrir-ficha">Figura e cotas</Botao>
              <Botao onClick={escolherPeca}>Trocar</Botao>
            </div>
          </div>
        </div> : <>
          <p className="mb-1 text-[11.5px] text-muted">Diga que peça está aqui e veja a figura dela com as cotas.</p>
          <Botao variante="primario" onClick={escolherPeca} data-testid="o-que-e-isto-botao"><Shapes size={13} /> O que é isto?</Botao>
        </>}
      </Secao>
      <Secao titulo="Editar marca">
        <label className="block text-[11px] text-muted">Nome da marca
          <input className={CAMPO} defaultValue={marca.nome} onBlur={(e) => {
            const nome = e.currentTarget.value.trim()
            if (nome !== marca.nome) alterar((m) => ({ ...m, nome }))
          }} />
        </label>
        <label className="mt-2 block text-[11px] text-muted">Análise (modelo do Montador)
          <select className={CAMPO} value={marca.analise ?? ""} onChange={(e) => {
            const analise = e.target.value
            alterar((m) => ({ ...m, analise, variante: "", alvo: "", valores: {}, ligacoes: {}, conferir: false }))
          }}>
            {analises.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        {marca.analise !== nota && <label className="mt-2 block text-[11px] text-muted">Modo
          <select className={CAMPO} value={marca.conferir ? "conferir" : "limite"} onChange={(e) => {
            const conferir = e.target.value === "conferir"
            alterar((m) => ({ ...m, conferir }))
          }}><option value="limite">Achar o limite</option><option value="conferir">Conferir valor</option></select>
        </label>}
        <label className="mt-2 block text-[11px] text-muted">Observação
          <textarea className={CAMPO} defaultValue={marca.nota} rows={2} onBlur={(e) => {
            const nota = e.currentTarget.value
            if (nota !== marca.nota) alterar((m) => ({ ...m, nota }))
          }} />
        </label>
        <div className="mt-2 flex flex-wrap gap-1">
          {marca.analise !== nota && <Botao disabled={levando} onClick={levar} data-testid="abrir-no-montador"
            title="Leva esta análise ao Montador de fórmulas, com os mesmos números, numa montagem nova do projeto.">
            Abrir no Montador
          </Botao>}
          <Botao variante="fantasma" onClick={apagar}><Trash2 size={13} /> Apagar marca</Botao>
        </div>
      </Secao>
      {!!campos.length && <Secao titulo="Valores da marca"><VinculosDaMarca marca={marca} campos={campos} alterar={alterar}>
        {campos.map((c) => (
          <div key={c.chave} title={c.nome}>
            <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1"><CampoDeValor rotulo={c.texto} valor={c.valor ?? null} unidade={c.unidade} desabilitado={!!c.ligada} chave={c.chave}
              aoConfirmar={(v) => alterar((m) => comValor(m, c.chave, v === null ? null : v * c.fator + c.deslocamento))} /></div>
            {fundo && c.medivel && !c.ligada && <Botao variante="fantasma" title={`Medir ${c.texto} na prancheta`} aria-label={`Medir ${c.texto}`} onClick={() => medir(c.chave, c.texto)}>
              <Ruler size={13} />
            </Botao>}
            </div>
            {fundo?.tipo === "esboco" && c.medivel && !!fundo.medidas?.length && <select value={c.ligada ?? ""}
              aria-label={`Vínculo da medida ${c.texto}`} className="mb-1 w-full rounded border border-line bg-surface px-1 text-[11px]"
              onChange={(e) => {
                const fonte = e.target.value
                alterar((m) => fonte ? { ...m, ligacoes: { ...m.ligacoes, [c.chave]: fonte } }
                  : comValor(m, c.chave, c.valor == null ? null : c.valor * c.fator + c.deslocamento))
              }}>
              <option value="">Medida digitada ou medida na prancheta</option>
              {fundo.medidas.map((m) => typeof m.nome === "string" && <option key={m.nome}>{m.nome}</option>)}
            </select>}
            {marca.origens?.[c.chave] && <p className="mb-1 truncate text-[10.5px] text-accent" title={marca.origens[c.chave]!.rotulo}>de {marca.origens[c.chave]!.rotulo}</p>}
          </div>
        ))}
      </VinculosDaMarca></Secao>}
      {marca.analise !== nota && !!campos.length && <PuxarDeEstruturas marca={marca} campos={campos} alterar={alterar} />}
      <Secao titulo="Resultado">
        <p className="text-[13px] font-semibold" data-testid="resultado-da-marca">{resultado.resumo}</p>
        <p className="mt-1 text-[12px] text-muted">{resultado.texto}</p>
        {resultado.linhas.map((l) => <Linha key={l.nome} rotulo={l.nome} valor={`${(l.uso * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} %`} />)}
        {resultado.alertas.map((a) => <p key={a} className="mt-1 text-[12px] text-warn">{a}</p>)}
      </Secao>
    </>
  )
}
