/**
 * A tela de entrada: um retângulo para cada área de trabalho, os últimos documentos em cima e, embaixo,
 * o que serve a todas (projetos, bibliotecas e documentação). O programa sempre começa por aqui.
 */
import { ChevronRight, FileText, Folder, Library, LockKeyhole, Plus, Search, type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { tituloNoIdioma } from "@/idioma"
import { mensagemDoErro, type ModuloDoCatalogo } from "@/services/api"
import { useModulos, useProjetos } from "@/services/consultas"
import { motivoDeBloqueio } from "@/services/liberacao"
import { cx } from "@/components/ui"
import { useEstacao, type Modulo } from "@/stores/workspace"

import { AREAS, ehRecebidas, modulosDaArea, vistaDaArea, type AreaDoPrograma } from "./areas"
import { DesenhoGrande } from "./desenhos"
import { Continuar, corDaArea, Favoritas, Selo } from "./pecas"

function etiquetas(area: AreaDoPrograma, modulos: readonly ModuloDoCatalogo[]): string[] {
  return area.etiquetas.flatMap((citada) => {
    const [idDoModulo, idDaFerramenta] = citada.split("/")
    const modulo = modulos.find((m) => m.id === idDoModulo)
    if (!modulo) return []
    if (idDaFerramenta) {
      const ferramenta = modulo.ferramentas.find((f) => f.id === idDaFerramenta)
      return ferramenta ? [tituloNoIdioma(ferramenta.titulo)!] : []
    }
    return [`${tituloNoIdioma(modulo.titulo)} · ${modulo.ferramentas.filter((f) => !ehRecebidas(f)).length}`]
  })
}

function Retangulo({ area, modulos }: { area: AreaDoPrograma; modulos: readonly ModuloDoCatalogo[] }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const daArea = modulosDaArea(modulos, area)
  // Só fecha quando não sobra nenhum módulo da área para a conta.
  const motivo = daArea.every((m) => motivoDeBloqueio(m)) ? motivoDeBloqueio(daArea[0]!) : null
  return <button type="button" disabled={!!motivo} title={motivo ?? undefined} onClick={() => irPara(vistaDaArea(area.id))}
    data-testid={`area-${area.id}`} style={corDaArea(area)}
    className="group flex min-h-[230px] flex-col rounded-[10px] border border-line bg-panel px-6 py-5 text-left transition-colors hover:border-(--cor) focus-visible:border-(--cor) focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60">
    <span className="grid min-h-0 w-full flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-1">
      <span className="min-w-0">
        <span className="relative inline-block"><Selo area={area} tamanho={44} />
          {motivo && <LockKeyhole size={15} aria-hidden className="absolute -right-1.5 -bottom-1.5 rounded bg-panel p-px text-warn" />}</span>
        <span className="mt-3.5 block text-[20px] leading-tight font-semibold tracking-tight whitespace-nowrap">{t(`area.title.${area.id}`)}</span>
        <span className="mt-1.5 block max-w-[15rem] text-[13.5px] leading-snug text-muted">{t(`area.about.${area.id}`)}</span>
      </span>
      <span className="flex min-h-0 items-center justify-center">
        {area.id === "formulas" ? <span aria-hidden className="relative grid size-full place-items-center">
          <DesenhoGrande area="formulas" className="absolute inset-0 size-full opacity-30" />
          <span className="relative grid justify-items-center gap-4 text-[clamp(20px,1.75vw,34px)] text-(--cor)">
            <Tex latex={"\\sigma=\\dfrac{M\\,c}{I}"} bloco={false} />
            <span className="text-[0.68em] text-text"><Tex latex={"M=C\\,(1+i)^n"} bloco={false} /></span>
          </span>
        </span> : <DesenhoGrande area={area.id} className="max-h-[226px] w-full" />}
      </span>
    </span>
    <span className="mt-3 flex flex-wrap gap-1.5">
      {[...etiquetas(area, modulos), ...(area.dizeres ?? []).map((k) => t(k))].map((e) => <span key={e} className="rounded bg-surface px-2 py-0.5 text-[12px] whitespace-nowrap text-muted">{e}</span>)}
    </span>
  </button>
}

function Atalho({ Icone, nome, texto, vista }: { Icone: LucideIcon; nome: string; texto: string; vista: Modulo }) {
  const irPara = useEstacao((s) => s.irPara)
  return <button type="button" onClick={() => irPara(vista)}
    className="flex h-[58px] items-center gap-3 rounded-[9px] border border-line bg-panel px-4.5 text-left hover:border-accent">
    <Icone size={19} aria-hidden className="shrink-0 text-muted" />
    <span className="text-[14px] font-semibold">{nome}</span>
    <span className="min-w-0 truncate text-[12px] text-muted">{texto}</span>
    <ChevronRight size={16} aria-hidden className="ml-auto shrink-0 text-muted" />
  </button>
}

export function Inicio({ abrirBusca }: { abrirBusca: () => void }) {
  const { t } = useTranslation()
  const catalogo = useModulos()
  const projetos = useProjetos()
  const modulos = catalogo.data ?? []
  const areas = AREAS.filter((a) => modulos.some((m) => m.areas.includes(a.id)))
  // O lugar da próxima área fecha a última linha de três.
  const sobra = areas.length % 3
  return <div className="mx-auto flex min-h-full max-w-[2200px] flex-col gap-5 px-[clamp(1.25rem,4.7vw,5.7rem)] py-7">
    <header className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
      <h1 className="text-[26px] font-semibold tracking-tight">{t("area.where")}</h1>
      <button type="button" onClick={abrirBusca} aria-keyshortcuts="Control+K Meta+K"
        className="flex h-10 w-full items-center gap-2.5 rounded-md border border-line bg-panel px-3.5 text-[13px] text-muted hover:border-accent sm:w-[29rem]">
        <Search size={17} aria-hidden />{t("area.findAnything")}
        <kbd className="ml-auto rounded border border-line px-1.5 py-px font-sans text-[11px]">Ctrl K</kbd>
      </button>
    </header>
    <Continuar />
    <Favoritas />
    {catalogo.isError ? <p role="alert" className="text-err">{mensagemDoErro(catalogo.error)}</p>
      : <div className="grid flex-1 auto-rows-fr gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy={catalogo.isPending}>
        {areas.map((area) => <Retangulo key={area.id} area={area} modulos={modulos} />)}
        {sobra > 0 && <div className={cx("hidden min-h-[230px] flex-col items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-dashed border-line text-[13px] text-muted xl:flex", sobra === 1 && "xl:col-span-2")}>
          <Plus size={24} aria-hidden />{t("area.spare")}
        </div>}
      </div>}
    <nav aria-label={t("area.shared")} className="grid gap-4 md:grid-cols-3">
      <Atalho Icone={Folder} nome={t("shell.projects")} texto={projetos.data ? t("area.projects", { count: projetos.data.length }) : ""} vista="overview" />
      <Atalho Icone={Library} nome={t("shell.libraries")} texto={t("area.libraries")} vista="library" />
      <Atalho Icone={FileText} nome={t("shell.documentation")} texto={t("area.documentation")} vista="documentation" />
    </nav>
  </div>
}
