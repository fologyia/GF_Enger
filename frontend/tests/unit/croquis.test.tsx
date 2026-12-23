import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { Entrada } from "@/modules/maquinas/comum"
import { CROQUIS } from "@/modules/maquinas/croquis"
import { identidade, QuadroDoCroqui, type CotaDoCaso } from "@/modules/maquinas/croquis/Quadro"
import { ALTURA, LARGURA } from "@/modules/maquinas/croquis/tipos"

const cota = (campo: string, valor: number, extra: Partial<CotaDoCaso> = {}): CotaDoCaso =>
  ({ nome: campo, campo, valor, unidade: "kN", passo: null, minimo: null, maximo: null, comerciais: [], inteiro: false, ...extra })
/** Todo campo numérico que os croquis leem, com o mesmo valor: o que se digita no meio do caminho. */
const tudo = (valor: number): Entrada => new Proxy({}, { get: (_, chave) => (typeof chave === "string" && /_|^[nCDLxyzs]$|\d$/.test(chave) ? valor : undefined) })

describe("croquis das peças", () => {
  const nomes = Object.keys(CROQUIS)

  it.each([["sem nada preenchido", {}], ["tudo em zero", tudo(0)], ["valor enorme", tudo(1e9)], ["valor minúsculo", tudo(1e-6)], ["valor negativo", tudo(-40)]] as const)(
    "%s: nenhum desenho quebra", (_, v) => {
      for (const id of nomes) {
        const { desenho, letras } = CROQUIS[id]!, dados = { v, g: null }
        expect(renderToStaticMarkup(<svg>{desenho(dados)}</svg>), id).not.toMatch(/NaN|Infinity|undefined/)
        for (const l of letras(dados)) expect(l.em.every(Number.isFinite), `${id}: ${l.letra}`).toBe(true)
      }
    })

  it("no exemplo, toda letra cai dentro do papel e nenhuma medida se repete", () => {
    for (const id of nomes) {
      const letras = CROQUIS[id]!.letras({ v: {}, g: null })
      for (const { letra, em: [x, y] } of letras) expect(x >= 0 && x <= LARGURA && y >= 0 && y <= ALTURA, `${id}: ${letra} em ${x}, ${y}`).toBe(true)
      const campos = letras.flatMap((l) => (l.campo ? [l.campo] : []))
      expect(new Set(campos).size, id).toBe(campos.length)
    }
  })

  it("a etiqueta mostra o valor digitado na hora, e a medida escondida fica só como letra", () => {
    const html = renderToStaticMarkup(<QuadroDoCroqui id="rolamento" valores={{ fr_kN: 7.5 }} cotas={[cota("fr_kN", 5), cota("fa_kN", 1)]} foco="fr_kN" escolher={() => undefined} />)
    expect(html).toMatch(/data-cota="fr_kN"[^>]*aria-pressed="true"/)
    expect(html).toMatch(/7[.,]5/)
    expect(html).toContain('data-cota="fa_kN"')
    expect(html).not.toContain('data-cota="c_kN"')
    expect(html).toContain('data-letra="C"')
  })

  it("a célula de uma tabela tem a linha e a coluna no nome", () => {
    expect(identidade(cota("trechos", 1, { linha: 1, coluna: "l_mm" }))).toBe("trechos|1|l_mm")
    const html = renderToStaticMarkup(<QuadroDoCroqui id="barra_axial" valores={{ trechos: [{ l_mm: 500, a_mm2: 800 }, { l_mm: 320, a_mm2: 400, f_kN: 40 }] }} foco="" escolher={() => undefined}
      cotas={[cota("trechos", 300, { linha: 1, coluna: "l_mm", unidade: "mm" })]} />)
    expect(html).toMatch(/data-cota="trechos\|1\|l_mm"/)
    expect(html).toContain("320")
  })
})
