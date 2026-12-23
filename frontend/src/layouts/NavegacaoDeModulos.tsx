import { useTranslation } from "react-i18next"
import { Box, Boxes, Building2, Calculator, ChartNoAxesCombined, Cog, Droplet, LayoutGrid, LockKeyhole, ScanSearch, Sigma, Thermometer, Variable, Wind } from "lucide-react"

import { tituloNoIdioma, traduzir } from "@/idioma"
import { BotaoIcone, cx, TituloDePainel } from "@/components/ui"
import { telaDaFerramenta } from "@/modules/registro"
import type { FerramentaDoModulo, ModuloDoCatalogo } from "@/services/api"
import { motivoDeBloqueio } from "@/services/liberacao"
import type { Modulo } from "@/stores/workspace"

const icones = {
  box: Box, boxes: Boxes, building: Building2, calculator: Calculator, chart: ChartNoAxesCombined, cog: Cog,
  droplet: Droplet, layout: LayoutGrid, scan: ScanSearch, sigma: Sigma, thermometer: Thermometer, variable: Variable, wind: Wind,
}

export const iconeDoModulo = (modulo: Pick<ModuloDoCatalogo, "icone">) =>
  Object.hasOwn(icones, modulo.icone) ? icones[modulo.icone as keyof typeof icones] : LayoutGrid

export function situacaoDaFerramenta(situacao: FerramentaDoModulo["situacao"], motivo?: string | null) {
  if (situacao === "disponivel") return motivo ? traduzir("shell.notAllowed") : traduzir("shell.unavailable")
  return situacao === "em_migracao" ? traduzir("shell.migrating") : traduzir("shell.planned")
}

export const vistaDaFerramenta = (modulo: ModuloDoCatalogo, ferramenta: FerramentaDoModulo) =>
  modulo.liberado && ferramenta.situacao === "disponivel" ? telaDaFerramenta(modulo.id, ferramenta.id)?.vista : undefined

export function TrilhoDeModulos({ modulos, ativo, selecionar }: {
  modulos: ModuloDoCatalogo[]
  ativo?: string
  selecionar: (modulo: ModuloDoCatalogo) => void
}) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t("shell.engineeringModules")} className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {modulos.map((modulo) => {
        const Icone = iconeDoModulo(modulo)
        const motivo = motivoDeBloqueio(modulo)
        return (
          <BotaoIcone key={modulo.id} rotulo={tituloNoIdioma(modulo.titulo)!} ativo={ativo === modulo.id}
            dica={motivo ?? (ativo === modulo.id ? t("shell.toggleExplorerHint") : undefined)}
            title={motivo ?? undefined}
            className="relative h-9 w-9 shrink-0" data-testid={`modulo-${modulo.id}`} onClick={() => selecionar(modulo)}>
            <Icone size={18} />
            {motivo && <LockKeyhole size={11} aria-hidden="true" className="absolute right-0.5 bottom-0.5 rounded bg-panel text-warn"
              data-testid={`cadeado-${modulo.id}`} />}
          </BotaoIcone>
        )
      })}
    </nav>
  )
}

export function FerramentasDoModulo({ modulo, ferramentas, vista, abrir, noCentro = false }: {
  modulo: ModuloDoCatalogo
  ferramentas: readonly FerramentaDoModulo[]
  vista: Modulo
  abrir: (vista: Modulo) => void
  noCentro?: boolean
}) {
  const { t } = useTranslation()
  if (!ferramentas.length) return null
  const motivo = motivoDeBloqueio(modulo)
  const secoes = new Map<string, FerramentaDoModulo[]>()
  for (const ferramenta of ferramentas) {
    const secao = secoes.get(ferramenta.secao)
    if (secao) secao.push(ferramenta)
    else secoes.set(ferramenta.secao, [ferramenta])
  }
  return (
    <nav aria-label={t("shell.moduleTools", { modulo: tituloNoIdioma(modulo.titulo) })}
      className={cx("min-h-0", noCentro ? "space-y-3" : "flex min-h-0 flex-initial flex-col border-t border-line")}>
      {!noCentro && <TituloDePainel titulo={modulo.id === "plataforma" ? t("shell.tools") : tituloNoIdioma(modulo.titulo)!} />}
      <div className={cx(!noCentro && "min-h-0 overflow-y-auto py-1")}>
        {[...secoes].map(([secao, itens]) => (
          <section key={secao} aria-label={t(`secoes.${secao}`, { defaultValue: secao })} className="pb-1">
            <h3 className="px-3 pt-2 pb-1 text-[11px] font-medium text-muted">{t(`secoes.${secao}`, { defaultValue: secao })}</h3>
            <ul>
              {itens.map((ferramenta) => {
                const destino = vistaDaFerramenta(modulo, ferramenta)
                return (
                  <li key={ferramenta.id}>
                    {destino ? (
                      <button type="button" aria-current={destino === vista ? "page" : undefined}
                        className={cx("block w-full px-3 py-1.5 text-left text-[12px] hover:bg-surface",
                          destino === vista && "bg-accent-soft text-accent")}
                        onClick={() => abrir(destino)}>{tituloNoIdioma(ferramenta.titulo)}</button>
                    ) : (
                      <div title={motivo ?? undefined} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[12px] text-muted">
                        <span>{tituloNoIdioma(ferramenta.titulo)}</span>
                        <span className="shrink-0 text-[10px]">{situacaoDaFerramenta(ferramenta.situacao, motivo)}</span>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  )
}
