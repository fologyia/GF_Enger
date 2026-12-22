/** O CSV que o gerenciador de casos do SolidWorks salvou, preenchido com os casos do plano. */
import { useMutation } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"

import { Botao, EntradaDeArquivo } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { ErroProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido } from "@/modules/plataforma/projeto-consultas"

export function PreencherGerenciador({ plano }: { plano: Record<string, unknown> }) {
  const { t } = useTranslation()
  const solidworks = useMutation({
    mutationFn: async (salvo: File) => {
      const corpo = new FormData()
      corpo.append("arquivo", salvo)
      corpo.append("plano", JSON.stringify(plano))
      return pedido<{ ligacoes: Record<string, unknown>[]; avisos: string[]; conteudo: string }>(
        "/api/v1/loads/solidworks/fill", "POST", corpo,
      )
    },
  })
  return <div className="space-y-2">
    <div className="grid max-w-sm gap-1">
      {t("loads.fillManager")}
      <EntradaDeArquivo rotulo={t("loads.fillManager")} accept=".csv" onChange={(e) => {
        const arquivo = e.currentTarget.files?.[0]
        if (arquivo) solidworks.mutate(arquivo)
        e.currentTarget.value = ""
      }} disabled={solidworks.isPending} />
    </div>
    <ErroProjeto erro={solidworks.error} />
    {solidworks.data && <>
      <TabelaProjeto colunas={["loads.studyLoad", "loads.planLoad", "loads.component", "loads.status"]}
        linhas={solidworks.data.ligacoes.map((l) => ["carga_sw", "carga_plano", "componente", "situacao"].map((k) =>
          String(l[k] ?? ""),
        ))} />
      {solidworks.data.avisos.map((a, i) => <p key={i} className="text-warn">{a}</p>)}
      <Botao onClick={() => {
        const arquivo = Uint8Array.from(atob(solidworks.data.conteudo), (c) => c.charCodeAt(0))
        baixarArquivo(new Blob([arquivo], { type: "text/csv" }), "solidworks-preenchido.csv")
      }}>{t("loads.download", { nome: "solidworks-preenchido.csv" })}</Botao>
    </>}
  </div>
}
