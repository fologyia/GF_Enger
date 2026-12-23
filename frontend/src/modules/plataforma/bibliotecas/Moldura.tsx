/** A página das bibliotecas: o menu com todas elas à esquerda e a aberta ao lado. */
import { ArrowLeftRight, BookOpen, Boxes, FlaskConical, Library, ListChecks, PenTool, Scale, SquareStack, Tags, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { useEstacao, type Modulo } from "@/stores/workspace"

import { ItemDoMenu, TituloDaParte } from "../MolduraDoProjeto"

export const BIBLIOTECA = {
  perfis: "ferramenta:plataforma/catalogo_perfis", materiais: "ferramenta:plataforma/catalogo_materiais", secao: "section",
  blocos: "ferramenta:plataforma/biblioteca_de_blocos", normas: "ferramenta:plataforma/normas_tecnicas", guia: "ferramenta:plataforma/guia_geral",
  conversor: "ferramenta:plataforma/conversor_unidades", doProjeto: "ferramenta:plataforma/materiais_tecnicos", assistente: "ferramenta:plataforma/assistente_projeto",
} as const satisfies Record<string, Modulo>
export type NomeDaBiblioteca = keyof typeof BIBLIOTECA

export const GRUPOS: { titulo: string; itens: [NomeDaBiblioteca, string, LucideIcon][] }[] = [
  { titulo: "libraryPage.group.catalogs", itens: [["perfis", "library.profiles", SquareStack], ["materiais", "library.materialCatalog", FlaskConical],
    ["blocos", "libraryPage.blocks", Boxes], ["secao", "libraryPage.section", PenTool]] },
  { titulo: "libraryPage.group.reference", itens: [["normas", "library.standards", Scale], ["guia", "library.guide", BookOpen], ["conversor", "library.converter", ArrowLeftRight]] },
  { titulo: "libraryPage.group.project", itens: [["doProjeto", "library.projectMaterials", Tags], ["assistente", "library.assistant", ListChecks]] },
]

function Menu() {
  const { t } = useTranslation()
  const { modulo, irPara } = useEstacao()
  return <nav aria-label={t("shell.libraries")} className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-panel pt-2 pb-4 text-[13px]">
    <ul className="px-2"><ItemDoMenu nome={t("libraryPage.all")} Icone={Library} aberto={modulo === "library"} abrir={() => irPara("library")} /></ul>
    {GRUPOS.map(({ titulo, itens }) => <div key={titulo} className="px-2 pt-2">
      <h2 className="px-2 pt-1.5 pb-1 text-[11.5px] font-semibold text-muted">{t(titulo)}</h2>
      <ul>{itens.map(([nome, rotulo, Icone]) => <ItemDoMenu key={nome} nome={t(rotulo)} Icone={Icone} aberto={BIBLIOTECA[nome] === modulo} abrir={() => irPara(BIBLIOTECA[nome])} />)}</ul>
    </div>)}
  </nav>
}

/** `fixa`: a página não rola; a lista e a ficha rolam cada uma por si. */
export function MolduraDaBiblioteca({ titulo, ajuda, acoes, fixa = false, children }: {
  titulo: string; ajuda?: string; acoes?: ReactNode; fixa?: boolean; children: ReactNode
}) {
  const { t } = useTranslation()
  return <div className="flex h-full" data-testid="pagina-das-bibliotecas"><Menu />
    <div className={cx("min-h-0 min-w-0 flex-1 overflow-y-auto", fixa && "lg:overflow-hidden")}>
      <div className={cx("mx-auto flex max-w-[2400px] flex-col gap-4 px-6 py-5 text-[13px]", fixa && "lg:h-full")}>
        <TituloDaParte titulo={t(titulo)} ajuda={ajuda && t(ajuda)} acoes={acoes} />
        {children}
      </div>
    </div>
  </div>
}

const LADO = "min-h-0 min-w-0 overflow-y-auto rounded-[9px] border border-line bg-panel"

/** A lista de um lado e a ficha do escolhido do outro, sempre à vista. */
export function ListaEFicha({ lista, ficha, estreita = false }: { lista: ReactNode; ficha: ReactNode; estreita?: boolean }) {
  return <div className={cx("grid min-h-0 flex-1 gap-4 lg:grid-rows-1", estreita ? "lg:grid-cols-[21rem_minmax(0,1fr)] 2xl:grid-cols-[25rem_minmax(0,1fr)]"
    : "lg:grid-cols-[minmax(0,1fr)_25rem] 2xl:grid-cols-[minmax(0,1fr)_34rem]")}>
    <div className={LADO}>{lista}</div><div className={LADO}>{ficha}</div>
  </div>
}

/** Um item de lista estreita; o escolhido aparece ao abrir a página. */
export function ItemDaBiblioteca({ escolhido, escolher, children, ...botao }: { escolhido: boolean; escolher: () => void; children: ReactNode; "aria-label"?: string }) {
  return <button type="button" {...botao} aria-pressed={escolhido} onClick={escolher} ref={(e) => { if (escolhido) e?.scrollIntoView?.({ block: "nearest" }) }}
    className={cx("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left", escolhido ? "bg-accent-soft text-accent" : "hover:bg-surface")}>{children}</button>
}

export function Pilulas({ nome, opcoes, valor, mudar }: { nome: string; opcoes: [string, string, number?][]; valor: string; mudar: (v: string) => void }) {
  return <div role="group" aria-label={nome} className="flex flex-wrap gap-1.5">{opcoes.map(([id, rotulo, n]) =>
    <button key={id} type="button" aria-pressed={valor === id} onClick={() => mudar(id)}
      className={cx("h-8 rounded-full border px-3", valor === id ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-panel hover:bg-surface")}>
      {rotulo}{n !== undefined && <span aria-hidden className="ml-1.5 font-normal text-muted tabular-nums">{n}</span>}</button>)}</div>
}
