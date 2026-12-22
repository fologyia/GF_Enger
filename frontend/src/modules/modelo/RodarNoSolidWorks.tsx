/** A ida ao SolidWorks e a volta: os casos do plano saem daqui, o estudo roda lá e os resultados entram aqui. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { PreencherGerenciador, registrarPlano } from "@/modules/cargas/Gerenciador"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { ErroProjeto, objeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { BaixarMacro, Cartao, Envio, type Vista } from "./Envio"

export function RodarNoSolidWorks({ id, vista, rota, versao, atualizar }: {
  id: string; vista: Vista; rota: string; versao: number; atualizar: (v: Vista) => void
}) {
  const { t } = useTranslation()
  const cliente = useQueryClient()
  const irPara = useEstacao((s) => s.irPara)
  // Chave própria: a tela do plano edita a cópia dela, com o que ainda não foi salvo.
  const plano = useQuery({
    queryKey: ["cargas", id, "plano-gravado"],
    queryFn: () => pedido<{ dados: Record<string, unknown>; documento: { id: string; versao: number } | null }>(`/api/v1/loads/projects/${id}/plano_cargas`, "GET"),
  })
  const baixar = useMutation({
    mutationFn: async (nome: string) => {
      baixarArquivo(await baixarEmissao(`/api/v1/loads/files/plano_cargas/${nome}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dados: plano.data?.dados }),
      }), nome)
      // O plano que vai ao SolidWorks é o que o memorial tem de levar.
      if (nome === "solidworks-casos.csv") await registrarPlano(cliente, id, plano.data?.documento)
    },
  })
  const doPlano = vista.ensaios.filter((e) => e.no_plano)
  const semPlano = !doPlano.length
  const marca = (feito: boolean, detalhe: string) => <span className={feito ? "text-ok" : "text-muted"}>
    {feito ? `✓ ${detalhe}` : t("model.run.missing")}</span>
  return <>
    <div className="grid gap-3 lg:grid-cols-3">
      <Cartao numero={1} titulo={t("model.run.take")}>
        {semPlano ? <>
          <p className="text-warn">{t("model.run.noPlan")}</p>
          <Botao onClick={() => irPara("ferramenta:cargas/plano_cargas")}>{t("model.run.openPlan")}</Botao>
        </> : <>
          <p className="text-muted">{t("model.run.casesInPlan", { casos: doPlano.map((e) => e.codigo).join(", ") })}</p>
          {vista.avisos_do_plano.length > 0 && <div className="rounded border border-warn/50 bg-warn/10 px-2.5 py-2">
            <p className="font-medium">{t("model.run.planNotes")}</p>
            <ul className="list-disc pl-4">{vista.avisos_do_plano.slice(0, 4).map((a) => <li key={a}>{a}</li>)}
              {vista.avisos_do_plano.length > 4 && <li>{t("model.run.moreNotes", { count: vista.avisos_do_plano.length - 4 })}</li>}</ul>
            <button type="button" className="mt-1 text-accent hover:underline"
              onClick={() => irPara("ferramenta:cargas/plano_cargas")}>{t("model.run.openPlan")}</button>
          </div>}
          <div className="flex flex-wrap gap-2">
            <Botao variante="primario" disabled={!plano.data || baixar.isPending} onClick={() => baixar.mutate("solidworks-casos.csv")}>
              <Download size={14} aria-hidden />{t("model.run.downloadCases")}</Botao>
            <Botao disabled={!plano.data || baixar.isPending} onClick={() => baixar.mutate("plano-de-cargas.xlsx")}>
              <Download size={14} aria-hidden />{t("model.run.downloadSheet")}</Botao>
          </div>
          <ErroProjeto erro={baixar.error ?? plano.error} />
        </>}
        <Itens chaves={["model.run.take1", "model.run.take2"]} />
        {!semPlano && plano.data && <details>
          <summary className="cursor-pointer text-accent">{t("model.run.otherNames")}</summary>
          <p className="my-2 text-muted">{t("model.run.otherNamesHint")}</p>
          <PreencherGerenciador plano={objeto(plano.data.dados)} />
        </details>}
      </Cartao>
      <Cartao numero={2} titulo={t("model.run.solve")}>
        <Itens chaves={["model.run.solve1", "model.run.solve2", "model.run.solve3"]} />
        <BaixarMacro tipo="casos">{t("model.macroCases")}</BaixarMacro>
        <p className="text-[11px] text-muted">{t("model.macroUse")} {t("model.run.reference")}</p>
      </Cartao>
      <Cartao numero={3} titulo={t("model.run.send")}>
        <p className="text-muted">{t("model.run.sendHint")}</p>
        <Envio rota={rota} versao={versao} tipo="solidworks" atualizar={atualizar} />
      </Cartao>
    </div>
    <Cartao titulo={t("model.run.received")}>
      {vista.ensaios.length ? <TabelaProjeto colunas={["model.case", "model.details", "model.run.forces", "model.run.reactions"]}
        linhas={vista.ensaios.map((e) => [
          <strong>{e.codigo}</strong>,
          e.no_plano ? e.nome : <span className={semPlano ? "text-muted" : "text-warn"}>{t("model.run.outOfPlan")}</span>,
          marca(!!e.forcas, t("model.run.bars", { count: e.barras })), marca(!!e.reacoes, t("model.run.arrived")),
        ])} /> : <p className="text-muted">{t("model.flow.runMissing")}</p>}
    </Cartao>
  </>
}

function Itens({ chaves }: { chaves: string[] }) {
  const { t } = useTranslation()
  return <ul className="list-disc space-y-1 pl-4 text-muted">{chaves.map((c) => <li key={c}>{t(c)}</li>)}</ul>
}
