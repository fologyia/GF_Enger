/**
 * O lado dos documentos que usam as variáveis do projeto: a tabela gravada (avaliada aqui), os
 * vínculos de cada campo e o campo que aceita "=F_pino" com a lista de nomes ao digitar "=".
 *
 * Quem tem campos com variável (Montador, conjunto) põe `ProvedorDeVinculos` em volta deles com os
 * vínculos do documento; sem provedor, o campo funciona como antes, só com número.
 */
import { useQuery } from "@tanstack/react-query"
import { RefreshCw, Unlink } from "lucide-react"
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Botao, cx } from "@/components/ui"
import { textoDoNumero } from "@/lib/numero"
import {
  avaliarTabela, lerComVariaveis, situacaoDoVinculo, textoDaGrandeza, textoDoValor, vinculoDoCampo,
  type Leitura, type LinhaDeVariavel, type SituacaoDoVinculo, type VinculoDeVariavel,
} from "@/lib/variaveis"
import { obterDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

export const NOME_DAS_VARIAVEIS = "Variáveis do projeto"

/** A tabela gravada do projeto aberto, já avaliada. */
export function useVariaveisDoProjeto() {
  const projetoId = useEstacao((s) => s.projetoId)
  const projeto = useProjeto(projetoId)
  const documento = projeto.data?.documentos.find((d) => d.tipo === "variables") ?? null
  const doc = useQuery({
    queryKey: ["documento-das-variaveis", documento?.id, documento?.versao],
    queryFn: () => obterDocumento(documento!.id),
    enabled: !!documento, staleTime: Infinity,
  })
  const tabela = useMemo(() => {
    const linhas = ((doc.data?.conteudo as { variaveis?: LinhaDeVariavel[] } | undefined)?.variaveis ?? [])
    return avaliarTabela(linhas.map((l) => ({ nome: l.nome ?? "", expressao: l.expressao ?? "", unidade: l.unidade ?? "", descricao: l.descricao ?? "" })))
  }, [doc.data])
  return { projetoId, documento, ...tabela }
}

/** Abre a tabela do projeto (ou o módulo, que oferece criar). */
export function useAbrirVariaveis() {
  const { documento, projetoId } = useVariaveisDoProjeto()
  const { abrirAba, irPara } = useEstacao()
  return () => documento && projetoId
    ? abrirAba({ documentoId: documento.id, projetoId, tipo: "variables", nome: documento.nome })
    : irPara("variables")
}

interface Vinculos {
  vinculos: Record<string, VinculoDeVariavel>
  vincular: (chave: string, vinculo: VinculoDeVariavel | null) => void
}
const Contexto = createContext<Vinculos | null>(null)

export function ProvedorDeVinculos({ vinculos, vincular, children }: Vinculos & { children: ReactNode }) {
  const valor = useMemo(() => ({ vinculos, vincular }), [vinculos, vincular])
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

const mesmoVinculo = (a: VinculoDeVariavel | undefined, b: VinculoDeVariavel | null) =>
  !!a && !!b && a.expressao === b.expressao && a.valor_base === b.valor_base && JSON.stringify(a.usa) === JSON.stringify(b.usa)

type LerNumero = (texto: string) => { valor: number | null; erro?: undefined } | { erro: string; valor?: undefined }

/**
 * O campo de número que também aceita "=nome" ou "=conta". Devolve o que o `<input>` precisa e a
 * lista de nomes para mostrar embaixo dele. `lerNumero` é a leitura que o campo já tinha.
 */
export function useEntradaComVariavel({ chave, valor, unidade, rotulo, aoMudar, lerNumero, formatar = textoDoNumero }: {
  chave?: string; valor: number | null; unidade: string
  /** Como o campo aparece em "Usada em" e no aviso ("Força F1: intensidade"). */
  rotulo: string
  aoMudar: (v: number | null) => void; lerNumero: LerNumero; formatar?: (v: number) => string
}) {
  const ctx = useContext(Contexto)
  const variaveis = useVariaveisDoProjeto()
  const ativo = !!(ctx && chave)
  const vinculo = ativo ? vinculoDoCampo(ctx!.vinculos[chave!], valor, unidade) : null
  const mostrar = () => (valor === null ? "" : formatar(valor))
  const [texto, definirTexto] = useState(mostrar)
  const [focado, definirFocado] = useState(false)
  const [erro, definirErro] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!focado) {
      definirTexto(valor === null ? "" : formatar(valor))
      definirErro(null)
    }
    // Só quando o valor muda por fora (outra edição, desfazer, atualizar).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor])

  const confirmar = () => {
    const t = texto.trim()
    if (ativo && t.startsWith("=")) {
      const lido: Leitura = lerComVariaveis(t, variaveis.valores, unidade, rotulo)
      if (lido.erro !== undefined) return definirErro(lido.erro)
      definirErro(null)
      if (!mesmoVinculo(ctx!.vinculos[chave!], lido.vinculo)) ctx!.vincular(chave!, lido.vinculo)
      if (lido.valor !== valor) aoMudar(lido.valor)
      definirTexto(formatar(lido.valor))
      return
    }
    if (vinculo && t === mostrar()) return
    const lido = lerNumero(t)
    if (lido.erro !== undefined) return definirErro(lido.erro)
    definirErro(null)
    if (ativo && ctx!.vinculos[chave!]) ctx!.vincular(chave!, null)
    if (lido.valor !== valor) aoMudar(lido.valor)
  }

  const fragmento = focado && ativo && texto.trimStart().startsWith("=") ? (/([\p{L}_][\p{L}\p{Nd}_]*)$/u.exec(texto)?.[1] ?? "") : null
  const opcoes = fragmento === null ? [] : variaveis.linhas.filter((l) => l.valor && l.nome.toLowerCase().startsWith(fragmento.toLowerCase())).slice(0, 8)
  const inserir = (nome: string) => definirTexto((t) => t.slice(0, t.length - (fragmento?.length ?? 0)) + nome)

  return {
    vinculo, erro, focado,
    /** Põe a conta do vínculo no campo para editar (o clique no selo). */
    editarConta: () => {
      if (!vinculo) return
      definirTexto(`=${vinculo.expressao}`)
      ref.current?.focus()
    },
    entrada: {
      ref,
      value: texto,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => definirTexto(e.target.value),
      onFocus: () => definirFocado(true),
      onBlur: () => {
        definirFocado(false)
        confirmar()
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Tab" && opcoes.length && fragmento && opcoes[0]!.nome !== fragmento) {
          e.preventDefault()
          inserir(opcoes[0]!.nome)
        } else if (e.key === "Enter") {
          e.preventDefault()
          e.currentTarget.blur()
        } else if (e.key === "Escape") {
          definirTexto(mostrar())
          definirErro(null)
        }
      },
      "aria-invalid": !!erro,
    },
    sugestoes: fragmento === null ? null : (
      <Sugestoes opcoes={opcoes} vazia={!variaveis.linhas.some((l) => l.valor)} inserir={inserir} />
    ),
  }
}

function Sugestoes({ opcoes, vazia, inserir }: {
  opcoes: { nome: string; valor: import("@/lib/variaveis").Grandeza | null; unidade: string; descricao?: string }[]
  vazia: boolean; inserir: (nome: string) => void
}) {
  const abrir = useAbrirVariaveis()
  return (
    <div role="listbox" aria-label="Variáveis do projeto" data-testid="sugestoes-de-variaveis"
      className="absolute top-full right-0 z-50 mt-0.5 w-64 rounded border border-line bg-panel py-1 text-[11.5px] shadow-lg"
      onMouseDown={(e) => e.preventDefault()}>
      {opcoes.map((l) => (
        <button key={l.nome} type="button" role="option" aria-selected={false} onClick={() => inserir(l.nome)}
          className="flex w-full items-baseline gap-2 px-2 py-0.5 text-left hover:bg-surface">
          <span className="font-mono text-text">{l.nome}</span>
          <span className="font-mono text-muted">{textoDaGrandeza(l.valor!, l.unidade)}</span>
          {l.descricao && <span className="truncate text-muted">{l.descricao}</span>}
        </button>
      ))}
      {!opcoes.length && (
        <p className="px-2 py-0.5 text-muted">{vazia ? "O projeto ainda não tem variáveis." : "Nenhuma variável começa assim."}</p>
      )}
      <button type="button" className="mt-0.5 w-full border-t border-line px-2 pt-1 text-left text-accent hover:underline" onClick={abrir}>
        {vazia ? "Criar as variáveis do projeto" : "Abrir as variáveis do projeto"}
      </button>
    </div>
  )
}

/** O selo ao lado do campo que veio de variável; o clique põe a conta no campo para editar. */
export function SeloDaVariavel({ vinculo, editar }: { vinculo: VinculoDeVariavel | null; editar: () => void }) {
  if (!vinculo) return null
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={editar}
      className="shrink-0 rounded bg-accent-soft px-1 font-mono text-[10.5px] text-accent hover:underline"
      title={`Vem das variáveis do projeto: =${vinculo.expressao}. Clique para editar a conta; digitar um número solta da variável.`}
      data-testid="selo-da-variavel">
      ={vinculo.expressao.length > 14 ? `${vinculo.expressao.slice(0, 13)}…` : vinculo.expressao}
    </button>
  )
}

export interface VinculoConferido {
  chave: string
  vinculo: VinculoDeVariavel
  situacao: SituacaoDoVinculo
  /** O número que está no campo, na unidade de agora. */
  atual: number
  /** O vínculo refeito com os valores de agora, na unidade de agora do campo (desatualizado). */
  novo: VinculoDeVariavel | null
}

/**
 * Os vínculos que valem (o campo ainda tem o número que veio da variável) e a situação de cada um.
 * `campoDe` diz o número e a unidade de agora de cada campo (a unidade da tela pode ter mudado).
 */
export function useVinculosConferidos(
  vinculos: Record<string, VinculoDeVariavel>,
  campoDe: (chave: string) => { valor: number | null; unidade: string } | null,
): VinculoConferido[] {
  const { valores } = useVariaveisDoProjeto()
  return Object.entries(vinculos).flatMap(([chave, vinculo]) => {
    const campo = campoDe(chave)
    if (!campo || campo.valor === null || !vinculoDoCampo(vinculo, campo.valor, campo.unidade)) return []
    const { situacao } = situacaoDoVinculo(vinculo, valores)
    const refeito = situacao === "desatualizado" ? lerComVariaveis(vinculo.expressao, valores, campo.unidade, vinculo.rotulo) : null
    const novo = refeito?.vinculo ?? null
    return [{ chave, vinculo, situacao: situacao === "desatualizado" && !novo ? "quebrado" : situacao, atual: campo.valor, novo }]
  })
}

/** "As variáveis do projeto mudaram": o que muda em cada campo, com Atualizar e Soltar. */
export function AvisoDeVariaveis({ conferidos, aoAtualizar, aoSoltar, className }: {
  conferidos: VinculoConferido[]
  aoAtualizar: (itens: VinculoConferido[]) => void
  aoSoltar: (itens: VinculoConferido[]) => void
  className?: string
}) {
  const desatualizados = conferidos.filter((c) => c.situacao === "desatualizado")
  const quebrados = conferidos.filter((c) => c.situacao === "quebrado")
  const abrir = useAbrirVariaveis()
  if (!desatualizados.length && !quebrados.length) return null
  return (
    <div className={cx("rounded border border-warn/40 bg-warn/10 p-1.5 text-[11.5px]", className)} data-testid="aviso-de-variaveis">
      {desatualizados.length > 0 && <p className="font-semibold">As variáveis do projeto mudaram:</p>}
      <ul className="my-0.5 space-y-0.5">
        {desatualizados.map((c) => (
          <li key={c.chave}>
            {c.vinculo.rotulo} <span className="font-mono">={c.vinculo.expressao}</span>:{" "}
            <span className="font-mono">{textoDoValor(c.atual)} → {textoDoValor(c.novo!.valor)} {c.novo!.unidade}</span>
          </li>
        ))}
        {quebrados.map((c) => (
          <li key={c.chave} className="text-err">
            {c.vinculo.rotulo} <span className="font-mono">={c.vinculo.expressao}</span>: a variável saiu do projeto ou tem erro
            (o campo continua com {textoDoValor(c.atual)} {c.vinculo.unidade}).
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1">
        {desatualizados.length > 0 && (
          <Botao variante="primario" onClick={() => aoAtualizar(desatualizados)} data-testid="atualizar-variaveis">
            <RefreshCw size={12} /> Atualizar {desatualizados.length > 1 ? `os ${desatualizados.length}` : ""}
          </Botao>
        )}
        {quebrados.length > 0 && (
          <Botao onClick={() => aoSoltar(quebrados)} title="Fica o número que está no campo, sem a variável." data-testid="soltar-variaveis">
            <Unlink size={12} /> Soltar da variável
          </Botao>
        )}
        <Botao onClick={abrir}>Abrir as variáveis</Botao>
      </div>
    </div>
  )
}
