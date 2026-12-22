import { useTranslation } from "react-i18next"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { Botao, Secao } from "@/components/ui"
import {
  baixarPacoteDeEntrega, conteudoDaEntrega, emitirMemorialGeral, listarRegistros, mensagemDoErro, opcoesDoMemorial,
  type OpcoesDoMemorial, type PedidoDoMemorial,
} from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { baixarArquivo, useMemorialSeparado } from "./emissao"

type Perfil = OpcoesDoMemorial["perfil"]
type Identificacao = OpcoesDoMemorial["identificacao"]
type Contexto = OpcoesDoMemorial["contexto"]

const CAIXA = "min-w-0 rounded border border-line bg-surface px-2 py-1 text-[12px]"
const CAMPO = `w-full ${CAIXA}`
const IDENTIFICACAO: (keyof Identificacao)[] = [
  "titulo", "subtitulo", "codigo", "revisao", "emissao", "situacao", "responsavel", "verificador", "aprovador",
]
const CONTEXTO: (keyof Contexto)[] = ["sistema", "vinculos", "acoes", "combinacoes", "modelo", "servico", "validacao"]
/** Os dois textos que fecham o memorial: saem em todos os perfis com a seção da conclusão. */
const CONCLUSAO: (keyof Contexto)[] = ["conclusao_geral", "recomendacoes"]
const DO_MODELO = "modelo_geometria"

export function MemoriaisRegistrados({ projetoId, versoes }: { projetoId: string; versoes: string }) {
  const { t } = useTranslation()
  const registros = useQuery({
    queryKey: ["registros", projetoId, versoes],
    queryFn: () => listarRegistros(projetoId),
  })
  const opcoes = useQuery({
    queryKey: ["opcoes-do-memorial", projetoId, versoes],
    queryFn: () => opcoesDoMemorial(projetoId),
  })
  const erro = registros.error || opcoes.error
  return (
    <Secao titulo={t("docs.recordedReports")}>
      {(registros.isPending || opcoes.isPending) && <p className="text-[12px] text-muted">{t("docs.loadingRecords")}</p>}
      {erro && <p role="alert" className="text-[12px] text-err">{mensagemDoErro(erro)}</p>}
      {registros.data && opcoes.data &&
        <Emissao key={versoes} projetoId={projetoId} versoes={versoes} opcoes={opcoes.data} registros={registros.data} />}
    </Secao>
  )
}

type Registro = Awaited<ReturnType<typeof listarRegistros>>[number]

function Emissao({ projetoId, versoes, opcoes, registros }: {
  projetoId: string; versoes: string; opcoes: OpcoesDoMemorial; registros: Registro[]
}) {
  const { t } = useTranslation()
  const [perfil, definirPerfil] = useState<Perfil>(opcoes.perfil)
  const [identificacao, definirIdentificacao] = useState<Identificacao>(opcoes.identificacao)
  const [contexto, definirContexto] = useState<Contexto>(opcoes.contexto)
  const [escolhidos, definirEscolhidos] = useState<string[] | null>(opcoes.registros ?? null)
  const atuais = registros.filter((r) => r.situacao === "atual")
  const idsAtuais = atuais.map((r) => r.id)
  const marcados = new Set(escolhidos ?? idsAtuais)
  const noMemorial = idsAtuais.filter((id) => marcados.has(id)).length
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

  const escolher = (ids: string[]) => {
    const conjunto = new Set(ids)
    definirEscolhidos(idsAtuais.every((id) => conjunto.has(id)) ? null : idsAtuais.filter((id) => conjunto.has(id)))
  }
  const pedido = (): PedidoDoMemorial => ({ perfil, identificacao, contexto, registros: escolhidos, gravar: true })
  // Com o código do documento, os arquivos já saem com o nome para enviar: MC-001_Rev0_memorial-geral.
  const valor = (campo: "codigo" | "revisao") => (identificacao[campo].trim() || opcoes.identificacao_do_projeto[campo].trim())
    .replace(/[\\/:*?"<>|\s]+/g, "-")
  const nomeDoArquivo = (nome: string) => valor("codigo")
    ? [valor("codigo"), valor("revisao") && `Rev${valor("revisao")}`, nome].filter(Boolean).join("_") : nome
  const geral = useMutation({
    mutationFn: (formato: "docx" | "pdf") => emitirMemorialGeral(projetoId, formato, pedido()),
    onSuccess: (arquivo, formato) => baixarArquivo(arquivo, `${nomeDoArquivo("memorial-geral")}.${formato}`),
  })
  const pacote = useMutation({
    mutationFn: () => baixarPacoteDeEntrega(projetoId, pedido()),
    onSuccess: (arquivo) => baixarArquivo(arquivo, `${nomeDoArquivo("pacote-de-entrega")}.zip`),
  })
  const trecho = useMemorialSeparado(projetoId)
  const gerando = geral.isPending || pacote.isPending
  const erroDaEmissao = geral.error || pacote.error || trecho.error
  const motivos = {
    documento_removido: "docs.sourceMissing",
    versao_atual: "docs.sourceVersion",
    vinculos_pendentes: "docs.sourceLinks",
  } as const

  return <div className="grid gap-3">
    <div className="grid gap-1">
      <label className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="font-medium">{t("docs.profile")}</span>
        <select className={CAIXA} value={perfil} onChange={(e) => definirPerfil(e.target.value as Perfil)}>
          {Object.keys(opcoes.perfis).map((p) => <option key={p} value={p}>{t(`docs.profileName.${p}`)}</option>)}
        </select>
      </label>
      <p className="text-[12px] text-muted">{t(`docs.profileHelp.${perfil}`)}</p>
      <details className="text-[12px]">
        <summary className="cursor-pointer text-muted">
          {t("docs.sectionsInProfile", { n: secoes.length, total: Object.keys(opcoes.secoes).length })}
        </summary>
        <ol className="mt-1 grid list-decimal gap-x-6 pl-5 sm:grid-cols-2 2xl:grid-cols-3">
          {Object.keys(opcoes.secoes).filter((s) => secoes.includes(s))
            .map((s) => <li key={s}>{t(`docs.section.${s}`, { defaultValue: opcoes.secoes[s] })}</li>)}
        </ol>
      </details>
      {opcoes.tem_modelo && secoes.includes(DO_MODELO) &&
        <p className="text-[12px] text-ok" data-testid="memorial-com-modelo">{t("docs.modelChapters")}</p>}
    </div>

    <details className="rounded border border-line px-2.5 py-2">
      <summary className="cursor-pointer text-[12px] font-medium">{t("docs.identification")}</summary>
      <p className="mt-1 text-[12px] text-muted">{t("docs.identificationHelp")}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {IDENTIFICACAO.map((campo) => <label key={campo} className="grid gap-0.5 text-[12px]">
          <span className="text-muted">{t(`docs.field.${campo}`)}</span>
          <input className={CAMPO} value={identificacao[campo]} placeholder={opcoes.identificacao_do_projeto[campo]}
            maxLength={campo === "titulo" || campo === "subtitulo" ? 300 : 200}
            onChange={(e) => definirIdentificacao({ ...identificacao, [campo]: e.target.value })} />
        </label>)}
      </div>
    </details>

    <details className="rounded border border-line px-2.5 py-2" open={comConcepcao}>
      <summary className="cursor-pointer text-[12px] font-medium">{t("docs.concept")}</summary>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <p className={`text-[12px] ${comConcepcao ? "text-muted" : "text-warn"}`}>
          {t(comConcepcao ? "docs.conceptHelp" : "docs.conceptOutside")}
        </p>
        <Botao type="button" disabled={!vazios.length} title={t("docs.suggestHelp")}
          onClick={() => sugerir(vazios)}>
          {t("docs.suggest")}
        </Botao>
      </div>
      <div className="mt-2 grid gap-2 xl:grid-cols-2">
        {CONTEXTO.map(texto)}
      </div>
    </details>

    {comConclusao && <details className="rounded border border-line px-2.5 py-2" open>
      <summary className="cursor-pointer text-[12px] font-medium">{t("docs.section.conclusao")}</summary>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-muted">{t("docs.conclusionHelp")}</p>
        <Botao type="button" disabled={!conclusaoVazia.length} onClick={() => sugerir(conclusaoVazia)}>
          {t("docs.suggestConclusion")}
        </Botao>
      </div>
      <div className="mt-2 grid gap-2 xl:grid-cols-2">{CONCLUSAO.map(texto)}</div>
    </details>}

    <AntesDeEmitir opcoes={opcoes} identificacao={identificacao}
      textos={comConclusao ? CONCLUSAO.filter((c) => !contexto[c].trim()) : []}
      fora={atuais.filter((r) => !marcados.has(r.id))} superados={registros.filter((r) => r.situacao === "superado")} />

    <div className="flex flex-wrap items-center gap-2">
      <Botao variante="primario" disabled={!atuais.length || gerando} onClick={() => geral.mutate("docx")}>
        {t("docs.generalWord")}
      </Botao>
      <Botao disabled={!atuais.length || gerando} onClick={() => geral.mutate("pdf")}>
        {t("docs.generalPdf")}
      </Botao>
      <Botao disabled={!atuais.length || gerando} onClick={() => pacote.mutate()} data-testid="pacote-de-entrega">
        {t(pacote.isPending ? "docs.packageBuilding" : "docs.package")}
      </Botao>
      <span className="text-[12px] text-muted">{t("docs.savedChoices")}</span>
    </div>
    {!atuais.length && <p className="text-[12px] text-muted">{t("docs.recordFirst")}</p>}
    {!!atuais.length && <NoPacote projetoId={projetoId} versoes={versoes} />}
    {erroDaEmissao && <p role="alert" className="text-[12px] text-err">{mensagemDoErro(erroDaEmissao)}</p>}

    {!!registros.length && <div>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="font-medium">{t("docs.recordsInReport", { n: noMemorial, total: idsAtuais.length })}</span>
        <Botao variante="fantasma" disabled={escolhidos === null} onClick={() => definirEscolhidos(null)}>
          {t("docs.all")}
        </Botao>
        <Botao variante="fantasma" disabled={!noMemorial} onClick={() => definirEscolhidos([])}>{t("docs.none")}</Botao>
      </div>
      <ul className="mt-1 divide-y divide-line" aria-label={t("docs.technicalRecords")}>
        {registros.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-[12px]">
          <label className="flex min-w-0 items-start gap-2">
            <input type="checkbox" className="mt-0.5" disabled={r.situacao !== "atual"}
              checked={r.situacao === "atual" && marcados.has(r.id)}
              aria-label={t("docs.includeRecord", { titulo: r.titulo })}
              onChange={(e) => escolher(e.target.checked ? [...marcados, r.id] : [...marcados].filter((id) => id !== r.id))} />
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
    </div>}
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
    {!!doCadastro.length && <div className="flex items-start justify-between gap-3">
      <p className="min-w-0">{t("docs.missingProjectData", { campos: doCadastro.map((c) => t(`project.${c}`)).join(", ") })}</p>
      <Botao type="button" className="shrink-0" onClick={() => irPara("ferramenta:plataforma/gestao_projetos")}>{t("docs.fillProjectData")}</Botao>
    </div>}
    {!!daqui.length && <p>{t("docs.missingHere", { campos: daqui.join(", ") })}</p>}
    {!!fora.length && <p>{t("docs.leftOut", { count: fora.length, titulos: titulos(fora) })}</p>}
    {!!superados.length && <p>{t("docs.outdatedLeftOut", { count: superados.length, titulos: titulos(superados) })}</p>}
  </div>
}
