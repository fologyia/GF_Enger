import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"

import { Botao, Vazio } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import {
  criarConta, definirModulosDaConta, definirPoliticaDeModulos, listarContas, mensagemDoErro,
  type ContaAdministrada, type ContaNova, type ModuloDoCatalogo, type QuadroDeContas,
} from "@/services/api"
import { useModulos } from "@/services/consultas"

import { useContaAtual } from "./contexto"

const CHAVE_DO_QUADRO = ["contas"] as const
const CAMPO = "h-7 rounded border border-line bg-surface px-2 text-[12px] outline-none focus:border-accent"

function CadastroDeConta() {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const [enviando, definirEnviando] = useState(false)
  const [erro, definirErro] = useState<unknown>()
  const [criada, definirCriada] = useState<string>()
  async function cadastrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    const dados = new FormData(formulario)
    definirEnviando(true)
    definirErro(undefined)
    definirCriada(undefined)
    try {
      const conta = await criarConta({
        email: String(dados.get("email") ?? ""),
        senha: String(dados.get("senha") ?? ""),
        papel: dados.get("papel") as ContaNova["papel"],
      })
      formulario.reset()
      definirCriada(conta.email)
      await consultas.invalidateQueries({ queryKey: CHAVE_DO_QUADRO })
    } catch (falha) {
      definirErro(falha)
    } finally {
      definirEnviando(false)
    }
  }
  return (
    <section className="rounded-md border border-line bg-panel p-4">
      <h2 className="mb-3 text-[13px] font-semibold">{t("accounts.new")}</h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(evento) => void cadastrar(evento)}>
        <label className="flex flex-col gap-1 text-[12px]">
          {t("accounts.email")}
          <input name="email" type="email" autoComplete="off" maxLength={254} required className={CAMPO} />
        </label>
        <label className="flex flex-col gap-1 text-[12px]">
          {t("accounts.password")}
          <input name="senha" type="password" autoComplete="new-password" minLength={10} maxLength={256}
            required title={t("accounts.passwordLength")} className={CAMPO} />
        </label>
        <label className="flex flex-col gap-1 text-[12px]">
          {t("accounts.role")}
          <select name="papel" className={CAMPO}>
            <option value="usuario">{t("accounts.role.usuario")}</option>
            <option value="admin">{t("accounts.role.admin")}</option>
          </select>
        </label>
        <Botao type="submit" variante="primario" disabled={enviando}>{t("accounts.create")}</Botao>
      </form>
      {criada && <p role="status" className="mt-2 text-[12px] text-ok">{t("accounts.created", { email: criada })}</p>}
      {erro != null && <p role="alert" className="mt-2 text-[12px] text-err">{mensagemDoErro(erro)}</p>}
    </section>
  )
}

function LinhaDoQuadro({ conta, modulos }: { conta: ContaAdministrada; modulos: ModuloDoCatalogo[] }) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const [rascunho, definirRascunho] = useState<string[] | null>(null)
  const marcados = rascunho ?? conta.modulos
  const salvar = useMutation({
    mutationFn: () => definirModulosDaConta(conta.id, marcados),
    onSuccess: async (dados) => {
      consultas.setQueryData<QuadroDeContas>(CHAVE_DO_QUADRO, (quadro) => quadro && ({
        ...quadro,
        contas: quadro.contas.map((c) => c.id === conta.id ? { ...c, modulos: dados.modulos } : c),
      }))
      definirRascunho(null)
      await consultas.invalidateQueries({ queryKey: ["modulos"] })
    },
  })
  return (
    <tr className="border-t border-line">
      <th scope="row" className="px-2 py-2 text-left font-medium">{conta.email}</th>
      <td className="px-2 py-2 text-muted">{t(`accounts.role.${conta.papel}`)}</td>
      {modulos.map((m) => (
        <td key={m.id} className="px-2 py-2 text-center">
          <input type="checkbox" aria-label={t("accounts.grant", { email: conta.email, modulo: tituloNoIdioma(m.titulo) })}
            checked={marcados.includes(m.id)} disabled={salvar.isPending}
            onChange={(e) => definirRascunho(e.target.checked ? [...marcados, m.id] : marcados.filter((id) => id !== m.id))} />
        </td>
      ))}
      <td className="px-2 py-2">
        <Botao onClick={() => salvar.mutate()} disabled={!rascunho || salvar.isPending}
          aria-label={t("accounts.saveNamed", { email: conta.email })}>{t("shell.save")}</Botao>
        {salvar.error && <p role="alert" className="mt-1 text-err">{mensagemDoErro(salvar.error)}</p>}
      </td>
    </tr>
  )
}

function Quadro({ dados }: { dados: QuadroDeContas }) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const catalogo = useModulos()
  const modulos = (catalogo.data ?? []).filter((m) => m.id !== "plataforma")
  const selecionar = useMutation({
    mutationFn: definirPoliticaDeModulos,
    onSuccess: async ({ politica }) => {
      consultas.setQueryData<QuadroDeContas>(CHAVE_DO_QUADRO, (quadro) => quadro && ({ ...quadro, politica }))
      await consultas.invalidateQueries({ queryKey: ["modulos"] })
    },
  })
  return (
    <section className="min-w-0 rounded-md border border-line bg-panel p-4">
      <h2 className="mb-3 text-[13px] font-semibold">{t("accounts.matrix")}</h2>
      <label className="flex flex-wrap items-center gap-2 text-[12px]">
        {t("accounts.policy")}
        <select className={CAMPO} value={dados.politica} disabled={selecionar.isPending}
          onChange={(e) => selecionar.mutate(e.target.value as QuadroDeContas["politica"])}>
          <option value="todos">{t("accounts.all")}</option>
          <option value="por_conta">{t("accounts.perAccount")}</option>
        </select>
      </label>
      <p className="mt-2 text-[12px] text-muted">{t(dados.politica === "todos" ? "accounts.allHelp" : "accounts.perAccountHelp")}</p>
      {selecionar.error && <p role="alert" className="mt-2 text-[12px] text-err">{mensagemDoErro(selecionar.error)}</p>}
      {catalogo.error && <p role="alert" className="mt-2 text-[12px] text-err">{mensagemDoErro(catalogo.error)}</p>}
      {!!modulos.length && <div className="mt-3 overflow-x-auto">
        <table aria-label={t("accounts.matrix")} className="w-full text-[12px]">
          <thead><tr className="text-left text-muted">
            <th scope="col" className="px-2 py-2">{t("accounts.email")}</th>
            <th scope="col" className="px-2 py-2">{t("accounts.role")}</th>
            {modulos.map((m) => <th key={m.id} scope="col" className="px-2 py-2 text-center">{tituloNoIdioma(m.titulo)}</th>)}
            <th scope="col" className="px-2 py-2">{t("accounts.actions")}</th>
          </tr></thead>
          <tbody>{dados.contas.map((conta) => <LinhaDoQuadro key={conta.id} conta={conta} modulos={modulos} />)}</tbody>
        </table>
      </div>}
    </section>
  )
}

export function CentroDaAdministracao() {
  const { t } = useTranslation()
  const { conta } = useContaAtual()
  const quadro = useQuery({ queryKey: CHAVE_DO_QUADRO, queryFn: listarContas, enabled: conta.papel === "admin" })
  if (conta.papel !== "admin") return <Vazio titulo={t("accounts.admin")}>{t("api.administracao_restrita")}</Vazio>
  return (
    <div className="h-full overflow-y-auto p-5">
      <h1 className="mb-3 text-[15px] font-semibold">{t("accounts.admin")}</h1>
      <div className="space-y-4">
        <CadastroDeConta />
        {quadro.isPending && <p role="status" className="text-[12px] text-muted">{t("accounts.loading")}</p>}
        {quadro.error && <p role="alert" className="text-[12px] text-err">{mensagemDoErro(quadro.error)}</p>}
        {quadro.data && <Quadro dados={quadro.data} />}
      </div>
    </div>
  )
}
