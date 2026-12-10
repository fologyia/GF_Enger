/**
 * Campo de número do Montador: aceita conta, unidade e valor relativo (a leitura do original,
 * `lib/numero.ts`), e só manda o valor ao confirmar (Enter ou sair do campo). Com `chave` e um
 * `ProvedorDeVinculos` em volta, aceita também "=F_pino" (as variáveis do projeto).
 */
import { cx } from "@/components/ui"
import { lerValorDigitado } from "@/lib/numero"
import { SeloDaVariavel, useEntradaComVariavel } from "@/modules/variaveis/contexto"

export function CampoDeValor({
  rotulo,
  valor,
  unidade,
  aoConfirmar,
  desabilitado,
  marcador = "letra",
  testId,
  chave,
}: {
  rotulo: string
  valor: number | null
  unidade: string
  aoConfirmar: (valor: number | null) => void
  desabilitado?: boolean
  marcador?: string
  testId?: string
  /** Onde o vínculo com a variável fica guardado; sem chave, o campo não aceita "=". */
  chave?: string
}) {
  const campo = useEntradaComVariavel({
    chave, valor, unidade, rotulo, aoMudar: aoConfirmar,
    // Campo esvaziado: a letra fica como letra.
    lerNumero: (texto) => (texto.trim() === "" ? { valor: null } : lerValorDigitado(texto, valor ?? 0, unidade)),
  })

  return (
    <label className="relative block py-0.5">
      <span className="mb-0.5 block truncate text-[11px] text-muted">{rotulo}</span>
      <span
        className={cx(
          "flex h-7 items-center gap-1 rounded border bg-surface pr-2 focus-within:border-accent",
          campo.erro ? "border-err" : campo.vinculo ? "border-accent/50" : "border-line",
          desabilitado && "opacity-60",
        )}
      >
        <input
          {...campo.entrada}
          disabled={desabilitado}
          placeholder={marcador}
          aria-label={rotulo}
          data-testid={testId}
          className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-[12px] outline-none"
        />
        <SeloDaVariavel vinculo={campo.vinculo} editar={campo.editarConta} />
        {unidade && <span className="shrink-0 text-[11px] text-muted">{unidade}</span>}
      </span>
      {campo.sugestoes}
      {campo.erro && <span className="mt-0.5 block text-[11px] text-err">{campo.erro}</span>}
    </label>
  )
}
