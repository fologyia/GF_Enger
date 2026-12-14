import { Trans, useTranslation } from "react-i18next"
/**
 * O lado dos documentos que usam as variáveis do projeto: a tabela gravada (avaliada aqui), os
 * vínculos de cada campo e o campo que aceita "=F_pino" com a lista de nomes ao digitar "=".
 *
 * Quem tem campos com variável (Montador, conjunto) põe `ProvedorDeVinculos` em volta deles com os
 * vínculos do documento; sem provedor, o campo funciona como antes, só com número.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { RefreshCw, Unlink, Variable } from "lucide-react"
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Botao, cx } from "@/components/ui"
import { textoDoNumero } from "@/lib/numero"
import {
  avaliarTabela, conteudoDasVariaveis, definirVariavel, lerComVariaveis, lerDefinicao, situacaoDoVinculo, textoDaGrandeza,
  textoDoValor, vinculoDoCampo,
  type Grandeza, type Leitura, type LinhaDeVariavel, type SituacaoDoVinculo, type VinculoDeVariavel,
} from "@/lib/variaveis"
import { criarDocumento, ErroDaApi, gravarDocumento, obterDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"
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

/**
 * Cria (ou troca) uma variável do projeto sem sair do documento: lê a tabela gravada, põe a linha
 * e grava. Sem tabela ainda, cria o documento de variáveis. Devolve os valores novos, para o campo
 * que pediu já receber "=nome".
 */
export function useCriarVariavel() {
  const projetoId = useEstacao((s) => s.projetoId)
  const projeto = useProjeto(projetoId)
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const fila = useRef<Promise<unknown>>(Promise.resolve())
  return (nome: string, expressao: string, unidade: string): Promise<{ valores: Map<string, Grandeza> } | { erro: string }> => {
    const vez = fila.current.catch(() => undefined).then(async () => {
      if (!projetoId) return { erro: "Abra um projeto para criar variáveis." }
      const resumo = projeto.data?.documentos.find((d) => d.tipo === "variables") ?? null
      const doc = resumo ? await obterDocumento(resumo.id) : null
      const lidas = ((doc?.conteudo as { variaveis?: LinhaDeVariavel[] } | undefined)?.variaveis ?? [])
        .map((l) => ({ nome: l.nome ?? "", expressao: l.expressao ?? "", unidade: l.unidade ?? "", descricao: l.descricao ?? "" }))
      const feita = definirVariavel(lidas, nome, expressao, unidade)
      if (feita.erro !== undefined) return { erro: feita.erro }
      const conteudo = conteudoDasVariaveis(feita.linhas) as unknown as Record<string, unknown>
      try {
        const gravado = doc
          ? await gravarDocumento(doc.id, doc.versao, conteudo)
          : await criarDocumento(projetoId, "variables", NOME_DAS_VARIAVEIS, conteudo)
        consultas.setQueryData(["documento-das-variaveis", gravado.id, gravado.versao], gravado)
        await consultas.invalidateQueries({ queryKey: ["projeto", projetoId] })
      } catch (e) {
        return { erro: e instanceof ErroDaApi && e.status === 409 ? "As variáveis mudaram em outra janela: tente de novo." : (e as Error).message }
      }
      avisar("ok", `${feita.trocada ? "Variável trocada" : "Variável criada"}: ${nome} = ${textoDaGrandeza(feita.valor, feita.linhas.find((l) => l.nome === nome)!.unidade)}`)
      return { valores: avaliarTabela(feita.linhas).valores }
    })
    fila.current = vez
    return vez
  }
}

/**
 * Para os campos soltos (a medida digitada ao desenhar, o valor da carga recém-posta, o passo da
 * repetição): lê número com unidade, "=conta" com as variáveis ou "nome = valor", que cria a
 * variável no projeto antes. Devolve o número na unidade do campo e o vínculo (null sem variável).
 */
export function useLeitorComVariaveis() {
  const { t } = useTranslation()
  const { valores } = useVariaveisDoProjeto()
  const criar = useCriarVariavel()
  const ler = async (texto: string, unidade: string, rotulo: string, lerNumero: LerNumero): Promise<Leitura> => {
    const definicao = lerDefinicao(texto)
    if (definicao) {
      const r = await criar(definicao.nome, definicao.expressao, unidade)
      if ("erro" in r) return { erro: r.erro }
      return lerComVariaveis(`=${definicao.nome}`, r.valores, unidade, rotulo)
    }
    if (texto.trim().startsWith("=")) return lerComVariaveis(texto, valores, unidade, rotulo)
    const n = lerNumero(texto)
    return n.erro !== undefined ? { erro: n.erro } : n.valor === null ? { erro: t("vars.numberRequired") } : { valor: n.valor, vinculo: null }
  }
  /** A conta de agora, sem criar nada (para a prévia enquanto se digita). */
  const lerJa = (texto: string, unidade: string, rotulo: string, lerNumero: LerNumero): Leitura | null => {
    if (lerDefinicao(texto)) {
      const conta = lerDefinicao(texto)!.expressao
      const r = lerComVariaveis(`=${conta}`, valores, unidade, rotulo)
      return r.erro !== undefined ? null : { valor: r.valor, vinculo: null }
    }
    if (texto.trim().startsWith("=")) { const r = lerComVariaveis(texto, valores, unidade, rotulo); return r.erro !== undefined ? null : r }
    const n = lerNumero(texto)
    return n.erro !== undefined || n.valor === null ? null : { valor: n.valor, vinculo: null }
  }
  return { ler, lerJa, valores }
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
  const { t } = useTranslation()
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

  const criarVariavel = useCriarVariavel()
  // "nome = valor" e "=conta" valem em qualquer campo; sem vínculo (campo sem chave), o campo só
  // recebe o número e a variável fica criada no projeto.
  const definicao = lerDefinicao(texto)
  const confirmar = () => {
    const t = texto.trim()
    if (definicao) {
      // "aba_longa = 22 mm": cria a variável no projeto e o campo já fica com "=aba_longa".
      definirErro(null)
      void criarVariavel(definicao.nome, definicao.expressao, unidade).then((r) => {
        if ("erro" in r) return definirErro(r.erro)
        const lido = lerComVariaveis(`=${definicao.nome}`, r.valores, unidade, rotulo)
        if (lido.erro !== undefined) {
          definirTexto(mostrar())
          return definirErro(`Variável criada, mas ${lido.erro.charAt(0).toLowerCase()}${lido.erro.slice(1)}`)
        }
        if (ativo) ctx!.vincular(chave!, lido.vinculo)
        if (lido.valor !== valor) aoMudar(lido.valor)
        definirTexto(formatar(lido.valor))
      })
      return
    }
    if (t.startsWith("=")) {
      const lido: Leitura = lerComVariaveis(t, variaveis.valores, unidade, rotulo)
      if (lido.erro !== undefined) return definirErro(lido.erro)
      definirErro(null)
      if (ativo && !mesmoVinculo(ctx!.vinculos[chave!], lido.vinculo)) ctx!.vincular(chave!, lido.vinculo)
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

  const fragmento = focado && !definicao && texto.trimStart().startsWith("=") ? (/([\p{L}_][\p{L}\p{Nd}_]*)$/u.exec(texto)?.[1] ?? "") : null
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
    sugestoes: focado && definicao ? (
      <div role="status" data-testid="aviso-de-nova-variavel"
        className="absolute top-full right-0 z-50 mt-0.5 w-64 rounded border border-accent/50 bg-panel px-2 py-1 text-[11.5px] shadow-lg">
        <Trans i18nKey="vars.enterCreates" values={{ name: definicao.nome }} components={[<b className="font-mono" />]} />{ativo ? "" : t("vars.numberOnly")}
        {variaveis.linhas.some((l) => l.nome.trim() === definicao.nome) ? t("vars.replaces") : ""}
        {unidade.trim() ? <Trans i18nKey="vars.bareResult" values={{ unit: unidade }} components={[<b />]} /> : "."}
      </div>
    ) : fragmento === null ? null : (
      <Sugestoes opcoes={opcoes} vazia={!variaveis.linhas.some((l) => l.valor)} inserir={inserir} />
    ),
  }
}

function Sugestoes({ opcoes, vazia, inserir }: {
  opcoes: { nome: string; valor: import("@/lib/variaveis").Grandeza | null; unidade: string; descricao?: string }[]
  vazia: boolean; inserir: (nome: string) => void
}) {
  const { t } = useTranslation()
  const abrir = useAbrirVariaveis()
  return (
    <div role="listbox" aria-label={t("vars.projectVariables")} data-testid="sugestoes-de-variaveis"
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
        <p className="px-2 py-0.5 text-muted">{vazia ? t("vars.noVariables") : t("vars.noMatchingVariables")}</p>
      )}
      <p className="px-2 py-0.5 text-muted"><Trans i18nKey="vars.exampleCreate" components={[<code className="text-text" />]} /></p>
      <button type="button" className="mt-0.5 w-full border-t border-line px-2 pt-1 text-left text-accent hover:underline" onClick={abrir}>
        {vazia ? t("vars.createProjectVariables") : t("vars.openProjectVariables")}
      </button>
    </div>
  )
}

/**
 * Botão "Variável" das barras do Montador e de Estruturas: abre uma linha onde se digita
 * "aba_longa = 22 mm" e Enter grava no projeto. Número sem unidade fica na unidade de trabalho.
 */
export function NovaVariavelNaHora({ unidades, className }: { unidades: readonly string[]; className?: string }) {
  const { t } = useTranslation()
  const [aberta, definirAberta] = useState(false)
  const [texto, definirTexto] = useState("")
  const [unidade, definirUnidade] = useState(unidades[0] ?? "")
  const [erro, definirErro] = useState<string | null>(null)
  const [gravando, definirGravando] = useState(false)
  const criar = useCriarVariavel()
  const abrir = useAbrirVariaveis()
  const variaveis = useVariaveisDoProjeto()
  const caixa = useRef<HTMLDivElement>(null)
  // Fixa na tela: as barras que têm o botão rolam na horizontal e cortariam a caixa.
  const [lugar, definirLugar] = useState({ top: 0, right: 0 })
  useLayoutEffect(() => {
    if (!aberta || !caixa.current) return
    const r = caixa.current.getBoundingClientRect()
    definirLugar({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) })
  }, [aberta])
  useEffect(() => {
    if (!aberta) return
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) definirAberta(false) }
    window.addEventListener("pointerdown", fora)
    return () => window.removeEventListener("pointerdown", fora)
  }, [aberta])
  const definicao = lerDefinicao(texto)
  const enviar = async () => {
    if (!definicao) return definirErro(t("vars.defineHelp"))
    definirGravando(true)
    const r = await criar(definicao.nome, definicao.expressao, unidade)
    definirGravando(false)
    if ("erro" in r) return definirErro(r.erro)
    definirErro(null)
    definirTexto("")
  }
  return (
    <div ref={caixa} className={cx("relative", className)}>
      <Botao onClick={() => definirAberta((a) => !a)} aria-pressed={aberta} data-testid="nova-variavel-na-hora"
        title={t("vars.quickCreate")}>
        <Variable size={14} /> {t("vars.variable")}
      </Botao>
      {aberta && (
        <form className="fixed z-50 w-80 rounded border border-line bg-panel p-2 text-[12px] shadow-xl" style={lugar}
          onSubmit={(e) => { e.preventDefault(); void enviar() }} data-testid="caixa-de-nova-variavel">
          <p className="mb-1 text-muted">{t("vars.newProjectVariable")}</p>
          <div className="flex gap-1">
            <input autoFocus value={texto} onChange={(e) => { definirTexto(e.target.value); definirErro(null) }}
              onKeyDown={(e) => { if (e.key === "Escape") definirAberta(false) }}
              placeholder="aba_longa = 22" aria-label={t("vars.nameEqualsValue")} data-testid="texto-da-nova-variavel"
              className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-1.5 font-mono" />
            <select value={unidade} onChange={(e) => definirUnidade(e.target.value)} aria-label={t("vars.bareNumberUnit")}
              title={t("vars.bareNumberUnitHelp")} className="h-7 rounded border border-line bg-surface px-1"
              data-testid="unidade-da-nova-variavel">
              {unidades.map((u) => <option key={u} value={u}>{u || t("vars.noUnit")}</option>)}
            </select>
            <Botao variante="primario" type="submit" disabled={gravando || !texto.trim()}>{gravando ? "…" : t("vars.create")}</Botao>
          </div>
          {erro ? <p role="alert" className="mt-1 text-err">{erro}</p>
            : definicao && variaveis.linhas.some((l) => l.nome.trim() === definicao.nome)
              ? <p className="mt-1 text-warn">{t("vars.existingCreate", { name: definicao.nome })}</p>
              : <p className="mt-1 text-muted"><Trans i18nKey="vars.examplesInline" components={[<code />, <code />, <code />, <code />]} /></p>}
          {variaveis.linhas.length > 0 && (
            <ul className="mt-1.5 max-h-32 overflow-y-auto border-t border-line pt-1" data-testid="lista-das-variaveis-na-hora">
              {variaveis.linhas.filter((l) => l.valor).map((l) => (
                <li key={l.nome} className="flex items-baseline gap-2">
                  <span className="font-mono">{l.nome}</span>
                  <span className="font-mono text-muted">{textoDaGrandeza(l.valor!, l.unidade)}</span>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="mt-1 text-accent hover:underline" onClick={abrir}>{t("vars.openTable")}</button>
        </form>
      )}
    </div>
  )
}

/** O selo ao lado do campo que veio de variável; o clique põe a conta no campo para editar. */
export function SeloDaVariavel({ vinculo, editar }: { vinculo: VinculoDeVariavel | null; editar: () => void }) {
  const { t } = useTranslation()
  if (!vinculo) return null
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={editar}
      className="shrink-0 rounded bg-accent-soft px-1 font-mono text-[10.5px] text-accent hover:underline"
      title={t("vars.linkBadge", { expression: vinculo.expressao })}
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
  const { t } = useTranslation()
  const desatualizados = conferidos.filter((c) => c.situacao === "desatualizado")
  const quebrados = conferidos.filter((c) => c.situacao === "quebrado")
  const abrir = useAbrirVariaveis()
  if (!desatualizados.length && !quebrados.length) return null
  return (
    <div className={cx("rounded border border-warn/40 bg-warn/10 p-1.5 text-[11.5px]", className)} data-testid="aviso-de-variaveis">
      {desatualizados.length > 0 && <p className="font-semibold">{t("vars.changedNotice")}</p>}
      <ul className="my-0.5 space-y-0.5">
        {desatualizados.map((c) => (
          <li key={c.chave}>
            {c.vinculo.rotulo} <span className="font-mono">={c.vinculo.expressao}</span>:{" "}
            <span className="font-mono">{textoDoValor(c.atual)} → {textoDoValor(c.novo!.valor)} {c.novo!.unidade}</span>
          </li>
        ))}
        {quebrados.map((c) => (
          <li key={c.chave} className="text-err">
            {c.vinculo.rotulo} <span className="font-mono">={c.vinculo.expressao}</span>{t("vars.linkBroken", { value: textoDoValor(c.atual), unit: c.vinculo.unidade })}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1">
        {desatualizados.length > 0 && (
          <Botao variante="primario" onClick={() => aoAtualizar(desatualizados)} data-testid="atualizar-variaveis">
            <RefreshCw size={12} /> {t("vars.update", { count: desatualizados.length })}
          </Botao>
        )}
        {quebrados.length > 0 && (
          <Botao onClick={() => aoSoltar(quebrados)} title={t("vars.detachHelp")} data-testid="soltar-variaveis">
            <Unlink size={12} /> Soltar da variável
          </Botao>
        )}
        <Botao onClick={abrir}>{t("vars.openVariables")}</Botao>
      </div>
    </div>
  )
}
