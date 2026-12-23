import { useTranslation } from "react-i18next"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"

import { Botao } from "@/components/ui"
import { Quadro, SECAO } from "@/modules/plataforma/MolduraDoProjeto"
import { useEdicaoProjeto, usePainel } from "@/modules/plataforma/projeto-consultas"
import {
  baixarPacoteDeEntrega, conteudoDaEntrega, emitirMemorialGeral, listarRegistros, mensagemDoErro, opcoesDoMemorial,
  type OpcoesDoMemorial, type PedidoDoMemorial,
} from "@/services/api"
import { useRascunho } from "@/stores/rascunhos"
import { useEstacao } from "@/stores/workspace"

import { baixarArquivo, useMemorialSeparado } from "./emissao"

type Perfil = OpcoesDoMemorial["perfil"]
type Identificacao = OpcoesDoMemorial["identificacao"]
type Contexto = OpcoesDoMemorial["contexto"]

const CAIXA = "min-w-0 rounded border border-line bg-bg px-2 py-1.5 outline-none focus:border-accent"
const CAMPO = `w-full ${CAIXA}`
const IDENTIFICACAO: (keyof Identificacao)[] = [
  "titulo", "subtitulo", "codigo", "revisao", "emissao", "situacao", "responsavel", "verificador", "aprovador",
]
const CONTEXTO: (keyof Contexto)[] = ["sistema", "vinculos", "acoes", "combinacoes", "modelo", "servico", "validacao"]
/** Os dois textos que fecham o memorial: saem em todos os perfis com a seção da conclusão. */
const CONCLUSAO: (keyof Contexto)[] = ["conclusao_geral", "recomendacoes"]
const DO_MODELO = "modelo_geometria"

const COLUNAS = "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_26rem] 2xl:grid-cols-[minmax(0,1fr)_30rem]"

export function MemoriaisRegistrados({ projetoId, versoes, calculos, consolidado }: { projetoId: string; versoes: string; calculos: ReactNode; consolidado: ReactNode }) {
  const { t } = useTranslation()
  const registros = useQuery({
    queryKey: ["registros", projetoId, versoes],
    queryFn: () => listarRegistros(projetoId),
  })
  const opcoes = useQuery({
    queryKey: ["opcoes-do-memorial", projetoId, versoes],
    queryFn: () => opcoesDoMemorial(projetoId), placeholderData: (anterior) => anterior,
  })
  const erro = registros.error || opcoes.error
  if (registros.data && opcoes.data)
    return <Emissao projetoId={projetoId} versoes={versoes} opcoes={opcoes.data} registros={registros.data} calculos={calculos} consolidado={consolidado} />
  return <div className={COLUNAS}>{calculos}<div className="flex flex-col gap-4">
    <Quadro titulo={t("docs.issue")}>{erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : <p className="text-muted">{t("docs.loadingRecords")}</p>}</Quadro>{consolidado}
  </div></div>
}

type Registro = Awaited<ReturnType<typeof listarRegistros>>[number]

function Emissao({ projetoId, versoes, opcoes, registros, calculos, consolidado }: {
  projetoId: string; versoes: string; opcoes: OpcoesDoMemorial; registros: Registro[]; calculos: ReactNode; consolidado: ReactNode
}) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const { data: painel } = usePainel(projetoId)
  const atuais = registros.filter((r) => r.situacao === "atual")
  const idsAtuais = atuais.map((r) => r.id)
  // Guarda o que fica de fora, não o que entra: o cálculo registrado depois já entra no memorial.
  const { valor: escolha, mudado, mudar, descartar } = useRascunho(`memorial:${projetoId}`, {
    perfil: opcoes.perfil, identificacao: opcoes.identificacao, contexto: opcoes.contexto,
    fora: opcoes.registros ? idsAtuais.filter((id) => !opcoes.registros!.includes(id)) : [],
  })
  const { perfil, identificacao, contexto } = escolha
  const definirIdentificacao = (nova: Identificacao) => mudar({ ...escolha, identificacao: nova })
  const definirContexto = (novo: Contexto) => mudar({ ...escolha, contexto: novo })
  const definirFora = (fora: string[]) => mudar({ ...escolha, fora })
  const marcados = new Set(idsAtuais.filter((id) => !escolha.fora.includes(id)))
  const escolhidos = marcados.size === idsAtuais.length ? null : [...marcados]
  const noMemorial = marcados.size
  const secoes = opcoes.perfis[perfil] ?? []
  const comConcepcao = secoes.includes("contexto_estrutural")
  const comConclusao = secoes.includes("conclusao")
  const vazios = CONTEXTO.filter((c) => !contexto[c].trim() && opcoes.sugestoes[c].trim())
  const conclusaoVazia = CONCLUSAO.filter((c) => !contexto[c].trim() && opcoes.sugestoes[c].trim())
  const sugerir = (campos: (keyof Contexto)[]) => definirContexto({
    ...contexto, ...Object.fromEntries(campos.map((c) => [c, opcoes.sugestoes[c]])),
  })
  const texto = (campo: keyof Contexto) => <label key={campo} className="grid gap-0.5 text-[12px]">
    <span className="font-medium">{t(`docs.context.${campo}`)}</span>
    <span className="text-muted">{t(`docs.contextHelp.${campo}`)}</span>
    <textarea className={`${CAMPO} min-h-16`} rows={3} value={contexto[campo]} maxLength={6000}
      placeholder={opcoes.sugestoes[campo]}
      onChange={(e) => definirContexto({ ...contexto, [campo]: e.target.value })} />
  </label>

  const pedido = (): PedidoDoMemorial => ({ perfil, identificacao, contexto, registros: escolhidos, gravar: true })
  /** Emitir também grava as escolhas: relê o gravado antes de largar o rascunho, para o texto não piscar. */
  const gravado = async () => {
    await Promise.all([["opcoes-do-memorial", projetoId], ["painel-projeto", projetoId]].map((queryKey) => consultas.invalidateQueries({ queryKey })))
    descartar()
  }
  const edicao = useEdicaoProjeto(projetoId, "memorial")
  const gravar = () => edicao.mutate({ subrota: "project-data", metodo: "PUT", corpo: { versao: painel?.documento?.versao ?? 0, cadastro: { ...painel!.cadastro,
    configuracao_memorial: { ...painel!.cadastro.configuracao_memorial, perfil, identificacao, contexto_estrutural: contexto, registros: escolhidos, registros_fora: idsAtuais.filter((id) => !marcados.has(id)) } } } }, { onSuccess: gravado })
  // Com o código do documento, os arquivos já saem com o nome para enviar: MC-001_Rev0_memorial-geral.
  const valor = (campo: "codigo" | "revisao") => (identificacao[campo].trim() || opcoes.identificacao_do_projeto[campo].trim())
    .replace(/[\\/:*?"<>|\s]+/g, "-")
  const nomeDoArquivo = (nome: string) => valor("codigo")
    ? [valor("codigo"), valor("revisao") && `Rev${valor("revisao")}`, nome].filter(Boolean).join("_") : nome
  const geral = useMutation({
    mutationFn: (formato: "docx" | "pdf") => emitirMemorialGeral(projetoId, formato, pedido()),
    onSuccess: (arquivo, formato) => { baixarArquivo(arquivo, `${nomeDoArquivo("memorial-geral")}.${formato}`); return gravado() },
  })
  const pacote = useMutation({
    mutationFn: () => baixarPacoteDeEntrega(projetoId, pedido()),
    onSuccess: (arquivo) => { baixarArquivo(arquivo, `${nomeDoArquivo("pacote-de-entrega")}.zip`); return gravado() },
  })
  const trecho = useMemorialSeparado(projetoId)
  const gerando = geral.isPending || pacote.isPending
  const erroDaEmissao = geral.error || pacote.error || trecho.error || edicao.error
  const motivos = {
    documento_removido: "docs.sourceMissing",
    versao_atual: "docs.sourceVersion",
    vinculos_pendentes: "docs.sourceLinks",
  } as const

  const resumo = "cursor-pointer px-4 py-3 text-[13.5px] font-semibold", caixa = "rounded-[9px] border border-line bg-panel"
  return <div className={COLUNAS}>
    <div className="flex min-w-0 flex-col gap-4">
      {calculos}
      {!!registros.length && <Quadro titulo={t("docs.inReport")} ajuda={t("docs.recordsInReport", { n: noMemorial, total: idsAtuais.length })} acoes={<>
        <Botao variante="fantasma" disabled={escolhidos === null} onClick={() => definirFora([])}>{t("docs.all")}</Botao>
        <Botao variante="fantasma" disabled={!noMemorial} onClick={() => definirFora(idsAtuais)}>{t("docs.none")}</Botao></>}>
      <ul className="-my-2 divide-y divide-line" aria-label={t("docs.technicalRecords")}>
        {registros.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 py-2">
          <label className="flex min-w-0 items-start gap-2">
            <input type="checkbox" className="mt-0.5" disabled={r.situacao !== "atual"}
              checked={r.situacao === "atual" && marcados.has(r.id)}
              aria-label={t("docs.includeRecord", { titulo: r.titulo })}
              onChange={(e) => definirFora(e.target.checked ? escolha.fora.filter((id) => id !== r.id) : [...escolha.fora, r.id])} />
            <span className="min-w-0">
              <span className="block font-medium">{r.titulo}</span>
              <span className="block text-muted">
                {t("docs.version", { versao: r.versao_documento })} · {r.situacao === "superado" ? t("docs.superseded") : r.status}
              </span>
              {r.motivo && <span className="block text-warn">
                {r.motivo_codigo ? t(motivos[r.motivo_codigo], { versao: r.versao_atual, motivo: r.motivo }) : r.motivo}
              </span>}
            </span>
          </label>
          <Botao disabled={trecho.isPending} onClick={() => trecho.mutate(r.id)}
            aria-label={t("docs.separateNamed", { titulo: r.titulo })}>{t("docs.separate")}</Botao>
        </li>)}
      </ul>
      </Quadro>}
      <details className={caixa}>
        <summary className={resumo}>{t("docs.identification")}</summary>
        <div className="border-t border-line p-4"><p className="mb-3 text-muted">{t("docs.identificationHelp")}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {IDENTIFICACAO.map((campo) => <label key={campo} className="grid gap-0.5">
          <span className="text-muted">{t(`docs.field.${campo}`)}</span>
          <input className={CAMPO} value={identificacao[campo]} placeholder={opcoes.identificacao_do_projeto[campo]}
            maxLength={campo === "titulo" || campo === "subtitulo" ? 300 : 200}
            onChange={(e) => definirIdentificacao({ ...identificacao, [campo]: e.target.value })} />
        </label>)}
      </div>
        </div>
      </details>
      <details key={perfil} className={caixa} open={comConcepcao}>
        <summary className={resumo}>{t("docs.concept")}</summary>
        <div className="border-t border-line p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className={comConcepcao ? "text-muted" : "text-warn"}>{t(comConcepcao ? "docs.conceptHelp" : "docs.conceptOutside")}</p>
            <Botao disabled={!vazios.length} title={t("docs.suggestHelp")} onClick={() => sugerir(vazios)}>{t("docs.suggest")}</Botao>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">{CONTEXTO.map(texto)}</div>
        </div>
      </details>
      {comConclusao && <Quadro titulo={t("docs.section.conclusao")} ajuda={t("docs.conclusionHelp")}
        acoes={<Botao disabled={!conclusaoVazia.length} onClick={() => sugerir(conclusaoVazia)}>{t("docs.suggestConclusion")}</Botao>}>
        <div className="grid gap-3 lg:grid-cols-2">{CONCLUSAO.map(texto)}</div>
      </Quadro>}
    </div>

    <div className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-0">
      <Quadro titulo={t("docs.issue")}><div className="flex flex-col gap-3">
        <div className="grid gap-1">
          <label className="grid gap-1"><span className="font-medium">{t("docs.profile")}</span>
            <select className={CAMPO} value={perfil} onChange={(e) => mudar({ ...escolha, perfil: e.target.value as Perfil })}>
              {Object.keys(opcoes.perfis).map((p) => <option key={p} value={p}>{t(`docs.profileName.${p}`)}</option>)}
            </select></label>
          <p className="text-[12px] text-muted">{t(`docs.profileHelp.${perfil}`)}</p>
          <details className="text-[12px]">
            <summary className="cursor-pointer text-muted">{t("docs.sectionsInProfile", { n: secoes.length, total: Object.keys(opcoes.secoes).length })}</summary>
            <ol className="mt-1 list-decimal pl-5">{Object.keys(opcoes.secoes).filter((s) => secoes.includes(s))
              .map((s) => <li key={s}>{t(`docs.section.${s}`, { defaultValue: opcoes.secoes[s] })}</li>)}</ol>
          </details>
          {opcoes.tem_modelo && secoes.includes(DO_MODELO) && <p className="text-[12px] text-ok" data-testid="memorial-com-modelo">{t("docs.modelChapters")}</p>}
        </div>
        <AntesDeEmitir opcoes={opcoes} identificacao={identificacao}
          textos={comConclusao ? CONCLUSAO.filter((c) => !contexto[c].trim()) : []}
          fora={atuais.filter((r) => !marcados.has(r.id))} superados={registros.filter((r) => r.situacao === "superado")} />
        {!atuais.length && <p className="text-warn">{t("docs.recordFirst")}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Botao variante="primario" className="h-9 justify-center" disabled={!atuais.length || gerando} onClick={() => geral.mutate("docx")}>{t("docs.generalWord")}</Botao>
          <Botao className="h-9 justify-center" disabled={!atuais.length || gerando} onClick={() => geral.mutate("pdf")}>{t("docs.generalPdf")}</Botao>
          <Botao className="col-span-2 h-9 justify-center" disabled={!atuais.length || gerando} onClick={() => pacote.mutate()} data-testid="pacote-de-entrega">{t(pacote.isPending ? "docs.packageBuilding" : "docs.package")}</Botao>
        </div>
        {geral.isPending && <p role="status" className="text-muted">{t("docs.generating")}</p>}
        {erroDaEmissao && <p role="alert" className="text-err">{mensagemDoErro(erroDaEmissao)}</p>}
        {!!atuais.length && <NoPacote projetoId={projetoId} versoes={versoes} />}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[12px]">
          {mudado ? <><span role="status" className="mr-auto text-warn">{t("projectData.unsaved")}</span>
            <Botao variante="fantasma" disabled={edicao.isPending} onClick={descartar}>{t("projectData.discard")}</Botao>
            <Botao disabled={edicao.isPending || !painel} onClick={gravar}>{t("docs.saveChoices")}</Botao></> : <span className="text-muted">{t("docs.savedChoices")}</span>}
        </div>
      </div></Quadro>
      {consolidado}
    </div>
  </div>
}

/** O que vai no ZIP além do memorial, o que fica de fora por falta de dados e o que conferir antes de enviar. */
function NoPacote({ projetoId, versoes }: { projetoId: string; versoes: string }) {
  const { t } = useTranslation()
  const conteudo = useQuery({
    queryKey: ["pacote-de-entrega", projetoId, versoes],
    queryFn: () => conteudoDaEntrega(projetoId),
  })
  if (conteudo.error) return <p role="alert" className="text-[12px] text-err">{mensagemDoErro(conteudo.error)}</p>
  if (!conteudo.data) return null
  const { planilhas, faltam, casos_sem_resultado: casos, itens_sem_peso: itens, reacoes_preliminares } = conteudo.data
  const nomes = (lista: typeof planilhas) => lista.map((p) => t(`docs.packagePart.${p}`)).join(", ")
  return <div className="grid gap-0.5 text-[12px] text-muted" data-testid="no-pacote">
    <p>{t("docs.packageHas", { partes: [t("docs.packagePart.memorial"), nomes(planilhas)].filter(Boolean).join(", ") })}</p>
    {!!planilhas.length && !!faltam.length && <p>{t("docs.packageLacks", { partes: nomes(faltam) })}</p>}
    {!!casos.length && <p className="text-warn">{t("docs.packageCases", { casos: casos.join(", ") })}</p>}
    {reacoes_preliminares && <p className="text-warn">{t("docs.packagePreliminary")}</p>}
    {!!itens && <p className="text-warn">{t("docs.packageNoWeight", { count: itens })}</p>}
  </div>
}

/** O que sairia incompleto no memorial, com o caminho para resolver. Avisa, não impede de emitir. */
function AntesDeEmitir({ opcoes, identificacao, textos, fora, superados }: {
  opcoes: OpcoesDoMemorial; identificacao: Identificacao; textos: (keyof Contexto)[]; fora: Registro[]; superados: Registro[]
}) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  // O que se escreve na identificação do memorial vale no lugar do cadastro.
  const doCadastro = opcoes.a_preencher.filter((campo) => !identificacao[campo as keyof Identificacao]?.trim())
  const daqui = [
    ...(identificacao.situacao.trim() ? [] : [t("docs.field.situacao")]),
    ...textos.map((c) => t(`docs.context.${c}`)),
  ]
  if (!doCadastro.length && !daqui.length && !fora.length && !superados.length)
    return <p className="text-[12px] text-ok" data-testid="antes-de-emitir">{t("docs.beforeIssueOk")}</p>
  const titulos = (lista: Registro[]) => lista.map((r) => r.titulo).join("; ")
  return <div className="grid gap-1.5 rounded border border-warn px-2.5 py-2 text-[12px]" role="note"
    data-testid="antes-de-emitir">
    <p className="font-medium text-warn">{t("docs.beforeIssue")}</p>
    {!!doCadastro.length && <div className="flex flex-col items-start gap-1.5">
      <p className="min-w-0">{t("docs.missingProjectData", { campos: doCadastro.map((c) => t(`project.${c}`)).join(", ") })}</p>
      <Botao type="button" className="shrink-0" onClick={() => irPara(SECAO.dados)}>{t("docs.fillProjectData")}</Botao>
    </div>}
    {!!daqui.length && <p>{t("docs.missingHere", { campos: daqui.join(", ") })}</p>}
    {!!fora.length && <p>{t("docs.leftOut", { count: fora.length, titulos: titulos(fora) })}</p>}
    {!!superados.length && <p>{t("docs.outdatedLeftOut", { count: superados.length, titulos: titulos(superados) })}</p>}
  </div>
}
