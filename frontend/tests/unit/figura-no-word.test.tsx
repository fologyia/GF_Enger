import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { etiquetasDaFigura, svgDaFigura } from "@/modules/analise-desenho/figuraNoWord"
import { figuraDaPeca, LARGURA, VARIANTES_COM_FIGURA } from "@/modules/analise-desenho/figuras"
import type { components } from "@/types/api"

type Analisada = components["schemas"]["MarcaAnalisada"]
type Campo = components["schemas"]["CampoDaMarca"]

const campo = (chave: string, valor: number | null, unidade: string): Campo => ({
  chave, texto: chave, nome: chave, unidade, valor, fator: 1, deslocamento: 0, medivel: false, tipo: "outro",
})

function analisada(variante: string, extra: { alvo?: string; conferir?: boolean; campos?: Campo[]; situacao?: string; resumo?: string } = {}): Analisada {
  return {
    marca: {
      id: "m1", x: 0, y: 0, nome: "", analise: "modelo", valores: {}, alvo: extra.alvo ?? "F_lig",
      conferir: extra.conferir ?? false, nota: "", ligacoes: {}, variante,
    },
    resultado: {
      situacao: extra.situacao ?? "limite", resumo: extra.resumo ?? "F_lig ≤ 19,6 kN", texto: "", uso: null, manda: "",
      linhas: [], alertas: [], hipoteses: [],
    },
    rotulo: "1 · Pino · corte simples",
    campos: extra.campos ?? [campo("d_p", 20, "mm"), campo("t_a", 10, "mm"), campo("c_f", 0.5, "mm"), campo("e_c", null, "mm")],
  } as Analisada
}

describe("a figura da peça no Word", () => {
  it("escreve os valores nas cotas e o resultado, em azul, na letra que a conta acha", () => {
    const svg = svgDaFigura(analisada("pino-simples"), renderToStaticMarkup)
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain(".stroke-accent{stroke:#1d6fcc}")
    expect(svg).toContain(">d_p = 20 mm<")
    expect(svg).toContain(">c_f = 0,5 mm<")
    // Campo sem valor ainda: interrogação, como na tela.
    expect(svg).toContain(">e_c = ? mm<")
    expect(svg).toMatch(/font-weight="700" fill="#1d6fcc">F_lig ≤ 19,6 kN</)
    expect(svg).not.toMatch(/NaN|Infinity/)
  })

  it("conferindo um valor, a letra pedida aparece com o valor adotado, em destaque", () => {
    const conferindo = analisada("pino-simples", {
      conferir: true, situacao: "passou", resumo: "passou", campos: [campo("F_lig", 15, "kN"), campo("d_p", 20, "mm")],
    })
    const etiquetas = etiquetasDaFigura(conferindo, figuraDaPeca("pino-simples")!.cotas)
    expect(etiquetas.find((e) => e.chave === "F_lig")).toMatchObject({ texto: "F_lig = 15 kN", destaque: true })
    expect(etiquetas.find((e) => e.chave === "d_p")).toMatchObject({ destaque: false })
  })

  it("sem peça, ou com uma peça que não tem figura, não sai nada", () => {
    expect(svgDaFigura(analisada(""), renderToStaticMarkup)).toBe("")
    expect(svgDaFigura(analisada("nao-existe"), renderToStaticMarkup)).toBe("")
  })

  it("toda peça vira figura, com as caixas das cotas dentro do desenho", () => {
    for (const id of VARIANTES_COM_FIGURA) {
      const cotas = Object.keys(figuraDaPeca(id)!.cotas)
      const campos = cotas.map((chave) => campo(chave, 123.456, "mm"))
      const svg = svgDaFigura(analisada(id, { alvo: cotas[0], campos: campos.slice(1) }), renderToStaticMarkup)
      expect(svg, id).not.toMatch(/NaN|Infinity/)
      const caixas = [...svg.matchAll(/<rect x="([\d.-]+)" y="[\d.-]+" width="([\d.]+)" height="12"/g)]
      expect(caixas.length, id).toBe(cotas.length)
      for (const [, x, largura] of caixas) {
        expect(Number(x), id).toBeGreaterThanOrEqual(0)
        expect(Number(x) + Number(largura), id).toBeLessThanOrEqual(LARGURA)
      }
    }
  })
})
