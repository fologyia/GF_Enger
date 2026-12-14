import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { Botao, Secao } from "@/components/ui"
import { baixarMemorialGeral, baixarTrecho, listarRegistros } from "@/services/api"

function baixar(arquivo: Blob, nome: string) {
  const url = URL.createObjectURL(arquivo)
  const link = document.createElement("a")
  link.href = url
  link.download = nome
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function MemoriaisRegistrados({ projetoId, versoes }: { projetoId: string; versoes: string }) {
  const [somenteCapitulos, definirSomenteCapitulos] = useState(false)
  const registros = useQuery({
    queryKey: ["registros", projetoId, versoes],
    queryFn: () => listarRegistros(projetoId),
  })
  const geral = useMutation({
    mutationFn: (formato: "docx" | "pdf") => baixarMemorialGeral(projetoId, formato, somenteCapitulos),
    onSuccess: (arquivo, formato) => baixar(arquivo, `memorial-geral.${formato}`),
  })
  const trecho = useMutation({
    mutationFn: (id: string) => baixarTrecho(projetoId, id),
    onSuccess: (arquivo) => baixar(arquivo, "memorial-do-componente.docx"),
  })
  const atuais = (registros.data ?? []).filter((r) => r.situacao === "atual").length
  return (
    <Secao titulo="Memoriais dos cálculos registrados">
      <div className="flex flex-wrap items-center gap-2">
        <Botao variante="primario" disabled={!atuais || geral.isPending} onClick={() => geral.mutate("docx")}>
          Memorial geral em Word
        </Botao>
        <Botao disabled={!atuais || geral.isPending} onClick={() => geral.mutate("pdf")}>
          Memorial geral em PDF
        </Botao>
        <label className="flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={somenteCapitulos} onChange={(e) => definirSomenteCapitulos(e.target.checked)} />
          Para incluir em outro documento
        </label>
      </div>
      {registros.isPending && <p className="mt-2 text-[12px] text-muted">Consultando os registros…</p>}
      {registros.data && !atuais && <p className="mt-2 text-[12px] text-muted">Registre um cálculo atual para emitir o memorial geral.</p>}
      {(registros.error || geral.error || trecho.error) && <p role="alert" className="mt-2 text-[12px] text-err">
        {(registros.error || geral.error || trecho.error)?.message}
      </p>}
      {!!registros.data?.length && <ul className="mt-2 divide-y divide-line" aria-label="Registros técnicos">
        {registros.data.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-[12px]">
          <div>
            <p className="font-medium">{r.titulo}</p>
            <p className="text-muted">Versão {r.versao_documento} · {r.situacao === "superado" ? "Superado" : r.status}</p>
            {r.motivo && <p className="text-warn">{r.motivo}</p>}
          </div>
          <Botao disabled={trecho.isPending} onClick={() => trecho.mutate(r.id)}
            aria-label={`Memorial separado de ${r.titulo}`}>Memorial separado</Botao>
        </li>)}
      </ul>}
    </Secao>
  )
}
