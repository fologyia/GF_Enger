import { useTranslation } from "react-i18next"
import * as Menu from "@radix-ui/react-dropdown-menu"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown } from "lucide-react"

import { Botao } from "@/components/ui"
import { listarRegistros, registrarDocumento } from "@/services/api"
import { useMensagens } from "@/stores/mensagens"

import { useMemorialSeparado } from "./emissao"

export function RegistrarNoProjeto({ projetoId, documentoId, versao, motivo }: {
  projetoId: string
  documentoId: string
  versao: number
  motivo?: string
}) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const registrar = useMutation({
    mutationFn: () => registrarDocumento(documentoId, versao),
    onSuccess: (registros) => {
      void consultas.invalidateQueries({ queryKey: ["registros", projetoId] })
      void consultas.invalidateQueries({ queryKey: ["projeto", projetoId, "sequencia"] })
      avisar("ok", t("docs.registered", { count: registros.length }))
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  const registros = useQuery({
    queryKey: ["registros", projetoId],
    queryFn: () => listarRegistros(projetoId),
    select: (lista) => lista.filter((r) =>
      r.documento_id === documentoId && r.versao_documento === versao && r.situacao === "atual"),
  })
  const trecho = useMemorialSeparado(projetoId)
  const baixar = (id: string) => trecho.mutate(id, { onError: (erro) => avisar("erro", erro.message) })
  const componentes = registros.data ?? []
  const primeiro = componentes[0]
  return <>
    <Botao disabled={registrar.isPending || !!motivo || versao < 1} title={motivo}
      data-testid="registrar-no-projeto" onClick={() => registrar.mutate()}>
      {registrar.isPending ? t("docs.registering") : t("docs.register")}
    </Botao>
    {componentes.length > 1 ? (
      <Menu.Root>
        <Menu.Trigger asChild>
          <Botao disabled={trecho.isPending}>{t("docs.separate")} <ChevronDown size={12} /></Botao>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={2}
            className="z-50 min-w-48 rounded-md border border-line bg-panel p-1 text-text shadow-xl">
            {componentes.map((r) => <Menu.Item key={r.id} onSelect={() => baixar(r.id)}
              className="cursor-default rounded px-2 py-1 text-[12px] outline-none data-[highlighted]:bg-accent data-[highlighted]:text-white">
              {r.titulo}
            </Menu.Item>)}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    ) : (
      <Botao disabled={trecho.isPending || !primeiro} onClick={primeiro && (() => baixar(primeiro.id))}
        title={primeiro ? t("docs.separateHint") : t("docs.mustRegister")}>
        {t("docs.separate")}
      </Botao>
    )}
  </>
}
