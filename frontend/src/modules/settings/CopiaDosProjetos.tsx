/** A cópia de segurança: baixar todos os projetos num arquivo, trazê-los de volta e, na estação local, copiar o banco. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, EntradaDeArquivo } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { useContaAtual } from "@/modules/contas/contexto"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { Quadro } from "@/modules/plataforma/MolduraDoProjeto"
import { ErroProjeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao, ErroDaApi } from "@/services/api"
import { useProjetos } from "@/services/consultas"

const RAIZ = "/api/v1/platform/backup"

function Passo({ nome, ajuda, children }: { nome: string; ajuda: string; children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
    <div className="min-w-0 flex-1 basis-52"><p className="font-medium">{nome}</p><p className="text-[12px] text-muted">{ajuda}</p></div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
}

export function CopiaDosProjetos() {
  const { t } = useTranslation()
  const { local, conta } = useContaAtual()
  const consultas = useQueryClient()
  const projetos = useProjetos()
  const [arquivo, setArquivo] = useState<File | null>(null)
  const exportar = useMutation({
    mutationFn: () => baixarEmissao(`${RAIZ}/portfolio`),
    onSuccess: (blob) => baixarArquivo(blob, `carteira-${new Date().toISOString().slice(0, 10)}.gbenger.json`),
  })
  const restaurar = useMutation({
    mutationFn: async (escolhido: File) => {
      let pacote: unknown
      try { pacote = JSON.parse(await escolhido.text()) }
      catch { throw new Error(t("library.invalidBackup")) }
      return pedido<Projetos["ResultadoRestauracao"]>(`${RAIZ}/portfolio/restore`, "POST", pacote)
    },
    onSuccess: () => consultas.invalidateQueries({ queryKey: ["projetos"] }),
  })
  return <Quadro titulo={t("library.backup")} ajuda={t(local ? "library.localStore" : "library.onlineStore")}>
    <Passo nome={t("settings.copyOut")} ajuda={t("settings.copyOutHelp", { count: projetos.data?.length ?? 0 })}>
      <Botao className="h-8" disabled={exportar.isPending || !projetos.data?.length} onClick={() => exportar.mutate()}><Download size={14} aria-hidden />{t("library.exportPortfolio")}</Botao>
    </Passo>
    <Passo nome={t("settings.copyIn")} ajuda={t("settings.copyInHelp")}>
      <EntradaDeArquivo rotulo={t("library.restoreFile")} accept=".json,application/json"
        onChange={(e) => { restaurar.reset(); setArquivo(e.currentTarget.files?.[0] ?? null) }} />
      {arquivo && <Botao className="h-8" variante="primario" disabled={restaurar.isPending} onClick={() => restaurar.mutate(arquivo)}>{t("library.restorePortfolio")}</Botao>}
    </Passo>
    {restaurar.data && <p role="status" className="mt-2 text-ok">{t("library.restoreResult", { importados: restaurar.data.importados.length, ignorados: restaurar.data.ignorados.length })}</p>}
    {restaurar.data?.avisos.map((aviso) => <p key={aviso} className="text-warn">{aviso}</p>)}
    <ErroProjeto erro={exportar.error ?? restaurar.error} />
    {local && conta.papel === "admin" && <CopiaDoBanco />}
  </Quadro>
}

/** Só a estação com o banco SQLite faz esta cópia. Onde o servidor não a oferece, ela nem aparece. */
function CopiaDoBanco() {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const chave = ["backup-local"]
  const lista = useQuery({ queryKey: chave, queryFn: () => pedido<Projetos["BackupLocal"][]>(`${RAIZ}/database`, "GET") })
  const criar = useMutation({
    mutationFn: () => pedido<Projetos["BackupLocal"]>(`${RAIZ}/database`, "POST"),
    onSuccess: () => consultas.invalidateQueries({ queryKey: chave }),
  })
  const baixar = useMutation({
    mutationFn: async ({ id, nome }: Projetos["BackupLocal"]) => { baixarArquivo(await baixarEmissao(`${RAIZ}/database/${id}`), nome) },
  })
  if (lista.isPending || (lista.error instanceof ErroDaApi && lista.error.status === 403)) return null
  return <div className="mt-3 border-t border-line pt-3">
    <Passo nome={t("settings.databaseCopy")} ajuda={t("settings.databaseCopyHelp")}>
      <Botao className="h-8" disabled={criar.isPending} onClick={() => criar.mutate()}>{t("library.backupSqlite")}</Botao>
    </Passo>
    {!!lista.data?.length && <TabelaProjeto colunas={["project.name", "projects.updated", "library.bytes", "project.actions"]}
      linhas={lista.data.slice(0, 8).map((b) => [
        b.nome, new Date(b.criado_em).toLocaleString(idiomaAtual()),
        new Intl.NumberFormat(idiomaAtual(), { style: "unit", unit: "kilobyte", maximumFractionDigits: 1 }).format(b.tamanho_bytes / 1000),
        <Botao onClick={() => baixar.mutate(b)} disabled={baixar.isPending}>{t("library.downloadBackup")}</Botao>,
      ])} />}
    <ErroProjeto erro={lista.error ?? criar.error ?? baixar.error} />
  </div>
}
