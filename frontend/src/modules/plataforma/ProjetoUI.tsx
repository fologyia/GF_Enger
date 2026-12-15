import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, NomeComAjuda, Secao, Vazio } from "@/components/ui"
import { mensagemDoErro } from "@/services/api"

export const campo = "w-full rounded border border-line bg-bg px-2 py-1.5 text-[12px] outline-none focus:border-accent"
export const grade = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"

export function PaginaProjeto({ titulo, children }: { titulo: string; children: ReactNode }) {
  const { t } = useTranslation()
  return <div className="h-full space-y-4 overflow-y-auto p-4 text-[12px] sm:p-5">
    <h1 className="text-lg font-semibold">{t(titulo)}</h1>
    {children}
  </div>
}

export function EsperaProjeto({ erro, id }: { erro?: unknown; id?: string | null }) {
  const { t } = useTranslation()
  if (erro) return <p role="alert" className="text-err">{mensagemDoErro(erro)}</p>
  if (id === null) return <Vazio titulo={t("projects.choose")} />
  return <p role="status" className="text-muted">{t("projects.loading")}</p>
}

export function ErroProjeto({ erro }: { erro: unknown }) {
  return erro ? <p role="alert" className="text-err">{mensagemDoErro(erro)}</p> : null
}

/** `ajuda`: o texto do "?" ao lado do nome; vai também como descrição do campo para o leitor de tela. */
type Campo = { nome: string; valor?: string; mudar: (v: string) => void; necessario?: boolean; ajuda?: string }

const descricao = (ajuda?: string) => ajuda?.replaceAll("**", "")

/** A ajuda do campo: a que veio, ou a de `help.<nome>` quando o nome é uma chave de tradução. */
function useAjuda(nome: string, ajuda?: string): string | undefined {
  const { t, i18n } = useTranslation()
  return ajuda ?? (i18n.exists(`help.${nome}`) ? t(`help.${nome}`) : undefined)
}

export function Texto({ nome, valor, mudar, necessario, ajuda, longo = false, tipo = "text" }: Campo & {
  longo?: boolean; tipo?: "text" | "date"
}) {
  const { t } = useTranslation()
  const texto = useAjuda(nome, ajuda)
  return <label data-campo={longo ? undefined : true} className={longo ? "grid content-start gap-1 sm:col-span-2" : "grid content-start gap-1"}>
    <span className="text-muted"><NomeComAjuda titulo={t(nome)} ajuda={texto} /></span>
    {longo
      ? <textarea className={campo} value={valor ?? ""} onChange={(e) => mudar(e.currentTarget.value)} rows={3} required={necessario}
        aria-description={descricao(texto)} />
      : <input className={campo} type={tipo} value={valor ?? ""} onChange={(e) => mudar(e.currentTarget.value)} required={necessario}
        aria-description={descricao(texto)} />}
  </label>
}

export function Numero({ nome, valor, mudar, minimo, maximo, passo = "any", necessario, ajuda }: {
  nome: string; valor: number | null | undefined; mudar: (v: number | null) => void
  minimo?: number; maximo?: number; passo?: string | number; necessario?: boolean; ajuda?: string
}) {
  const { t } = useTranslation()
  const texto = useAjuda(nome, ajuda)
  return <label data-campo className="grid content-start gap-1">
    <span className="text-muted"><NomeComAjuda titulo={t(nome)} ajuda={texto} /></span>
    <input className={campo} type="number" min={minimo} max={maximo} step={passo} required={necessario}
      aria-description={descricao(texto)}
      value={valor ?? ""} onChange={(e) => mudar(e.currentTarget.value === "" ? null : e.currentTarget.valueAsNumber)} />
  </label>
}

export function Escolha({ nome, valor, mudar, opcoes, necessario, ajuda }: Campo & { opcoes: [string, string][] }) {
  const { t } = useTranslation()
  const texto = useAjuda(nome, ajuda)
  const id = useId()
  return <div data-campo className="grid content-start gap-1">
    <label htmlFor={id} className="text-muted"><NomeComAjuda titulo={t(nome)} ajuda={texto} /></label>
    <select id={id} className={campo} value={valor ?? ""} onChange={(e) => mudar(e.currentTarget.value)} required={necessario}
      aria-description={descricao(texto)}>
      {opcoes.map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
    </select>
  </div>
}

export function PaineisProjeto({ paineis }: { paineis: [string, ReactNode][] }) {
  const { t } = useTranslation()
  const [ativa, setAtiva] = useState(paineis[0]?.[0])
  return <div className="space-y-3">
    <nav className="flex flex-wrap gap-1" aria-label={t("project.sections")}>
      {paineis.map(([id]) => <Botao key={id} aria-pressed={ativa === id} variante={ativa === id ? "primario" : undefined}
        onClick={() => setAtiva(id)}>{t(id)}</Botao>)}
    </nav>
    {paineis.find(([id]) => id === ativa)?.[1]}
  </div>
}

export function TabelaProjeto({ colunas, linhas }: { colunas: string[]; linhas: ReactNode[][] }) {
  const { t } = useTranslation()
  if (!linhas.length) return <p className="text-muted">{t("project.noItems")}</p>
  return <div className="overflow-x-auto">
    <table className="w-full text-left">
      <thead><tr>{colunas.map((c) => <th key={c} scope="col" className="px-2 py-1 font-medium text-muted">{t(c)}</th>)}</tr></thead>
      <tbody>{linhas.map((linha, i) => <tr key={i} className="border-t border-line">
        {linha.map((dado, j) => <td key={j} className="px-2 py-1.5 align-top">{dado}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

export function Caixa({ nome, children }: { nome: string; children: ReactNode }) {
  const { t } = useTranslation()
  return <Secao titulo={t(nome)}>{children}</Secao>
}

export function texto(valor: unknown): string {
  return typeof valor === "number" || typeof valor === "string" ? String(valor) : ""
}

export function objeto(valor: unknown): Record<string, unknown> {
  return !!valor && typeof valor === "object" && !Array.isArray(valor) ? valor as Record<string, unknown> : {}
}

export function linhas(valor: unknown): Record<string, unknown>[] {
  return Array.isArray(valor) ? valor.map(objeto) : []
}
