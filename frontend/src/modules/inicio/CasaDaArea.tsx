/** A primeira tela de uma área: continuar de onde parou e tudo o que ela tem, a um clique. */
import { useState } from "react"
import { useTranslation } from "react-i18next"

import type { AreaDeTrabalho } from "@/services/api"
import { useModulos } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { modulosDaArea, type AreaDoPrograma } from "./areas"
import { Calculos } from "./casas/Calculos"
import { Estruturas } from "./casas/Estruturas"
import { Fluidos } from "./casas/Fluidos"
import { Formulas } from "./casas/Formulas"
import { GbCad } from "./casas/GbCad"
import { Maquinas } from "./casas/Maquinas"
import { Pecas } from "./casas/Pecas"
import type { Casa } from "./casas/tipos"
import { Cabeca, Continuar, corDaArea } from "./pecas"

const CASAS: Partial<Record<AreaDeTrabalho, Casa>> = {
  estruturas_metalicas: Estruturas, maquinas: Maquinas, pecas: Pecas, gbcad: GbCad, fluidos_termica: Fluidos, formulas: Formulas, calculos: Calculos,
}

/** As que listam os trabalhos guardados com a foto, do último que mudou para o primeiro. */
const COM_A_LISTA_DELA = new Set<AreaDeTrabalho>(["pecas", "gbcad", "estruturas_metalicas"])

export function CasaDaArea({ area }: { area: AreaDoPrograma }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useModulos()
  const [busca, buscar] = useState("")
  const DaArea = CASAS[area.id]
  const modulos = modulosDaArea(catalogo.data ?? [], area)
  return <div className="h-full overflow-y-auto" style={corDaArea(area)} data-testid={`casa-${area.id}`}>
    <div className="mx-auto flex max-w-[2300px] flex-col gap-4 px-6.5 py-4.5">
      <Cabeca area={area} busca={busca} mudarBusca={buscar} rotuloDaBusca={t(`area.search.${area.id}`)} />
      {!busca.trim() && !COM_A_LISTA_DELA.has(area.id) && <Continuar area={area.id} projetoId={projetoId} />}
      {catalogo.isPending ? <p role="status" className="text-muted">{t("shell.loadingModules")}</p>
        : DaArea && <DaArea modulos={modulos} filtro={busca.trim()} />}
    </div>
  </div>
}
