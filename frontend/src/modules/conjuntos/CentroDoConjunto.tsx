import { useTranslation } from "react-i18next"
/**
 * Estruturas (2D): vigas, eixos, barras inclinadas, pórticos e conjuntos de peças num desenho só.
 * Abre o documento `assembly` e também a viga antiga de Vigas e eixos (`beam`), que vira estrutura
 * ao abrir e é gravada como estrutura. As reações aparecem no desenho enquanto se monta.
 *
 * Modos: **Montar** (paleta, prancheta e inspetor: desenhar peças, ligações, apoios e cargas),
 * **Forças** (reações, deformada e diagramas sobre o desenho; corpo livre e N, V, M e flecha da peça
 * escolhida) e **Avançado** (as tabelas do Adendo A, com λ e casos combinados).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FileText, Network, PanelRightClose, PanelRightOpen, Plus, Save, Trash2, Undo2, Upload } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { useLarguraDoPainel } from "@/components/LarguraDoPainel"
import { Botao, BotaoIcone, cx, Secao, Vazio } from "@/components/ui"
import { SemDocumento } from "@/modules/plataforma/SemDocumento"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import {
  baixarMemorialDoConjunto, conferirConjunto, criarDocumento, ErroDaApi, exemplosDeConjunto, mensagemDoErro,
  resolverConjunto, resolverPortico, unidadesDoConjunto,
} from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"
import { MODOS_DO_CONJUNTO, useEstacao, type ModoDoConjunto } from "@/stores/workspace"

import { CapacidadeDoConjunto, type Referencia } from "./Capacidade"
import { DimensionarGrupos, ImportarEsqueleto } from "./DimensionarGrupos"
import { EditorDeGraus, EditorDeLado, EditorDeParcelas, EditorDePortas, EditorDeRigidez } from "./EditoresDoAvancado"
import { Esquema } from "./Esquema"
import { InspetorDoConjunto } from "./InspetorDoConjunto"
import { Paleta } from "./Paleta"
import { proximaEscala, texto } from "./lib/diagramas"
import { Prancheta, type Diagrama, type Ferramenta } from "./Prancheta"
import { EnvoltoriaDaPeca, ReacoesDistribuidas, ResultadosDaPeca, ResultadosDoNo, ResumoDasForcas } from "./ResultadosDaPeca"
import {
  adicionarCaso, cargasDoCaso, casosDo, porticoVazio, removerCaso, renomearCaso,
  type Peca, type Portico, type ResultadoDoPortico,
} from "./lib/portico"
import { chaveDoRascunho, consultaDoRascunho, ficarComEsta, gravarEstrutura, type Rascunho } from "./lib/rascunho"
import { ajustarParametros } from "./lib/parametrico"
import { campoDaChave, gravarNaChave } from "./lib/variaveis"
import type { VinculoDeVariavel } from "@/lib/variaveis"
import { AvisoDeVariaveis, NovaVariavelNaHora, ProvedorDeVinculos, useVinculosConferidos } from "@/modules/variaveis/contexto"
import {
  aplicarCasos, aplicarComponentes, aplicarCriterios, aplicarFontes, aplicarInterfaces, aplicarParametros, assinatura,
  conjuntoVazio, ErroDaTabela, FORMATO, linhasDeCasos, linhasDeComponentes, linhasDeCriterios, linhasDeFontes,
  linhasDeInterfaces, linhasDeParametros, TIPOS_DE_INTERFACE, TIPOS_DE_SOLICITACAO, textoDaReacao, textoDoDeslocamento, type Conjunto,
} from "./lib/conjunto"

const ENVOLTORIA = "__envoltoria"
/** Um número sem unidade na variável criada na hora fica nesta: o desenho trabalha em mm. */
const UNIDADES_DA_VARIAVEL = ["mm", "kN", "kN·m", "kN/m", "N/mm", "MPa", "°", ""] as const

/** Quanto se espera, depois da última mudança, para gravar sozinho; e para tentar de novo quando não deu. */
const ESPERA_DO_AUTOSALVAMENTO = 2500, ESPERA_DEPOIS_DA_FALHA = 8000
const SEM_VINCULOS: Record<string, VinculoDeVariavel> = {}
const CAMPO = "h-6 w-full min-w-0 rounded border border-line bg-surface px-1 text-[12px]"
const SUBABAS = ["1. Peças", "2. Ligações", "3. Cargas e casos", "4. Parâmetros", "5. Verificações"] as const
type Subaba = (typeof SUBABAS)[number]
/** O que cada passo pede, em uma frase, e um exemplo. */
const AJUDA: Record<Subaba, string> = {
  "1. Peças": "Cada peça do equipamento (viga, pino, chapa…) e as portas dela: os pontos, em mm, onde ela encosta nas outras ou no chão. Ex.: uma viga de 1 m com portas esq (0; 0) e dir (1000; 0).",
  "2. Ligações": "Como as portas se ligam: escolha a peça e a porta de cada lado (o lado b pode ser o chão). O tipo diz o que passa (articulação: Fx e Fy; engaste: também Mz); marque à mão só para fugir do padrão. Molas pedem a rigidez.",
  "3. Cargas e casos": "As cargas (força num ponto de uma peça, em kN ou N) e os casos: cada caso soma as cargas com um fator (vazio = não entra). Um multiplicador (λ) numa carga faz ela crescer junto na trajetória.",
  "4. Parâmetros": "Números com nome usados como multiplicador das cargas. Marque \"incógnita\" para o λ: os Resultados dão o maior λ que passa em todas as verificações.",
  "5. Verificações": "Cada linha é U = S/R: S é o que o equilíbrio dá (força ou momento numa ligação, ou o momento máximo da peça) e R o limite que você adota. U ≤ 1 passa.",
}
const NOME_DO_ESTADO: Record<string, string> = {
  valido: "Válido", indeterminado: "Indeterminado", incompativel: "Incompatível", desatualizado: "Desatualizado",
  fora_do_dominio: "Fora do domínio", sem_convergencia: "Sem convergência", sem_solucao_admissivel: "Sem solução admissível",
}

export function CentroDoConjunto() {
  const { t } = useTranslation()
  const { abas, abaAtiva, projetoId, abrirAba } = useEstacao()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const [importando, definirImportando] = useState(false)
  const aba = abas.find((a) => a.documentoId === abaAtiva && (a.tipo === "assembly" || a.tipo === "beam"))
  function abrirEstrutura(doc: Awaited<ReturnType<typeof criarDocumento>>) {
    abrirAba({ documentoId: doc.id, tipo: "assembly", nome: doc.nome, projetoId: doc.projeto_id })
    void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
  }
  const criar = useMutation({
    mutationFn: (id: string) => criarDocumento(id, "assembly", "Estrutura", { formato: FORMATO, conjunto: conjuntoVazio(), portico: porticoVazio() }),
    onSuccess: abrirEstrutura,
    onError: (erro) => avisar("erro", erro.message),
  })
  return <>
    {aba ? <DocumentoDeConjunto key={aba.documentoId} documento={aba.documentoId} projetoId={aba.projetoId}
      importarEsqueleto={() => definirImportando(true)} />
      : <SemDocumento titulo={t("structure.noneOpen")} descricao={t("structure.intro")} tipos={["assembly", "beam"]}
        icone={Network} rotuloDaLista={t("structure.projectList")} listaVazia={t("structure.noneInProject")}
        acoes={<Botao onClick={() => definirImportando(true)}>{t("structure.skeleton.title")}</Botao>}
        novo={{ rotulo: t("structure.new"), criar: () => projetoId && criar.mutate(projetoId), pendente: criar.isPending, testId: "novo-conjunto" }} />}
    {importando && (aba?.projetoId || projetoId) && <ImportarEsqueleto projeto={(aba?.projetoId || projetoId)!}
      fechar={() => definirImportando(false)} criado={abrirEstrutura} />}
  </>
}

function DocumentoDeConjunto({ documento, projetoId, importarEsqueleto }: {
  documento: string; projetoId: string; importarEsqueleto: () => void
}) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const chave = useMemo(() => chaveDoRascunho(documento), [documento])
  const guardado = useEstacao((s) => s.vistas[documento]?.modoDoConjunto)
  const modo: ModoDoConjunto = guardado && (MODOS_DO_CONJUNTO as readonly string[]).includes(guardado) ? guardado : "Montar"
  const trocarModo = useEstacao((s) => s.definirModoDoConjunto)
  const cotasMovidas = useEstacao((s) => s.vistas[documento]?.cotas)
  const guardarCotas = useEstacao((s) => s.guardarCotas)
  const { abrirAba, definirVolta } = useEstacao()
  const [ferramenta, definirFerramenta] = useState<Ferramenta>("peca")
  const [selecao, selecionar] = useState<string | null>(null)
  const [diagrama, definirDiagrama] = useState<Diagrama | null>("M")
  const [deformada, definirDeformada] = useState(false)
  const [escala, definirEscala] = useState(1)
  const [caso, definirCaso] = useState("C1")
  const historico = useRef<Portico[]>([])
  // Janela estreita: paleta só com as letras e o painel da direita por cima do desenho, recolhível.
  const [estreito, definirEstreito] = useState(false)
  const [painelAberto, definirPainelAberto] = useState(false)
  const [dimensionando, definirDimensionando] = useState(false)
  const larguraDasForcas = useLarguraDoPainel("conjunto-forcas", 420)
  const larguraDoMontar = useLarguraDoPainel("conjunto-montar", 320)
  // Ref de callback: a raiz só existe depois que o documento abre.
  const raiz = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && definirEstreito(e.contentRect.width < 1000))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Abre sozinho só num clique para olhar (Forças ou Selecionar): desenhando, não cobre a prancheta.
  function escolher(id: string | null) {
    selecionar(id)
    if (id && (modo === "Forças" || ferramenta === "selecionar")) definirPainelAberto(true)
  }

  const rascunho = useQuery(consultaDoRascunho(documento))
  const portico = rascunho.data?.portico
  const vinculos = rascunho.data?.variaveis ?? SEM_VINCULOS
  const conferidos = useVinculosConferidos(vinculos, (campo) => (portico ? campoDaChave(portico, campo) : null))
  const resultado = useQuery({
    queryKey: ["resultado-do-portico", portico],
    queryFn: ({ signal }) => resolverPortico(portico!, signal),
    enabled: !!portico, placeholderData: (a) => a,
  })

  // Toda mudança passa pelo ajuste paramétrico: nós presos e cargas medidas "de tal lugar" acompanham a peça.
  function mudarPortico(novo: Portico) {
    const antes = consultas.getQueryData<Rascunho>(chave)?.portico
    if (antes) historico.current = [...historico.current.slice(-49), antes]
    const ajustado = ajustarParametros(antes, novo)
    consultas.setQueryData<Rascunho>(chave, (atual) => atual && { ...atual, portico: ajustado, alterado: true })
  }
  function desfazer() {
    const antes = historico.current.pop()
    if (antes) consultas.setQueryData<Rascunho>(chave, (atual) => atual && { ...atual, portico: antes, alterado: true })
  }
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !(e.target as HTMLElement)?.closest("input,select,textarea")) {
        e.preventDefault()
        desfazer()
      }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  })
  const vincular = useCallback((campo: string, vinculo: VinculoDeVariavel | null) => {
    consultas.setQueryData<Rascunho>(chave, (atual) => {
      if (!atual) return atual
      const variaveis = { ...atual.variaveis }
      if (vinculo) variaveis[campo] = vinculo
      else delete variaveis[campo]
      return { ...atual, variaveis, alterado: true }
    })
  }, [consultas, chave])
  function mudarConjunto(novo: Conjunto) {
    consultas.setQueryData<Rascunho>(chave, (atual) => atual && { ...atual, conjunto: novo, alterado: true })
  }

  /** ``pedido``: o botão ou o Ctrl+S, que respondem na tela. A gravação automática só fala quando começa a falhar. */
  const salvar = useCallback(async (pedido: boolean) => {
    const gravacao = () => consultas.getQueryData<Rascunho>(chave)?.gravacao
    const jaFalhava = gravacao() === "falhou"
    try {
      await gravarEstrutura(consultas, documento)
      if (pedido) avisar("ok", t("structure.savedProject"))
    } catch (erro) {
      if (pedido || (!jaFalhava && gravacao() === "falhou")) avisar("erro", mensagemDoErro(erro))
    }
  }, [consultas, chave, documento, avisar, t])

  const registrar = useComandos((s) => s.registrar)
  useEffect(() => registrar({
    salvar: () => {
      // O campo que está sendo digitado só vale ao sair dele: sai, grava e volta.
      const campo = document.activeElement
      if (campo instanceof HTMLElement && campo.matches("input, textarea")) { campo.blur(); campo.focus() }
      void salvar(true)
    },
  }), [registrar, salvar])

  // Salvamento automático, como no Montador. No conflito para, até o usuário escolher.
  const { alterado = false, gravacao, conjunto, variaveis } = rascunho.data ?? {}
  const pendente = alterado && gravacao !== "salvando" && gravacao !== "conflito"
  useEffect(() => {
    if (!pendente) return
    const espera = window.setTimeout(() => void salvar(false), gravacao === "falhou" ? ESPERA_DEPOIS_DA_FALHA : ESPERA_DO_AUTOSALVAMENTO)
    return () => window.clearTimeout(espera)
  }, [pendente, gravacao, portico, conjunto, variaveis, salvar])

  // Ao trocar de tela ou esconder a janela, o que falta vai já; ao recarregar ou fechar, o navegador pergunta antes.
  useEffect(() => {
    const falta = () => consultas.getQueryData<Rascunho>(chave)?.alterado ?? false
    const gravarJa = () => {
      if (!falta() || consultas.getQueryData<Rascunho>(chave)?.gravacao === "conflito") return
      gravarEstrutura(consultas, documento).catch((erro: unknown) => {
        // 404: a tela saiu porque o documento foi excluído.
        if (!(erro instanceof ErroDaApi && erro.status === 404)) avisar("erro", mensagemDoErro(erro))
      })
    }
    const esconder = () => { if (document.visibilityState === "hidden") gravarJa() }
    const segurar = (e: BeforeUnloadEvent) => { if (falta()) { gravarJa(); e.preventDefault() } }
    document.addEventListener("visibilitychange", esconder)
    window.addEventListener("beforeunload", segurar)
    return () => {
      document.removeEventListener("visibilitychange", esconder)
      window.removeEventListener("beforeunload", segurar)
      gravarJa()
    }
  }, [consultas, chave, documento, avisar])

  // O memorial é do que está na tela; sem salvar, sai como "versão não gravada".
  const memorial = useMutation({
    mutationFn: async () => {
      const atual = consultas.getQueryData<Rascunho>(chave)!
      const nome = useEstacao.getState().abas.find((a) => a.documentoId === documento)?.nome ?? "Conjunto"
      const word = await baixarMemorialDoConjunto({
        nome, versao: atual.alterado ? null : atual.versao, documento,
        portico: atual.portico.pecas?.length ? atual.portico : null,
        conjunto: atual.conjunto.instancias?.length ? (atual.conjunto as unknown as Record<string, unknown>) : null,
      })
      return { word, nome }
    },
    onSuccess: ({ word, nome }) => {
      const link = document.createElement("a")
      link.href = URL.createObjectURL(word)
      link.download = `${nome}.docx`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  // Desenhar a seção da peça: um documento novo, ou o que já está ligado a ela (para mudar o desenho).
  const desenharSecao = useMutation({
    mutationFn: async ({ peca, existente }: { peca: Peca; existente?: { id: string; nome: string } }) => {
      const aba = useEstacao.getState().abas.find((a) => a.documentoId === documento)!
      const doc = existente
        ? { id: existente.id, nome: existente.nome, projeto_id: aba.projetoId }
        : await criarDocumento(aba.projetoId, "section", `Seção de ${peca.nome || peca.id}`)
      return { doc, peca, aba }
    },
    onSuccess: ({ doc, peca, aba }) => {
      definirVolta({ secao: doc.id, montagem: documento, no: peca.id, rotulo: `${aba.nome}, ${peca.nome || peca.id}`, origem: "conjunto" })
      abrirAba({ documentoId: doc.id, tipo: "section", nome: doc.nome, projetoId: doc.projeto_id })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  if (!rascunho.data || !portico) {
    return <Vazio titulo={t(rascunho.isError ? "structure.openError" : "structure.opening")}>{rascunho.error?.message}</Vazio>
  }
  const res = resultado.data
  // Os casos e, depois deles, as combinações (a soma dos casos com os fatores).
  const resultados = [...(res?.casos ?? []), ...(res?.combinacoes ?? [])]
  // "Envoltória": o maior e o menor de cada esforço entre as combinações, ponto a ponto. Não são
  // simultâneos (cada um pode vir de uma combinação); verificação usa uma combinação de cada vez.
  const pecaDoId = (id: string) => { const pc = portico.pecas.find((x) => x.id === id); return pc?.nome || id }
  const naEnvoltoria = caso === ENVOLTORIA && (res?.envoltoria ?? []).length > 0
  const casoMostrado = naEnvoltoria ? undefined : resultados.find((k) => k.caso === caso) ?? resultados[0]
  // O caso em que as cargas novas entram (o mesmo que o modo Forças mostra).
  const casoAtivo = casosDo(portico).includes(caso) ? caso : casosDo(portico)[0]!
  const pecaSel = (portico.pecas ?? []).find((p) => p.id === selecao)
  const resPeca = pecaSel && casoMostrado?.pecas.find((r) => r.peca === pecaSel.id)
  const noSel = (portico.nos ?? []).find((n) => n.id === selecao)?.id ?? (portico.apoios ?? []).find((a) => a.id === selecao)?.no
  const baseSel = (portico.apoios_distribuidos ?? []).find((a) => a.id === selecao)
  const emForcas = modo === "Forças"
  const graves = (res?.pendencias ?? []).filter((p) => p.grave)
  // O item que impede a conta fica marcado no desenho.
  const destaque = graves.find((p) => p.alvo)?.alvo ?? null

  return (
    <div ref={raiz} className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel px-2">
        <div role="tablist" aria-label={t("structure.modes")} className="flex items-center gap-0.5">
          {MODOS_DO_CONJUNTO.map((m: ModoDoConjunto) => (
            <button key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => trocarModo(documento, m)}
              data-testid={`modo-${m}`}
              className={cx("h-7 rounded px-2.5 text-[12px]", modo === m ? "bg-surface-2 font-semibold" : "text-muted hover:text-text")}>
              {t("structure." + ({ Montar: "build", Forças: "forces", Avançado: "advanced" } as const)[m])}
            </button>
          ))}
        </div>
        {modo !== "Avançado" && <SeloDeEstado resultado={res} carregando={resultado.isFetching} />}
        {modo === "Montar" && (
          <BarraDeCasos portico={portico} ativo={casoAtivo} definirAtivo={(c) => { definirCaso(c) }} aoMudar={mudarPortico} />
        )}
        {emForcas && (
          <div className="ml-2 flex items-center gap-1 text-[12px]">
            <span className="text-muted">{t("structure.drawing")}</span>
            {(["M", "V", "N", "flecha"] as const).map((d) => (
              <button key={d} type="button" aria-pressed={diagrama === d} onClick={() => definirDiagrama(diagrama === d ? null : d)}
                className={cx("h-6 rounded px-2", diagrama === d ? "bg-accent-soft text-accent" : "hover:bg-surface")}>{d === "flecha" ? "δ" : d}</button>
            ))}
            <label className="ml-1 flex items-center gap-1"><input type="checkbox" checked={deformada} disabled={naEnvoltoria}
              onChange={(e) => definirDeformada(e.target.checked)} data-testid="mostrar-deformada" /> {t("structure.deformed")}</label>
            <span className="ml-1 flex items-center gap-0.5" title={t("structure.diagramScale")}>
              <button type="button" className="h-6 w-6 rounded hover:bg-surface" onClick={() => definirEscala((e) => proximaEscala(e, -1))}
                aria-label={t("structure.smaller")} data-testid="escala-menos">−</button>
              <span className="w-9 text-center font-mono text-muted" data-testid="escala-do-desenho">{escala.toLocaleString("pt-BR")}×</span>
              <button type="button" className="h-6 w-6 rounded hover:bg-surface" onClick={() => definirEscala((e) => proximaEscala(e, 1))}
                aria-label={t("structure.larger")} data-testid="escala-mais">+</button>
            </span>
            {resultados.length > 1 && (
              <label className="ml-1 flex items-center gap-1"><span className="text-muted">{t("structure.case")}</span>
                <select className="h-6 rounded border border-line bg-surface text-[12px]" value={naEnvoltoria ? ENVOLTORIA : casoMostrado?.caso ?? casoAtivo}
                  onChange={(e) => definirCaso(e.target.value)} data-testid="caso-mostrado">
                  {(res?.casos ?? []).map((k) => <option key={k.caso}>{k.caso}</option>)}
                  {(res?.combinacoes ?? []).length > 0 && (
                    <optgroup label={t("structure.combinations")}>
                      {(res?.combinacoes ?? []).map((k) => <option key={`c-${k.caso}`} value={k.caso}>{k.caso}</option>)}
                      {(res?.envoltoria ?? []).length > 0 && <option value={ENVOLTORIA}>{t("structure.envelopeOption")}</option>}
                    </optgroup>
                  )}
                </select>
              </label>
            )}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1">
          <NovaVariavelNaHora unidades={UNIDADES_DA_VARIAVEL} />
          {modo === "Montar" && <Botao onClick={importarEsqueleto}>{t("structure.skeleton.title")}</Botao>}
          {modo !== "Avançado" && <Botao disabled={!portico.pecas.length} onClick={() => definirDimensionando(true)}>
            {t("structure.groups.title")}
          </Botao>}
          {modo !== "Avançado" && estreito && (
            <Botao onClick={() => definirPainelAberto((a) => !a)} aria-pressed={painelAberto} data-testid="alternar-painel"
              title={t("structure.panelHelp")}>
              {painelAberto ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />} {t("structure.panel")}
            </Botao>
          )}
          {modo !== "Avançado" && (
            <Botao disabled={!historico.current.length} onClick={desfazer} title={t("structure.undo")}><Undo2 size={14} /></Botao>
          )}
          <Botao disabled={memorial.isPending} onClick={() => memorial.mutate()} data-testid="memorial-do-conjunto"
            title={t("structure.reportHelp")}>
            <FileText size={14} /> {memorial.isPending ? t("structure.generating") : t("structure.report")}
          </Botao>
          <RegistrarNoProjeto projetoId={projetoId} documentoId={documento} versao={rascunho.data.versao}
            motivo={rascunho.data.alterado ? t("structure.saveBeforeRecord")
              : !res?.casos.length && !rascunho.data.conjunto.instancias.length
                ? t("structure.solveBeforeRecord") : undefined} />
          <Botao onClick={() => void salvar(true)} title={`${t("shell.save")} (Ctrl+S)`} data-testid="salvar-conjunto">
            <Save size={14} /> {alterado ? t("structure.save") : t("structure.saved")}
          </Botao>
        </div>
      </div>
      {(gravacao === "conflito" || gravacao === "falhou") && (
        <div role="alert" data-testid="aviso-da-gravacao" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-warn/10 px-3 py-1.5 text-[12.5px]">
          <span className="mr-1">{t(gravacao === "conflito" ? "structure.conflict" : "structure.notSaved")}</span>
          {gravacao === "conflito" && <>
            <Botao onClick={() => { selecionar(null); void rascunho.refetch() }}>{t("calc.openTheirs")}</Botao>
            <Botao onClick={() => void ficarComEsta(consultas, documento).catch((erro: unknown) => avisar("erro", mensagemDoErro(erro)))}>{t("calc.keepMine")}</Botao>
          </>}
        </div>
      )}
      {dimensionando && <DimensionarGrupos portico={portico} aplicar={mudarPortico} fechar={() => definirDimensionando(false)} />}

      {modo === "Avançado" ? (
        <ModoAvancado conjunto={rascunho.data.conjunto} aoMudar={mudarConjunto} />
      ) : (
        <div className="relative grid min-h-0 flex-1" style={{ gridTemplateColumns:
          estreito ? "minmax(0,1fr)"
            : `minmax(0,1fr) ${(emForcas ? larguraDasForcas : larguraDoMontar).largura}px` }}>
          <div className="relative flex min-h-0 min-w-0 flex-col p-2">
            {!emForcas && <Paleta ferramenta={ferramenta} definir={definirFerramenta} />}
            {/* Por cima do desenho: a faixa muda de altura e não pode mover a prancheta sob o cursor. */}
            {!emForcas && (
              <div className="pointer-events-none absolute top-24 right-3 left-3 z-10 flex justify-center">
                <GuiaDoQueFalta pendencias={res?.pendencias ?? []} avisos={res?.avisos ?? []} selecionar={selecionar} />
              </div>
            )}
            <div className="min-h-0 flex-1">
              <Prancheta portico={portico} aoMudar={mudarPortico} ferramenta={emForcas ? "selecionar" : ferramenta}
                definirFerramenta={definirFerramenta} selecao={selecao} selecionar={escolher}
                casoAtivo={emForcas ? (casoMostrado?.caso ?? caso) : casoAtivo}
                caso={res?.estado === "mecanismo" ? undefined : casoMostrado} travado={emForcas} diagrama={emForcas ? diagrama : null}
                deformada={emForcas && deformada} destaque={destaque} escala={escala}
                envoltoria={emForcas && naEnvoltoria ? res?.envoltoria : null} resultado={res}
                modoLivre={res?.estado === "mecanismo" ? (res.modo_livre ?? null) : null}
                vinculos={Object.fromEntries(conferidos.map((c) => [c.chave, c.vinculo]))} vincular={vincular}
                cotasMovidas={cotasMovidas} guardarCotas={(cotas) => guardarCotas(documento, cotas)} />
            </div>
          </div>
          <aside aria-label={t("structure.details")} data-testid="painel-do-conjunto"
            className={cx("min-h-0 overflow-y-auto border-l border-line bg-panel",
              estreito && "absolute top-0 right-0 bottom-0 z-10 w-[min(320px,85%)] shadow-xl",
              estreito && !painelAberto && "hidden")}>
            {estreito && (
              <button type="button" className="float-right m-1 rounded px-1.5 text-[12px] text-muted hover:bg-surface"
                onClick={() => definirPainelAberto(false)} aria-label={t("structure.closePanel")}>✕</button>
            )}
            <AvisoDeVariaveis className="m-2" conferidos={conferidos}
              aoAtualizar={(itens) => {
                mudarPortico(itens.reduce((p, c) => gravarNaChave(p, c.chave, c.novo!.valor), portico))
                itens.forEach((c) => vincular(c.chave, c.novo))
              }}
              aoSoltar={(itens) => itens.forEach((c) => vincular(c.chave, null))} />
            {emForcas ? (
              naEnvoltoria && pecaSel && res?.envoltoria?.some((e) => e.peca === pecaSel.id) ? (
                <>
                  <button type="button" className="m-2 text-[12px] text-accent" onClick={() => selecionar(null)}>← Resumo da envoltória</button>
                  <EnvoltoriaDaPeca peca={pecaSel} envoltoria={res.envoltoria.find((e) => e.peca === pecaSel.id)!} />
                </>
              ) : naEnvoltoria ? (
                <Secao titulo={t("structure.envelope")}>
                  <p className="text-[12px] text-muted" data-testid="nota-da-envoltoria">
                    Em azul o maior e em vermelho o menor de cada esforço, ponto a ponto, entre as combinações. Os
                    valores de N, V e M da envoltória não acontecem juntos: cada um pode vir de uma combinação. Para
                    verificar uma peça, escolha a combinação no seletor.
                  </p>
                  {(res?.governantes ?? []).length > 0 && (
                    <table className="mt-2 text-[12px]" data-testid="governantes-da-estrutura">
                      <tbody>
                        {(res?.governantes ?? []).map((g) => (
                          <tr key={g.grandeza}>
                            <td className="pr-2 font-semibold">{g.grandeza === "flecha" ? "δ" : g.grandeza}</td>
                            <td className="pr-2 font-mono">{texto(g.grandeza as Diagrama, g.valor)}</td>
                            <td className="text-muted">{g.combinacao} · {pecaDoId(g.peca)} · s = {(g.s / 1000).toLocaleString("pt-BR")} m</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </Secao>
              ) : !casoMostrado ? (
                <Secao titulo={t("structure.noResult")}>
                  <p className="text-[12px] text-muted">{graves[0]?.mensagem ?? (res?.estado === "mecanismo" ? "O conjunto é um mecanismo: volte ao Montar e ponha apoio." : "Monte o conjunto no modo Montar.")}</p>
                </Secao>
              ) : pecaSel && resPeca ? (
                <>
                  <button type="button" className="m-2 text-[12px] text-accent" onClick={() => selecionar(null)}>← Resumo do conjunto</button>
                  <ResultadosDaPeca portico={portico} peca={pecaSel} resultado={resPeca} caso={casoMostrado.caso} documento={documento} />
                </>
              ) : noSel ? (
                <>
                  <button type="button" className="m-2 text-[12px] text-accent" onClick={() => selecionar(null)}>← Resumo do conjunto</button>
                  <ResultadosDoNo portico={portico} caso={casoMostrado} no={noSel} documento={documento} />
                </>
              ) : baseSel ? (
                <>
                  <button type="button" className="m-2 text-[12px] text-accent" onClick={() => selecionar(null)}>← Resumo do conjunto</button>
                  <ReacoesDistribuidas portico={portico} caso={casoMostrado} so={baseSel.id} />
                </>
              ) : (
                <ResumoDasForcas portico={portico} caso={casoMostrado} selecionar={escolher} />
              )
            ) : (
              <ProvedorDeVinculos vinculos={vinculos} vincular={vincular}>
                <InspetorDoConjunto portico={portico} selecao={selecao} aoMudar={mudarPortico} selecionar={selecionar}
                  aoDesenharSecao={(peca, existente) => desenharSecao.mutate({ peca, existente })} resultado={res} />
              </ProvedorDeVinculos>
            )}
          </aside>
          {!estreito && (emForcas ? larguraDasForcas : larguraDoMontar).puxador}
        </div>
      )}
    </div>
  )
}

const COR_DO_ESTADO: Record<string, string> = {
  isostatico: "bg-ok/15 text-ok", hiperestatico: "bg-accent-soft text-accent", mecanismo: "bg-err/15 text-err",
  invalido: "bg-warn/15 text-warn", vazio: "bg-surface text-muted",
}

function SeloDeEstado({ resultado, carregando }: { resultado?: ResultadoDoPortico; carregando: boolean }) {
  const { t } = useTranslation()
  if (!resultado) return <span className="ml-2 text-[11.5px] text-muted">{carregando ? t("structure.solving") : ""}</span>
  const titulo = resultado.estado === "hiperestatico" ? t("structure.indeterminateHint", { degree: resultado.grau })
    : resultado.estado === "isostatico" ? t("structure.determinateHint") : undefined
  return (
    <span title={titulo} data-testid="estado-do-conjunto"
      className={cx("ml-2 rounded px-2 py-0.5 text-[11.5px] font-semibold", COR_DO_ESTADO[resultado.estado])}>
      {t(`structure.state.${resultado.estado}`)}{resultado.estado === "hiperestatico" ? ` (g = ${resultado.grau})` : ""}
    </span>
  )
}

function GuiaDoQueFalta({ pendencias, avisos, selecionar }: {
  pendencias: ResultadoDoPortico["pendencias"]; avisos: string[]; selecionar: (id: string) => void
}) {
  const { t } = useTranslation()
  const itens = [...(pendencias ?? []).map((p) => ({ texto: p.mensagem, alvo: p.alvo, grave: p.grave })), ...avisos.map((a) => ({ texto: a, alvo: null, grave: false }))]
  if (!itens.length) return null
  return (
    <ul className="pointer-events-auto max-h-28 max-w-full space-y-0.5 overflow-y-auto rounded border border-line bg-panel/95 px-2 py-1 text-[12px] shadow"
      data-testid="guia-do-que-falta" aria-label={t("structure.issues")}>
      {itens.map((i, k) => (
        <li key={k} className={i.grave ? "text-warn" : "text-muted"}>
          {i.grave ? "● " : "○ "}
          {i.alvo ? <button type="button" className="underline" onClick={() => selecionar(i.alvo!)}>{i.texto}</button> : i.texto}
        </li>
      ))}
    </ul>
  )
}

/** As tabelas do Adendo A (v1), para quem quer digitar o modelo, usar λ e casos combinados. */
function ModoAvancado({ conjunto, aoMudar }: { conjunto: Conjunto; aoMudar: (c: Conjunto) => void }) {
  const { t } = useTranslation()
  const [subaba, definirSubaba] = useState<Subaba>("1. Peças")
  const [ver, definirVer] = useState<"Modelo" | "Resultados">("Modelo")
  const [selecionada, selecionar] = useState<string | null>(null)
  const [referencia, definirReferencia] = useState<Referencia | null>(null)
  const incognitas = conjunto.parametros.filter((p) => p.incognita).map((p) => p.id)
  const [escolhida, escolher] = useState<string | null>(null)
  const [objetivo, definirObjetivo] = useState<"maximo" | "minimo">("maximo")
  const parametro = escolhida && incognitas.includes(escolhida) ? escolhida : incognitas[0] ?? null
  const trajetoria = parametro ? { parametro, objetivo } : null
  const chaveDoModelo = assinatura(conjunto)
  const conferencia = useQuery({
    queryKey: ["conferencia-do-conjunto", chaveDoModelo],
    queryFn: ({ signal }) => conferirConjunto(conjunto, signal),
    placeholderData: (a) => a,
  })
  const resultado = useQuery({
    queryKey: ["resultado-do-conjunto", chaveDoModelo, trajetoria],
    queryFn: ({ signal }) => resolverConjunto(conjunto, signal, trajetoria),
    enabled: conjunto.instancias.length > 0, placeholderData: (a) => a,
  })
  const exemplos = useQuery({ queryKey: ["exemplos-de-conjunto"], queryFn: exemplosDeConjunto, staleTime: Infinity })
  const unidades = useQuery({ queryKey: ["unidades-do-conjunto"], queryFn: unidadesDoConjunto, staleTime: Infinity })
  const res = resultado.data
  const casoMostrado = conjunto.casos[0]?.id
  const caminho = new Set((res?.caminho?.[casoMostrado ?? ""] ?? []).flat())
  const rotulos = Object.fromEntries((res?.reacoes ?? [])
    .filter((r) => r.caso === casoMostrado && r.grau === "uy")
    .map((r) => [r.interface, textoDaReacao(r)]))
  const diagnosticos = conferencia.data?.diagnosticos ?? []
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2 text-[12px]">
        {(["Modelo", "Resultados"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={ver === m} onClick={() => definirVer(m)} data-testid={`avancado-${m}`}
            className={cx("h-6 rounded px-2", ver === m ? "bg-surface-2 font-semibold" : "text-muted")}>{m}</button>
        ))}
        <span className="ml-2 text-muted" data-testid="estado-do-avancado">
          {resultado.isFetching ? "Resolvendo…" : res ? NOME_DO_ESTADO[res.estado] : conjunto.instancias.length ? "" : "Conjunto vazio"}
        </span>
        {trajetoria && (
          <label className="ml-3 flex items-center gap-1 text-muted">
            Trajetória:
            {incognitas.length > 1 ? (
              <select className="h-6 rounded border border-line bg-surface" value={parametro!} onChange={(e) => escolher(e.target.value)}
                data-testid="parametro-da-trajetoria">
                {incognitas.map((p) => <option key={p}>{p}</option>)}
              </select>
            ) : <b className="text-text">{parametro === "lambda" ? "λ" : parametro}</b>}
            <select className="h-6 rounded border border-line bg-surface" value={objetivo} data-testid="objetivo-da-trajetoria"
              onChange={(e) => definirObjetivo(e.target.value as "maximo" | "minimo")}>
              <option value="maximo">máximo</option><option value="minimo">mínimo</option>
            </select>
          </label>
        )}
        <div className="ml-auto flex items-center gap-1">
          {(exemplos.data ?? []).map((ex) => (
            <Botao key={ex.id} data-testid={`carregar-exemplo-${ex.id}`}
              onClick={() => aoMudar({ ...(ex as unknown as Conjunto), revisao: conjunto.revisao + 1 })}>
              <Upload size={14} /> Carregar exemplo: {ex.nome.toLowerCase()}
            </Botao>
          ))}
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[180px_minmax(0,1fr)]">
        <Arvore conjunto={conjunto} selecionada={selecionada} aoSelecionar={selecionar} />
        <div className="grid min-h-0 grid-rows-[minmax(180px,45%)_minmax(0,1fr)]">
          <div className="min-h-0 border-b border-line bg-bg p-2">
            {conjunto.instancias.length ? (
              <Esquema conjunto={conjunto} selecionada={selecionada} aoSelecionar={selecionar}
                rotulos={ver === "Resultados" ? rotulos : {}} caminho={ver === "Resultados" ? caminho : undefined}
                aoMover={(id, esquema) => aoMudar({
                  ...conjunto, instancias: conjunto.instancias.map((i) => (i.id === id ? { ...i, esquema } : i)),
                })} />
            ) : (
              <p className="p-4 text-[12px] text-muted">Sem peças. Carregue um exemplo ou comece pelo passo 1. Peças.</p>
            )}
          </div>
          <div className="min-h-0 overflow-auto p-2">
            {ver === "Modelo" ? (
              <>
                <div role="tablist" aria-label={t("structure.modelSteps")} className="mb-1 flex flex-wrap items-center gap-0.5" data-testid="passos-do-avancado">
                  {SUBABAS.map((s, k) => {
                    const n = quantos(conjunto, s)
                    return (
                      <span key={s} className="flex items-center">
                        {k > 0 && <span className="px-0.5 text-muted">›</span>}
                        <button type="button" role="tab" aria-selected={subaba === s} onClick={() => definirSubaba(s)}
                          title={AJUDA[s]}
                          className={cx("flex h-7 items-center gap-1 rounded px-2.5 text-[12px]", subaba === s ? "bg-surface-2 font-semibold" : "text-muted hover:text-text")}>
                          {s}
                          <span className={cx("rounded px-1 text-[10.5px]", n ? "bg-ok/15 text-ok" : "bg-surface text-muted")}>{n || "—"}</span>
                        </button>
                      </span>
                    )
                  })}
                </div>
                <p className="mb-2 max-w-4xl text-[11.5px] text-muted" data-testid="ajuda-do-passo">{AJUDA[subaba]}</p>
                <TabelasDoModelo subaba={subaba} conjunto={conjunto} aoMudar={aoMudar}
                  unidadesDeForca={unidades.data?.forca ?? ["N", "kN"]}
                  unidadesDeLimite={[...(unidades.data?.forca ?? ["N", "kN"]), ...(unidades.data?.momento ?? ["N·mm", "kN·m"])]} />
                {diagnosticos.length > 0 && (
                  <Secao titulo={t("structure.review")}>
                    <ul className="space-y-0.5 text-[12px]" data-testid="diagnosticos-do-conjunto">
                      {diagnosticos.map((d, k) => (
                        <li key={k} className={d.nivel === "erro" ? "text-err" : "text-warn"}>
                          <b>{d.onde}</b>: {d.texto}
                        </li>
                      ))}
                    </ul>
                  </Secao>
                )}
              </>
            ) : (
              <>
                {res && (
                  <CapacidadeDoConjunto conjunto={conjunto} resultado={res} referencia={referencia} guardar={definirReferencia}
                    restaurar={() => referencia && aoMudar({ ...referencia.conjunto, revisao: conjunto.revisao + 1 })} />
                )}
                <Resultados conjunto={conjunto} resultado={res} erro={resultado.error?.message} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Arvore({ conjunto, selecionada, aoSelecionar }: { conjunto: Conjunto; selecionada: string | null; aoSelecionar: (id: string) => void }) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t("structure.tree")} className="min-h-0 overflow-y-auto border-r border-line bg-panel py-1 text-[12px]">
      <div className="truncate px-2 py-1 font-semibold" title={conjunto.nome}>{conjunto.nome}</div>
      {conjunto.instancias.map((i) => (
        <div key={i.id}>
          <button type="button" onClick={() => aoSelecionar(i.id)} data-testid={`arvore-${i.id}`}
            className={cx("w-full truncate py-0.5 pr-2 pl-4 text-left hover:bg-surface", selecionada === i.id && "bg-accent-soft text-accent")}>
            {i.nome}
          </button>
          {selecionada === i.id && (
            <ul className="pl-7 text-[11px] text-muted">
              {i.portas.map((p) => <li key={p.id}>porta {p.id} ({p.ponto.coordenadas[0]}; {p.ponto.coordenadas[1]}) mm</li>)}
              {i.regioes.map((r) => <li key={r.id}>região {r.id}</li>)}
              {i.modelos.map((m) => <li key={m.id}>modelo {m.id}: {m.subfluxo.nome} v{m.subfluxo.versao}</li>)}
            </ul>
          )}
        </div>
      ))}
    </nav>
  )
}

// ---------------------------------------------------------------- tabelas editáveis

interface Coluna<L> {
  chave: keyof L & string; titulo: string; opcoes?: [string, string][]; largura?: string
  /** Campo próprio no lugar do texto: recebe o texto da célula e devolve o texto novo. */
  editor?: (valor: string, trocar: (v: string) => void, k: number, linha: L) => ReactNode
}

/**
 * Tabela de linhas de texto: a edição fica local até sair da célula (ou Enter); então a tabela
 * inteira volta ao contrato. Erro de leitura aparece embaixo e nada é gravado.
 */
function Tabela<L extends object>({ nome, linhas, colunas, aplicar, nova }: {
  nome: string; linhas: L[]; colunas: Coluna<L>[]; aplicar: (linhas: L[]) => void; nova: () => L
}) {
  const [erro, definirErro] = useState("")
  function gravar(novas: L[]) {
    try {
      aplicar(novas)
      definirErro("")
    } catch (e) {
      if (e instanceof ErroDaTabela) definirErro(e.message)
      else throw e
    }
  }
  const celula = (k: number, c: Coluna<L>, valor: string): ReactNode => {
    const trocar = (v: string | boolean) => gravar(linhas.map((l, j) => (j === k ? { ...l, [c.chave]: v } : l)))
    if (c.editor) return c.editor(valor, trocar, k, linhas[k]!)
    if (typeof (linhas[k] as Record<string, unknown>)[c.chave] === "boolean") {
      return <input type="checkbox" aria-label={`${c.titulo} da linha ${k + 1}`} checked={(linhas[k] as Record<string, unknown>)[c.chave] as boolean}
        onChange={(e) => trocar(e.target.checked)} />
    }
    if (c.opcoes) {
      return <select className={CAMPO} aria-label={`${c.titulo} da linha ${k + 1}`} value={valor} onChange={(e) => trocar(e.target.value)}>
        {c.opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    }
    return <input key={valor} className={CAMPO} aria-label={`${c.titulo} da linha ${k + 1}`} defaultValue={valor}
      data-testid={`${nome}-${k}-${c.chave}`}
      onBlur={(e) => e.target.value !== valor && trocar(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
  }
  return (
    <div className="mb-3">
      <table className="w-full border-collapse text-[12px]" aria-label={nome}>
        <thead>
          <tr className="text-left text-muted">
            {colunas.map((c) => <th key={c.chave} className={cx("px-1 py-0.5 font-normal", c.largura)}>{c.titulo}</th>)}
            <th className="w-6" />
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, k) => (
            <tr key={k}>
              {colunas.map((c) => <td key={c.chave} className="px-0.5 py-px">{celula(k, c, String((l as Record<string, unknown>)[c.chave] ?? ""))}</td>)}
              <td>
                <BotaoIcone rotulo={`Remover linha ${k + 1} de ${nome}`} onClick={() => gravar(linhas.filter((_, j) => j !== k))}>
                  <Trash2 size={12} />
                </BotaoIcone>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 flex items-center gap-2">
        <Botao onClick={() => gravar([...linhas, nova()])}><Plus size={13} /> Linha</Botao>
        {erro && <span className="text-[12px] text-err" role="alert">{erro}</span>}
      </div>
    </div>
  )
}

function proximoId(prefixo: string, usados: string[]): string {
  let n = usados.length + 1
  while (usados.includes(`${prefixo}${n}`)) n++
  return `${prefixo}${n}`
}

/** Quantas linhas o passo já tem (o selo verde do guia). */
function quantos(c: Conjunto, s: Subaba): number {
  return s === "1. Peças" ? c.instancias.length : s === "2. Ligações" ? c.interfaces.length
    : s === "3. Cargas e casos" ? c.fontes.length : s === "4. Parâmetros" ? c.parametros.length : c.criterios.length
}

function TabelasDoModelo({ subaba, conjunto, aoMudar, unidadesDeForca, unidadesDeLimite }: {
  subaba: Subaba; conjunto: Conjunto; aoMudar: (c: Conjunto) => void; unidadesDeForca: string[]; unidadesDeLimite: string[]
}) {
  const instancias = conjunto.instancias.map((i) => i.id)
  const nomeDe = (id: string) => conjunto.instancias.find((i) => i.id === id)?.nome || id
  if (subaba === "5. Verificações") {
    return (
      <>
        <Tabela nome="Verificações" linhas={linhasDeCriterios(conjunto)}
          colunas={[
            { chave: "id", titulo: "Id", largura: "w-14" },
            { chave: "instancia", titulo: "Peça", opcoes: instancias.map((i) => [i, nomeDe(i)]) },
            { chave: "condicao", titulo: "Nome da condição" },
            { chave: "solicitacao", titulo: "S: o que mede", opcoes: Object.entries(TIPOS_DE_SOLICITACAO) },
            { chave: "interface", titulo: "Em qual ligação", opcoes: [["", "—"], ...conjunto.interfaces.map((i): [string, string] => [i.id, `${i.id} (${nomeDe(i.a.instancia)} – ${i.b ? nomeDe(i.b.instancia) : "chão"})`])] },
            { chave: "limite", titulo: "R (limite)", largura: "w-20" },
            { chave: "unidade", titulo: "Unidade", opcoes: unidadesDeLimite.map((u) => [u, u]) },
          ]}
          aplicar={(l) => aoMudar(aplicarCriterios(conjunto, l))}
          nova={() => ({
            id: proximoId("k", conjunto.criterios.map((k) => k.id)), instancia: instancias[0] ?? "", condicao: "Critério",
            solicitacao: "forca_na_interface" as const, interface: conjunto.interfaces[0]?.id ?? "", limite: "1", unidade: "kN",
          })} />
        <p className="text-[11.5px] text-muted">
          Cada linha é U = S/R. S sai do equilíbrio (força ou momento numa interface, ou o momento máximo da peça);
          R é o limite adotado. Com um parâmetro incógnito (λ), os Resultados dão o maior λ que atende todas as linhas em todos os casos.
        </p>
      </>
    )
  }
  if (subaba === "1. Peças") {
    return <Tabela nome="Componentes" linhas={linhasDeComponentes(conjunto)}
      colunas={[{ chave: "id", titulo: "Id", largura: "w-28" }, { chave: "nome", titulo: "Nome", largura: "w-40" },
        { chave: "portas", titulo: "Portas: onde ela se liga (nome, x, y em mm)",
          editor: (v, trocar, _k, l) => <EditorDePortas valor={v} trocar={trocar} id={l.id} /> }]}
      aplicar={(l) => aoMudar(aplicarComponentes(conjunto, l))}
      nova={() => ({ id: proximoId("peca", instancias), nome: "Peça", portas: "p=0;0" })} />
  }
  if (subaba === "2. Ligações") {
    return <Tabela nome="Interfaces" linhas={linhasDeInterfaces(conjunto)}
      colunas={[
        { chave: "id", titulo: "Id", largura: "w-16" },
        { chave: "tipo", titulo: "Tipo", opcoes: Object.entries(TIPOS_DE_INTERFACE), largura: "w-32" },
        { chave: "a", titulo: "Liga (peça e porta)", editor: (v, trocar, k) => <EditorDeLado valor={v} trocar={trocar} conjunto={conjunto} rotulo={`Ligação ${k + 1}, lado a`} testId={`Interfaces-${k}-a`} /> },
        { chave: "b", titulo: "a (peça e porta, ou chão)", editor: (v, trocar, k) => <EditorDeLado valor={v} trocar={trocar} conjunto={conjunto} permitirSolo rotulo={`Ligação ${k + 1}, lado b`} testId={`Interfaces-${k}-b`} /> },
        { chave: "graus", titulo: "O que passa", editor: (v, trocar, k) => <EditorDeGraus valor={v} trocar={trocar} testId={`Interfaces-${k}-graus`} /> },
        { chave: "rigidez", titulo: "Rigidez (molas)", editor: (v, trocar, k, l) => <EditorDeRigidez valor={v} trocar={trocar} tipo={l.tipo} testId={`Interfaces-${k}-rigidez`} /> },
      ]}
      aplicar={(l) => aoMudar(aplicarInterfaces(conjunto, l))}
      nova={() => ({ id: proximoId("i", conjunto.interfaces.map((i) => i.id)), tipo: "articulacao" as const, a: `${instancias[0] ?? "peca"}.p`, b: "solo", graus: "padrão", rigidez: "" })} />
  }
  if (subaba === "4. Parâmetros") {
    return <Tabela nome="Parâmetros" linhas={linhasDeParametros(conjunto)}
      colunas={[{ chave: "id", titulo: "Id", largura: "w-28" }, { chave: "incognita", titulo: "Incógnita (λ da trajetória)" }, { chave: "valor", titulo: "Valor (vazio = sem número)" }]}
      aplicar={(l) => aoMudar(aplicarParametros(conjunto, l))}
      nova={() => ({ id: proximoId("p", conjunto.parametros.map((p) => p.id)), incognita: false, valor: "1" })} />
  }
  return (
    <>
      <Tabela nome="Fontes" linhas={linhasDeFontes(conjunto)}
        colunas={[
          { chave: "id", titulo: "Id", largura: "w-16" },
          { chave: "instancia", titulo: "Na peça", opcoes: instancias.map((i) => [i, nomeDe(i)]) },
          { chave: "x", titulo: "x (mm)", largura: "w-24" }, { chave: "y", titulo: "y (mm)", largura: "w-24" },
          { chave: "fx", titulo: "Fx (→ +)", largura: "w-24" }, { chave: "fy", titulo: "Fy (↑ +)", largura: "w-24" },
          { chave: "unidade", titulo: "Unidade", opcoes: unidadesDeForca.map((u) => [u, u]) },
          { chave: "multiplicador", titulo: "Multiplicador", opcoes: [["", "— (fixa)"], ...conjunto.parametros.map((p): [string, string] => [p.id, p.id === "lambda" ? "λ" : p.id])] },
        ]}
        aplicar={(l) => aoMudar(aplicarFontes(conjunto, l))}
        nova={() => ({ id: proximoId("F", conjunto.fontes.map((f) => f.id)), instancia: instancias[0] ?? "", x: "0", y: "0", fx: "0", fy: "-1", unidade: "kN", multiplicador: "" })} />
      <Tabela nome="Casos" linhas={linhasDeCasos(conjunto)}
        colunas={[{ chave: "id", titulo: "Id", largura: "w-16" }, { chave: "nome", titulo: "Nome do caso", largura: "w-40" },
          { chave: "parcelas", titulo: "Fator de cada carga neste caso (vazio = não entra)",
            editor: (v, trocar, _k, l) => <EditorDeParcelas valor={v} trocar={trocar} conjunto={conjunto} caso={l.id} /> }]}
        aplicar={(l) => aoMudar(aplicarCasos(conjunto, l))}
        nova={() => ({ id: proximoId("c", conjunto.casos.map((k) => k.id)), nome: "Caso", parcelas: conjunto.fontes.map((f) => f.id).join(", ") })} />
    </>
  )
}

// ---------------------------------------------------------------- resultados

const GRAU = { ux: "Rx", uy: "Ry", rz: "Mz", uz: "Rz", rx: "Mx", ry: "My" } as const

function Resultados({ conjunto, resultado, erro }: {
  conjunto: Conjunto; resultado: import("@/services/api").ResultadoDoConjunto | undefined; erro?: string
}) {
  const { t } = useTranslation()
  if (erro) return <p className="text-[12px] text-err">{erro}</p>
  if (!resultado) return <p className="text-[12px] text-muted">Monte o conjunto no modo Modelo.</p>
  const nomeDoCaso = Object.fromEntries(conjunto.casos.map((k) => [k.id, k.nome]))
  return (
    <div className="space-y-3 text-[12px]" data-testid="resultados-do-conjunto">
      <div>
        Estado: <b data-testid="estado-do-resultado">{NOME_DO_ESTADO[resultado.estado]}</b>
        {resultado.faltam.map((f) => <p key={f} className="text-muted">Falta: {f}</p>)}
        {resultado.avisos.map((a) => <p key={a} className="text-warn">{a}</p>)}
      </div>
      {resultado.metodo === "rigidez_linear" && (
        <p className="text-muted" data-testid="metodo-do-conjunto">
          Resolvido pela rigidez linear: as molas cedem e as demais interfaces são rígidas (peças como corpos rígidos).
        </p>
      )}
      {resultado.deslocamentos.length > 0 && (
        <Secao titulo="Deslocamentos dos corpos (na origem global)">
          <table className="w-full border-collapse" aria-label="Deslocamentos">
            <thead><tr className="text-left text-muted"><th>Corpo</th><th>{t("structure.case")}</th><th>Grau</th><th>Valor</th></tr></thead>
            <tbody>
              {resultado.deslocamentos.map((d) => (
                <tr key={`${d.instancia}-${d.caso}-${d.grau}`} data-testid={`deslocamento-${d.instancia}-${d.grau}`}>
                  <td>{d.instancia}</td><td>{nomeDoCaso[d.caso] ?? d.caso}</td><td>{d.grau}</td>
                  <td className="font-mono">{textoDoDeslocamento(d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Secao>
      )}
      {resultado.reacoes.length > 0 && (
        <Secao titulo="Reações nas interfaces (esforço do lado b sobre o lado a)">
          <table className="w-full border-collapse" aria-label="Reações">
            <thead><tr className="text-left text-muted"><th>Interface</th><th>{t("structure.case")}</th><th>Componente</th><th>Valor</th></tr></thead>
            <tbody>
              {resultado.reacoes.map((r) => (
                <tr key={`${r.interface}-${r.caso}-${r.grau}`} data-testid={`reacao-${r.interface}-${r.grau}`}>
                  <td>{r.interface}</td><td>{nomeDoCaso[r.caso] ?? r.caso}</td><td>{GRAU[r.grau]}</td>
                  <td className="font-mono">{textoDaReacao(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Secao>
      )}
      {Object.entries(resultado.equilibrio).map(([caso, residuos]) => (
        <Secao key={caso} titulo={`Equilíbrio — ${nomeDoCaso[caso] ?? caso} (resíduo, N ou N·mm)`}>
          <ul className="font-mono">{Object.entries(residuos).map(([corpo, r]) => <li key={corpo}>{corpo}: {r.toExponential(2)}</li>)}</ul>
        </Secao>
      ))}
      {Object.entries(resultado.caminho).map(([caso, caminhos]) => (
        <Secao key={caso} titulo={`Caminho de carga — ${nomeDoCaso[caso] ?? caso}`}>
          <ul data-testid="caminho-de-carga">{caminhos.map((c) => <li key={c.join()}>{c.join(" → ")}</li>)}</ul>
        </Secao>
      ))}
    </div>
  )
}

/**
 * Os casos de carga do conjunto, no modo Montar: as cargas novas entram no caso ativo e as dos outros
 * ficam apagadas na prancheta. Duplo clique renomeia; "+" cria; o × tira o caso e as cargas dele.
 */
function BarraDeCasos({ portico, ativo, definirAtivo, aoMudar }: {
  portico: Portico; ativo: string; definirAtivo: (c: string) => void; aoMudar: (p: Portico) => void
}) {
  const { t } = useTranslation()
  const [editando, definirEditando] = useState<string | null>(null)
  const casos = casosDo(portico)
  return (
    <div className="ml-2 flex items-center gap-0.5 text-[12px]" role="tablist" aria-label={t("structure.loadCases")} data-testid="casos-do-conjunto">
      <span className="mr-1 text-muted" title={t("structure.activeCaseHint")}>{t("structure.case")}:</span>
      {casos.map((c) => editando === c ? (
        <input key={c} autoFocus defaultValue={c} className="h-6 w-20 rounded border border-accent bg-surface px-1 text-[12px]" data-testid="nome-do-caso"
          onBlur={(e) => { const novo = e.target.value.trim(); if (novo && novo !== c) { aoMudar(renomearCaso(portico, c, novo)); if (ativo === c) definirAtivo(novo) } definirEditando(null) }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") definirEditando(null) }} />
      ) : (
        <span key={c} className={cx("group flex h-6 items-center rounded", c === ativo ? "bg-accent-soft text-accent" : "hover:bg-surface")}>
          <button type="button" role="tab" aria-selected={c === ativo} className="px-2" data-testid={`caso-${c}`}
            title={t("structure.renameCase", { count: cargasDoCaso(portico, c) })}
            onClick={() => definirAtivo(c)} onDoubleClick={() => definirEditando(c)}>
            {c} <span className="text-[10.5px] text-muted">({cargasDoCaso(portico, c)})</span>
          </button>
          {casos.length > 1 && (
            <button type="button" aria-label={t("structure.removeCase", { name: c })} className="hidden pr-1 text-muted group-hover:inline hover:text-err"
              onClick={() => {
                const n = cargasDoCaso(portico, c)
                if (n && !window.confirm(t("structure.confirmCaseRemoval", { name: c, count: n }))) return
                aoMudar(removerCaso(portico, c))
                if (ativo === c) definirAtivo(casos.find((x) => x !== c)!)
              }}>×</button>
          )}
        </span>
      ))}
      <button type="button" className="h-6 rounded px-1.5 text-muted hover:bg-surface hover:text-text" data-testid="novo-caso"
        title={t("structure.addCaseHint")} onClick={() => { const [q, novo] = adicionarCaso(portico); aoMudar(q); definirAtivo(novo) }}>{t("structure.addCase")}</button>
    </div>
  )
}
