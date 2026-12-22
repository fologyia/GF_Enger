/** A etapa em que a peça entra no programa: a lista de corte e o esqueleto juntos, ou a remessa do Robot. */
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { Escolha } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"
import { useEstacao } from "@/stores/workspace"

import { BaixarMacro, Cartao, Envio, Situacao, type Vista } from "./Envio"

type Alterar = (dados: Omit<Projetos["Alteracao"], "versao">) => void

/** De onde vem o modelo. O Robot só passa a valer com uma remessa recebida: antes disso, leva ao envio dela. */
export function EscolhaDaOrigem({ vista, tela, alterar }: { vista: Vista; tela: "SolidWorks" | "Robot"; alterar: Alterar }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const escolher = (origem: "SolidWorks" | "Robot") => {
    if (origem !== vista.origem && (origem === "SolidWorks" || vista.robot)) alterar({ origem })
    irPara(origem === "Robot" ? "ferramenta:modelo/enviar_do_robot" : "ferramenta:modelo/origem_do_modelo")
  }
  return <div className="flex flex-wrap items-center gap-3">
    <span className="text-muted">{t("model.activeSource")}</span>
    <div role="group" aria-label={t("model.activeSource")} className="inline-flex rounded-md border border-line bg-panel p-0.5">
      {(["SolidWorks", "Robot"] as const).map((origem) => <button key={origem} type="button" aria-pressed={tela === origem}
        className={cx("rounded px-3 py-1 font-medium", tela === origem ? "bg-accent text-white" : "text-muted hover:text-text")}
        onClick={() => escolher(origem)}>{origem === "Robot" ? "Autodesk Robot" : "SolidWorks Simulation"}</button>)}
    </div>
  </div>
}

export function OrigemDoModelo({ vista, rota, versao, alterar, atualizar }: {
  vista: Vista; rota: string; versao: number; alterar: Alterar; atualizar: (v: Vista) => void
}) {
  const { t } = useTranslation()
  return <>
    <div className="grid gap-3 lg:grid-cols-3">
      <Cartao numero={1} titulo={t("model.source.export")}>
        <p className="text-muted">{t("model.source.exportHint")}</p>
        <BaixarMacro tipo="lista">{t("model.macroList")}</BaixarMacro>
        <p className="text-[11px] text-muted">{t("model.macroUse")}</p>
      </Cartao>
      <Cartao numero={2} titulo={t("model.source.send")}>
        <p className="text-muted">{t("model.source.sendHint")}</p>
        <Envio rota={rota} versao={versao} tipo="solidworks" atualizar={atualizar} semCaso />
      </Cartao>
      <Cartao numero={3} titulo={t("model.source.check")}>
        <Situacao pronto={!!vista.geometria} nome={t("model.source.skeleton")}>
          {vista.geometria ? t("model.source.bodies", { arquivo: vista.geometria, count: vista.corpos }) : t("model.flow.skeletonMissing")}
        </Situacao>
        <Situacao pronto={vista.materiais} nome={t("model.source.cutList")}>
          {vista.materiais ? t("model.source.items", { count: vista.itens_da_lista }) : t("model.flow.cutListMissing")}
        </Situacao>
        <div className="max-w-xs"><Escolha nome="model.verticalAxis" valor={vista.eixo} opcoes={["Y", "Z"].map((e) => [e, e])}
          mudar={(e) => alterar({ eixo: e as Vista["eixo"] })} /></div>
      </Cartao>
    </div>
    {!vista.geometria && <details className="rounded-lg border border-line bg-panel px-4 py-2.5">
      <summary className="cursor-pointer text-muted">{t("model.geometryFromLoads")}</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <Botao onClick={() => alterar({ geometria_de: "frame_loads" })}>{t("loads.cargas_esqueleto")}</Botao>
        <Botao onClick={() => alterar({ geometria_de: "open_wind" })}>{t("loads.vento_estrutura_aberta")}</Botao>
        <Botao onClick={() => alterar({ geometria_de: "load_plan" })}>{t("loads.plano_cargas")}</Botao>
      </div>
    </details>}
  </>
}
