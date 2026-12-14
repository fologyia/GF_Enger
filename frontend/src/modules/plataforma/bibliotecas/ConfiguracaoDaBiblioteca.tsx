import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, EntradaDeArquivo } from "@/components/ui"
import { idiomaAtual, tituloNoIdioma } from "@/idioma"
import { useContaAtual } from "@/modules/contas/contexto"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { baixarEmissao } from "@/services/api"
import { useModulos } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { Caixa, ErroProjeto, TabelaProjeto, Texto } from "../ProjetoUI"
import { pedido, type Projetos } from "../projeto-consultas"
import { usePreferenciasDaBiblioteca } from "./preferencias"

const RAIZ = "/api/v1/platform/backup"

export function ConfiguracaoDaBiblioteca() {
  const { t } = useTranslation()
  const { local, conta } = useContaAtual()
  const estacao = useEstacao()
  const consultas = useQueryClient()
  const [arquivo, setArquivo] = useState<File | null>(null)
  const exportar = useMutation({
    mutationFn: () => baixarEmissao(`${RAIZ}/portfolio`),
    onSuccess: (blob) => baixarArquivo(blob, `carteira-${new Date().toISOString().slice(0, 10)}.gbenger.json`),
  })
  const restaurar = useMutation({
    mutationFn: async (arquivo: File) => {
      let pacote: unknown
      try { pacote = JSON.parse(await arquivo.text()) }
      catch { throw new Error(t("library.invalidBackup")) }
      return pedido<Projetos["ResultadoRestauracao"]>(`${RAIZ}/portfolio/restore`, "POST", pacote)
    },
    onSuccess: () => consultas.invalidateQueries({ queryKey: ["projetos"] }),
  })
  return <>
    <Caixa nome="library.backup">
      <p className="mb-2 text-muted">{t(local ? "library.localStore" : "library.onlineStore")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Botao disabled={exportar.isPending} onClick={() => exportar.mutate()}>{t("library.exportPortfolio")}</Botao>
        <div className="grid gap-1">
          <span>{t("library.restoreFile")}</span>
          <EntradaDeArquivo rotulo={t("library.restoreFile")} accept=".json,application/json"
            onChange={(e) => setArquivo(e.currentTarget.files?.[0] ?? null)} />
        </div>
        <Botao disabled={!arquivo || restaurar.isPending} onClick={() => { if (arquivo) restaurar.mutate(arquivo) }}>
          {t("library.restorePortfolio")}
        </Botao>
      </div>
      {restaurar.data && <p role="status" className="mt-2">
        {t("library.restoreResult", { importados: restaurar.data.importados.length, ignorados: restaurar.data.ignorados.length })}
      </p>}
      {restaurar.data?.avisos.map((aviso) => <p key={aviso} className="text-warn">{aviso}</p>)}
      <ErroProjeto erro={exportar.error ?? restaurar.error} />
      {local && conta.papel === "admin" && <CopiaLocal />}
    </Caixa>
    <Preferencias />
    <Caixa nome="library.access">
      <p className="mb-2">{t(local ? "library.localAccess" : "library.onlineAccess")}</p>
      <div className="flex gap-2">
        <Botao onClick={() => estacao.irPara("ferramenta:plataforma/conta")}>{t("library.account")}</Botao>
        {conta.papel === "admin" && <Botao onClick={() => estacao.irPara("ferramenta:plataforma/administracao")}>{t("accounts.admin")}</Botao>}
      </div>
    </Caixa>
  </>
}

function CopiaLocal() {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const chave = ["backup-local"]
  const lista = useQuery({
    queryKey: chave, queryFn: () => pedido<Projetos["BackupLocal"][]>(`${RAIZ}/database`, "GET"),
  })
  const criar = useMutation({
    mutationFn: () => pedido<Projetos["BackupLocal"]>(`${RAIZ}/database`, "POST"),
    onSuccess: () => consultas.invalidateQueries({ queryKey: chave }),
  })
  const baixar = useMutation({
    mutationFn: async ({ id, nome }: Projetos["BackupLocal"]) => {
      baixarArquivo(await baixarEmissao(`${RAIZ}/database/${id}`), nome)
    },
  })
  return <div className="mt-3 space-y-2">
    <Botao disabled={criar.isPending} onClick={() => criar.mutate()}>{t("library.backupSqlite")}</Botao>
    <TabelaProjeto colunas={["project.name", "projects.updated", "library.bytes", "project.actions"]}
      linhas={(lista.data ?? []).slice(0, 8).map((b) => [
        b.nome, new Date(b.criado_em).toLocaleString(idiomaAtual()),
        new Intl.NumberFormat(idiomaAtual(), { style: "unit", unit: "kilobyte", maximumFractionDigits: 1 })
          .format(b.tamanho_bytes / 1000),
        <Botao onClick={() => baixar.mutate(b)} disabled={baixar.isPending}>{t("library.downloadBackup")}</Botao>,
      ])} />
    <ErroProjeto erro={lista.error ?? criar.error ?? baixar.error} />
  </div>
}

function Preferencias() {
  const { t } = useTranslation()
  const { data } = useModulos()
  const { nome, atualizarNome, favoritos, atualizarFavoritos } = usePreferenciasDaBiblioteca()
  const [nomeEditavel, setNomeEditavel] = useState(nome)
  const ferramentas = data?.filter((m) => m.liberado).flatMap((m) =>
    m.ferramentas.filter((f) => f.id !== "inicio" && f.situacao === "disponivel").map((f) =>
      ({ id: `${m.id}/${f.id}`, rotulo: tituloNoIdioma(f.titulo) }))) ?? []
  return <Caixa nome="library.preferences">
    <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); atualizarNome(nomeEditavel) }}>
      <Texto nome="library.teamName" valor={nomeEditavel} mudar={setNomeEditavel} />
      <Botao type="submit">{t("library.savePreferences")}</Botao>
    </form>
    <fieldset>
      <legend className="font-medium">{t("project.favorites")}</legend>
      <div className="grid gap-2 py-2 sm:grid-cols-2">{ferramentas.map((f) => <label key={f.id} className="flex items-center gap-2">
        <input type="checkbox" checked={favoritos.includes(f.id)} onChange={(e) => atualizarFavoritos(
          e.currentTarget.checked ? [...favoritos, f.id] : favoritos.filter((id) => id !== f.id),
        )} /> {f.rotulo}
      </label>)}</div>
    </fieldset>
  </Caixa>
}
