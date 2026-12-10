/**
 * Casos de carga do Montador numa planilha só: o caso principal (valores do inspetor) e os outros
 * casos em linhas, as letras que mudam em colunas, e o resultado de cada caso na própria linha,
 * com o caso que manda destacado. Célula vazia herda o valor do principal. Grava sozinho quando o
 * foco sai da planilha (ou com Enter); cola do Excel a partir da célula escolhida.
 */
import { Copy, Plus, Trash2, X } from "lucide-react"
import { useRef, useState, type ClipboardEvent, type FocusEvent } from "react"

import { Botao, cx } from "@/components/ui"
import type { Acao, EditorDeCasos as DadosDeCasos } from "@/types/montador"

import { lerPlanilha, numeroDaCelula } from "./lib/planilha"

type Linha = { nome: string; valores: Record<string, string> }

const celula = "border-t border-line px-1.5 py-1 text-left align-middle"
const campo = "h-7 w-full min-w-20 rounded border border-line bg-surface px-2 text-[12px]"
const texto = (valor: number) => String(valor).replace(".", ",")
const novaLinha = (): Linha => ({ nome: "", valores: {} })

function linhasEditaveis(dados: DadosDeCasos): Linha[] {
  return dados.lista.map((l) => ({
    nome: l.nome ?? "",
    valores: Object.fromEntries(Object.entries(l.valores ?? {}).map(([k, v]) => [k, texto(v)])),
  }))
}

export function EditorDeCasos({
  dados, ocupado, erroDoPedido, avisos, aplicar,
}: {
  dados: DadosDeCasos
  ocupado: boolean
  erroDoPedido: string | null
  avisos: string[]
  aplicar: (acao: Acao) => Promise<DadosDeCasos | undefined>
}) {
  const [nomeBase, renomearBase] = useState(dados.base)
  const [letras, definirLetras] = useState(dados.letras)
  const [linhas, definirLinhas] = useState(() => linhasEditaveis(dados))
  const [erro, definirErro] = useState("")
  const formulario = useRef<HTMLFormElement>(null)
  const porLetra = new Map(dados.opcoes.map((o) => [o.chave, o]))
  const mudouLetras = JSON.stringify(letras) !== JSON.stringify(dados.letras)
  const mudouLinhas = JSON.stringify(linhas) !== JSON.stringify(linhasEditaveis(dados))
  const mudou = mudouLinhas || mudouLetras || nomeBase !== dados.base
  const resultado = new Map(dados.resumo.map((r) => [r.Caso, r]))
  const sobra = dados.opcoes.filter((o) => !letras.includes(o.chave))

  const editar = (i: number, chave: string | undefined, valor: string) =>
    definirLinhas((atuais) => atuais.map((l, j) => {
      if (i !== j) return l
      return chave === undefined ? { ...l, nome: valor } : { ...l, valores: { ...l.valores, [chave]: valor } }
    }))
  const colar = (e: ClipboardEvent<HTMLInputElement>, i: number, coluna: number) => {
    const bruto = e.clipboardData.getData("text/plain")
    if (!/[\t\r\n]/.test(bruto)) return
    e.preventDefault()
    try {
      const matriz = lerPlanilha(bruto)
      if (i + matriz.length > dados.limite) throw new Error(`A planilha aceita até ${dados.limite} casos além do primeiro (${dados.limite + 1} ao todo).`)
      if (matriz.some((l) => coluna + l.length > letras.length + 1)) {
        throw new Error("A seleção colada tem mais colunas do que cabe a partir desta célula.")
      }
      if (coluna === 0 && matriz.some(([nome]) => (nome?.length ?? 0) > dados.tamanho_do_nome)) {
        throw new Error(`O nome do caso pode ter até ${dados.tamanho_do_nome} caracteres.`)
      }
      const novas = [...linhas]
      matriz.forEach((origem, j) => {
        const anterior = novas[i + j] ?? novaLinha()
        const nova = { nome: anterior.nome, valores: { ...anterior.valores } }
        origem.forEach((valor, k) => {
          const destino = coluna + k
          if (destino === 0) nova.nome = valor
          else nova.valores[letras[destino - 1] as string] = valor
        })
        novas[i + j] = nova
      })
      definirLinhas(novas)
      definirErro("")
    } catch (falha) {
      definirErro(falha instanceof Error ? falha.message : String(falha))
    }
  }

  const descartar = (origem: DadosDeCasos) => {
    renomearBase(origem.base)
    definirLetras(origem.letras)
    definirLinhas(linhasEditaveis(origem))
    definirErro("")
  }

  const confirmar = async () => {
    if (ocupado || !mudou) return
    try {
      const lista = mudouLinhas || mudouLetras ? linhas.map((l, i) => {
        const valores: Record<string, number> = {}
        for (const letra of letras) {
          try {
            const valor = numeroDaCelula(l.valores[letra] ?? "")
            if (valor !== null) valores[letra] = valor
          } catch (falha) {
            throw new Error(`Caso ${l.nome || i + 2}, ${porLetra.get(letra)?.texto ?? letra}. ${(falha as Error).message}`)
          }
        }
        return { nome: l.nome, valores }
      }) : undefined
      definirErro("")
      const gravado = await aplicar({ acao: "casos", casos: {
        base: nomeBase !== dados.base ? nomeBase : undefined,
        letras: mudouLetras ? letras : undefined,
        lista,
      } })
      if (gravado) descartar(gravado)
    } catch (falha) {
      definirErro(falha instanceof Error ? falha.message : String(falha))
    }
  }

  /** O foco saiu da planilha (não só de uma célula para outra): grava. */
  const aoSair = (e: FocusEvent<HTMLFormElement>) => {
    if (formulario.current?.contains(e.relatedTarget as Node | null)) return
    void confirmar()
  }

  if (!dados.ligado) {
    return (
      <section aria-label="Casos de carga" className="space-y-2 p-3 text-[12px]">
        <p className="text-muted">
          A montagem tem um caso só: os valores do inspetor. Com mais casos (partida, regime, vazio…), cada um
          muda algumas letras e a resposta sai do caso que mais pede.
        </p>
        <Botao variante="primario" disabled={ocupado} onClick={() => void aplicar({ acao: "casos", casos: { ligado: true } })}>
          <Plus size={13} /> Usar mais de um caso
        </Botao>
        {(erro || erroDoPedido) && <p role="alert" className="text-err">{erro || erroDoPedido}</p>}
      </section>
    )
  }

  const linhaDoResultado = (nome: string, testId: string) => {
    const r = resultado.get(nome)
    return (
      <>
        <td className={cx(celula, "font-mono whitespace-nowrap")} data-testid={`pede-${testId}`}>{r?.Pede ?? "—"}</td>
        <td className={cx(celula, "text-muted")}>{r?.["Quem manda no caso"] ?? "—"}</td>
        <td className={celula}>
          {r?.Manda && <span aria-label="Caso determinante" className="rounded bg-accent px-1.5 py-0.5 text-[10.5px] font-semibold text-white">manda</span>}
        </td>
      </>
    )
  }

  return (
    <section aria-label="Casos de carga" className="space-y-2 p-3 text-[12px]">
      <form ref={formulario} onSubmit={(e) => { e.preventDefault(); void confirmar() }} onBlur={aoSair}>
        <fieldset disabled={ocupado} className="space-y-2">
          <div className="overflow-x-auto">
            <table aria-label="Planilha de casos de carga" className="w-full">
              <thead>
                <tr className="text-[11px] text-muted">
                  <th scope="col" className="px-1.5 text-left font-medium">Caso</th>
                  {letras.map((k) => {
                    const o = porLetra.get(k)
                    return (
                      <th key={k} scope="col" className="px-1.5 text-left font-medium whitespace-nowrap" title={o?.nome}>
                        <span className="inline-flex items-center gap-1">
                          <span className="font-mono text-text">{o?.texto ?? k}</span>{o?.unidade ? ` (${o.unidade})` : ""}
                          <button type="button" aria-label={`Tirar a coluna ${o?.texto ?? k}`} className="text-muted hover:text-err"
                            onClick={() => definirLetras(letras.filter((x) => x !== k))}><X size={11} /></button>
                        </span>
                      </th>
                    )
                  })}
                  <th scope="col" className="px-1.5 text-left font-medium">
                    {sobra.length > 0 && (
                      <select aria-label="Acrescentar uma letra que muda" className="h-6 rounded border border-dashed border-line bg-surface px-1 text-[11px]"
                        value="" onChange={(e) => e.target.value && definirLetras([...letras, e.target.value])}>
                        <option value="">+ letra</option>
                        {sobra.map((o) => <option key={o.chave} value={o.chave}>{o.texto} · {o.nome}</option>)}
                      </select>
                    )}
                  </th>
                  <th scope="col" className="px-1.5 text-left font-medium">Pede</th>
                  <th scope="col" className="px-1.5 text-left font-medium">Quem manda no caso</th>
                  <th scope="col" className="sr-only">Manda</th>
                  <th scope="col" className="sr-only">Ações</th>
                </tr>
              </thead>
              <tbody>
                <tr className={cx(resultado.get(dados.base)?.Manda && "bg-accent-soft")} data-testid="linha-do-caso-principal">
                  <th scope="row" className={celula}>
                    <input className={cx(campo, "font-semibold")} aria-label="Nome do caso principal" value={nomeBase}
                      maxLength={dados.tamanho_do_nome} onChange={(e) => renomearBase(e.target.value)} />
                  </th>
                  {letras.map((k) => {
                    const v = porLetra.get(k)?.valor_base
                    return <td key={k} className={cx(celula, "font-mono text-muted")} title="Valor do inspetor">{v == null ? "—" : texto(v)}</td>
                  })}
                  <td className={cx(celula, "text-[10.5px] text-muted")}>do inspetor</td>
                  {linhaDoResultado(dados.base, "principal")}
                  <td className={celula} />
                </tr>
                {linhas.map((l, i) => {
                  const nome = l.nome || `Caso ${i + 2}`
                  return (
                    <tr key={i} className={cx(resultado.get(nome)?.Manda && "bg-accent-soft")} data-testid={`linha-do-caso-${i + 1}`}>
                      <td className={celula}>
                        <input className={campo} aria-label={`Linha ${i + 1}, caso`}
                          value={l.nome} maxLength={dados.tamanho_do_nome} placeholder={`Caso ${i + 2}`}
                          onChange={(e) => editar(i, undefined, e.target.value)} onPaste={(e) => colar(e, i, 0)} />
                      </td>
                      {letras.map((k, j) => (
                        <td key={k} className={celula}>
                          <input className={`${campo} font-mono`} aria-label={`Linha ${i + 1}, ${porLetra.get(k)?.texto ?? k}`}
                            inputMode="decimal" value={l.valores[k] ?? ""}
                            placeholder={porLetra.get(k)?.valor_base == null ? "herda" : `herda ${texto(porLetra.get(k)!.valor_base!)}`}
                            onChange={(e) => editar(i, k, e.target.value)} onPaste={(e) => colar(e, i, j + 1)} />
                        </td>
                      ))}
                      <td className={celula} />
                      {linhaDoResultado(nome, String(i + 1))}
                      <td className={cx(celula, "whitespace-nowrap")}>
                        <button type="button" aria-label={`Duplicar o caso da linha ${i + 1}`} title="Duplicar" disabled={linhas.length >= dados.limite}
                          className="rounded p-1 text-muted hover:bg-surface hover:text-text disabled:opacity-40"
                          onClick={() => definirLinhas([...linhas.slice(0, i + 1), { nome: `${nome} (cópia)`.slice(0, dados.tamanho_do_nome), valores: { ...l.valores } }, ...linhas.slice(i + 1)])}>
                          <Copy size={13} />
                        </button>
                        <button type="button" aria-label={`Remover linha ${i + 1}`} title="Remover"
                          className="rounded p-1 text-muted hover:bg-surface hover:text-err"
                          onClick={() => definirLinhas(linhas.filter((_, j) => j !== i))}>
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Botao disabled={linhas.length >= dados.limite} onClick={() => definirLinhas([...linhas, novaLinha()])}>
              <Plus size={13} /> Novo caso
            </Botao>
            {mudou ? (
              <>
                <Botao type="submit" variante="primario">Aplicar casos</Botao>
                <Botao onClick={() => descartar(dados)}>Descartar edição</Botao>
                <span className="text-muted">Grava sozinho ao sair da planilha.</span>
              </>
            ) : (
              <span className="text-muted">
                Célula vazia herda o valor do principal. Cole do Excel (sem cabeçalho) a partir da célula escolhida.
                Até {dados.limite + 1} casos.
              </span>
            )}
            <button type="button" className="ml-auto text-[11.5px] text-muted underline hover:text-text" disabled={mudou}
              onClick={() => void aplicar({ acao: "casos", casos: { ligado: false } })}>
              Voltar a um caso só
            </button>
          </div>
          {!letras.length && <p className="text-warn">Escolha em "+ letra" o que muda de um caso para outro.</p>}
        </fieldset>
      </form>
      {(erro || erroDoPedido) && <p role="alert" className="text-err">{erro || erroDoPedido}</p>}
      {avisos.length > 0 && <ul className="list-disc pl-4 text-warn">{avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>}
    </section>
  )
}
