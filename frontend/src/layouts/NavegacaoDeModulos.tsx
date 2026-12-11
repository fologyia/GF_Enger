import { Box, Boxes, Building2, ChartNoAxesCombined, Cog, Droplet, LayoutGrid, Sigma, Thermometer, Wind } from "lucide-react"

import { BotaoIcone, cx, TituloDePainel } from "@/components/ui"
import { telaDaFerramenta } from "@/modules/registro"
import type { FerramentaDoModulo, ManifestoDeModulo } from "@/services/api"
import type { Modulo } from "@/stores/workspace"

const icones = {
  box: Box, boxes: Boxes, building: Building2, chart: ChartNoAxesCombined, cog: Cog,
  droplet: Droplet, layout: LayoutGrid, sigma: Sigma, thermometer: Thermometer, wind: Wind,
}

export function situacaoDaFerramenta(situacao: FerramentaDoModulo["situacao"]) {
  if (situacao === "disponivel") return "Indisponível"
  return situacao === "em_migracao" ? "Em migração" : "Planejado"
}

export const vistaDaFerramenta = (modulo: ManifestoDeModulo, ferramenta: FerramentaDoModulo) =>
  ferramenta.situacao === "disponivel" ? telaDaFerramenta(modulo.id, ferramenta.id)?.vista : undefined

export function TrilhoDeModulos({ modulos, ativo, selecionar }: {
  modulos: ManifestoDeModulo[]
  ativo?: string
  selecionar: (modulo: ManifestoDeModulo) => void
}) {
  return (
    <nav aria-label="Módulos de engenharia" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {modulos.map((modulo) => {
        const Icone = Object.hasOwn(icones, modulo.icone) ? icones[modulo.icone as keyof typeof icones] : LayoutGrid
        return (
          <BotaoIcone key={modulo.id} rotulo={modulo.titulo.pt_br} ativo={ativo === modulo.id}
            className="h-9 w-9 shrink-0" data-testid={`modulo-${modulo.id}`} onClick={() => selecionar(modulo)}>
            <Icone size={18} />
          </BotaoIcone>
        )
      })}
    </nav>
  )
}

export function FerramentasDoModulo({ modulo, ferramentas, vista, abrir, noCentro = false }: {
  modulo: ManifestoDeModulo
  ferramentas: readonly FerramentaDoModulo[]
  vista: Modulo
  abrir: (vista: Modulo) => void
  noCentro?: boolean
}) {
  if (!ferramentas.length) return null
  const secoes = new Map<string, FerramentaDoModulo[]>()
  for (const ferramenta of ferramentas) {
    const secao = secoes.get(ferramenta.secao)
    if (secao) secao.push(ferramenta)
    else secoes.set(ferramenta.secao, [ferramenta])
  }
  return (
    <nav aria-label={`Ferramentas de ${modulo.titulo.pt_br}`}
      className={cx("min-h-0", noCentro ? "space-y-3" : "flex max-h-[32%] shrink-0 flex-col border-t border-line")}>
      {!noCentro && <TituloDePainel titulo={modulo.id === "plataforma" ? "Ferramentas" : modulo.titulo.pt_br} />}
      <div className={cx(!noCentro && "min-h-0 overflow-y-auto py-1")}>
        {[...secoes].map(([secao, itens]) => (
          <section key={secao} aria-label={secao} className="pb-1">
            <h3 className="px-3 pt-2 pb-1 text-[11px] font-medium text-muted">{secao}</h3>
            <ul>
              {itens.map((ferramenta) => {
                const destino = vistaDaFerramenta(modulo, ferramenta)
                return (
                  <li key={ferramenta.id}>
                    {destino ? (
                      <button type="button" aria-current={destino === vista ? "page" : undefined}
                        className={cx("block w-full px-3 py-1.5 text-left text-[12px] hover:bg-surface",
                          destino === vista && "bg-accent-soft text-accent")}
                        onClick={() => abrir(destino)}>{ferramenta.titulo.pt_br}</button>
                    ) : (
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-[12px] text-muted">
                        <span>{ferramenta.titulo.pt_br}</span>
                        <span className="shrink-0 text-[10px]">{situacaoDaFerramenta(ferramenta.situacao)}</span>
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
