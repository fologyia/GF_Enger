/**
 * Modo Memorial do Desenhar seção (DS-006): os downloads de ``_registro`` do original.
 * "Gerar o Word" (secao_desenhada.docx) e "Baixar o desenho" (secao_desenhada.png), ambos
 * gerados pelo núcleo (``secao_relatorio`` e ``elementos_word``) com densidade de 7850 kg/m³.
 */
import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { Botao, Vazio } from "@/components/ui"
import { baixarMemorialDaSecao } from "@/services/api"

import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"

function baixar(arquivo: Blob, nome: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(arquivo)
  link.download = nome
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function MemorialDaSecao({ esboco, projetoId, documentoId, versao, alterado }: {
  esboco: Record<string, unknown> | null; projetoId: string; documentoId: string; versao: number; alterado: boolean
}) {
  const imagem = useQuery({
    queryKey: ["memorial-da-secao", esboco],
    queryFn: () => baixarMemorialDaSecao(esboco!, "png"),
    enabled: !!esboco,
    retry: false,
  })
  const [url, definirUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!imagem.data) return
    const nova = URL.createObjectURL(imagem.data)
    definirUrl(nova)
    return () => URL.revokeObjectURL(nova)
  }, [imagem.data])
  const word = useMutation({
    mutationFn: () => baixarMemorialDaSecao(esboco!, "docx"),
    onSuccess: (blob) => baixar(blob, "secao_desenhada.docx"),
  })

  if (!esboco) return <Vazio titulo="Sem seção">Desenhe ou abra uma seção no modo Geometria.</Vazio>
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4" data-testid="memorial-da-secao">
      <div className="flex flex-wrap gap-2">
        <RegistrarNoProjeto projetoId={projetoId} documentoId={documentoId} versao={versao}
          motivo={alterado ? "Salve a seção no projeto antes de registrar." : undefined} />
        <Botao variante="primario" data-testid="gerar-word" disabled={word.isPending}
          title="Word com o desenho e todas as propriedades." onClick={() => word.mutate()}>
          {word.isPending ? "Gerando…" : "Gerar o Word"}
        </Botao>
        <Botao data-testid="baixar-desenho" disabled={!imagem.data}
          title="Imagem da seção em escala, com as medidas e o centro de gravidade."
          onClick={() => imagem.data && baixar(imagem.data, "secao_desenhada.png")}>
          Baixar o desenho
        </Botao>
      </div>
      {word.error && <p className="text-[12px] text-err">{word.error.message}</p>}
      {imagem.error && <p className="text-[12px] text-err">{imagem.error.message}</p>}
      {url && (
        <img src={url} alt="Seção em escala, com as medidas e o centro de gravidade"
          data-testid="desenho-da-secao" className="max-h-[70vh] self-start rounded border border-line bg-white" />
      )}
    </div>
  )
}
