import { useTranslation } from "react-i18next"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { Botao, Secao } from "@/components/ui"
import { baixarMemorialGeral, listarRegistros, mensagemDoErro } from "@/services/api"

import { baixarArquivo, useMemorialSeparado } from "./emissao"

export function MemoriaisRegistrados({ projetoId, versoes }: { projetoId: string; versoes: string }) {
  const { t } = useTranslation()
  const [somenteCapitulos, definirSomenteCapitulos] = useState(false)
  const registros = useQuery({
    queryKey: ["registros", projetoId, versoes],
    queryFn: () => listarRegistros(projetoId),
  })
  const geral = useMutation({
    mutationFn: (formato: "docx" | "pdf") => baixarMemorialGeral(projetoId, formato, somenteCapitulos),
    onSuccess: (arquivo, formato) => baixarArquivo(arquivo, `memorial-geral.${formato}`),
  })
  const trecho = useMemorialSeparado(projetoId)
  const atuais = (registros.data ?? []).filter((r) => r.situacao === "atual").length
  const motivos = {
    documento_removido: "docs.sourceMissing",
    versao_atual: "docs.sourceVersion",
    vinculos_pendentes: "docs.sourceLinks",
  } as const
  return (
    <Secao titulo={t("docs.recordedReports")}>
      <div className="flex flex-wrap items-center gap-2">
        <Botao variante="primario" disabled={!atuais || geral.isPending} onClick={() => geral.mutate("docx")}>
          {t("docs.generalWord")}
        </Botao>
        <Botao disabled={!atuais || geral.isPending} onClick={() => geral.mutate("pdf")}>
          {t("docs.generalPdf")}
        </Botao>
        <label className="flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={somenteCapitulos} onChange={(e) => definirSomenteCapitulos(e.target.checked)} />
          {t("docs.forOtherDocument")}
        </label>
      </div>
      {registros.isPending && <p className="mt-2 text-[12px] text-muted">{t("docs.loadingRecords")}</p>}
      {registros.data && !atuais && <p className="mt-2 text-[12px] text-muted">{t("docs.recordFirst")}</p>}
      {(registros.error || geral.error || trecho.error) && <p role="alert" className="mt-2 text-[12px] text-err">
        {mensagemDoErro(registros.error || geral.error || trecho.error)}
      </p>}
      {!!registros.data?.length && <ul className="mt-2 divide-y divide-line" aria-label={t("docs.technicalRecords")}>
        {registros.data.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-[12px]">
          <div>
            <p className="font-medium">{r.titulo}</p>
            <p className="text-muted">{t("docs.version", { versao: r.versao_documento })} · {r.situacao === "superado" ? t("docs.superseded") : r.status}</p>
            {r.motivo && <p className="text-warn">
              {r.motivo_codigo ? t(motivos[r.motivo_codigo], { versao: r.versao_atual, motivo: r.motivo }) : r.motivo}
            </p>}
          </div>
          <Botao disabled={trecho.isPending} onClick={() => trecho.mutate(r.id)}
            aria-label={t("docs.separateNamed", { titulo: r.titulo })}>{t("docs.separate")}</Botao>
        </li>)}
      </ul>}
    </Secao>
  )
}
