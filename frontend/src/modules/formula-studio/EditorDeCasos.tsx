import { useState, type ClipboardEvent } from "react"

import { Botao } from "@/components/ui"
import type { Acao, EditorDeCasos as DadosDeCasos } from "@/types/montador"

import { lerPlanilha, numeroDaCelula } from "./lib/planilha"

type Linha = { nome: string; valores: Record<string, string> }

const celula = "border-t border-line px-2 py-1.5 text-left"
const campo = "h-7 w-full min-w-24 rounded border border-line bg-surface px-2 text-[12px]"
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
  const porLetra = new Map(dados.opcoes.map((o) => [o.chave, o]))
  const mudouLetras = JSON.stringify(letras) !== JSON.stringify(dados.letras)
  const mudouLinhas = JSON.stringify(linhas) !== JSON.stringify(linhasEditaveis(dados))
  const mudou = mudouLinhas || mudouLetras || nomeBase !== dados.base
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
      const lista = mudouLinhas ? linhas.map((l, i) => {
        const valores: Record<string, number> = {}
        for (const letra of letras) {
          try {
            const valor = numeroDaCelula(l.valores[letra] ?? "")
            if (valor !== null) valores[letra] = valor
          } catch (falha) {
            throw new Error(`Linha ${i + 1}, ${porLetra.get(letra)?.texto ?? letra}. ${(falha as Error).message}`)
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

  return (
    <section aria-label="Casos de carga" className="space-y-2 p-3 text-[12px]">
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" checked={dados.ligado} disabled={ocupado || mudou}
          onChange={(e) => void aplicar({ acao: "casos", casos: { ligado: e.target.checked } })} />
        Mais de um caso de carga
      </label>
      {dados.ligado && (
        <form onSubmit={(e) => { e.preventDefault(); void confirmar() }}>
          <fieldset disabled={ocupado} className="space-y-2">
            <label className="block max-w-64">
              Nome do caso principal
              <input className={campo} value={nomeBase} maxLength={dados.tamanho_do_nome} onChange={(e) => renomearBase(e.target.value)} />
            </label>
            <details className="rounded border border-line px-2 py-1">
              <summary className="cursor-pointer">Letras que mudam de um caso para outro ({letras.length})</summary>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {dados.opcoes.map((o) => (
                  <label key={o.chave} className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={letras.includes(o.chave)}
                      onChange={(e) => definirLetras(e.target.checked ? [...letras, o.chave] : letras.filter((k) => k !== o.chave))} />
                    {o.texto} · {o.nome}
                  </label>
                ))}
              </div>
            </details>
            {letras.length ? (
              <>
                <p className="text-muted">
                  O caso principal usa os valores do inspetor. Deixe uma célula vazia para herdar o valor.
                  Você pode colar do Excel sem cabeçalhos, começando pela célula selecionada.
                  Até {dados.limite} casos além do primeiro ({dados.limite + 1} ao todo).
                </p>
                <div className="overflow-x-auto">
                  <table aria-label="Planilha de casos de carga" className="w-full">
                    <thead>
                      <tr>
                        <th scope="col" className="px-2 text-left">Caso</th>
                        {letras.map((k) => {
                          const o = porLetra.get(k)
                          return <th key={k} scope="col" className="px-2 text-left whitespace-nowrap" title={o?.nome}>
                            {o?.texto ?? k}{o?.unidade ? ` (${o.unidade})` : ""}
                          </th>
                        })}
                        <th scope="col" className="sr-only">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="text-muted">
                        <th scope="row" className={celula}>{dados.base} · principal</th>
                        {letras.map((k) => {
                          const v = porLetra.get(k)?.valor_base
                          return <td key={k} className={celula}>{v == null ? "—" : texto(v)}</td>
                        })}
                        <td className={celula} />
                      </tr>
                      {linhas.map((l, i) => (
                        <tr key={i}>
                          <td className={celula}>
                            <input className={campo} aria-label={`Linha ${i + 1}, caso`}
                              value={l.nome} maxLength={dados.tamanho_do_nome} placeholder={`Caso ${i + 2}`}
                              onChange={(e) => editar(i, undefined, e.target.value)} onPaste={(e) => colar(e, i, 0)} />
                          </td>
                          {letras.map((k, j) => (
                            <td key={k} className={celula}>
                              <input className={`${campo} font-mono`} aria-label={`Linha ${i + 1}, ${porLetra.get(k)?.texto ?? k}`}
                                inputMode="decimal" value={l.valores[k] ?? ""} placeholder="Herdado"
                                onChange={(e) => editar(i, k, e.target.value)} onPaste={(e) => colar(e, i, j + 1)} />
                            </td>
                          ))}
                          <td className={celula}>
                            <Botao aria-label={`Remover linha ${i + 1}`} onClick={() => definirLinhas(linhas.filter((_, j) => j !== i))}>
                              Remover
                            </Botao>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Botao disabled={linhas.length >= dados.limite} onClick={() => definirLinhas([...linhas, novaLinha()])}>Adicionar caso</Botao>
              </>
            ) : <p className="text-muted">Escolha ao menos uma letra que muda.</p>}
            <div className="flex gap-2">
              <Botao type="submit" variante="primario" disabled={!mudou}>Aplicar casos</Botao>
              {mudou && <Botao onClick={() => descartar(dados)}>Descartar edição</Botao>}
            </div>
          </fieldset>
        </form>
      )}
      {(erro || erroDoPedido) && <p role="alert" className="text-err">{erro || erroDoPedido}</p>}
      {dados.ligado && avisos.length > 0 && (
        <ul className="list-disc pl-4 text-warn">{avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>
      )}
      {dados.resumo.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label="Resultado por caso de carga" className="w-full">
            <thead><tr>{["Caso", "Pede", "Quem manda no caso", "Manda"].map((c) => <th className="px-2 text-left" scope="col" key={c}>{c}</th>)}</tr></thead>
            <tbody>{dados.resumo.map((c) => (
              <tr className={c.Manda ? "bg-accent-soft" : undefined} key={c.Caso}>
                <th scope="row" className={celula}>{c.Caso}</th>
                <td className={celula}>{c.Pede}</td>
                <td className={celula}>{c["Quem manda no caso"]}</td>
                <td className={celula} aria-label={c.Manda ? "Caso determinante" : undefined}>{c.Manda}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}
