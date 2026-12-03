import { useId, useState } from "react"

import { Botao, Secao } from "@/components/ui"
import type { Acao, OpcoesDaFormula } from "@/types/montador"

type Mudanca = Omit<Extract<Acao, { acao: "formula" }>, "acao" | "no">

export function EditorDeFormula({
  texto,
  opcoes,
  dimensoes,
  ocupado,
  erroDoPedido,
  aplicar,
}: {
  texto: string
  opcoes: OpcoesDaFormula | undefined
  dimensoes: Record<string, string>
  ocupado: boolean
  erroDoPedido: string | null
  aplicar: (mudanca: Mudanca) => void
}) {
  const ajuda = useId()
  const [rascunho, digitar] = useState(texto)
  const mudou = rascunho.trim() !== texto.trim()
  const erro = opcoes && "erro" in opcoes ? opcoes.erro : null
  const configuracao = opcoes && "letras" in opcoes ? opcoes : null

  return (
    <Secao titulo="Sua fórmula">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (mudou && !ocupado) aplicar({ texto: rascunho })
        }}
      >
        <label className="block text-[11px] text-muted">
          Fórmula
          <input
            value={rascunho}
            onChange={(e) => digitar(e.target.value)}
            placeholder="M = q*L^2/8"
            aria-describedby={ajuda}
            aria-invalid={!!erro && !mudou}
            disabled={ocupado}
            className="mt-0.5 h-7 w-full rounded border border-line bg-surface px-2 font-mono text-[12px]"
          />
        </label>
        <p id={ajuda} className="my-1.5 text-[11px] text-muted">
          Use * para multiplicar, ^ para potência e &lt;= ou &gt;= para uma condição.
          Uma equação como M = q*L^2/8 também gera uma saída com nome.
          Ao aplicar, os fios de portas que desaparecerem serão removidos.
        </p>
        <Botao type="submit" disabled={!mudou || ocupado}>Aplicar fórmula</Botao>
      </form>
      {erroDoPedido && <p role="alert" className="mt-1.5 text-[12px] text-err">{erroDoPedido}</p>}
      {!mudou && texto.trim() && erro && <p role="alert" className="mt-1.5 text-[12px] text-err">{erro}</p>}
      {configuracao && (
        <fieldset disabled={mudou || ocupado} className="mt-1.5 disabled:opacity-60">
          {configuracao.letras.map((letra) => (
            <label key={letra.nome} className="block py-0.5 text-[11px] text-muted">
              O que é {letra.nome}
              <select
                className="block h-7 w-full rounded border border-line bg-surface px-1 text-[12px]"
                value={letra.dimensao}
                onChange={(e) => aplicar({ dimensoes: { [letra.nome]: e.target.value } })}
              >
                {Object.entries(dimensoes).map(([chave, nome]) => <option key={chave} value={chave}>{nome}</option>)}
              </select>
            </label>
          ))}
          {configuracao.saida && (
            <label className="block py-0.5 text-[11px] text-muted">
              O resultado é
              <select
                className="block h-7 w-full rounded border border-line bg-surface px-1 text-[12px]"
                value={configuracao.saida.dimensao}
                onChange={(e) => aplicar({ saida: e.target.value })}
              >
                {configuracao.saida.opcoes.map((d) => <option key={d} value={d}>{dimensoes[d]}</option>)}
              </select>
            </label>
          )}
          {!mudou && (
            <p role="status" className="mt-1.5 text-[11px] text-muted">
              {configuracao.problemas.join(" ") || "As unidades conferem."}
            </p>
          )}
        </fieldset>
      )}
    </Secao>
  )
}
