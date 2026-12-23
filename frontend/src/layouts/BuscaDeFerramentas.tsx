import { useTranslation } from "react-i18next"
import { Search, X } from "lucide-react"
import { useRef, useState, type KeyboardEvent, type RefObject } from "react"

import { BotaoIcone } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import type { ModuloDoCatalogo } from "@/services/api"
import { abrirDocumentoDoProjeto } from "@/modules/plataforma/projeto-consultas"
import { useProjetos } from "@/services/consultas"
import { motivoDeBloqueio } from "@/services/liberacao"
import { useEstacao, type Modulo } from "@/stores/workspace"

import { situacaoDaFerramenta, vistaDaFerramenta } from "./NavegacaoDeModulos"

const LINHA = "flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-[13px] outline-none hover:bg-surface focus:bg-accent-soft"
const SEPARADOR = "border-t border-line px-4 pt-2 pb-1 text-[11px] font-medium text-muted first:border-t-0"
const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR")

export function BuscaDeFerramentas({ dialogo, modulos, carregando, erro, abrir }: {
  dialogo: RefObject<HTMLDialogElement | null>
  modulos: ModuloDoCatalogo[]
  carregando: boolean
  erro: boolean
  abrir: (vista: Modulo) => void
}) {
  const { t } = useTranslation()
  const [busca, definirBusca] = useState("")
  const entrada = useRef<HTMLInputElement>(null)
  const lista = useRef<HTMLUListElement>(null)
  const termos = normalizar(busca.trim()).split(/\s+/).filter(Boolean)
  const resultados = modulos.flatMap((modulo) => modulo.ferramentas
    .filter((ferramenta) => {
      const nomes = [ferramenta.titulo.pt_br, ferramenta.titulo.en, ...ferramenta.outros_nomes].map(normalizar)
      return termos.every((termo) => nomes.some((nome) => nome.includes(termo)))
    })
    .map((ferramenta) => ({
      modulo, ferramenta, vista: vistaDaFerramenta(modulo, ferramenta), motivo: motivoDeBloqueio(modulo),
    })))

  // Projetos e documentos só entram com alguma coisa escrita: sem isso, a lista é a das ferramentas.
  const { data: projetos } = useProjetos()
  const tem = (nome: string) => termos.length > 0 && termos.every((termo) => normalizar(nome).includes(termo))
  const documentos = (projetos ?? []).flatMap((p) => p.documentos.map((d) => ({ d, projeto: p.nome })))
    .filter(({ d }) => tem(d.nome)).sort((a, b) => b.d.atualizado_em.localeCompare(a.d.atualizado_em)).slice(0, 8)
  const achados = (projetos ?? []).filter((p) => tem(p.nome)).slice(0, 5)

  function fazer(acao: () => void) {
    dialogo.current?.close()
    acao()
  }
  const escolher = (vista: Modulo) => fazer(() => abrir(vista))

  function navegar(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      dialogo.current?.close()
      return
    }
    const opcoes = Array.from(lista.current?.querySelectorAll("button") ?? [])
    const primeira = opcoes[0]
    if (e.key === "Enter" && e.target === entrada.current && primeira) {
      e.preventDefault()
      primeira.click()
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const atual = opcoes.findIndex((opcao) => opcao === e.target)
      if (e.key === "ArrowUp" && atual <= 0) entrada.current?.focus()
      else opcoes[atual + (e.key === "ArrowDown" ? 1 : -1)]?.focus()
    }
  }

  return (
    <dialog ref={dialogo} aria-label={t("shell.find")} onClose={() => definirBusca("")} onKeyDown={navegar}
      className="fixed inset-x-0 top-[12vh] mx-auto max-h-[72vh] w-[min(36rem,calc(100%-2rem))] overflow-hidden rounded-lg border border-line bg-panel p-0 text-text shadow-xl backdrop:bg-black/45">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Search size={17} className="shrink-0 text-muted" />
        <input ref={entrada} autoFocus type="search" aria-label={t("shell.searchPlaceholder")}
          placeholder={t("shell.searchPlaceholder")} value={busca} onChange={(e) => definirBusca(e.target.value)}
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none" />
        <BotaoIcone rotulo={t("shell.closeSearch")} onClick={() => dialogo.current?.close()}><X size={16} /></BotaoIcone>
      </div>
      {carregando && <p role="status" className="px-4 py-3 text-[12px] text-muted">{t("shell.loadingTools")}</p>}
      {erro && <p role="status" className="px-4 py-3 text-[12px] text-muted">{t("shell.toolsUnavailable")}</p>}
      {!carregando && !erro && !resultados.length && !documentos.length && !achados.length && (
        <p role="status" className="px-4 py-3 text-[12px] text-muted">{t("shell.noTools")}</p>
      )}
      <ul ref={lista} className="max-h-[56vh] overflow-y-auto py-1">
        {resultados.map(({ modulo, ferramenta, vista, motivo }) => (
          <li key={`${modulo.id}:${ferramenta.id}`}>
            {vista ? (
              <button type="button" onClick={() => escolher(vista)}
                className={LINHA}>
                <span>{tituloNoIdioma(ferramenta.titulo)}</span>
                <span className="shrink-0 text-[11px] text-muted">{tituloNoIdioma(modulo.titulo)}</span>
              </button>
            ) : (
              <div title={motivo ?? undefined} className="flex items-center justify-between gap-3 px-4 py-2 text-[13px] text-muted">
                <span>{tituloNoIdioma(ferramenta.titulo)}</span>
                <span className="shrink-0 text-[11px]">{tituloNoIdioma(modulo.titulo)} · {situacaoDaFerramenta(ferramenta.situacao, motivo)}</span>
              </div>
            )}
          </li>
        ))}
        {documentos.length > 0 && <li className={SEPARADOR}>{t("shell.foundDocuments")}</li>}
        {documentos.map(({ d, projeto }) => <li key={d.id}>
          <button type="button" className={LINHA} onClick={() => fazer(() => abrirDocumentoDoProjeto(d))}>
            <span className="truncate">{d.nome}</span><span className="shrink-0 text-[11px] text-muted">{projeto}</span>
          </button>
        </li>)}
        {achados.length > 0 && <li className={SEPARADOR}>{t("shell.foundProjects")}</li>}
        {achados.map((p) => <li key={p.id}>
          <button type="button" className={LINHA} onClick={() => fazer(() => {
            useEstacao.getState().abrirProjeto(p.id)
            useEstacao.getState().irPara("overview")
          })}>
            <span className="truncate">{p.nome}</span><span className="shrink-0 text-[11px] text-muted">{t("area.documents", { count: p.documentos.length })}</span>
          </button>
        </li>)}
      </ul>
    </dialog>
  )
}
