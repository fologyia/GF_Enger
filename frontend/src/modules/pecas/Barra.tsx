/**
 * A linha da bancada, no meio da barra do programa: o estudo aberto, como ele está, o parecer e o que se faz com ele.
 * O que se usa pouco (aceitar, registrar, CSV, excluir) fica em "Mais ações".
 */
import * as Menu from "@radix-ui/react-dropdown-menu"
import { ArrowLeft, BadgeCheck, ChevronDown, CopyPlus, Download, Ellipsis, FilePlus2, FileSpreadsheet, FileText, Loader2, Save, Stamp, Trash2, TriangleAlert, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx, Dica } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { quando } from "@/lib/quando"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { vistaDaArea } from "@/modules/inicio/areas"
import { campo } from "@/modules/plataforma/ProjetoUI"
import { NaBarra } from "@/modules/plataforma/TelaDeCalculo"
import { useEstacao } from "@/stores/workspace"

import { abrirNaBancada, podeTrocar, useEstudoAberto, useEstudoDaTela } from "./aberto"
import { useEstudosDoProjeto, type AcoesDoDocumento, type DadosDoAceite } from "./documento"
import { Flutuante } from "./Flutuante"
import { uso, type Resultado } from "./modelo"
import { mostrarResultados } from "./vista"

export const COR_DA_CONCLUSAO: Record<string, string> = {
  APROVADO: "border-ok/50 bg-ok/12 text-ok", REPROVADO: "border-err/50 bg-err/12 text-err",
  INCOMPLETO: "border-warn/50 bg-warn/12 text-warn", BLOQUEADO: "border-err/50 bg-err/12 text-err",
}
const ITEM = "flex min-h-8 cursor-default items-center gap-2 rounded px-2 text-[12.5px] outline-none data-[highlighted]:bg-accent data-[highlighted]:text-white"
/** Os textos dos botões somem antes de o nome do estudo ficar curto demais. */
const TEXTO = "hidden @3xl:inline"

/** O nome do estudo e, na seta, os outros estudos do projeto. */
function Estudos({ doc }: { doc: AcoesDoDocumento["doc"] }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const nome = useEstudoAberto((s) => s.nome), { estudo, titulo } = useEstudoDaTela()
  // Sem nome digitado, o campo mostra apagado o nome com que o estudo seria salvo.
  const sugerido = estudo.rodadas.length ? titulo : t("fea.studyName")
  const lista = useEstudosDoProjeto().data ?? []
  return <div className="flex h-7 min-w-32 max-w-md flex-1 items-stretch rounded border border-line bg-bg focus-within:border-accent">
    <input aria-label={t("fea.studyName")} placeholder={sugerido} maxLength={180} value={nome} title={nome || sugerido}
      className="min-w-0 flex-1 bg-transparent px-2 text-[13px] font-semibold outline-none placeholder:font-normal placeholder:text-muted"
      onChange={(e) => useEstudoAberto.setState({ nome: e.currentTarget.value })} />
    <Menu.Root>
      <Menu.Trigger aria-label={t("fea.openDocument")} title={t("fea.openDocument")} data-testid="abrir-estudo"
        className="grid w-7 shrink-0 place-items-center rounded-r border-l border-line text-muted outline-none hover:bg-surface hover:text-text focus-visible:ring-1 focus-visible:ring-accent">
        <ChevronDown size={14} aria-hidden /></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} className="z-50 max-h-[70vh] w-96 overflow-y-auto rounded-md border border-line bg-panel p-1 text-text shadow-xl">
          <Menu.Item className={ITEM} onSelect={() => { if (podeTrocar()) abrirNaBancada(null) }}><FilePlus2 size={14} aria-hidden />{t("fea.newStudy")}</Menu.Item>
          <Menu.Separator className="my-1 h-px bg-line" />
          <Menu.Label className="px-2 py-1 text-[11px] text-muted">{t(projetoId ? lista.length ? "fea.documents" : "fea.noStudies" : "fea.openProject")}</Menu.Label>
          {lista.map((d) => <Menu.Item key={d.documento.id} className={cx(ITEM, d.documento.id === doc?.documento.id && "bg-accent-soft")}
            onSelect={() => { if (d.documento.id !== doc?.documento.id && podeTrocar()) abrirNaBancada(d) }}>
            <span className="min-w-0 truncate">{d.documento.nome}{d.revisao ? ` · Rev. ${d.revisao}` : ""}</span>
            {d.aceite && <BadgeCheck size={13} aria-label={t("fea.doc.acceptedShort")} className="shrink-0" />}
            {d.desatualizado && !d.aceite && <TriangleAlert size={13} aria-label={t("fea.doc.outdated")} className="shrink-0" />}
            <span className="ml-auto shrink-0 pl-3 text-[11.5px] opacity-75">{quando(d.documento.atualizado_em)}</span>
          </Menu.Item>)}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  </div>
}

function Estado({ acoes }: { acoes: AcoesDoDocumento }) {
  const { t } = useTranslation()
  const { doc, alterado, salvar } = acoes, aceite = doc?.aceite
  const [texto, dica, cor] = salvar.isPending ? [t("shell.saving"), "", "text-muted"]
    : aceite && alterado ? [t("fea.doc.locked"), t("fea.accept.locked"), "text-warn"]
    : aceite ? [t("fea.doc.accepted", { revisao: doc.revisao ?? 0 }), [t("fea.accept.done", {
      nome: aceite.nome, data: new Date(aceite.em).toLocaleDateString(idiomaAtual()), revisao: doc.revisao ?? 0, conclusao: t(`fea.conclusion.${aceite.conclusao}`),
    }), doc.substituido && t("fea.accept.superseded")].filter(Boolean).join(". "), "text-ok"]
    : !doc || alterado ? [`● ${t("fea.doc.unsaved")}`, "", "text-warn"]
    : doc.desatualizado ? [t("fea.doc.outdated"), t("fea.outdated"), "text-warn"] : [t("shell.saved"), "", "text-muted"]
  const estado = <span role="status" data-testid="estado-do-estudo" tabIndex={dica ? 0 : undefined}
    className={cx("flex shrink-0 items-center gap-1 text-[12px] whitespace-nowrap", cor)}>{aceite && !alterado && <BadgeCheck size={14} aria-hidden />}{texto}</span>
  return dica ? <Dica texto={dica}>{estado}</Dica> : estado
}

function Acao({ Icone, children, perigo, ...resto }: { Icone: LucideIcon; children: ReactNode; perigo?: boolean; disabled?: boolean; title?: string; onClick: () => void }) {
  return <button type="button" {...resto} className={cx("flex min-h-8 w-full items-center gap-2 rounded px-2 text-left text-[12.5px] hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45", perigo && "text-err")}>
    <Icone size={14} aria-hidden className="shrink-0" />{children}</button>
}

/** O aceite trava o estudo: pede quem aceita antes. */
function Aceite({ acoes, fechar }: { acoes: AcoesDoDocumento; fechar: () => void }) {
  const { t } = useTranslation()
  const quadro = useRef<HTMLDialogElement>(null)
  const responsavel = useEstudoAberto((s) => s.estudo.escopo?.responsavel ?? "")
  const [dados, escrever] = useState<DadosDoAceite>({ nome: responsavel, funcao: "", registro: "", observacao: "" })
  useEffect(() => { quadro.current?.showModal() }, [])
  return <dialog ref={quadro} aria-label={t("fea.accept.title")} onClose={fechar}
    className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-line bg-panel p-4 text-[12px] text-text shadow-2xl backdrop:bg-black/50">
    <form method="dialog" className="grid gap-3" onSubmit={(e) => { e.preventDefault(); acoes.aceitar.mutate(dados, { onSettled: fechar }) }}>
      <h2 className="text-[15px] font-semibold">{t("fea.accept.title")}</h2>
      <p className="text-muted">{t("fea.accept.help", { conclusao: t(`fea.conclusion.${acoes.doc?.conclusao || "INCOMPLETO"}`) })}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {(["nome", "funcao", "registro"] as const).map((k) => <label key={k} className="grid content-start gap-1 text-muted">{t(`fea.accept.${k}`)}
          <input className={campo} maxLength={k === "registro" ? 60 : 120} value={dados[k]} onChange={(e) => escrever({ ...dados, [k]: e.currentTarget.value })} /></label>)}
      </div>
      <label className="grid gap-1 text-muted">{t("fea.accept.observacao")}
        <input className={campo} maxLength={600} value={dados.observacao} onChange={(e) => escrever({ ...dados, observacao: e.currentTarget.value })} /></label>
      <div className="flex justify-end gap-2">
        <Botao onClick={fechar}>{t("fea.cancel")}</Botao>
        <Botao type="submit" variante="primario" disabled={!dados.nome.trim() || acoes.aceitar.isPending}>{t("fea.accept.confirm")}</Botao>
      </div>
    </form>
  </dialog>
}

export function Barra({ acoes, resultado, pendente, temEstudo }: { acoes: AcoesDoDocumento; resultado?: Resultado; pendente: boolean; temEstudo: boolean }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara), projetoId = useEstacao((s) => s.projetoId)
  const [aceitando, aceitar] = useState(false)
  const { doc, alterado, salvar, emitir, revisar, baixarAceito, apagar } = acoes, aceite = doc?.aceite
  const doAceite = !!aceite && !alterado
  return <NaBarra><section aria-label={t("fea.documents")} className="flex min-w-0 flex-1 items-center gap-2">
    <Botao variante="fantasma" className="shrink-0 px-1.5" data-testid="casa-da-area" title={t("fea.allStudies")} aria-label={t("fea.allStudies")} onClick={() => irPara(vistaDaArea("pecas"))}>
      <ArrowLeft size={15} aria-hidden /><span className="hidden @2xl:inline">{t("fea.studies")}</span></Botao>
    <Estudos doc={doc} />
    {temEstudo && <>
      <Estado acoes={acoes} />
      {resultado && <button type="button" data-testid="parecer" title={t("fea.answer")} onClick={() => mostrarResultados(true)}
        className={cx("flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold whitespace-nowrap hover:brightness-110", COR_DA_CONCLUSAO[resultado.conclusao])}>
        {pendente && <Loader2 size={12} aria-hidden className="animate-spin" />}{t(`fea.conclusion.${resultado.conclusao}`)}
        {resultado.utilizacao != null && <span className="tabular-nums">{uso(resultado.utilizacao)}</span>}</button>}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {doAceite && !doc.substituido ? <Botao disabled={revisar.isPending} aria-label={t("fea.accept.revision")} onClick={() => revisar.mutate()}><FilePlus2 size={14} aria-hidden /><span className={TEXTO}>{t("fea.accept.revision")}</span></Botao>
          : <Botao variante="primario" disabled={!acoes.podeSalvar} aria-label={t("shell.save")} title={projetoId ? "Ctrl+S" : t("fea.saveCreates")} onClick={() => salvar.mutate(false)}>
            <Save size={14} aria-hidden /><span className={TEXTO}>{t("shell.save")}</span></Botao>}
        {doAceite ? <Botao disabled={baixarAceito.isPending} aria-label={t("fea.accept.memorial")} onClick={() => baixarAceito.mutate()}><Download size={14} aria-hidden /><span className={TEXTO}>{t("fea.accept.memorial")}</span></Botao>
          : <Botao disabled={!acoes.podeEmitir} aria-label={t("fea.word")} onClick={() => emitir.mutate("docx")}>
            {emitir.isPending ? <Loader2 size={14} aria-hidden className="animate-spin" /> : <FileText size={14} aria-hidden />}
            <span className={TEXTO}>{t(emitir.isPending ? "fea.issuing" : "fea.word")}</span></Botao>}
        <Flutuante rotulo={t("fea.more")} icone={<Ellipsis size={16} />} className="right-0 w-72" data-testid="mais-acoes">{(fechar) => {
          const fazer = (acao: () => void) => () => { acao(); fechar() }
          return <>
            <Acao Icone={CopyPlus} disabled={!acoes.podeSalvarComoNovo} onClick={fazer(() => salvar.mutate(true))}>{t("fea.saveNew")}</Acao>
            {doAceite && <Acao Icone={FileText} disabled={!acoes.podeEmitir} onClick={fazer(() => emitir.mutate("docx"))}>{t("fea.word")}</Acao>}
            <Acao Icone={FileSpreadsheet} disabled={!acoes.podeEmitir} onClick={fazer(() => emitir.mutate("csv"))}>{t("fea.csv")}</Acao>
            {doc && projetoId && <div className="my-1.5 flex flex-wrap gap-1.5 border-y border-line px-2 py-2">
              <RegistrarNoProjeto projetoId={projetoId} documentoId={doc.documento.id} versao={doc.documento.versao} motivo={alterado ? t("fea.saveForRecord") : undefined} /></div>}
            {doc && !aceite && <>
              <Acao Icone={Stamp} disabled={!acoes.podeAceitar} onClick={fazer(() => aceitar(true))}
                title={acoes.fechado ? alterado ? t("fea.accept.saveFirst") : undefined : t("fea.accept.open")}>{t("fea.accept.button")}</Acao>
              <Acao Icone={Trash2} perigo disabled={apagar.isPending}
                onClick={fazer(() => { if (window.confirm(t("fea.confirmDelete", { nome: doc.documento.nome }))) apagar.mutate() })}>{t("fea.delete")}</Acao>
            </>}
          </>
        }}</Flutuante>
      </span>
    </>}
  </section>{aceitando && <Aceite acoes={acoes} fechar={() => aceitar(false)} />}</NaBarra>
}
