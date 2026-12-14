/**
 * Peças comuns das telas da Estrutura metálica: campos com o "?" das páginas originais, métricas
 * e a tabela de verificações de oito colunas (`components/verification_table.py` do original).
 */
import { CircleHelp } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { TextoMarcado } from "@/components/Tex"
import { cx, Dica } from "@/components/ui"
import { campo } from "@/modules/plataforma/ProjetoUI"
import type { components } from "@/types/api"

export type LinhaDeVerificacao = components["schemas"]["LinhaDeVerificacao"]

/** Os status do núcleo (`core.verificacao`), com a cor da tabela do original. */
const STATUS: Record<string, { chave: string; fundo: string; texto: string }> = {
  "OK": { chave: "ok", fundo: "rgba(34, 197, 94, 0.28)", texto: "text-ok" },
  "NÃO OK": { chave: "notOk", fundo: "rgba(239, 68, 68, 0.34)", texto: "text-err" },
  "ALERTA": { chave: "alert", fundo: "rgba(245, 158, 11, 0.34)", texto: "text-warn" },
  "INFO": { chave: "info", fundo: "rgba(59, 130, 246, 0.22)", texto: "" },
  "N/A": { chave: "na", fundo: "rgba(148, 163, 184, 0.25)", texto: "text-muted" },
}

export function useFormato() {
  const { i18n } = useTranslation()
  return (valor: number, casas: number) => new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: casas, maximumFractionDigits: casas, useGrouping: false,
  }).format(valor)
}

export function useStatus() {
  const { t } = useTranslation()
  return (status: string) => t(`steel.status.${STATUS[status]?.chave ?? "other"}`, { defaultValue: status })
}

export function corDoStatus(status: string): string {
  return STATUS[status]?.texto ?? ""
}

/** O "?" das páginas originais: o texto leva **negrito** e quebras de linha, como lá. */
export function Ajuda({ texto, rotulo }: { texto: string; rotulo: string }) {
  const { t } = useTranslation()
  return <Dica texto={<span className="whitespace-pre-line"><TextoMarcado texto={texto} /></span>}>
    <button type="button" aria-label={t("steel.helpFor", { campo: rotulo })}
      className="inline-flex shrink-0 rounded-full text-muted outline-none hover:text-text focus-visible:text-accent">
      <CircleHelp size={13} aria-hidden />
    </button>
  </Dica>
}

function Rotulo({ id, rotulo, ajuda }: { id?: string; rotulo: string; ajuda?: string }) {
  return <div className="flex items-center gap-1">
    {id ? <label htmlFor={id} className="text-muted">{rotulo}</label> : <span className="text-muted">{rotulo}</span>}
    {ajuda && <Ajuda texto={ajuda} rotulo={rotulo} />}
  </div>
}

/** Título de seção com o "?" (o `st.subheader(..., help=...)` do original). */
export function TituloComAjuda({ titulo, ajuda, nivel = 2 }: { titulo: string; ajuda?: string; nivel?: 2 | 3 }) {
  const Titulo = nivel === 2 ? "h2" : "h3"
  return <div className="flex items-center gap-1.5">
    <Titulo className={nivel === 2 ? "text-[13px] font-semibold" : "text-[12px] font-semibold"}>{titulo}</Titulo>
    {ajuda && <Ajuda texto={ajuda} rotulo={titulo} />}
  </div>
}

export function Bloco({ titulo, ajuda, children }: { titulo: string; ajuda?: string; children: ReactNode }) {
  return <section className="space-y-2.5 rounded-lg border border-line bg-panel p-3 shadow-sm">
    <TituloComAjuda titulo={titulo} ajuda={ajuda} />
    {children}
  </section>
}

/** Número com texto próprio: aceita o que se digita no meio do caminho e só passa número válido. */
export function CampoNumero({ rotulo, ajuda, valor, mudar, minimo, maximo, passo }: {
  rotulo: string; ajuda?: string; valor: number; mudar: (v: number) => void
  minimo?: number; maximo?: number; passo?: number
}) {
  const id = useId()
  const [texto, setTexto] = useState(String(valor))
  const [anterior, setAnterior] = useState(valor)
  if (valor !== anterior) {
    setAnterior(valor)
    if (Number(texto) !== valor) setTexto(String(valor))
  }
  // Vermelho só fora da faixa (ou vazio): o passo, como no `st.number_input`, vale só para as setas,
  // e um valor fora dele (8,3 com passo 0,5) é aceito.
  const numero = Number(texto)
  const fora = texto === "" || !Number.isFinite(numero) || (minimo != null && numero < minimo)
    || (maximo != null && numero > maximo)
  // Os campos de uma linha ficam alinhados embaixo mesmo quando um rótulo quebra em duas linhas.
  return <div className="flex flex-col justify-end gap-1">
    <Rotulo id={id} rotulo={rotulo} ajuda={ajuda} />
    <input id={id} className={cx(campo, fora && "border-err")} aria-invalid={fora || undefined} type="number"
      inputMode="decimal" min={minimo} max={maximo}
      step={passo ?? "any"} value={texto} onChange={(e) => {
        const digitado = e.currentTarget.value
        const numero = e.currentTarget.valueAsNumber
        setTexto(digitado)
        if (digitado !== "" && Number.isFinite(numero)) mudar(numero)
      }} />
  </div>
}

export function CampoEscolha({ rotulo, ajuda, valor, mudar, opcoes, grupos }: {
  rotulo: string; ajuda?: string; valor: string; mudar: (v: string) => void
  opcoes?: [string, string][]; grupos?: [string, [string, string][]][]
}) {
  const id = useId()
  return <div className="grid content-start gap-1">
    <Rotulo id={id} rotulo={rotulo} ajuda={ajuda} />
    <select id={id} className={campo} value={valor} onChange={(e) => mudar(e.currentTarget.value)}>
      {opcoes?.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      {grupos?.map(([grupo, itens]) => <optgroup key={grupo} label={grupo}>
        {itens.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </optgroup>)}
    </select>
  </div>
}

/** O `st.toggle` do original. */
export function Interruptor({ rotulo, ajuda, ligado, mudar }: {
  rotulo: string; ajuda?: string; ligado: boolean; mudar: (v: boolean) => void
}) {
  const id = useId()
  return <div className="flex items-center gap-2 self-end py-1.5">
    <input id={id} type="checkbox" role="switch" className="h-3.5 w-3.5 accent-accent" checked={ligado}
      onChange={(e) => mudar(e.currentTarget.checked)} />
    <Rotulo id={id} rotulo={rotulo} ajuda={ajuda} />
  </div>
}

/** O `st.checkbox` do original (o `st.toggle` é o Interruptor). */
export function Marcador({ rotulo, ajuda, marcado, mudar }: {
  rotulo: string; ajuda?: string; marcado: boolean; mudar: (v: boolean) => void
}) {
  const id = useId()
  return <div className="flex items-center gap-2 self-end py-1.5">
    <input id={id} type="checkbox" className="h-3.5 w-3.5 accent-accent" checked={marcado}
      onChange={(e) => mudar(e.currentTarget.checked)} />
    <Rotulo id={id} rotulo={rotulo} ajuda={ajuda} />
  </div>
}

/** O `st.text_input` do original; sem `mudar`, fica só para leitura (o `disabled=True` de lá). */
export function CampoTexto({ rotulo, ajuda, valor, mudar, maximo }: {
  rotulo: string; ajuda?: string; valor: string; mudar?: (v: string) => void; maximo?: number
}) {
  const id = useId()
  return <div className="flex flex-col justify-end gap-1">
    <Rotulo id={id} rotulo={rotulo} ajuda={ajuda} />
    <input id={id} className={cx(campo, !mudar && "opacity-70")} value={valor} maxLength={maximo} disabled={!mudar}
      onChange={(e) => mudar?.(e.currentTarget.value)} />
  </div>
}

/** O `st.radio` do original; `nomeDe` dá o texto de cada opção (o valor do motor, se faltar). */
export function Opcoes({ rotulo, ajuda, valor, mudar, opcoes, nomeDe, deLado = false }: {
  rotulo: string; ajuda?: string; valor: string; mudar: (v: string) => void; opcoes: string[]
  nomeDe?: (opcao: string) => string; deLado?: boolean
}) {
  const nome = useId()
  return <fieldset className="grid content-start gap-1">
    <legend className="contents"><Rotulo rotulo={rotulo} ajuda={ajuda} /></legend>
    <div className={cx("grid gap-1", deLado && "sm:flex sm:flex-wrap sm:gap-x-4")}>
      {opcoes.map((opcao) => <label key={opcao} className="flex items-center gap-2">
        <input type="radio" name={nome} value={opcao} checked={valor === opcao} onChange={() => mudar(opcao)} />
        {nomeDe ? nomeDe(opcao) : opcao}
      </label>)}
    </div>
  </fieldset>
}

export function Metrica({ rotulo, ajuda, valor, className }: { rotulo: string; ajuda?: string; valor: string; className?: string }) {
  return <div className="min-w-32 flex-1 rounded-lg border border-line bg-panel p-2.5 shadow-sm">
    <Rotulo rotulo={rotulo} ajuda={ajuda} />
    <div className={cx("text-lg font-semibold tabular-nums", className)}>{valor}</div>
  </div>
}

const COLUNAS = ["nome", "solicitante", "resistente", "unidade", "aproveitamento", "status", "formula", "referencia"] as const

/** A tabela de oito colunas, com a coluna Status colorida; "—" sem valor e "∞" no infinito. */
export function TabelaDeVerificacoes({ linhas }: { linhas: LinhaDeVerificacao[] }) {
  const { t } = useTranslation()
  const formato = useFormato()
  const status = useStatus()
  const celula = (valor: number | string | null | undefined, casas: number, escala = 1) =>
    valor == null ? "—" : typeof valor === "string" ? valor : formato(valor * escala, casas)
  return <div className="overflow-x-auto rounded-lg border border-line bg-panel shadow-sm">
    <table className="w-full text-left text-[11.5px]">
      <thead><tr>{COLUNAS.map((coluna) => <th key={coluna} scope="col" className="px-1.5 py-1.5 align-bottom font-medium text-muted">
        <span className="inline-flex items-center gap-1">
          {t(`steel.checks.column.${coluna}`)}
          {coluna !== "nome" && <Ajuda texto={t(`steel.checks.help.${coluna}`)} rotulo={t(`steel.checks.column.${coluna}`)} />}
        </span>
      </th>)}</tr></thead>
      <tbody>{linhas.map((v, i) => <tr key={i} className="border-t border-line">
        <td className="min-w-36 px-1.5 py-1.5 align-top">{v.nome}</td>
        <td className="px-1.5 py-1.5 align-top tabular-nums">{celula(v.solicitante, 2)}</td>
        <td className="px-1.5 py-1.5 align-top tabular-nums">{celula(v.resistente, 2)}</td>
        <td className="px-1.5 py-1.5 align-top">{v.unidade}</td>
        <td className="px-1.5 py-1.5 align-top tabular-nums">{celula(v.aproveitamento, 0, 100)}</td>
        <td className="px-1.5 py-1.5 align-top whitespace-nowrap" style={{ backgroundColor: STATUS[v.status]?.fundo }}>{status(v.status)}</td>
        <td className="min-w-32 px-1.5 py-1.5 align-top font-mono text-[10.5px] [overflow-wrap:anywhere]">{v.formula}</td>
        <td className="min-w-24 px-1.5 py-1.5 align-top">{v.referencia}</td>
      </tr>)}</tbody>
    </table>
  </div>
}
