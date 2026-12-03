/**
 * Campo de número do Montador: aceita conta, unidade e valor relativo (a leitura do original,
 * `lib/numero.ts`), e só manda o valor ao confirmar (Enter ou sair do campo).
 */
import { useEffect, useState } from "react"

import { cx } from "@/components/ui"
import { lerValorDigitado, textoDoNumero } from "@/lib/numero"

export function CampoDeValor({
  rotulo,
  valor,
  unidade,
  aoConfirmar,
  desabilitado,
  marcador = "letra",
  testId,
}: {
  rotulo: string
  valor: number | null
  unidade: string
  aoConfirmar: (valor: number | null) => void
  desabilitado?: boolean
  marcador?: string
  testId?: string
}) {
  const [texto, setTexto] = useState(valor === null ? "" : textoDoNumero(valor))
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    setTexto(valor === null ? "" : textoDoNumero(valor))
    setErro(null)
  }, [valor])

  const confirmar = () => {
    if (texto.trim() === "") {
      if (valor !== null) aoConfirmar(null) // campo esvaziado: a letra fica como letra
      return
    }
    const lido = lerValorDigitado(texto, valor ?? 0, unidade)
    if (lido.erro !== undefined) {
      setErro(lido.erro)
      return
    }
    setErro(null)
    if (lido.valor !== valor) aoConfirmar(lido.valor)
  }

  return (
    <label className="block py-0.5">
      <span className="mb-0.5 block truncate text-[11px] text-muted">{rotulo}</span>
      <span
        className={cx(
          "flex h-7 items-center rounded border bg-surface pr-2 focus-within:border-accent",
          erro ? "border-err" : "border-line",
          desabilitado && "opacity-60",
        )}
      >
        <input
          value={texto}
          disabled={desabilitado}
          placeholder={marcador}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={confirmar}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              confirmar()
            }
            if (e.key === "Escape") {
              setTexto(valor === null ? "" : textoDoNumero(valor))
              setErro(null)
            }
          }}
          aria-label={rotulo}
          aria-invalid={!!erro}
          data-testid={testId}
          className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-[12px] outline-none"
        />
        {unidade && <span className="shrink-0 text-[11px] text-muted">{unidade}</span>}
      </span>
      {erro && <span className="mt-0.5 block text-[11px] text-err">{erro}</span>}
    </label>
  )
}
