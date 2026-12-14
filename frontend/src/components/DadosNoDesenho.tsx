/**
 * Os dados de um desenho que não traz cotas clicáveis (imagem, 3D, gráfico ou animação): uma fileira
 * de etiquetas em cima dele, cada uma abrindo o valor para mudar ali mesmo.
 */
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Caixa } from "@/components/DesenhoEditavel"

/** `texto` é o que a etiqueta mostra ("σx = 80 MPa"); `titulo` e `valor` são os da caixa. */
export type DadoNoDesenho = {
  chave: string; texto: string; titulo: string; valor: number; mudar: (v: number) => void; minimo?: number; maximo?: number
}

/** O dado a partir de um rótulo com a unidade entre parênteses no fim: "Altura h (m)". */
export function dadoDoCampo(chave: string, rotulo: string, valor: number, mudar: (v: number) => void, idioma: string): DadoNoDesenho {
  const [, nome = rotulo, unidade = ""] = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(rotulo) ?? []
  const numero = new Intl.NumberFormat(idioma, { maximumFractionDigits: 4, useGrouping: false }).format(valor)
  return { chave, titulo: rotulo, texto: `${nome}: ${numero}${unidade ? " " + unidade : ""}`, valor, mudar }
}

export function DadosNoDesenho({ dados }: { dados: DadoNoDesenho[] }) {
  const { t } = useTranslation()
  const [aberta, setAberta] = useState<{ chave: string; x: number } | null>(null)
  const fileira = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!aberta) return
    const fora = (ev: PointerEvent) => { if (!fileira.current?.contains(ev.target as Node)) setAberta(null) }
    document.addEventListener("pointerdown", fora)
    return () => document.removeEventListener("pointerdown", fora)
  }, [aberta])
  if (!dados.length) return null
  return <div ref={fileira} className="flex flex-wrap items-center gap-1.5">
    {dados.map((dado) => <span key={dado.chave} className="relative inline-flex">
      <button type="button" aria-label={t("drawing.edit", { nome: dado.texto })}
        className="rounded-full border border-accent bg-panel px-2 py-0.5 text-[11px] whitespace-nowrap text-accent hover:bg-accent-soft"
        onClick={(ev) => {
          // Perto da margem direita a caixa abre para o lado de dentro.
          const cabe = ev.currentTarget.getBoundingClientRect().left + 260 < window.innerWidth - 320
          setAberta(aberta?.chave === dado.chave ? null : { chave: dado.chave, x: cabe ? 0 : 1 })
        }}>{dado.texto}</button>
      {aberta?.chave === dado.chave && <Caixa x={aberta.x} y={0.5} fechar={() => setAberta(null)}
        edicao={{ titulo: dado.titulo, casa: () => false, campos: [{ rotulo: dado.titulo, valor: dado.valor,
          minimo: dado.minimo, maximo: dado.maximo, mudar: dado.mudar }] }} />}
    </span>)}
  </div>
}
