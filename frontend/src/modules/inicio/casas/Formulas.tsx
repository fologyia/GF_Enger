/**
 * A tela das Fórmulas começa pela fórmula: digitar ou colar aqui já mostra como ela foi lida e abre uma
 * folha com ela. Embaixo, as salvas e para onde cada uma vai, o Montador e quantas cada área recebeu.
 */
import { useQuery } from "@tanstack/react-query"
import { ArrowRight, Inbox, Plus, Sigma } from "lucide-react"
import { useEffect, useRef, useState, type ClipboardEvent } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { Botao, cx } from "@/components/ui"
import { quando } from "@/lib/quando"
import { PARTES } from "@/modules/formula-studio/NovaMontagem"
import { abrirNovaFolha } from "@/modules/formulas/formulas-de-artigos/lib/abrir"
import { tituloDaArea } from "@/modules/formulas/formulas-de-artigos/lib/areas"
import { equacaoDaAreaDeTransferencia } from "@/modules/formulas/formulas-de-artigos/lib/digitar"
import { lerFormulas, mensagemDoErro, obterFormulaSalva, type FormulaSalva } from "@/services/api"
import { useAreasDeFormulas, useCatalogo, useModulos, useProjeto, useTodasAsFormulas } from "@/services/consultas"
import { motivoDoModulo } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"
import { useNovaMontagem } from "@/stores/novaMontagem"
import { useEstacao } from "@/stores/workspace"
import type { Grafo } from "@/types/montador"

import { abrirModelo, projetoParaAbrir, useAbertura } from "../abrir"
import { combina } from "../areas"
import { ComIndice } from "../pecas"
import type { Casa } from "./tipos"

const AS_PARTES = [...PARTES, { parte: "geral", modulo: "formulas" }] as const

/** O texto parado por um instante, para não perguntar ao servidor a cada tecla. */
function useParado(texto: string, espera = 250) {
  const [parado, definir] = useState(texto)
  useEffect(() => {
    const relogio = window.setTimeout(() => definir(texto), espera)
    return () => window.clearTimeout(relogio)
  }, [texto, espera])
  return parado
}

function ComecarPelaFormula() {
  const { t } = useTranslation()
  const catalogo = useModulos().data
  const avisar = useMensagens((s) => s.avisar)
  const projeto = useProjeto(useEstacao((s) => s.projetoId))
  const { abrir, abrindo } = useAbertura()
  const campo = useRef<HTMLTextAreaElement>(null)
  const [texto, definirTexto] = useState("")
  const [parte, definirParte] = useState("solidos")
  const parado = useParado(texto)
  const leitura = useQuery({
    queryKey: ["ler-formulas", parado], queryFn: ({ signal }) => lerFormulas(parado, signal),
    enabled: !!parado.trim(), staleTime: Infinity, retry: false, placeholderData: (antes) => antes,
  })
  const lidas = texto.trim() ? leitura.data?.formulas ?? [] : []
  const boas = lidas.filter((f) => !f.erro)
  const pronta = parado === texto && !leitura.isFetching && boas.length > 0 && boas.length === lidas.length && !abrindo

  const abrirFolha = () => {
    if (!pronta) return
    void abrir(async (cliente) => {
      const projetoId = await projetoParaAbrir(cliente)
      const quantas = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula" && d.nome.startsWith(t("sheet.group"))).length
      await abrirNovaFolha(cliente, projetoId, t("sheet.newName", { numero: quantas + 1 }), parte, null, boas.map((f) => f.texto))
    })
  }
  const colar = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const equacao = equacaoDaAreaDeTransferencia(e.clipboardData)
    if (!equacao) return
    e.preventDefault()
    const { selectionStart: de, selectionEnd: ate } = e.currentTarget
    try {
      const lida = await lerFormulas(equacao)
      const novas = lida.formulas.filter((f) => f.texto).map((f) => f.texto).join("\n")
      if (novas) definirTexto((antes) => antes.slice(0, de) + novas + antes.slice(ate))
      else avisar("alerta", lida.formulas[0]?.erro || t("sheet.pasteEmpty"))
    } catch (erro) {
      avisar("erro", mensagemDoErro(erro))
    }
  }

  return <section className="grid gap-x-6 gap-y-4 rounded-[7px] border border-line bg-panel p-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)]"
    style={{ borderColor: "color-mix(in srgb, var(--cor) 55%, var(--line))" }}>
    <div className="min-w-0">
      <label htmlFor="comecar-pela-formula" className="mb-2 block text-[14px] font-semibold">{t("area.startFormula")}</label>
      <textarea id="comecar-pela-formula" ref={campo} value={texto} rows={2} spellCheck={false} placeholder={t("sheet.placeholder")}
        onChange={(e) => definirTexto(e.target.value)} onPaste={(e) => void colar(e)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); abrirFolha() } }}
        className="block w-full resize-y rounded-md border border-line bg-surface px-3.5 py-2.5 font-mono text-[16px] outline-none focus:border-(--cor)" />
      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label={t("sheet.area")}>
        <span className="mr-1 text-[12px] text-muted">{t("area.lettersFrom")}</span>
        {AS_PARTES.map((p) => {
          const motivo = motivoDoModulo(catalogo, p.modulo)
          return <button key={p.parte} type="button" aria-pressed={parte === p.parte} disabled={!!motivo} title={motivo ?? undefined}
            onClick={() => definirParte(p.parte)} className={cx("h-[30px] rounded border px-3 text-[13px] disabled:cursor-not-allowed disabled:opacity-45",
              parte === p.parte ? "border-(--cor) font-semibold" : "border-line bg-surface hover:bg-surface-2")}
            style={parte === p.parte ? { background: "color-mix(in srgb, var(--cor) 17%, transparent)" } : undefined}>
            {t(`newAssembly.kind.${p.parte}`)}</button>
        })}
        <Botao variante="primario" className="ml-auto h-8 px-3 text-[13px]" disabled={!pronta} onClick={abrirFolha}>
          {t("area.openSheet")}<ArrowRight size={15} aria-hidden /></Botao>
      </div>
      <p className="mt-2.5 text-[12px] text-muted">{t("sheet.formats")}</p>
    </div>
    <div aria-live="polite" data-testid="previa-da-formula" className="flex min-h-24 flex-col items-center justify-center gap-2.5 overflow-x-auto border-line lg:border-l lg:pl-6">
      {!lidas.length ? <p className="text-[12px] text-muted">{t("area.previewHere")}</p> : <>
        {lidas.map((f, i) => f.erro ? <p key={i} className="text-[12.5px] text-err">{f.erro}</p>
          : <div key={i} className={lidas.length > 2 ? "text-[17px]" : "text-[25px]"}><Tex latex={f.latex} /></div>)}
        {lidas.flatMap((f) => f.duvidas).map((d, i) => <p key={i} className="text-[12px] text-warn">{d.texto}{" "}
          {d.letra && d.sugestao && <button type="button" className="text-accent underline"
            onClick={() => { definirTexto(texto.replace(d.letra!, d.sugestao!)); campo.current?.focus() }}>{t("sheet.use", { texto: d.sugestao })}</button>}</p>)}
        {boas.length > 0 && <p className="text-[12px] text-muted">{t("area.readAs")}</p>}
      </>}
      {leitura.isError && texto.trim() && <p role="alert" className="text-[12px] text-err">{mensagemDoErro(leitura.error)}</p>}
    </div>
  </section>
}

function Salvas({ filtro }: { filtro: string }) {
  const { t, i18n } = useTranslation()
  const { data, isPending, error } = useTodasAsFormulas()
  const areas = useAreasDeFormulas().data
  const { abrir, abrindo } = useAbertura()
  const nome = (id: string) => tituloDaArea(id, areas, i18n.resolvedLanguage === "en")
  const texto = (f: FormulaSalva) => [f.assunto, f.subtitulo, f.fonte, f.limites, ...f.formulas.map((x) => x.texto), ...f.areas.map(nome)].join(" ")
  const lista = (data ?? []).filter((f) => combina(texto(f), filtro))
  const usar = (f: FormulaSalva) => void abrir(async (cliente) => {
    const projetoId = await projetoParaAbrir(cliente)
    const { grafo } = await obterFormulaSalva(f.id)
    await abrirNovaFolha(cliente, projetoId, `${f.assunto}: ${f.subtitulo}`, f.parte, grafo as unknown as Grafo)
  })
  return <section aria-label={t("area.yourFormulas")} className="self-start overflow-hidden rounded-[7px] border border-line bg-panel px-1.5 pt-4 pb-1">
    <h2 className="flex items-baseline gap-2 px-3.5 pb-3 text-[14px] font-semibold">{t("area.yourFormulas")}
      {!!data?.length && <span className="text-[12px] font-normal text-muted">{t("area.savedCount", { count: data.length })}</span>}</h2>
    {error ? <p role="alert" className="px-3.5 pb-3 text-err">{mensagemDoErro(error)}</p>
      : isPending ? <p role="status" className="px-3.5 pb-3 text-muted">{t("sheet.loading")}</p>
        : !data.length ? <p className="px-3.5 pb-3 text-[13px] text-muted">{t("sheet.savedEmpty")}</p>
          : !lista.length ? <p className="px-3.5 pb-3 text-[13px] text-muted">{t("sheet.savedNone")}</p>
            : <div className="overflow-x-auto"><table className="w-full text-left text-[13px]" data-testid="todas-as-formulas">
              <thead><tr className="border-b border-line text-[12px] text-muted">
                {["formula", "checks", "goesTo", "version", "changed"].map((c) => <th key={c} className="px-3.5 pb-2 font-normal">{t(`area.column.${c}`)}</th>)}
              </tr></thead>
              <tbody>{lista.map((f) => <tr key={f.id} className="border-b border-line/60 last:border-0 hover:bg-accent-soft">
                <td className="max-w-[20rem] px-3.5 py-2"><div className="overflow-hidden text-[14px]">
                  {f.formulas[0] && <Tex latex={f.formulas[0].latex} bloco={false} />}{f.formulas.length > 1 && <span className="ml-1.5 text-[12px] text-muted">+{f.formulas.length - 1}</span>}</div></td>
                <td className="px-3.5 py-2"><button type="button" disabled={abrindo} onClick={() => usar(f)} title={t("received.open")}
                  className="text-left hover:underline disabled:opacity-60"><span className="block font-semibold">{f.assunto}</span><span className="block text-[12px] text-muted">{f.subtitulo}</span></button></td>
                <td className="px-3.5 py-2"><span className="flex flex-wrap gap-1.5">{f.areas.map((a) => <span key={a} className="rounded bg-surface px-2 py-0.5 text-[12px] text-muted">{nome(a)}</span>)}</span></td>
                <td className="px-3.5 py-2 font-mono">{f.versao}</td>
                <td className="px-3.5 py-2 text-[12px] whitespace-nowrap text-muted">{quando(f.salva_em)}</td>
              </tr>)}</tbody>
            </table></div>}
  </section>
}

function Montador({ filtro }: { filtro: string }) {
  const { t } = useTranslation()
  const catalogo = useModulos().data
  const motivo = motivoDoModulo(catalogo, "calculo")
  const { data } = useCatalogo(!motivo)
  const [todos, mostrarTodos] = useState(false)
  const { abrir, abrindo } = useAbertura()
  const modelos = (data?.modelos ?? []).filter((m) => combina(`${m.nome} ${m.dica ?? ""}`, filtro))
  const visiveis = todos || filtro ? modelos : modelos.slice(0, 13)
  return <section aria-label={t("area.builder")} className="rounded-[7px] border border-line bg-panel px-4.5 py-4">
    <h2 className="flex items-center gap-2 text-[14px] font-semibold"><Sigma size={17} aria-hidden className="text-(--cor)" />{t("area.builder")}
      <Botao className="ml-auto" disabled={!!motivo} title={motivo ?? undefined} onClick={() => useNovaMontagem.getState().abrir()}><Plus size={14} aria-hidden />{t("area.newBuild")}</Botao></h2>
    <p className="mt-1.5 mb-2 text-[12px] text-muted">{motivo ?? t("area.builderHelp")}</p>
    <ul>{visiveis.map((m) => <li key={m.nome}><button type="button" disabled={abrindo} title={m.dica || undefined}
      onClick={() => void abrir((cliente) => abrirModelo(cliente, "solidos", m.nome))}
      className="-mx-2 block min-h-[25px] w-[calc(100%+1rem)] truncate rounded px-2 text-left text-[13px] hover:bg-accent-soft disabled:opacity-60"><ComIndice texto={m.nome} /></button></li>)}</ul>
    {modelos.length > visiveis.length && <button type="button" onClick={() => mostrarTodos(true)} className="mt-1 flex items-center gap-1.5 text-[13px] text-accent hover:underline">
      {t("area.allModels", { total: modelos.length })}<ArrowRight size={14} aria-hidden /></button>}
  </section>
}

function PorArea() {
  const { t, i18n } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const areas = (useAreasDeFormulas().data ?? []).filter((a) => a.quantas > 0)
  if (!areas.length) return null
  return <section aria-label={t("area.receivedBy")} className="rounded-[7px] border border-line bg-panel px-4.5 py-4">
    <h2 className="mb-2 flex items-center gap-2 text-[14px] font-semibold"><Inbox size={17} aria-hidden className="text-(--cor)" />{t("area.receivedBy")}
      <button type="button" onClick={() => irPara("ferramenta:formulas/formulas_recebidas")} className="ml-auto text-[12px] font-normal text-accent hover:underline">{t("area.see")}</button></h2>
    <ul>{areas.map((a) => <li key={a.id} className="flex min-h-[26px] items-center justify-between text-[13px]">
      <span>{i18n.resolvedLanguage === "en" ? a.titulo_en : a.titulo_pt_br}</span><span className="font-mono text-[12px] text-muted">{a.quantas}</span></li>)}</ul>
  </section>
}

export const Formulas: Casa = ({ filtro }) => <>
  {!filtro && <ComecarPelaFormula />}
  <div className="grid gap-4.5 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)]">
    <Salvas filtro={filtro} />
    <div className="grid content-start gap-4.5"><Montador filtro={filtro} />{!filtro && <PorArea />}</div>
  </div>
</>
