/** As partes comuns da tela de entrada e das telas das áreas: título, continuar, cartões e listas. */
import { ArrowRight, History, LockKeyhole, Search, Star, type LucideIcon } from "lucide-react"
import { useState, type CSSProperties, type LiHTMLAttributes, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { quando } from "@/lib/quando"
import { vistaDaFerramenta } from "@/layouts/NavegacaoDeModulos"
import { usePreferenciasDaBiblioteca } from "@/modules/plataforma/bibliotecas/preferencias"
import { abrirDocumentoDoProjeto } from "@/modules/plataforma/projeto-consultas"
import type { AreaDeTrabalho, FerramentaDoModulo, ModuloDoCatalogo } from "@/services/api"
import { useModulos, useRecentes } from "@/services/consultas"
import { motivoDeBloqueio } from "@/services/liberacao"
import { useEstacao } from "@/stores/workspace"

import { AREAS, combina, type AreaDoPrograma } from "./areas"
import { Desenho, type NomeDoDesenho } from "./desenhos"

export const corDaArea = (area: AreaDoPrograma) => ({ "--cor": area.cor }) as CSSProperties

export function Selo({ area, tamanho = 36 }: { area: AreaDoPrograma; tamanho?: number }) {
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-lg" style={{
    width: tamanho, height: tamanho, color: area.cor, background: `color-mix(in srgb, ${area.cor} 16%, transparent)`,
  }}><area.Icone size={tamanho * 0.53} /></span>
}

export function CampoDeBusca({ rotulo, valor, mudar, className }: {
  rotulo: string; valor: string; mudar: (v: string) => void; className?: string
}) {
  return <label className={cx("flex h-9 items-center gap-2 rounded-md border border-line bg-panel px-3 text-muted focus-within:border-accent", className)}>
    <Search size={16} aria-hidden className="shrink-0" />
    <input type="search" value={valor} onChange={(e) => mudar(e.target.value)} placeholder={rotulo} aria-label={rotulo}
      onKeyDown={(e) => { if (e.key === "Escape" && valor) { e.stopPropagation(); mudar("") } }}
      className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-muted" />
  </label>
}

/** O alto da tela de uma área. */
export function Cabeca({ area, busca, mudarBusca, rotuloDaBusca }: {
  area: AreaDoPrograma; busca: string; mudarBusca: (v: string) => void; rotuloDaBusca: string
}) {
  const { t } = useTranslation()
  return <header className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
    <Selo area={area} tamanho={42} />
    <div className="min-w-0 flex-1">
      <h1 className="text-[21px] leading-tight font-semibold tracking-tight">{t(`area.title.${area.id}`)}</h1>
      <p className="text-[13px] text-muted">{t(`area.help.${area.id}`)}</p>
    </div>
    <CampoDeBusca rotulo={rotuloDaBusca} valor={busca} mudar={mudarBusca} className="w-full sm:w-[25rem]" />
  </header>
}

export function Titulo({ Icone, children }: { Icone?: LucideIcon; children: ReactNode }) {
  return <h2 className="mb-2 flex items-center gap-2 text-[13px] font-semibold">{Icone && <Icone size={15} aria-hidden className="text-muted" />}{children}</h2>
}

/** Os últimos documentos, com o veredito de quem julga alguma coisa. Sem nenhum, não ocupa lugar. */
export function Continuar({ area, projetoId, quantos = 4 }: { area?: AreaDeTrabalho; projetoId?: string | null; quantos?: number }) {
  const { t, i18n } = useTranslation()
  const { data } = useRecentes(area, projetoId, quantos)
  const modulos = useModulos().data
  if (!data?.length) return null
  return <section aria-label={t("area.continue")}>
    <Titulo Icone={History}>{t("area.continue")}</Titulo>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="continuar">
      {data.map((doc) => {
        const modulo = modulos?.find((m) => m.id === doc.modulo)
        const ferramenta = tituloNoIdioma(modulo?.ferramentas.find((f) => f.id === doc.ferramenta)?.titulo)
        const daArea = !area ? AREAS.find((a) => a.id === modulo?.areas[0]) : undefined
        return <li key={doc.id}>
          <button type="button" onClick={() => abrirDocumentoDoProjeto(doc)}
            title={[doc.nome, ferramenta, doc.projeto].filter(Boolean).join(" · ")}
            className="flex h-[60px] w-full items-center gap-3 rounded-[7px] border border-line bg-panel px-3.5 text-left hover:border-accent">
            {daArea && <Selo area={daArea} tamanho={32} />}
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2">
                <span className="truncate text-[13px] font-semibold">{doc.nome}</span>
                {doc.atende != null && <span className={cx("ml-auto shrink-0 text-[12px] font-semibold", doc.atende ? "text-ok" : "text-err")}>
                  {t(doc.atende ? "area.passes" : "area.fails")}
                  {doc.uso != null && ` ${doc.uso.toLocaleString(i18n.language, { style: "percent" })}`}
                </span>}
              </span>
              <span className="flex items-baseline gap-2 text-[12px] text-muted">
                <span className="truncate">{area && projetoId ? ferramenta : doc.projeto}</span>
                <span className="ml-auto shrink-0">{quando(doc.atualizado_em)}</span>
              </span>
            </span>
          </button>
        </li>
      })}
    </ul>
  </section>
}

/** As ferramentas que a pessoa marcou em Configurações. Sem nenhuma, não ocupa lugar. */
export function Favoritas() {
  const { t } = useTranslation()
  const { data } = useModulos()
  const { favoritos } = usePreferenciasDaBiblioteca()
  const linha = useFerramentas()
  const itens = favoritos.flatMap((id) => {
    const modulo = data?.find((m) => m.id === id.split("/")[0])
    const ferramenta = modulo?.ferramentas.find((f) => f.id === id.split("/")[1])
    return modulo && ferramenta ? [linha(modulo, ferramenta)] : []
  })
  if (!itens.length) return null
  return <section aria-label={t("project.favorites")} className="flex flex-wrap items-center gap-2">
    <h2 className="mr-1 flex items-center gap-2 text-[13px] font-semibold"><Star size={15} aria-hidden className="text-muted" />{t("project.favorites")}</h2>
    {itens.map((i) => <button key={i.chave} type="button" disabled={!!i.motivo} title={i.motivo ?? undefined} onClick={i.abrir}
      className="h-8 rounded-full border border-line bg-panel px-3.5 text-[13px] hover:border-accent disabled:cursor-not-allowed disabled:opacity-55">{i.nome}</button>)}
  </section>
}

/** Um trabalho guardado, para reconhecer de relance: a foto em cima, o nome e a situação embaixo. `children`: as ações dele. */
export function CartaoComFoto({ foto, semFoto, marca, selo, nome, detalhes, dica, abrir, className, children, ...li }: LiHTMLAttributes<HTMLLIElement> & {
  foto?: string; semFoto: ReactNode; marca?: string; selo?: { cor: string; texto: ReactNode; dica?: string } | null
  nome: string; detalhes: ReactNode; dica?: string; abrir: () => void
}) {
  // A foto entra pronta: até lá, e se ela não vier, fica o desenho de baixo.
  const [pronta, aprontar] = useState<string>()
  const etiqueta = "absolute top-2 rounded-full border px-2 py-0.5 text-[11.5px] font-semibold"
  return <li {...li} className={cx("flex flex-col overflow-hidden rounded-[9px] border border-line bg-panel focus-within:border-(--cor) hover:border-(--cor)", className)}>
    <button type="button" onClick={abrir} title={dica} className="flex w-full flex-1 flex-col text-left outline-none">
      <span className="relative grid aspect-[4/3] w-full place-items-center border-b border-line bg-surface">
        {(!foto || pronta !== foto) && semFoto}
        {foto && <img src={foto} alt="" loading="lazy" onLoad={() => aprontar(foto)} className={cx("absolute inset-0 size-full bg-white object-cover", pronta !== foto && "opacity-0")} />}
        {marca && <span className={cx(etiqueta, "left-2 border-(--cor) text-(--cor)")} style={{ backgroundColor: "var(--panel)" }}>{marca}</span>}
        {selo && <span title={selo.dica} className={cx(etiqueta, "right-2 tabular-nums", selo.cor)} style={{ backgroundColor: "var(--panel)" }}>{selo.texto}</span>}
      </span>
      <span className="flex w-full flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-2.5">
        <span className="truncate text-[13.5px] font-semibold">{nome}</span>
        {detalhes}
      </span>
    </button>
    {children}
  </li>
}

export const GRADE_DE_FOTOS = "grid grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))] gap-3"

export interface Cartao {
  chave: string
  nome: string
  resumo?: string
  desenho?: NomeDoDesenho
  Icone?: LucideIcon
  /** Por que não abre; vazio quando abre. */
  motivo?: string | null
  abrir: () => void
}

/** Um cartão que abre alguma coisa: o desenho em cima, o nome e uma linha dizendo o que é. */
export function CartaoComDesenho({ nome, resumo, figura, motivo, abrir }: {
  nome: ReactNode; resumo?: string; figura: ReactNode; motivo?: string | null; abrir: () => void
}) {
  return <li>
    <button type="button" disabled={!!motivo} title={motivo ?? undefined} onClick={abrir}
      className="flex h-full w-full flex-col rounded-[7px] border border-line bg-panel px-3.5 pt-3.5 pb-3 text-left hover:border-(--cor) focus-visible:border-(--cor) disabled:cursor-not-allowed disabled:opacity-55">
      <span className="mb-2 block w-full px-3">{figura}</span>
      <span className="text-[13px] leading-snug font-semibold">{nome}</span>
      {resumo && <span className="mt-0.5 text-[12px] leading-snug text-muted">{resumo}</span>}
    </button>
  </li>
}

export function Cartoes({ titulo, cartoes, estreitos = false }: { titulo: string; cartoes: readonly Cartao[]; estreitos?: boolean }) {
  if (!cartoes.length) return null
  return <section aria-label={titulo}>
    <Titulo Icone={Star}>{titulo}</Titulo>
    <ul className={cx("grid gap-3", estreitos ? "grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]" : "grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]")}>
      {cartoes.map((c) => <CartaoComDesenho key={c.chave} nome={c.nome} resumo={c.resumo} motivo={c.motivo} abrir={c.abrir} figura={
        c.desenho ? <Desenho nome={c.desenho} className="mx-auto max-h-[150px] w-full" />
          : <span className="grid aspect-[200/110] max-h-[150px] w-full place-items-center text-(--cor)">{c.Icone && <c.Icone size={38} strokeWidth={1.4} aria-hidden />}</span>} />)}
    </ul>
  </section>
}

/** "K_v pedido" com o v pequeno embaixo, como nas fórmulas. */
export function ComIndice({ texto }: { texto: string }) {
  return texto.split(/(?<=\p{L})_(\p{L}+|\d+)/u).map((parte, i) => (i % 2 ? <sub key={i}>{parte}</sub> : parte))
}

export interface ItemDaLista { chave: string; nome: string; /** Outros nomes que a busca acha. */ busca?: string; motivo?: string | null; abrir: () => void }

/** Um grupo de ferramentas: título com quantas são e uma linha para cada, que abre com um clique. */
export function Grupo({ titulo, Icone, itens, filtro = "", vazio, denso = false }: {
  titulo: string; Icone?: LucideIcon; itens: readonly ItemDaLista[]; filtro?: string; vazio?: ReactNode; denso?: boolean
}) {
  const achados = itens.filter((i) => combina(`${i.nome} ${i.busca ?? ""} ${titulo}`, filtro))
  if (!achados.length && (filtro || !vazio)) return null
  return <section aria-label={titulo} className={cx("break-inside-avoid", denso ? "mb-3" : "mb-4")}>
    <h3 className={cx("mb-1 flex items-center gap-1.5 border-b border-line text-[12px] font-semibold text-muted", denso ? "pb-1" : "pb-1.5")}>
      {Icone && <Icone size={14} aria-hidden />}<span className="truncate">{titulo}</span>
      {achados.length > 0 && <span className="ml-auto font-normal">{achados.length}</span>}
    </h3>
    {achados.length ? <ul>{achados.map((i) => <li key={i.chave}>
      <button type="button" disabled={!!i.motivo} title={i.motivo ?? undefined} onClick={i.abrir}
        className={cx("group -mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded px-2 text-left hover:bg-accent-soft focus-visible:bg-accent-soft disabled:cursor-not-allowed disabled:text-muted",
          denso ? "min-h-[23px] text-[12.5px]" : "min-h-[26px] text-[13px]")}>
        <span className="min-w-0 flex-1 truncate"><ComIndice texto={i.nome} /></span>
        {i.motivo ? <LockKeyhole size={12} aria-hidden className="shrink-0 text-warn" />
          : <ArrowRight size={14} aria-hidden className="shrink-0 text-accent opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />}
      </button>
    </li>)}</ul> : <div className="py-1 text-[12px] text-muted">{vazio}</div>}
  </section>
}

export const Colunas = ({ children, muitas = false }: { children: ReactNode; muitas?: boolean }) =>
  <div data-testid="ferramentas-da-area" className={cx("gap-x-8", muitas ? "columns-[15rem]" : "columns-[16rem] 2xl:columns-5")}>{children}</div>

/** Uma ferramenta do catálogo como linha de lista ou cartão: abre, ou diz por que não abre. */
export function useFerramentas() {
  const { t } = useTranslation()
  const { irPara, contarUso } = useEstacao()
  return (modulo: ModuloDoCatalogo, ferramenta: FerramentaDoModulo): ItemDaLista => {
    const vista = vistaDaFerramenta(modulo, ferramenta)
    return {
      chave: vista ?? `${modulo.id}/${ferramenta.id}`, nome: tituloNoIdioma(ferramenta.titulo) ?? ferramenta.id,
      busca: [ferramenta.titulo.pt_br, ferramenta.titulo.en, ...ferramenta.outros_nomes].join(" "),
      motivo: vista ? null : motivoDeBloqueio(modulo) ?? t("shell.unavailable"),
      abrir: () => {
        if (!vista) return
        contarUso(vista)
        irPara(vista)
      },
    }
  }
}
