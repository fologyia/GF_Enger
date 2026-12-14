/**
 * Peças comuns das telas da Estrutura metálica: campos com o "?" das páginas originais, métricas
 * e a tabela de verificações (`components/verification_table.py` do original).
 */
import { ChevronDown, ChevronRight, CircleHelp } from "lucide-react"
import { Fragment, useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { TextoMarcado } from "@/components/Tex"
import { cx, Dica } from "@/components/ui"
import { campo } from "@/modules/plataforma/ProjetoUI"
import type { components } from "@/types/api"
import { Grupo } from "@/modules/plataforma/TelaDeCalculo"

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

/** O veredito do painel: o tom e a frase de cada status do núcleo. */
export function useVeredito() {
  const { t } = useTranslation()
  const status = useStatus()
  return (valor: string): { tom: "ok" | "erro" | "alerta" | "neutro"; veredito: string } => {
    if (valor === "OK" || valor === "Atende") return { tom: "ok", veredito: t("screen.verdict.ok") }
    if (valor === "NÃO OK" || valor === "Não atende") return { tom: "erro", veredito: t("screen.verdict.notOk") }
    if (valor === "ALERTA" || valor === "Atenção") return { tom: "alerta", veredito: t("screen.verdict.alert") }
    return { tom: "neutro", veredito: status(valor) }
  }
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
  return <div data-campo className="flex flex-col justify-end gap-1">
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
  return <div data-campo className="grid content-start gap-1">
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
  return <div data-campo className="flex flex-col justify-end gap-1">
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
  return <fieldset data-campo className="grid content-start gap-1">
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

const COLUNAS = ["nome", "aproveitamento", "solicitante", "resistente", "status", "referencia"] as const

/** A fração de uso de uma linha: "∞" passa de tudo; sem valor (vazio ou "—"), vai para o fim. */
export function usoDaLinha(v: LinhaDeVerificacao): number {
  if (typeof v.aproveitamento === "number") return v.aproveitamento
  return v.aproveitamento === "∞" ? Number.POSITIVE_INFINITY : -1
}

/**
 * A linha que governa. Com o `maximo` do núcleo, é a linha desse valor: regras de detalhamento (uma
 * distância mínima, por exemplo) podem passar dele sem serem o aproveitamento da peça. Sem ele, a
 * de maior aproveitamento.
 */
export function linhaQueGoverna(linhas: LinhaDeVerificacao[], maximo?: number): LinhaDeVerificacao | undefined {
  if (maximo != null) return linhas.find((v) => Math.abs(usoDaLinha(v) - maximo) < 0.0015)
  return linhas.filter((v) => usoDaLinha(v) >= 0).sort((a, b) => usoDaLinha(b) - usoDaLinha(a))[0]
}

/**
 * As verificações da mais crítica para a menos, com o aproveitamento em barra. A fórmula aparece ao
 * abrir a linha; "—" sem valor e "∞" no infinito, como na tabela do original.
 */
export function TabelaDeVerificacoes({ linhas, maximo }: { linhas: LinhaDeVerificacao[]; maximo?: number }) {
  const { t } = useTranslation()
  const formato = useFormato()
  const status = useStatus()
  const [abertas, setAbertas] = useState<ReadonlySet<number>>(new Set())
  const celula = (valor: number | string | null | undefined, casas: number, escala = 1) =>
    valor == null ? "—" : typeof valor === "string" ? valor : formato(valor * escala, casas)
  const medida = (valor: number | string | null | undefined, unidade: string) =>
    valor == null || valor === "—" ? "—" : `${celula(valor, 2)}${unidade && unidade !== "-" && unidade !== "—" ? ` ${unidade}` : ""}`
  const ordenadas = linhas.map((v, i) => ({ v, i })).sort((a, b) => usoDaLinha(b.v) - usoDaLinha(a.v) || a.i - b.i)
  const governa = linhaQueGoverna(linhas, maximo)
  const alternar = (i: number) => setAbertas((antes) => {
    const depois = new Set(antes)
    if (!depois.delete(i)) depois.add(i)
    return depois
  })
  return <div className="overflow-x-auto rounded-lg border border-line bg-panel shadow-sm">
    <table className="w-full text-left text-[11.5px]">
      <thead><tr>{COLUNAS.map((coluna) => <th key={coluna} scope="col" className="px-2 py-1.5 align-bottom font-medium text-muted">
        <span className="inline-flex items-center gap-1">
          {t(`steel.checks.column.${coluna}`)}
          {coluna !== "nome" && <Ajuda texto={t(`steel.checks.help.${coluna}`)} rotulo={t(`steel.checks.column.${coluna}`)} />}
        </span>
      </th>)}</tr></thead>
      <tbody>{ordenadas.map(({ v, i }) => {
        const uso = usoDaLinha(v)
        const aberta = abertas.has(i)
        return <Fragment key={i}>
          <tr className={cx("border-t border-line", v === governa && "bg-warn/10")}>
            <td className="min-w-48 px-2 py-1.5 align-top">
              <button type="button" aria-expanded={aberta} className="flex items-start gap-1 text-left"
                title={t("screen.showFormula")} onClick={() => alternar(i)}>
                {aberta ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
                <span>{v.nome}</span>
              </button>
              {v === governa && <span className="ml-4 rounded-full bg-warn/20 px-1.5 text-[10.5px] font-semibold text-warn">
                {t("screen.governs")}
              </span>}
            </td>
            <td className="min-w-40 px-2 py-1.5 align-top tabular-nums">
              {uso < 0 ? "—" : <span className="flex items-center gap-2">
                <span aria-hidden className="h-2 w-24 overflow-hidden rounded-full bg-line/60">
                  <span className={cx("block h-full rounded-full", uso > 1 ? "bg-err" : uso > 0.9 ? "bg-warn" : "bg-ok")}
                    style={{ width: `${Math.min(100, 100 * uso)}%` }} />
                </span>
                <span>{celula(v.aproveitamento, 0, 100)}</span>
              </span>}
            </td>
            <td className="px-2 py-1.5 align-top whitespace-nowrap tabular-nums">{medida(v.solicitante, v.unidade)}</td>
            <td className="px-2 py-1.5 align-top whitespace-nowrap tabular-nums">{medida(v.resistente, v.unidade)}</td>
            <td className="px-2 py-1.5 align-top whitespace-nowrap" style={{ backgroundColor: STATUS[v.status]?.fundo }}>{status(v.status)}</td>
            <td className="min-w-24 px-2 py-1.5 align-top text-muted">{v.referencia}</td>
          </tr>
          {aberta && <tr className="bg-bg">
            <td colSpan={COLUNAS.length} className="px-6 py-1.5 font-mono text-[11px] [overflow-wrap:anywhere]">
              {v.formula || "—"}
            </td>
          </tr>}
        </Fragment>
      })}</tbody>
    </table>
  </div>
}

/** Um grupo de dados no painel da direita, com o "?" da página original. */
export function GrupoComAjuda({ titulo, ajuda, fechado, resumo, children }: {
  titulo: string; ajuda: string; fechado?: boolean; resumo?: ReactNode; children: ReactNode
}) {
  return <Grupo titulo={titulo} ajuda={<Ajuda texto={ajuda} rotulo={titulo} />} fechado={fechado} resumo={resumo}>{children}</Grupo>
}
