import katex from "katex"
import "katex/dist/katex.min.css"
import { memo, useMemo } from "react"
import { useTranslation } from "react-i18next"

/** As duas palavras da fórmula por faixa, que o servidor escreve em português. */
const noIdioma = (latex: string, ingles: boolean) =>
  ingles ? latex.replaceAll("\\text{se }", "\\text{if }").replaceAll("\\text{nos outros casos}", "\\text{otherwise}") : latex

/** Uma fórmula em LaTeX, como a tela original mostrava com `st.latex`. */
export const Tex = memo(function Tex({ latex, bloco = true }: { latex: string; bloco?: boolean }) {
  const ingles = useTranslation().i18n.language === "en"
  const html = useMemo(
    () =>
      katex.renderToString(noIdioma(latex, ingles), {
        displayMode: bloco,
        throwOnError: false,
        strict: "ignore",
        trust: false,
        output: "htmlAndMathml",
      }),
    [latex, bloco, ingles],
  )
  return <span className={bloco ? "block" : "inline"} dangerouslySetInnerHTML={{ __html: html }} />
})

/** Texto com **negrito** em Markdown simples (as mensagens do original usam só isso). */
export function TextoMarcado({ texto }: { texto: string }) {
  const partes = texto.split(/(\*\*[^*]+\*\*)/g)
  return (
    <>
      {partes.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>,
      )}
    </>
  )
}
