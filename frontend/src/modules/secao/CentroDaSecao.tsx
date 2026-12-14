import { useTranslation } from "react-i18next"
/**
 * Desenhar seção no Studio: o editor de esboço do original, as propriedades calculadas pelo núcleo
 * e o documento `section` do projeto.
 *
 * Modos: **Geometria** (esboço, modelos prontos e o resumo da seção) e **Propriedades** (cartões,
 * tabela completa, propriedades exatas e partes). Cada valor diz de qual motor veio: "exato"
 * (contornos, teorema de Green) ou "malha" (elementos finitos), como na tela original.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FilePlus, Save, Shapes } from "lucide-react"
import { useMemo, useState } from "react"

import { useLarguraDoPainel } from "@/components/LarguraDoPainel"
import { Botao, cx, Linha, Secao, Vazio } from "@/components/ui"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"
import {
  abrirDxfNaSecao, abrirSecaoSalva, avaliarSecao, camadasDoDxf, criarDocumento, esbocoDoModelo,
  fontesDaSecao, gravarDocumento, obterDocumento, perfilNaSecao, salvarSecaoNoCatalogo,
  type SecaoAvaliada,
} from "@/services/api"
import { noPeloCaminho } from "@/modules/formula-studio/lib/grafo"
import { chaveDoCatalogo } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { MODOS_DA_SECAO, useEstacao } from "@/stores/workspace"

import { MemorialDaSecao } from "./MemorialDaSecao"
import { AnaliseDaSecao } from "./AnaliseDaSecao"
import { PranchetaDaSecao } from "./PranchetaDaSecao"
import { TesteDoDesenho } from "./TesteDoDesenho"
import { levarSecaoAoConjunto } from "@/modules/conjuntos/lib/volta"

const FORMATO = "gbenger-studio/secao/v1"
/** Somado à versão quando o desenho é trocado por fora: o editor só aceita versão mais nova. */
const POR_FORA = 1_000_000
const MODOS = MODOS_DA_SECAO
type Esboco = Record<string, unknown>

/** Esboço em branco (igual a ``esboco_vazio`` do backend): a prancheta abre pronta para desenhar. */
const esbocoEmBranco = (): Esboco => ({ versao: 1, pontos: { O: [0, 0] }, curvas: [], restricoes: [], cotas: [], variaveis: [] })
type Rascunho = {
  versao: number
  esboco: Esboco | null
  modelo: string | null
  configuracoes: unknown[]
  /** O nome com que a seção foi gravada no catálogo: liga os blocos do Montador a este documento. */
  catalogo: string | null
  alterado: boolean
}
const CAMPO = "h-7 w-full rounded border border-line bg-surface px-1.5 text-[12px]"

export function CentroDaSecao() {
  const { t } = useTranslation()
  const { abas, abaAtiva, projetoId, abrirAba, irPara } = useEstacao()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const aba = abas.find((a) => a.documentoId === abaAtiva && a.tipo === "section")
  const criar = useMutation({
    mutationFn: (id: string) => criarDocumento(id, "section", "Seção"),
    onSuccess: (doc) => {
      abrirAba({ documentoId: doc.id, tipo: "section", nome: doc.nome, projetoId: doc.projeto_id })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!aba) {
    return (
      <Vazio titulo={t("sketch.draw")}>
        <Botao
          variante="primario"
          disabled={criar.isPending}
          onClick={() => (projetoId ? criar.mutate(projetoId) : irPara("overview"))}
          data-testid="nova-secao"
        >
          <FilePlus size={14} /> {projetoId ? t("sketch.new") : t("sketch.openProject")}
        </Botao>
      </Vazio>
    )
  }
  return <DocumentoDeSecao key={aba.documentoId} documento={aba.documentoId} projetoId={aba.projetoId} />
}

function Selo({ motor }: { motor: string }) {
  const { t } = useTranslation()
  return (
    <span
      className={cx(
        "ml-1.5 rounded px-1 py-px text-[9.5px] font-semibold tracking-wide uppercase",
        motor === "exato" ? "bg-ok/15 text-ok" : "bg-accent-soft text-accent",
      )}
      title={motor === "exato" ? t("sketch.exactMethod") : t("sketch.meshMethod")}
    >
      {motor === "exato" ? t("sketch.exact") : motor === "malha" ? t("sketch.mesh") : motor}
    </span>
  )
}

function DocumentoDeSecao({ documento, projetoId }: { documento: string; projetoId: string }) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const chave = useMemo(() => ["rascunho-da-secao", documento], [documento])
  const modo = useEstacao((s) => s.vistas[documento]?.modoDaSecao) ?? "Geometria"
  const trocarModo = useEstacao((s) => s.definirModoDaSecao)
  const definirModo = (m: (typeof MODOS)[number]) => trocarModo(documento, m)
  const [versao, definirVersao] = useState(POR_FORA)
  const [ajuste, definirAjuste] = useState(1)
  const largura = useLarguraDoPainel("secao", 320)
  const rascunho = useQuery({
    queryKey: chave,
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: async (): Promise<Rascunho> => {
      const doc = await obterDocumento(documento)
      const salvo = doc.conteudo as {
        formato?: string
        esboco?: Esboco
        modelo?: string | null
        configuracoes?: unknown[]
        catalogo?: string | null
      }
      const valido = salvo.formato === FORMATO && salvo.esboco
      return {
        versao: doc.versao,
        esboco: valido ? salvo.esboco! : esbocoEmBranco(),
        modelo: salvo.modelo ?? null,
        configuracoes: salvo.configuracoes ?? [],
        catalogo: salvo.catalogo ?? null,
        alterado: false,
      }
    },
  })
  const fontes = useQuery({ queryKey: ["fontes-da-secao"], queryFn: fontesDaSecao, staleTime: Infinity })
  const esboco = rascunho.data?.esboco ?? null
  const conta = useQuery({
    queryKey: ["conta-da-secao", documento, esboco],
    queryFn: ({ signal }) => avaliarSecao(esboco as Esboco, signal),
    enabled: !!esboco,
    placeholderData: (anterior) => anterior,
  })
  const [modeloEscolhido, escolherModelo] = useState<string>("")
  const [medidas, definirMedidas] = useState<Record<string, number>>({})
  const modelo = fontes.data?.modelos.find((m) => m.id === (modeloEscolhido || rascunho.data?.modelo))

  function mudar(parcial: Partial<Rascunho>) {
    consultas.setQueryData<Rascunho>(chave, (atual) => atual && { ...atual, ...parcial, alterado: true })
  }

  function trocarPorFora(novo: Esboco, extra: Partial<Rascunho> = {}, aviso = "") {
    mudar({ esboco: novo, modelo: null, configuracoes: [], ...extra })
    definirVersao((v) => v + POR_FORA)
    definirAjuste((n) => n + 1)
    if (aviso) avisar("info", aviso)
  }
  const tratarErro = { onError: (erro: Error) => avisar("erro", erro.message) }
  const [perfil, escolherPerfil] = useState("")
  const [lado, escolherLado] = useState("")
  const porPerfil = useMutation({
    mutationFn: () => perfilNaSecao(perfil, lado || (fontes.data?.lados[0] ?? ""), esboco),
    onSuccess: (r) => trocarPorFora(r.esboco, {}, r.aviso ?? ""),
    ...tratarErro,
  })
  const abrirSalva = useMutation({
    mutationFn: (nome: string) => abrirSecaoSalva(nome),
    onSuccess: (r) => trocarPorFora(r.esboco, { configuracoes: r.configuracoes ?? [] }, r.aviso ?? ""),
    ...tratarErro,
  })
  const [dxf, definirDxf] = useState<{ arquivo: File; camadas: string[]; usar: string[]; origem: boolean } | null>(null)
  const lerCamadas = useMutation({
    mutationFn: (arquivo: File) => camadasDoDxf(arquivo).then((camadas) => ({ arquivo, camadas })),
    onSuccess: ({ arquivo, camadas }) => definirDxf({ arquivo, camadas, usar: camadas, origem: true }),
    ...tratarErro,
  })
  const abrirDxf = useMutation({
    mutationFn: () => abrirDxfNaSecao(dxf!.arquivo, dxf!.usar, dxf!.origem),
    onSuccess: (r) => trocarPorFora(r.esboco, {}, r.aviso ?? ""),
    ...tratarErro,
  })
  const [nomeNoCatalogo, definirNomeNoCatalogo] = useState("")
  const consultasGerais = useQueryClient()
  const noCatalogo = useMutation({
    mutationFn: async (nome: string) => {
      const r = await salvarSecaoNoCatalogo(nome, esboco!, rascunho.data?.configuracoes ?? [])
      mudar({ catalogo: nome })
      await salvar.mutateAsync()
      return r
    },
    onSuccess: (r) => {
      avisar("ok", `${r.nome} salva no catálogo: aparece nas listas de perfis.`)
      void consultasGerais.invalidateQueries({ queryKey: ["fontes-da-secao"] })
    },
    ...tratarErro,
  })

  const volta = useEstacao((s) => (s.volta?.secao === documento ? s.volta : null))
  const motivoDoMontador = useMotivoDoModulo("calculo")
  const motivoDaEstrutura = useMotivoDoModulo("estruturas")
  const motivoDaVolta = volta?.origem === "conjunto" ? motivoDaEstrutura : motivoDoMontador
  const { definirVolta, abrirAba: abrirOutraAba } = useEstacao()
  const voltarParaMontagem = () => {
    const destino = useEstacao.getState().abas.find((a) => a.documentoId === volta?.montagem)
    definirVolta(null)
    if (destino) abrirOutraAba(destino)
  }
  const salvarEVoltar = useMutation({
    mutationFn: async (nome: string) => {
      if (motivoDaVolta) throw new Error(motivoDaVolta)
      // O vínculo guarda a versão do documento de seção: grava a seção no projeto antes.
      if (consultas.getQueryData<Rascunho>(chave)?.catalogo !== nome) mudar({ catalogo: nome })
      if (consultas.getQueryData<Rascunho>(chave)?.alterado) await salvar.mutateAsync()
      return salvarSecaoNoCatalogo(nome, esboco!, rascunho.data?.configuracoes ?? [])
    },
    onSuccess: async (r, pedido) => {
      const nome = r.nome ?? pedido
      void consultasGerais.invalidateQueries({ queryKey: ["fontes-da-secao"] })
      if (motivoDoMontador) {
        await consultasGerais.invalidateQueries({ queryKey: chaveDoCatalogo, refetchType: "none" })
      } else {
        await consultasGerais.refetchQueries({ queryKey: chaveDoCatalogo })
      }
      if (volta?.origem === "conjunto") {
        const versaoDaSecao = consultas.getQueryData<Rascunho>(chave)?.versao ?? 0
        const vinculo = versaoDaSecao > 0 ? { documento, versao: versaoDaSecao } : null
        const ok = await levarSecaoAoConjunto(consultasGerais, volta.montagem, volta.no, nome, vinculo)
        avisar(ok ? "ok" : "alerta", ok ? `A seção ${nome} já está na peça do conjunto.` : `A seção ${nome} foi salva, mas a peça não está mais no conjunto.`)
        voltarParaMontagem()
        return
      }
      const alvo = volta ? useFormulas.getState().docs[volta.montagem] : undefined
      const no = volta && alvo?.estado ? noPeloCaminho(alvo.estado.grafo, volta.no) : undefined
      if (!volta || !no) {
        avisar("alerta", `A seção ${nome} foi salva, mas o bloco que a pediu não está mais na montagem: ` +
          "escolha-a na lista do bloco Seção desenhada.")
      } else {
        await useFormulas.getState().executar(volta.montagem, [{ acao: "opcao", no: volta.no, chave: "desenho", texto: nome }])
        const versaoDaSecao = consultas.getQueryData<Rascunho>(chave)?.versao ?? 0
        useFormulas.getState().vincular(volta.montagem, volta.no, { documento, nome, versao: versaoDaSecao })
        avisar("ok", `A seção ${nome}, que você acabou de desenhar, já está no bloco.`)
      }
      voltarParaMontagem()
    },
    ...tratarErro,
  })

  const aplicar = useMutation({
    mutationFn: ({ id, valores }: { id: string; valores: Record<string, number> }) => esbocoDoModelo(id, valores),
    onSuccess: (r, { id }) => {
      mudar({ esboco: r.esboco, modelo: id })
      definirVersao((v) => v + POR_FORA)
      definirAjuste((n) => n + 1)
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  const salvar = useMutation({
    mutationFn: async () => {
      const atual = consultas.getQueryData<Rascunho>(chave)
      if (!atual?.esboco) throw new Error("Desenhe ou abra uma seção antes de salvar.")
      const gravado = await gravarDocumento(documento, atual.versao, {
        formato: FORMATO,
        esboco: atual.esboco,
        modelo: atual.modelo,
        configuracoes: atual.configuracoes,
        catalogo: atual.catalogo,
      })
      consultas.setQueryData<Rascunho>(chave, (depois) =>
        depois && { ...depois, versao: gravado.versao, alterado: depois.esboco !== atual.esboco },
      )
    },
    onSuccess: async () => {
      await consultas.invalidateQueries({ queryKey: ["projeto", projetoId] })
      avisar("ok", t("sketch.savedProject"))
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  if (!rascunho.data) {
    return <Vazio titulo={rascunho.isError ? t("sketch.openError") : t("sketch.opening")}>{rascunho.error?.message}</Vazio>
  }
  const resultado = conta.data

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        <div role="tablist" aria-label={t("sketch.modes")} className="flex items-center gap-0.5">
          {MODOS.map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={modo === m}
              onClick={() => definirModo(m)}
              className={cx("h-7 rounded px-2.5 text-[12px]", modo === m ? "bg-surface-2 font-semibold" : "text-muted hover:text-text")}
            >
              {t("sketch." + ({ Geometria: "geometry", Propriedades: "properties", Análise: "analysis", Memorial: "report" } as const)[m])}
            </button>
          ))}
        </div>
        <div className="ml-2 text-[11.5px] text-muted" data-testid="situacao-da-secao">
          {conta.isFetching ? t("sketch.calculating") : resultado?.quadro ? resultado.quadro.forma.nome : esboco ? t("sketch.openSketch") : t("sketch.chooseOrDraw")}
        </div>
        <Botao
          className="ml-auto"
          disabled={!rascunho.data.alterado || salvar.isPending}
          onClick={() => salvar.mutate()}
          data-testid="salvar-secao"
        >
          <Save size={14} /> {rascunho.data.alterado ? t("sketch.save") : t("sketch.saved")}
        </Botao>
      </div>
      {modo === "Geometria" ? (
        <div className="relative grid min-h-0 flex-1" style={{ gridTemplateColumns: `minmax(0,1fr) ${largura.largura}px` }}>
          <div className="flex min-h-0 min-w-0 flex-col p-2">
            {esboco ? (
              <PranchetaDaSecao
                dados={{
                  esboco,
                  versao,
                  ajustar: ajuste,
                  problemas: resultado?.problemas ?? [],
                  marcas: (resultado?.marcas as never) ?? null,
                }}
                aoEditar={(evento) => {
                  definirVersao(evento.versao)
                  mudar({ esboco: evento.esboco, modelo: null })
                }}
              />
            ) : (
              <Vazio titulo={t("sketch.templateStart")}>
                {t("sketch.templateHelp")}
              </Vazio>
            )}
          </div>
          <aside className="min-h-0 overflow-y-auto border-l border-line bg-panel" aria-label={t("sketch.panel")}>
            {volta && (
              <div className="m-2 rounded-md border border-accent/40 bg-accent-soft p-2 text-[12px]" data-testid="aviso-de-volta">
                <p>
                  Você veio do <b>{volta.origem === "conjunto" ? "Estruturas" : "Montador"} ({volta.rotulo})</b>. Desenhe a seção, dê um nome e clique em <b>{t("sketch.saveReturn")}</b> (no
                  quadro Usar esta seção): ela volta já escolhida no bloco que a pediu.
                </p>
                <Botao className="mt-1.5" disabled={!!motivoDaVolta} onClick={voltarParaMontagem}
                  title={motivoDaVolta ?? `Volta (${volta.rotulo}) sem trazer seção nenhuma.`}>
                  {t("sketch.returnWithout")}
                </Botao>
                {motivoDaVolta && <p className="mt-1 text-warn">{motivoDaVolta}</p>}
              </div>
            )}
            <Secao titulo={t("sketch.template")}>
              <select
                aria-label={t("sketch.sectionTemplate")}
                className="h-7 w-full rounded border border-line bg-surface px-1 text-[12px]"
                value={modelo?.id ?? ""}
                onChange={(e) => {
                  escolherModelo(e.target.value)
                  definirMedidas({})
                }}
                data-testid="modelo-de-secao"
              >
                <option value="" disabled>
                  {t("sketch.choose")}
                </option>
                {fontes.data?.modelos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nome}
                  </option>
                ))}
              </select>
              {modelo && (
                <div className="mt-1.5">
                  {modelo.medidas.map((m) => (
                    <div key={m.chave} title={m.ajuda}>
                      <CampoDeValor
                        rotulo={m.rotulo}
                        valor={medidas[m.chave] ?? m.padrao}
                        unidade="mm"
                        aoConfirmar={(v) => v != null && definirMedidas((atual) => ({ ...atual, [m.chave]: v }))}
                        testId={`medida-${m.chave}`}
                      />
                    </div>
                  ))}
                  <Botao
                    variante="primario"
                    className="mt-2 w-full justify-center"
                    disabled={aplicar.isPending}
                    onClick={() => aplicar.mutate({ id: modelo.id, valores: medidas })}
                    data-testid="aplicar-modelo"
                  >
                    <Shapes size={14} /> {t("sketch.apply")}
                  </Botao>
                  {(esboco?.curvas as unknown[] | undefined)?.length ? (
                    <p className="mt-1 text-[11px] text-muted">{t("sketch.replaceSketch")}</p>
                  ) : null}
                </div>
              )}
            </Secao>
            <Secao titulo={t("sketch.catalogProfile")}>
              <select aria-label={t("sketch.catalogProfile")} className={CAMPO} value={perfil} onChange={(e) => escolherPerfil(e.target.value)} data-testid="perfil-do-catalogo">
                <option value="" disabled>{t("sketch.profileHint")}</option>
                {fontes.data?.perfis.map((p) => <option key={p}>{p}</option>)}
              </select>
              <div className="mt-1.5 flex gap-1.5">
                <select aria-label={t("sketch.placement")} className={CAMPO} value={lado || (fontes.data?.lados[0] ?? "")} onChange={(e) => escolherLado(e.target.value)}>
                  {fontes.data?.lados.map((l) => <option key={l}>{l}</option>)}
                </select>
                <Botao disabled={!perfil || porPerfil.isPending} onClick={() => porPerfil.mutate()} data-testid="por-perfil">{t("sketch.insert")}</Botao>
              </div>
              <p className="mt-1 text-[11px] text-muted">{t("sketch.insertHelp")}</p>
            </Secao>
            <Secao titulo={t("sketch.savedSection")}>
              {fontes.data?.salvas.length ? (
                <select aria-label={t("sketch.openSaved")} className={CAMPO} value="" onChange={(e) => e.target.value && abrirSalva.mutate(e.target.value)} data-testid="abrir-salva">
                  <option value="" disabled>{t("sketch.open")}</option>
                  {fontes.data.salvas.map((s) => <option key={s}>{s}</option>)}
                </select>
              ) : <p className="text-[12px] text-muted">{t("sketch.noSaved")}</p>}
            </Secao>
            <Secao titulo={t("sketch.importDxf")}>
              <input type="file" accept=".dxf,.dwg" aria-label={t("sketch.dxfFile")} className="w-full text-[11.5px]"
                data-testid="arquivo-dxf"
                onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) lerCamadas.mutate(f); e.currentTarget.value = "" }} />
              {dxf && (
                <div className="mt-1.5">
                  <div className="text-[11px] text-muted">{t("sketch.fileLayers", { file: dxf.arquivo.name })}</div>
                  {dxf.camadas.map((c) => (
                    <label key={c} className="flex items-center gap-1.5 text-[12px]">
                      <input type="checkbox" checked={dxf.usar.includes(c)}
                        onChange={(e) => definirDxf({ ...dxf, usar: e.target.checked ? [...dxf.usar, c] : dxf.usar.filter((x) => x !== c) })} />
                      {c}
                    </label>
                  ))}
                  <label className="mt-1 flex items-center gap-1.5 text-[12px]">
                    <input type="checkbox" checked={dxf.origem} onChange={(e) => definirDxf({ ...dxf, origem: e.target.checked })} />
                    {t("sketch.origin")}
                  </label>
                  <Botao className="mt-1.5 w-full justify-center" disabled={!dxf.usar.length || abrirDxf.isPending} onClick={() => abrirDxf.mutate()} data-testid="abrir-dxf">
                    {t("sketch.openSketchFile")}
                  </Botao>
                </div>
              )}
            </Secao>
            <Resumo resultado={resultado} />
            {resultado?.quadro && (
              <Secao titulo={t("sketch.useSection")}>
                <input className={CAMPO} aria-label={t("sketch.catalogName")} placeholder={resultado.nome_automatico ?? "Nome"}
                  value={nomeNoCatalogo} onChange={(e) => definirNomeNoCatalogo(e.target.value)} data-testid="nome-no-catalogo" />
                <Botao variante="primario" className="mt-1.5 w-full justify-center"
                  disabled={noCatalogo.isPending || resultado.pedacos !== 1}
                  onClick={() => noCatalogo.mutate(nomeNoCatalogo.trim() || resultado.nome_automatico || "Seção")}
                  data-testid="salvar-no-catalogo">
                  {t("sketch.saveCatalog")}
                </Botao>
                {volta && (
                  <Botao className="mt-1.5 w-full justify-center"
                    disabled={salvarEVoltar.isPending || resultado.pedacos !== 1 || !!motivoDaVolta}
                    title={motivoDaVolta ?? undefined}
                    onClick={() => salvarEVoltar.mutate(nomeNoCatalogo.trim() || resultado.nome_automatico || "Seção")}
                    data-testid="salvar-e-voltar">
                    {t("sketch.saveReturn")}
                  </Botao>
                )}
                {resultado.pedacos !== 1 && <p className="mt-1 text-[11px] text-warn">{t("sketch.joinParts")}</p>}
              </Secao>
            )}
          </aside>
          {largura.puxador}
        </div>
      ) : modo === "Propriedades" ? (
        <Propriedades resultado={resultado}>
          {esboco && resultado?.quadro && (
            <TesteDoDesenho
              esboco={esboco}
              configuracoes={(rascunho.data.configuracoes ?? []) as Record<string, unknown>[]}
              aoMudarEsboco={(novo) => {
                mudar({ esboco: novo })
                definirVersao((v) => v + POR_FORA)
              }}
              aoMudarConfiguracoes={(linhas) => mudar({ configuracoes: linhas })}
            />
          )}
        </Propriedades>
      ) : modo === "Análise" ? (
        <AnaliseDaSecao esboco={resultado?.quadro ? esboco : null} />
      ) : (
        <MemorialDaSecao esboco={resultado?.quadro ? esboco : null} projetoId={projetoId}
          documentoId={documento} versao={rascunho.data.versao} alterado={rascunho.data.alterado} />
      )}
    </div>
  )
}

function Resumo({ resultado }: { resultado: SecaoAvaliada | undefined }) {
  const { t } = useTranslation()
  if (!resultado) return null
  return (
    <>
      {resultado.problemas.length > 0 && (
        <Secao titulo={t("sketch.problems")}>
          {resultado.problemas.map((p, i) => (
            <p key={i} className="text-[12px] text-err">
              {p.mensagem}
            </p>
          ))}
        </Secao>
      )}
      {resultado.falha && <p className="px-3 py-2 text-[12px] text-err">{resultado.falha}</p>}
      {resultado.quadro && (
        <Secao titulo={t("sketch.section")}>
          <div className={cx("mb-1.5 text-[12.5px] font-semibold", resultado.quadro.forma.reconhecida ? "text-ok" : "text-accent")}>
            {resultado.quadro.forma.nome}
          </div>
          <div className="grid grid-cols-2 gap-1.5" data-testid="cartoes-da-secao">
            {resultado.quadro.cartoes.map((c) => (
              <div key={c.rotulo} className="rounded border border-line bg-surface px-2 py-1" title={c.ajuda}>
                <div className="text-[10.5px] text-muted">
                  {c.rotulo}
                  <Selo motor={c.motor} />
                </div>
                <div className="font-mono text-[12.5px] font-semibold">
                  {c.valor} <span className="font-sans text-[11px] font-normal text-muted">{c.unidade}</span>
                </div>
              </div>
            ))}
          </div>
          {resultado.quadro.alertas.map((a) => (
            <p key={a} className="mt-1.5 text-[11.5px] text-warn">
              {a}
            </p>
          ))}
        </Secao>
      )}
    </>
  )
}

const NOMES_EXATOS: Record<string, [string, string]> = {
  area: ["Área A", "mm²"],
  xc: ["Centro de gravidade x", "mm"],
  yc: ["Centro de gravidade y", "mm"],
  ix: ["Inércia Ix", "mm⁴"],
  iy: ["Inércia Iy", "mm⁴"],
  ixy: ["Produto de inércia Ixy", "mm⁴"],
}

function Propriedades({ resultado, children }: { resultado: SecaoAvaliada | undefined; children?: React.ReactNode }) {
  const { t } = useTranslation()
  if (!resultado?.quadro) {
    return <Vazio titulo={t("sketch.noProperties")}>{t("sketch.closeContour")}</Vazio>
  }
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-2">
        <section className="rounded-md border border-line bg-panel p-3">
          <h3 className="mb-1 text-[12px] font-semibold">{t("sketch.propertiesAll")}</h3>
          <table className="w-full text-[12px]" data-testid="propriedades-da-secao">
            <tbody>
              {resultado.propriedades.map((linha) => (
                <tr key={String(linha.Grandeza)} className="border-t border-line">
                  <td className="py-1 pr-2">
                    {String(linha.Grandeza)}
                    <Selo motor={String(linha.motor)} />
                  </td>
                  <td className="py-1 text-right font-mono">{String(linha.Valor)}</td>
                  <td className="py-1 pl-2 text-muted">{String(linha.Unidade)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11.5px] text-muted">{resultado.legenda}</p>
          {/* Correção do defeito 8: o original dizia que tudo vinha do contorno (Green). */}
          <p className="mt-1 text-[11.5px] text-muted" data-testid="motores-da-secao">
            Esta tabela e os cartões vêm da malha (elementos finitos), que também dá J, Cw, centro de
            cisalhamento e tensões. Área, centroide e inércias pelo contorno (teorema de Green), que o
            Montador e o teste do desenho usam, estão ao lado em "Pelo contorno".
          </p>
        </section>
        <div className="space-y-4">
          {resultado.exatas && (
            <section className="rounded-md border border-line bg-panel p-3">
              <h3 className="mb-1 text-[12px] font-semibold">{t("sketch.exactContour")}</h3>
              {Object.entries(NOMES_EXATOS).map(([chave, [nome, unidade]]) =>
                resultado.exatas && chave in resultado.exatas ? (
                  <Linha
                    key={chave}
                    rotulo={<>{nome}<Selo motor="exato" /></>}
                    valor={`${resultado.exatas[chave]!.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ${unidade}`}
                  />
                ) : null,
              )}
              <p className="mt-1.5 text-[11.5px] text-muted">
                É a conta que o Montador usa ao ler uma seção desenhada. Os cartões e a tabela ao lado vêm da malha.
              </p>
            </section>
          )}
          <section className="rounded-md border border-line bg-panel p-3">
            <h3 className="mb-1 text-[12px] font-semibold">{t("sketch.parts")}</h3>
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[11px] text-muted">
                  <th className="font-medium">{t("sketch.shape")}</th>
                  <th className="font-medium">{t("sketch.kind")}</th>
                  <th className="font-medium">{t("sketch.pointsOrSize")}</th>
                </tr>
              </thead>
              <tbody>
                {resultado.tabela.map((p, i) => (
                  <tr key={i} className="border-t border-line align-top">
                    <td className="py-1 pr-2">{String(p.forma)}</td>
                    <td className="py-1 pr-2">{String(p.tipo)}</td>
                    <td className="py-1 font-mono text-[11px] break-all">
                      {p.pontos ? String(p.pontos) : `b=${p.b ?? "—"} h=${p.h ?? "—"} x=${p.x ?? 0} y=${p.y ?? 0}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <div className="lg:col-span-2">{children}</div>
      </div>
    </div>
  )
}
