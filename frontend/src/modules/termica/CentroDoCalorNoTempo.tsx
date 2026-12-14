/**
 * Calor no tempo (TE-004): a página `app_pages/calor_no_tempo.py` do original, com as duas abas:
 * a peça de uma dimensão (parede, tubo, cilindro, esfera) e a seção desenhada. A seção vem de um
 * modelo pronto ou de uma seção desenhada no projeto (Desenhar seção). A conta refaz a cada
 * mudança e toca no tocador do original. Com projeto, cada cálculo é um documento.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileText, Plus, Save, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { dadoDoCampo, DadosNoDesenho } from "@/components/DadosNoDesenho"
import type { TFunction } from "i18next"
import { ComponenteOriginal } from "@/components/original/ComponenteOriginal"
import { TOCADOR } from "@/components/original/componentes"
import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { NumeroOpcional, TabelaDoMotor } from "@/modules/fluidos/pecas"
import {
  Ajuda, CampoEscolha, CampoNumero, GrupoComAjuda, linhaQueGoverna, Metrica, Opcoes, TabelaDeVerificacoes, useFormato,
  usoDaLinha, useVeredito,
} from "@/modules/metalica/comum"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { Resposta, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { api, baixarTrecho, dados, mensagemDoErro, obterDocumento, registrarDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

type S = components["schemas"]
type Entrada = S["EntradaDoCalor"]
type Peca = S["EntradaDaPeca"]
type Secao = S["EntradaDaSecaoNoTempo"]
type Face = S["FaceDoCalor"]
/** Os campos que faltam o servidor completa com o padrão da página. */
type Material = Partial<S["MaterialDoCalor"]>
type Tempo = Partial<S["TempoDoCalor"]>
type Catalogo = S["CatalogoDoCalor"]
type Calores = S["CaloresDoProjeto"]
type Gravado = S["CalorGravado"]
type Resultado = S["ResultadoDoCalor"]
type Atual = { id: string | null; nome: string; versao: number; registroIds: string[]; entrada: Entrada }

const K = "thermal.heat"
const INFORMAR = "Informar"
const CONDICOES = ["conveccao", "temperatura", "fluxo", "isolada"] as const
const UNIDADES = ["s", "min", "h"] as const
const daGravado = (r: Gravado): Atual => ({
  id: r.documento.id, nome: r.documento.nome, versao: r.documento.versao, registroIds: r.registro_ids ?? [], entrada: r.entrada,
})

export function CentroDoCalorNoTempo() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["calor-no-tempo", "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/thermal/transient-heat/catalog"), "project.readError"),
  })
  const calores = useQuery({
    queryKey: ["calor-no-tempo", projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/thermal/transient-heat/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  const pronto = catalogo.data && (!projetoId || calores.data)
  if (pronto) return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data!} calores={calores.data} />
  return <PaginaProjeto titulo={`${K}.title`}>
    <p className="max-w-4xl text-muted">{t(`${K}.subtitle`)}</p>
    <EsperaProjeto erro={catalogo.error ?? calores.error} />
  </PaginaProjeto>
}

function Tela({ projetoId, catalogo, calores }: { projetoId: string | null; catalogo: Catalogo; calores: Calores | undefined }) {
  const { t, i18n } = useTranslation()
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = calores?.calores ?? []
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
  const aba = e.aba ?? "peca"
  const [calculada, setCalculada] = useState(e)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(e), 300)
    return () => window.clearTimeout(espera)
  }, [e])
  const conta = useQuery({
    queryKey: ["calor-no-tempo", "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/thermal/transient-heat/calculate", { body: calculada }), "project.readError"),
  })
  const r = conta.data

  const atualizar = () => Promise.all([["calor-no-tempo", projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: e, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/thermal/transient-heat/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/thermal/transient-heat/projects/{projeto_id}", {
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
    mutationFn: () => dados(api.DELETE("/api/v1/thermal/transient-heat/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.calores[0] ? daGravado(restantes.calores[0]) : novo(0))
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
      if (projetoId) baixarArquivo(await baixarTrecho(projetoId, registroId), "memorial-calor-no-tempo.docx")
    },
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const veredito = useVeredito()
  const metricas = useMetricas(r)

  const barra = projetoId ? <section aria-label={t(`${K}.items`)} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <label htmlFor="calor-escolhido" className="sr-only">{t(`${K}.item`)}</label>
    <select id="calor-escolhido" className={cx(campo, "!w-56")} value={atual.id ?? ""} disabled={ocupado}
      onChange={(ev) => {
        const c = lista.find((x) => x.documento.id === ev.currentTarget.value)
        if (c && podeSair()) trocar(daGravado(c))
      }}>
      {!atual.id && <option value="">{t(`${K}.unsavedOption`, { nome: atual.nome })}</option>}
      {lista.map((x) => <option key={x.documento.id} value={x.documento.id}>
        {x.documento.nome} — {t(`${K}.tab.${x.resumo.aba}`)}{x.resumo.descricao ? ` · ${x.resumo.descricao}` : ""}
      </option>)}
    </select>
    <label htmlFor="calor-nome" className="sr-only">{t(`${K}.name`)}</label>
    <input id="calor-nome" className={cx(campo, "!w-44")} value={atual.nome} maxLength={120} onChange={(ev) => {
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

  const tituloDaAba = t(aba === "peca" ? `${K}.tabPart` : `${K}.tabSection`)
  const linhas = r?.verificacoes ?? []
  const pior = linhas.length ? linhaQueGoverna(linhas) : undefined
  const situacao = linhas.find((l) => /^(não|nao|not)/i.test(String(l.status)))?.status
    ?? linhas.find((l) => /^(alerta|aten|warn)/i.test(String(l.status)))?.status ?? linhas[0]?.status
  const uso = pior ? usoDaLinha(pior) : -1
  const resposta = r?.calculado && <Resposta rotulo={t("screen.results")} desatualizada={conta.isPlaceholderData}
    {...(linhas.length ? veredito(String(situacao)) : { tom: "neutro" as const, veredito: tituloDaAba })}
    aproveitamento={uso >= 0 ? uso : undefined} percentual={uso >= 0 ? `${Math.round(uso * 100)}%` : undefined}
    governa={pior && uso >= 0 ? t("screen.governsText", { nome: String(pior.nome) }) : undefined}
    metricas={metricas.slice(0, 4)} />

  const dadosDaTela = aba === "peca"
    ? <AbaDaPeca p={e.peca ?? catalogo.padrao.peca!} mudar={(peca) => mudar({ peca })} catalogo={catalogo} r={r} />
    : <AbaDaSecao s={e.secao ?? catalogo.padrao.secao!} mudar={(secao) => mudar({ secao })} catalogo={catalogo} r={r}
      projetoId={projetoId} />

  const abas: AbaDaTela[] = [
    { id: "resultados", titulo: t("screen.results"), conteudo:
      <ResultadoDoCalor r={r} aba={aba} erro={conta.isError ? conta.error : null} carregando={conta.isFetching} /> },
    ...(r?.calculado && r.conferencias ? [{ id: "conferencia", titulo: t(`${K}.check`), conteudo: <div className="space-y-2">
      <p className="text-muted">{t(`${K}.help.conferencia`)}</p>
      <TabelaDoMotor rotulo={t(`${K}.check`)} colunas={r.conferencias.colunas} linhas={r.conferencias.linhas} />
    </div> }] : []),
    ...(r?.calculado ? [{ id: "hipoteses", titulo: t(`${K}.assumptions`), conteudo:
      <ul className="max-w-4xl list-disc space-y-1 pl-5">{r.hipoteses?.map((h) => <li key={h}>{h}</li>)}</ul> }] : []),
  ]

  return <TelaDeCalculo
    titulo={<><h1>{t(`${K}.title`)}</h1><Ajuda texto={t(`${K}.subtitle`)} rotulo={t(`${K}.title`)} /></>}
    barra={barra} resposta={resposta} dados={dadosDaTela} abas={abas}>
    <div className="space-y-2">
      <div role="tablist" aria-label={t(`${K}.title`)} className="flex flex-wrap gap-1">
        {(["peca", "secao"] as const).map((a) => <Botao key={a} role="tab" aria-selected={aba === a}
          variante={aba === a ? "primario" : "normal"} onClick={() => mudar({ aba: a })}>
          {t(a === "peca" ? `${K}.tabPart` : `${K}.tabSection`)}
        </Botao>)}
      </div>
      {conta.isError && <p className="rounded border border-err/50 p-2 text-err">{mensagemDoErro(conta.error)}</p>}
      {r?.erros?.map((x) => <p key={x} className="rounded border border-err/50 p-2 text-err">{x}</p>)}
      <DadosNoDesenho dados={dadosDoDesenho(e, mudar, catalogo, t, i18n.language)} />
      {r?.cena && <div className={cx(conta.isFetching && "opacity-60")}>
        <ComponenteOriginal {...TOCADOR} rotulo="tocador-do-calor" dados={r.cena} />
      </div>}
    </div>
  </TelaDeCalculo>
}

/** Sobre a animação: as medidas da peça ou da seção e a temperatura de partida. */
function dadosDoDesenho(e: Entrada, mudar: (parte: Partial<Entrada>) => void, catalogo: Catalogo, t: TFunction, idioma: string) {
  if ((e.aba ?? "peca") === "peca") {
    const p: Peca = e.peca ?? catalogo.padrao.peca!
    const dado = (chave: "espessura_mm" | "diametro_mm" | "diametro_interno_mm" | "t_inicial", rotulo: string, padrao: number) =>
      dadoDoCampo(chave, t(`${K}.${rotulo}`), p[chave] ?? padrao, (v) => mudar({ peca: { ...p, [chave]: v } }), idioma)
    return [...((p.forma ?? "cilindro") === "parede" ? [dado("espessura_mm", "thickness", 50)]
      : [dado("diametro_mm", "outerD", 100), dado("diametro_interno_mm", "innerD", 0)]), dado("t_inicial", "tStart", 20)]
  }
  const s: Secao = e.secao ?? catalogo.padrao.secao!
  const modelo = s.documento_id ? undefined : catalogo.modelos.find((m) => m.id === s.modelo_id)
  return [
    ...(modelo?.medidas ?? []).map((m) => dadoDoCampo(m.chave, `${m.rotulo} (mm)`, s.medidas?.[m.chave] ?? m.padrao,
      (v) => mudar({ secao: { ...s, medidas: { ...(s.medidas ?? {}), [m.chave]: v } } }), idioma)),
    dadoDoCampo("t_inicial", t(`${K}.tStart`), s.t_inicial ?? 20, (v) => mudar({ secao: { ...s, t_inicial: v } }), idioma),
  ]
}

function CampoMaterial({ m, mudar, catalogo }: { m: Material; mudar: (m: Material) => void; catalogo: Catalogo }) {
  const { t } = useTranslation()
  const f = useFormato()
  const nome = m.nome ?? catalogo.materiais[0]!.nome
  const tabela = catalogo.materiais.find((x) => x.nome === nome)
  return <div className="grid gap-3">
    <CampoEscolha rotulo={t(`${K}.material`)} ajuda={t(`${K}.help.material`)} valor={tabela ? nome : INFORMAR}
      mudar={(v) => mudar({ ...m, nome: v })}
      opcoes={[...catalogo.materiais.map((x): [string, string] => [x.nome, x.nome]), [INFORMAR, t(`${K}.enter`)]]} />
    {tabela
      ? <div className="grid content-end gap-0.5 text-[11px] text-muted">
        <span>{t(`${K}.props`, { k: f(tabela.k, 2), rho: f(tabela.rho, 0), cp: f(tabela.cp, 0) })}</span>
        <span>{t(`${K}.alpha`, { alfa: f(tabela.alfa_mm2_s, 3), fonte: catalogo.fonte_materiais })}</span>
      </div>
      : <>
        <CampoNumero rotulo={t(`${K}.kLabel`)} ajuda={t(`${K}.help.k`)} valor={m.k ?? 60.5} minimo={1e-4} mudar={(k) => mudar({ ...m, k })} />
        <CampoNumero rotulo={t(`${K}.rhoLabel`)} ajuda={t(`${K}.help.rho`)} valor={m.rho ?? 7854} minimo={1e-3} mudar={(rho) => mudar({ ...m, rho })} />
        <CampoNumero rotulo={t(`${K}.cpLabel`)} ajuda={t(`${K}.help.cp`)} valor={m.cp ?? 434} minimo={1e-3} mudar={(cp) => mudar({ ...m, cp })} />
      </>}
  </div>
}

/** `_face` da página: o que encosta e os valores do tipo escolhido. */
function CampoFace({ titulo, face, mudar }: { titulo: string; face: Face; mudar: (f: Face) => void }) {
  const { t } = useTranslation()
  const tipo = face.tipo ?? "conveccao"
  return <div className="grid content-start gap-2" role="group" aria-label={titulo}>
    <p className="font-semibold">{titulo}</p>
    <CampoEscolha rotulo={t(`${K}.touches`)} ajuda={t(`${K}.help.face_tipo`)} valor={tipo}
      mudar={(v) => mudar({ ...face, tipo: v as Face["tipo"] })}
      opcoes={CONDICOES.map((c): [string, string] => [c, t(`${K}.cond.${c}`)])} />
    <div className="grid gap-2">
      {tipo === "conveccao" && <>
        <CampoNumero rotulo={t(`${K}.hLabel`)} ajuda={t(`${K}.help.h`)} valor={face.h ?? 10} minimo={0.01} passo={10}
          mudar={(h) => mudar({ ...face, h })} />
        <CampoNumero rotulo={t(`${K}.tFluid`)} ajuda={t(`${K}.help.t_fluido`)} valor={face.t_fluido ?? 20} minimo={-273} passo={5}
          mudar={(t_fluido) => mudar({ ...face, t_fluido })} />
      </>}
      {tipo === "temperatura" && <CampoNumero rotulo={t(`${K}.tFixed`)} ajuda={t(`${K}.help.t_fixa`)} valor={face.t_fixa ?? 20}
        minimo={-273} passo={5} mudar={(t_fixa) => mudar({ ...face, t_fixa })} />}
      {tipo === "fluxo" && <CampoNumero rotulo={t(`${K}.flux`)} ajuda={t(`${K}.help.fluxo`)} valor={face.fluxo ?? 5000} passo={500}
        mudar={(fluxo) => mudar({ ...face, fluxo })} />}
    </div>
  </div>
}

function CampoTempo({ tempo, mudar }: { tempo: Tempo; mudar: (t: Tempo) => void }) {
  const { t } = useTranslation()
  return <div className="grid gap-3">
    <Opcoes rotulo={t(`${K}.duration`)} ajuda={t(`${K}.help.duracao_modo`)} valor={tempo.automatico === false ? "informar" : "auto"}
      mudar={(v) => mudar({ ...tempo, automatico: v === "auto" })} opcoes={["auto", "informar"]}
      nomeDe={(v) => t(v === "auto" ? `${K}.auto` : `${K}.enterTime`)} />
    {tempo.automatico === false ? <>
      <CampoNumero rotulo={t(`${K}.time`)} ajuda={t(`${K}.help.duracao`)} valor={tempo.duracao ?? 30} minimo={0.001} passo={5}
        mudar={(duracao) => mudar({ ...tempo, duracao })} />
      <CampoEscolha rotulo={t(`${K}.unit`)} ajuda={t(`${K}.help.duracao_unidade`)} valor={tempo.unidade ?? "min"}
        mudar={(v) => mudar({ ...tempo, unidade: v as Tempo["unidade"] })} opcoes={UNIDADES.map((u): [string, string] => [u, u])} />
    </> : null}
    <NumeroOpcional rotulo={t(`${K}.target`)} ajuda={t(`${K}.help.alvo`)} valor={tempo.alvo ?? null}
      mudar={(alvo) => mudar({ ...tempo, alvo })} />
  </div>
}

function situacaoDa(p: Peca): "parede" | "macica" | "oca" {
  if (p.forma === "parede") return "parede"
  return (p.diametro_interno_mm ?? 0) <= 0 ? "macica" : "oca"
}

function AbaDaPeca({ p, mudar, catalogo, r }: { p: Peca; mudar: (p: Peca) => void; catalogo: Catalogo; r: Resultado | undefined }) {
  const { t } = useTranslation()
  const muda = (parte: Partial<Peca>) => mudar({ ...p, ...parte })
  const forma = p.forma ?? "cilindro"
  const situacao = situacaoDa(p)
  const face = (lado: "a" | "b") => (lado === "a" ? p.face_a : p.face_b) ?? catalogo.faces_padrao[`${situacao}_${lado}`]!
  const tempo: Tempo = p.tempo ?? {}
  return <>
    <GrupoComAjuda titulo={t(`${K}.secPart`)} ajuda={t(`${K}.help.sec_peca`)}>
      <div className="grid gap-3">
        <CampoEscolha rotulo={t(`${K}.shape`)} ajuda={t(`${K}.help.forma`)} valor={forma}
          mudar={(v) => muda({ forma: v as Peca["forma"] })}
          opcoes={(["parede", "cilindro", "esfera"] as const).map((x): [string, string] => [x, t(`${K}.shape.${x}`)])} />
        {forma === "parede"
          ? <><CampoNumero rotulo={t(`${K}.thickness`)} ajuda={t(`${K}.help.espessura`)} valor={p.espessura_mm ?? 50} minimo={0.01}
            passo={5} mudar={(espessura_mm) => muda({ espessura_mm })} /></>
          : <>
            <CampoNumero rotulo={t(`${K}.outerD`)} ajuda={t(`${K}.help.diametro`)} valor={p.diametro_mm ?? 100} minimo={0.01} passo={5}
              mudar={(diametro_mm) => muda({ diametro_mm })} />
            <CampoNumero rotulo={t(`${K}.innerD`)} ajuda={t(`${K}.help.diametro_interno`)} valor={p.diametro_interno_mm ?? 0} minimo={0}
              passo={5} mudar={(diametro_interno_mm) => muda({ diametro_interno_mm })} />
          </>}
        <CampoNumero rotulo={t(`${K}.tStart`)} ajuda={t(`${K}.help.t_inicial`)} valor={p.t_inicial ?? 20} minimo={-273} passo={5}
          mudar={(t_inicial) => muda({ t_inicial })} />
      </div>
      <CampoMaterial m={p.material ?? {}} mudar={(material) => muda({ material: material as S["MaterialDoCalor"] })} catalogo={catalogo} />
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secFaces`)} ajuda={t(`${K}.help.sec_faces`)}>
      <div className="grid gap-4">
        {situacao !== "macica" && <CampoFace titulo={t(`${K}.face.${situacao}_a`)} face={face("a")} mudar={(face_a) => muda({ face_a })} />}
        <CampoFace titulo={t(`${K}.face.${situacao}_b`)} face={face("b")} mudar={(face_b) => muda({ face_b })} />
      </div>
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secTime`)} ajuda={t(`${K}.help.sec_tempo`)}>
      <CampoTempo tempo={tempo} mudar={(novo) => muda({ tempo: novo as S["TempoDoCalor"] })} />
      {tempo.alvo != null && <div className="grid gap-3">
        <CampoEscolha rotulo={t(`${K}.point`)} ajuda={t(`${K}.help.ponto`)}
          valor={r?.nomes_dos_pontos?.includes(p.ponto ?? "") ? p.ponto! : (r?.nomes_dos_pontos?.[0] ?? "")}
          mudar={(ponto) => muda({ ponto })} opcoes={(r?.nomes_dos_pontos ?? []).map((n): [string, string] => [n, n])} />
        <NumeroOpcional rotulo={t(`${K}.deadline`)} ajuda={t(`${K}.help.prazo`)} valor={p.prazo ?? null} mudar={(prazo) => muda({ prazo })} />
        <CampoEscolha rotulo={t(`${K}.unit`)} ajuda={t(`${K}.help.duracao_unidade`)} valor={p.prazo_unidade ?? "min"}
          mudar={(v) => muda({ prazo_unidade: v as Peca["prazo_unidade"] })} opcoes={UNIDADES.map((u): [string, string] => [u, u])} />
      </div>}
    </GrupoComAjuda>
  </>
}

/** As seções desenhadas do projeto (documentos `section`), com o esboço de cada uma. */
function useSecoesDoProjeto(projetoId: string | null) {
  const projeto = useProjeto(projetoId)
  return (projeto.data?.documentos ?? []).filter((d) => d.tipo === "section")
}

function AbaDaSecao({ s, mudar, catalogo, r, projetoId }: {
  s: Secao; mudar: (s: Secao) => void; catalogo: Catalogo; r: Resultado | undefined; projetoId: string | null
}) {
  const { t } = useTranslation()
  const muda = (parte: Partial<Secao>) => mudar({ ...s, ...parte })
  const secoes = useSecoesDoProjeto(projetoId)
  const modelo = catalogo.modelos.find((m) => m.id === s.modelo_id)
  const origem = s.documento_id ? `doc:${s.documento_id}` : (modelo?.id ?? "tubo_circ")
  const escolher = async (valor: string) => {
    if (valor.startsWith("doc:")) {
      const id = valor.slice(4)
      const doc = await obterDocumento(id)
      const esboco = (doc.conteudo as { esboco?: Record<string, unknown> } | null)?.esboco ?? null
      muda({ documento_id: id, esboco, modelo_id: null })
    } else {
      muda({ modelo_id: valor, documento_id: null, esboco: null, medidas: {} })
    }
  }
  const tempo: Tempo = s.tempo ?? {}
  return <>
    <GrupoComAjuda titulo={t(`${K}.secPart`)} ajuda={t(`${K}.help.sec_secao`)}>
      <div className="grid gap-3">
        <CampoEscolha rotulo={t(`${K}.origin`)} ajuda={t(`${K}.help.origem`)} valor={origem} mudar={(v) => { void escolher(v) }}
          opcoes={[
            ...secoes.map((d): [string, string] => [`doc:${d.id}`, t(`${K}.projectSection`, { nome: d.nome })]),
            ...catalogo.modelos.map((m): [string, string] => [m.id, m.nome]),
          ]} />
        {modelo && !s.documento_id && <div className="grid gap-3">
          {modelo.medidas.map((m) => <CampoNumero key={`${modelo.id}-${m.chave}`} rotulo={`${m.rotulo} (mm)`} ajuda={m.ajuda}
            valor={s.medidas?.[m.chave] ?? m.padrao} minimo={0} passo={1}
            mudar={(v) => muda({ medidas: { ...(s.medidas ?? {}), [m.chave]: v } })} />)}
        </div>}
      </div>
      <div className="grid gap-3">
        <CampoNumero rotulo={t(`${K}.tStart`)} ajuda={t(`${K}.help.t_inicial`)} valor={s.t_inicial ?? 20} minimo={-273} passo={5}
          mudar={(t_inicial) => muda({ t_inicial })} />
      </div>
      <CampoMaterial m={s.material ?? {}} mudar={(material) => muda({ material: material as S["MaterialDoCalor"] })} catalogo={catalogo} />
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secFaces`)} ajuda={t(`${K}.help.sec_contornos`)}>
      <div className="grid gap-4">
        <CampoFace titulo={t(`${K}.face.fora`)} face={s.fora ?? catalogo.faces_padrao.fora!} mudar={(fora) => muda({ fora })} />
        {r?.grade?.tem_furo
          ? <CampoFace titulo={t(`${K}.face.furos`)} face={s.furos ?? catalogo.faces_padrao.furos!} mudar={(furos) => muda({ furos })} />
          : r?.grade && <p className="text-[11px] text-muted">{t(`${K}.noHole`)}</p>}
      </div>
    </GrupoComAjuda>
    <GrupoComAjuda titulo={t(`${K}.secTime`)} ajuda={t(`${K}.help.sec_tempo`)}>
      <CampoTempo tempo={tempo} mudar={(novo) => muda({ tempo: novo as S["TempoDoCalor"] })} />
    </GrupoComAjuda>
  </>
}

const AJUDAS: Record<string, string> = {
  duracao: "res_duracao", tau: "res_tau", alvo: "res_alvo", fim: "res_final", calor: "res_calor", estabiliza: "res_estabiliza",
  equaliza: "res_equaliza", diferenca: "res_diferenca", quente: "res_quente", media: "res_media", frio: "res_frio",
  alvo_secao: "res_alvo_secao",
}

/** Os números do resultado, já com o nome e o valor para mostrar. */
function useMetricas(r: Resultado | undefined) {
  const { t } = useTranslation()
  const f = useFormato()
  return (r?.calculado ? r.metricas ?? [] : []).map((m) => ({
    chave: m.chave,
    rotulo: t(`${K}.m.${m.chave}`, { nome: m.nome, alvo: m.alvo == null ? "" : f(m.alvo, 1) }),
    valor: m.codigo ? t(`${K}.v.${m.codigo}`, m.valores ?? {}) : m.texto,
  }))
}

function ResultadoDoCalor({ r, aba, erro, carregando }: { r: Resultado | undefined; aba: string; erro: unknown; carregando: boolean }) {
  const { t } = useTranslation()
  const f = useFormato()
  const titulo = t(aba === "peca" ? `${K}.secResultPart` : `${K}.secResultSection`)
  const metricas = useMetricas(r)
  return <div className="space-y-2">
    <h2 className="flex items-center gap-1 font-semibold">{titulo}<Ajuda texto={t(`${K}.help.sec_resultado`)} rotulo={titulo} /></h2>
    {erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : !r
      ? <p className="text-muted">{t(`${K}.calculating`)}</p>
      : <div className={cx("space-y-3", carregando && "opacity-60")} data-testid="resultado-do-calor">
        {r.erros?.map((e) => <p key={e} role="alert" className="rounded border border-err/50 p-2 text-err">{e}</p>)}
        {r.calculado && <>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
            {metricas.map((m) => <Metrica key={m.chave} ajuda={t(`${K}.help.${AJUDAS[m.chave] ?? "res_duracao"}`)}
              rotulo={m.rotulo} valor={m.valor} />)}
          </div>
          {r.avisos?.map((a) => <p key={a} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
          {r.biot != null && (r.uniforme
            ? <p className="rounded border border-line p-2">{t(`${K}.uniform`, { biot: f(r.biot, 3) })}</p>
            : <p className="flex items-center gap-1 text-[11px] text-muted">
              {t(`${K}.biot`, { biot: f(r.biot, 3) })}<Ajuda texto={t(`${K}.help.res_biot`)} rotulo="Bi" />
            </p>)}
          {r.nao_chega && <p className="rounded border border-warn/50 p-2 text-warn">
            {t(`${K}.notReached`, { nome: r.nao_chega.nome, alvo: f(r.nao_chega.alvo, 1), ultimo: f(r.nao_chega.ultimo, 1) })}
            {r.nao_chega.final != null && t(`${K}.notReachedFinal`, { final: f(r.nao_chega.final, 1) })}
          </p>}
          {r.grade && <p className="text-[11px] text-muted">
            {t(`${K}.grid`, { celulas: r.grade.celulas, area: f(r.grade.area_mm2, 1), fora: f(r.grade.contorno_fora_mm, 1) })}
            {r.grade.tem_furo ? t(`${K}.gridHoles`, { furos: f(r.grade.contorno_furos_mm, 1) }) : "."}
          </p>}
          {(r.verificacoes?.length ?? 0) > 0 && <TabelaDeVerificacoes linhas={r.verificacoes ?? []} />}
        </>}
      </div>}
  </div>
}
