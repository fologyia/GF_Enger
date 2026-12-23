import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Desenho2D } from "@/components/Desenho2D"
import { corNoTema } from "@/components/desenho/cores"
import { PAPEL } from "@/components/desenho/tracos"

describe("cores dos desenhos do núcleo no tema", () => {
  it("o papel some, o preto vira texto e o cinza vira aço", () => {
    expect(corNoTema("#ffffff", "cheio")).toBe(PAPEL)
    expect(corNoTema("#fbfbfd", "cheio")).toBe(PAPEL)
    expect(corNoTema("#1f2328", "texto")).toBe("var(--text)")
    expect(corNoTema("#6b7280", "texto")).toBe("var(--muted)")
    expect(corNoTema("#334155", "traco")).toBe("var(--traco)")
    expect(corNoTema("#cbd5e1", "traco")).toBe("var(--traco-fino)")
  })
  it("cada cor continua com o sentido dela", () => {
    expect(["#b91c1c", "#b45309", "#2e7d32", "#0f766e", "#1d4ed8", "#7c3aed"].map((c) => corNoTema(c, "traco")))
      .toEqual(["var(--carga)", "var(--warn)", "var(--ok)", "var(--teal)", "var(--blue)", "var(--purple)"])
    expect(corNoTema("#bfdbfe", "cheio")).toMatch(/^color-mix\(in srgb, var\(--blue\) \d+%, transparent\)$/)
  })
  it("o que não é cor de papel passa como está", () => {
    for (const c of ["none", "", "var(--accent)", "url(#x)"]) expect(corNoTema(c, "cheio")).toBe(c)
  })
  it("o desenho não pinta mais um papel branco", () => {
    const html = renderToStaticMarkup(<Desenho2D dados={{ largura: 100, altura: 60, titulo: "Viga", itens: [["l", [0, 0], [10, 0], "#1f2328", 2], ["e", 5, 5, "q = 3", "#b91c1c", 10, "bold", true, "middle"]] }} />)
    expect(html).not.toMatch(/#fff|#fbfbfd|#1f2328/)
    expect(html).toContain("var(--carga)")
  })
})
