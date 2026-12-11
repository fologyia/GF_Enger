import { Box, Boxes, Building2, ChartNoAxesCombined, Cog, Droplet, LayoutGrid, LockKeyhole, Sigma, Thermometer, Wind } from "lucide-react"

import { BotaoIcone, cx, TituloDePainel } from "@/components/ui"
import { telaDaFerramenta } from "@/modules/registro"
import type { FerramentaDoModulo, ModuloDoCatalogo } from "@/services/api"
import { motivoDeBloqueio } from "@/services/liberacao"
import type { Modulo } from "@/stores/workspace"

const icones = {
  box: Box, boxes: Boxes, building: Building2, chart: ChartNoAxesCombined, cog: Cog,
  droplet: Droplet, layout: LayoutGrid, sigma: Sigma, thermometer: Thermometer, wind: Wind,
}

export function situacaoDaFerramenta(situacao: FerramentaDoModulo["situacao"], motivo?: string | null) {
  if (situacao === "disponivel") return motivo ? "Não liberado" : "Indisponível"
  return situacao === "em_migracao" ? "Em migração" : "Planejado"
}

export const vistaDaFerramenta = (modulo: ModuloDoCatalogo, ferramenta: FerramentaDoModulo) =>
  modulo.liberado && ferramenta.situacao === "disponivel" ? telaDaFerramenta(modulo.id, ferramenta.id)?.vista : undefined

export function TrilhoDeModulos({ modulos, ativo, selecionar }: {
  modulos: ModuloDoCatalogo[]
  ativo?: string
  selecionar: (modulo: ModuloDoCatalogo) => void
}) {
  return (
    <nav aria-label="Módulos de engenharia" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {modulos.map((modulo) => {
        const Icone = Object.hasOwn(icones, modulo.icone) ? icones[modulo.icone as keyof typeof icones] : LayoutGrid
        const motivo = motivoDeBloqueio(modulo)
        return (
          <BotaoIcone key={modulo.id} rotulo={modulo.titulo.pt_br} ativo={ativo === modulo.id}
            dica={motivo ?? (ativo === modulo.id ? "Clique de novo para esconder ou mostrar o painel" : undefined)}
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
  if (!ferramentas.length) return null
  const motivo = motivoDeBloqueio(modulo)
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
                      <div title={motivo ?? undefined} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[12px] text-muted">
                        <span>{ferramenta.titulo.pt_br}</span>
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
