/**
 * A figura de cada peça no Word da análise: o mesmo desenho da ficha, com os valores escritos nas
 * cotas e, em azul, o que a conta acha, nas cores de papel (as do tema claro). O desenho é feito
 * aqui, então a figura vira PNG no navegador e o servidor só a põe no relatório, depois do texto
 * da marca.
 */
import type { ReactElement } from "react"

import { textoDoNumero } from "@/lib/numero"
import type { components } from "@/types/api"

import { type Ancora, ALTURA, figuraDaPeca, LARGURA } from "./figuras"

type Analisada = components["schemas"]["MarcaAnalisada"]

/** As cores do tema claro (`theme/tokens.css`) para cada classe que as figuras usam. */
const CORES_DO_PAPEL = [
  "svg{font-family:'Segoe UI',Arial,Helvetica,sans-serif}",
  ".fill-panel{fill:#ffffff}.fill-surface-2{fill:#e7edf3}.fill-text{fill:#142033}.stroke-text{stroke:#142033}",
  ".fill-muted{fill:#5a6b7e}.stroke-muted{stroke:#5a6b7e}",
  ".fill-accent{fill:#1d6fcc}.stroke-accent{stroke:#1d6fcc}.fill-accent-soft{fill:rgba(29,111,204,0.12)}",
  ".stroke-accent\\/40{stroke:rgba(29,111,204,0.4)}",
  ".fill-err{fill:#c9434d}.stroke-err{stroke:#c9434d}",
  ".fill-warn{fill:#a97a12}.stroke-warn{stroke:#a97a12}.fill-warn\\/70{fill:rgba(229,180,75,0.7)}",
].join("")

const AZUL = "#1d6fcc"
const FONTE = 7.5
/** A largura de uma letra da fonte monoespaçada, para a caixa caber o texto. */
const LETRA = 0.6 * FONTE
const ALTO = 12

export interface Etiqueta { chave: string; ancora: Ancora; texto: string; destaque: boolean }

/** O que se escreve em cada cota: o valor do campo, ou o resultado na letra que a conta acha. */
export function etiquetasDaFigura(analisada: Analisada, cotas: Readonly<Record<string, Ancora>>): Etiqueta[] {
  const { marca, campos, resultado } = analisada
  return Object.entries(cotas).flatMap(([chave, ancora]) => {
    const destaque = chave === marca.alvo
    const campo = campos.find((c) => c.chave === chave)
    if (campo) {
      const valor = campo.valor == null ? "?" : textoDoNumero(campo.valor)
      return [{ chave, ancora, destaque, texto: `${campo.texto} = ${valor}${campo.unidade ? ` ${campo.unidade}` : ""}` }]
    }
    if (destaque) return [{ chave, ancora, destaque, texto: resultado.situacao === "limite" ? resultado.resumo : `${chave} = ?` }]
    return []
  })
}

function CaixaDaCota({ ancora: [x, y, lado], texto, destaque }: Etiqueta) {
  const largura = texto.length * LETRA + 8
  const desejada = lado === "e" ? x - largura : lado === "d" ? x : x - largura / 2
  // Dentro da figura, mesmo quando a cota fica na beirada.
  const esquerda = Math.min(Math.max(desejada, 2), LARGURA - largura - 2)
  const topo = Math.min(Math.max(y - ALTO / 2, 2), ALTURA - ALTO - 2)
  return <g>
    <rect x={esquerda} y={topo} width={largura} height={ALTO} rx={2} fill={destaque ? "#e3eefb" : "#ffffff"}
      stroke={destaque ? AZUL : "#b9c3cf"} strokeWidth={destaque ? 0.9 : 0.6} />
    <text x={esquerda + largura / 2} y={topo + ALTO / 2 + FONTE * 0.36} fontSize={FONTE} textAnchor="middle"
      fontFamily="Consolas,'Courier New',monospace" fontWeight={destaque ? 700 : 400} fill={destaque ? AZUL : "#142033"}>{texto}</text>
  </g>
}

/** A figura da marca para o papel; nada quando a marca não tem peça com figura. */
export function FiguraNoWord({ analisada }: { analisada: Analisada }): ReactElement | null {
  const { marca } = analisada
  const figura = marca.variante ? figuraDaPeca(marca.variante, marca.valores) : undefined
  if (!figura) return null
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={LARGURA} height={ALTURA} viewBox={`0 0 ${LARGURA} ${ALTURA}`}>
      <style dangerouslySetInnerHTML={{ __html: CORES_DO_PAPEL }} />
      <rect width={LARGURA} height={ALTURA} fill="#ffffff" />
      {figura.desenho}
      {etiquetasDaFigura(analisada, figura.cotas).map((e) => <CaixaDaCota key={e.chave} {...e} />)}
    </svg>
  )
}

/** O SVG da figura, em texto; vazio quando a marca não tem figura. */
export function svgDaFigura(analisada: Analisada, renderizar: (no: ReactElement) => string): string {
  return renderizar(<FiguraNoWord analisada={analisada} />)
}

/** O SVG em PNG (base64, sem o prefixo), `escala` vezes maior, para sair nítido no papel. */
async function pngDoSvg(svg: string, escala = 3): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
  try {
    const imagem = new Image()
    await new Promise<void>((pronta, falhou) => {
      imagem.onload = () => pronta()
      imagem.onerror = () => falhou(new Error("A figura da peça não pôde ser desenhada."))
      imagem.src = url
    })
    const tela = document.createElement("canvas")
    tela.width = LARGURA * escala
    tela.height = ALTURA * escala
    const contexto = tela.getContext("2d")
    if (!contexto) throw new Error("O navegador não desenhou a figura da peça.")
    contexto.fillStyle = "#ffffff"
    contexto.fillRect(0, 0, tela.width, tela.height)
    contexto.drawImage(imagem, 0, 0, tela.width, tela.height)
    return tela.toDataURL("image/png").split(",")[1] ?? ""
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** As figuras das peças para o Word: id da marca → PNG em base64. Marca sem peça fica de fora. */
export async function figurasDoWord(analisadas: readonly Analisada[]): Promise<Record<string, string>> {
  const { renderToStaticMarkup } = await import("react-dom/server")
  const figuras: Record<string, string> = {}
  for (const analisada of analisadas) {
    const svg = svgDaFigura(analisada, renderToStaticMarkup)
    if (svg) figuras[analisada.marca.id] = await pngDoSvg(svg)
  }
  return figuras
}
