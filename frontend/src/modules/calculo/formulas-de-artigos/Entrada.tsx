/** A esquerda da folha: digitar ou colar uma fórmula, vê-la desenhada e pô-la na prancheta. */
import { useQuery } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useEffect, useRef, useState, type ClipboardEvent } from "react"
import { useTranslation } from "react-i18next"

import { Tex } from "@/components/Tex"
import { Botao, Secao } from "@/components/ui"
import { fazerNaFolha, useFolha, usePrancheta } from "@/modules/formula-studio/contexto"
import { lerFormulas, obterFormulaSalva } from "@/services/api"
import { useMensagens } from "@/stores/mensagens"
import type { Grafo } from "@/types/montador"

import { FormulasSalvas } from "./Salvas"
import { equacaoDaAreaDeTransferencia, inserirNoTexto, PEDACOS, GREGAS } from "./lib/digitar"

/** O texto parado por um instante, para não perguntar ao servidor a cada tecla. */
function useParado(texto: string, espera = 250): string {
  const [parado, definir] = useState(texto)
  useEffect(() => {
    const relogio = window.setTimeout(() => definir(texto), espera)
    return () => window.clearTimeout(relogio)
  }, [texto, espera])
  return parado
}

export function EntradaDeFormulas() {
  const { t } = useTranslation()
  const folha = useFolha()
  const avisar = useMensagens((s) => s.avisar)
  const [texto, definirTexto] = useState("")
  const [fixa, definirFixa] = useState(false)
  const [gregas, abrirGregas] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  const parado = useParado(texto)
  const leitura = useQuery({
    queryKey: ["ler-formulas", parado],
    queryFn: ({ signal }) => lerFormulas(parado, signal),
    enabled: !!parado.trim(), staleTime: Infinity, retry: false,
    placeholderData: (antes) => antes,
  })
  if (!folha) return null
  const { id, doc } = folha
  const lidas = texto.trim() ? leitura.data?.formulas ?? [] : []
  const emDia = parado === texto && !leitura.isFetching
  const boas = lidas.filter((f) => !f.erro)
  const podeIncluir = emDia && boas.length > 0 && boas.length === lidas.length && !doc.calculando

  const incluir = async () => {
    if (!podeIncluir) return
    if (await fazerNaFolha(id, { acao: "folha", operacao: "incluir", formulas: boas.map((f) => ({ texto: f.texto, fixa })) })) {
      definirTexto("")
      definirFixa(false)
      window.setTimeout(() => usePrancheta.getState().api?.ajustar(), 80)
    }
    campo.current?.focus()
  }

  const colar = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const equacao = equacaoDaAreaDeTransferencia(e.clipboardData)
    if (!equacao) return
    e.preventDefault()
    const { selectionStart: de, selectionEnd: ate } = e.currentTarget
    try {
      const lida = await lerFormulas(equacao)
      const novas = lida.formulas.filter((f) => f.texto).map((f) => f.texto).join("\n")
      if (novas) definirTexto((antes) => antes.slice(0, de) + novas + antes.slice(ate))
      else avisar("alerta", lida.formulas[0]?.erro || t("sheet.pasteEmpty"))
    } catch (erro) {
      avisar("erro", (erro as Error).message)
    }
  }

  const por = (antes: string, depois = "") => {
    const area = campo.current
    if (!area) return
    const novo = inserirNoTexto(texto, area.selectionStart, area.selectionEnd, antes, depois)
    definirTexto(novo.texto)
    window.requestAnimationFrame(() => {
      area.focus()
      area.setSelectionRange(novo.de, novo.ate)
    })
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Secao titulo={t("sheet.newFormula")}>
        <textarea ref={campo} value={texto} rows={3} spellCheck={false} data-testid="nova-formula"
          aria-label={t("sheet.newFormula")} placeholder={t("sheet.placeholder")}
          onChange={(e) => definirTexto(e.target.value)} onPaste={(e) => void colar(e)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void incluir()
            }
          }}
          className="block w-full resize-y rounded border border-line bg-surface px-2 py-1.5 font-mono text-[12.5px] outline-none focus:border-accent" />
        <div className="mt-1.5 flex flex-wrap gap-1" role="toolbar" aria-label={t("sheet.symbols")}>
          {PEDACOS.map((p) => (
            <button key={p.chave} type="button" title={t(`sheet.piece.${p.chave}`)} aria-label={t(`sheet.piece.${p.chave}`)}
              onClick={() => por(p.antes, p.depois)}
              className="h-7 min-w-7 rounded border border-line bg-surface px-1.5 text-[12px] hover:bg-surface-2">{p.rotulo}</button>
          ))}
          <button type="button" aria-expanded={gregas} title={t("sheet.piece.greek")} aria-label={t("sheet.piece.greek")}
            onClick={() => abrirGregas(!gregas)}
            className="h-7 min-w-7 rounded border border-line bg-surface px-1.5 text-[12px] hover:bg-surface-2">αβγ</button>
        </div>
        {gregas && <div className="mt-1 flex flex-wrap gap-0.5">
          {GREGAS.map((g) => <button key={g} type="button" onClick={() => por(g)}
            className="h-6 w-6 rounded text-[13px] hover:bg-accent-soft">{g}</button>)}
        </div>}

        {lidas.length > 0 && <div className="mt-2 space-y-1.5" data-testid="previa-da-formula" aria-live="polite">
          {lidas.map((f, i) => (
            <div key={i} className="overflow-x-auto rounded border border-line bg-bg px-2 py-1.5">
              {f.erro
                ? <p className="text-[12px] text-err">{lidas.length > 1 && <code className="mr-1">{f.texto}</code>}{f.erro}</p>
                : <div className="text-[15px]"><Tex latex={f.latex} bloco={false} /></div>}
              {f.duvidas.map((d, j) => (
                <p key={j} className="mt-1 text-[11.5px] text-warn">
                  {d.texto}{" "}
                  {d.letra && d.sugestao && <button type="button" className="text-accent underline"
                    onClick={() => definirTexto(texto.replace(d.letra, d.sugestao))}>{t("sheet.use", { texto: d.sugestao })}</button>}
                </p>
              ))}
            </div>
          ))}
        </div>}
        {leitura.isError && texto.trim() && <p role="alert" className="mt-1 text-[12px] text-err">{leitura.error.message}</p>}

        <label className="mt-2 flex items-start gap-1.5 text-[12px]" title={t("sheet.fixedHelp")}>
          <input type="checkbox" className="mt-0.5" checked={fixa} onChange={(e) => definirFixa(e.target.checked)} />
          <span>{t("sheet.fixed")}</span>
        </label>
        {fixa && <p className="mt-0.5 pl-5 text-[11.5px] text-muted">{t("sheet.fixedHelp")}</p>}
        <Botao variante="primario" className="mt-2 w-full justify-center" disabled={!podeIncluir} onClick={() => void incluir()}
          data-testid="incluir-formula">
          <Plus size={13} />{t(boas.length > 1 ? "sheet.includeMany" : "sheet.include", { total: boas.length })}
        </Botao>
        <p className="mt-1.5 text-[11px] text-muted">{t("sheet.formats")}</p>
      </Secao>
      <Secao titulo={t("sheet.saved")}>
        <FormulasSalvas parte={doc.parte} acao={t("sheet.addSaved")} desabilitada={doc.calculando}
          aoEscolher={async (f) => {
            try {
              const inteira = await obterFormulaSalva(f.id)
              await fazerNaFolha(id, { acao: "folha", operacao: "juntar", grafo: inteira.grafo as unknown as Grafo })
              window.setTimeout(() => usePrancheta.getState().api?.ajustar(), 80)
            } catch (erro) {
              avisar("erro", (erro as Error).message)
            }
          }} />
      </Secao>
    </div>
  )
}
