/** A conta na forma bonita: do texto para o desenho, e o que cada tecla e cada botão fazem. */
import { describe, expect, it } from "vitest"

import { andar, apagar, arrumarSelecao, canetaEm, digitar, filaDaCaneta, montarBonita, porModelo, type Caneta, type Direcao, type Fila, type Modelo } from "@/lib/calculo/bonita"
import { calcular } from "@/lib/calculo/caderno"
import { emTexto } from "@/lib/calculo/escrever"
import { guardarLinha } from "@/lib/calculo/linha"

/** O desenho em uma linha: [cima|baixo], ^{expoente}, √{raiz}, (grupo), |módulo|. O ▯ é um lugar vazio. */
function ver(f: Fila): string {
  if (!f.pecas.length) return "▯"
  return f.pecas.map((p) => (p.t === "letra" ? p.mostra : p.t === "fracao" ? `[${ver(p.cima)}|${ver(p.baixo)}]` : p.t === "expoente" ? `^{${ver(p.dentro)}}` : p.t === "raiz" ? `√{${ver(p.dentro)}}` : p.barra ? `|${ver(p.dentro)}|` : p.oculto ? ver(p.dentro) : `(${ver(p.dentro)})`)).join("")
}
const desenho = (texto: string, escrita: "pt-BR" | "en" = "pt-BR") => ver(montarBonita(texto, escrita).linha)
/** Digita letra por letra; `→ ← ↑ ↓ ⇥ ⌫ ⌦` são as teclas. */
function teclar(teclas: string, de: Caneta = canetaEm(""), escrita: "pt-BR" | "en" = "pt-BR"): Caneta {
  const setas: Record<string, Direcao> = { "→": "direita", "←": "esquerda", "↑": "cima", "↓": "baixo", "⇥": "proxima" }
  return [...teclas].reduce((c, t) => (setas[t] ? andar(c, setas[t], escrita) ?? c : t === "⌫" ? apagar(c, "antes", escrita) : t === "⌦" ? apagar(c, "depois", escrita) : digitar(c, t, escrita)), de)
}
/** O texto com o cursor marcado. */
const comCursor = (c: Caneta) => `${c.texto.slice(0, c.de)}‸${c.texto.slice(c.de)}`
const parte = (c: Caneta) => filaDaCaneta(montarBonita(c.texto, "pt-BR", c.digitando ? c.de : undefined), c).papel

describe("do texto para o desenho", () => {
  it.each([
    ["5*q*L^4/(384*E*I)", "[5·q·L^{4}|384·E·I]"],
    ["Flecha = 5*q*L^4/(384*E*I) em mm", "Flecha=[5·q·L^{4}|384·E·I] em mm"],
    ["a/b*c", "[a|b]·c"],
    ["a/b/c", "[[a|b]|c]"],
    ["(a+b)/(c-d)", "[a+b|c−d]"],
    ["-b/2", "−[b|2]"],
    ["(-b+raiz(b^2-4*a*c))/(2*a)", "[−b+√{b^{2}−4·a·c}|2·a]"],
    ["x^(n+1)", "x^{n+1}"],
    ["x^-2", "x^{−2}"],
    ["(a/b)^2", "([a|b])^{2}"],
    ["5*(a/b)", "5·[a|b]"],
    ["2*(a+b)", "2·(a+b)"],
    ["abs(x-1)", "|x−1|"],
    ["pi*d^2/4", "[π·d^{2}|4]"],
    ["pgto(Taxa; 48; Valor)", "pgto(Taxa;48;Valor)"],
    ["a <= b", "a≤b"],
    ["raiz(a", "√{a}"],
    ["M*(h/2)/I", "[M·[h|2]|I]"],
    ["sigma_adm*A", "σ" + "adm·A"],
    ["", "▯"],
  ])("%s", (texto, esperado) => expect(desenho(texto).replaceAll("\u2009", "").replace(/[\u2002\u2005]/g, " ")).toBe(esperado))

  it("a unidade e a data não viram fração", () => {
    expect(desenho("R$ 9,80/kg * 25 kg")).not.toContain("|")
    expect(desenho("60 km/h")).not.toContain("|")
    expect(desenho("22/12/2026 + 45 dias")).not.toContain("|")
    expect(desenho("12 kN/m * 6 m")).toContain("×")
    expect(desenho("450 km / 5 h")).toMatch(/^\[450.km\|5.h\]$/u)
    expect(desenho("5 kN/m^2 * 3")).toContain("m2")
  })
  it("o que ainda não fecha também aparece", () => {
    expect(desenho("a/")).toBe("[a|▯]")
    expect(desenho("a^")).toBe("a^{▯}")
    expect(desenho("()/()")).toBe("[▯|▯]")
    expect(desenho("/2")).toBe("[▯|2]")
    expect(desenho("a*")).toBe("a·")
    expect(desenho("5 @ 3")).toContain("@")
    expect(desenho('"aberto')).toBe('"aberto')
    expect(desenho("a)+b")).toBe("a)+b")
  })
  it("título e comentário são só letras", () => {
    expect(desenho("# Viga 2/3")).toBe("# Viga 2/3")
    expect(desenho("// medida 3/4")).toBe("// medida 3/4")
  })
  it("cada letra sabe de onde veio, e as partes cobrem o texto delas", () => {
    for (const texto of ["Flecha = 5*q*L^4/(384*E*I) em mm", "(-b+raiz(b^2-4*a*c))/(2*a)", "R$ 9,80/kg * (Massa + 2 kg)", "a / (b) + 5*(c/d)"]) {
      const b = montarBonita(texto, "pt-BR")
      for (const f of b.filas) for (const p of f.pecas) {
        expect(p.de).toBeGreaterThanOrEqual(f.de)
        expect(p.ate).toBeLessThanOrEqual(f.ate)
        if (p.t === "letra" && p.estilo !== "espaco" && !["", "·", "×", "−", "\u2002"].includes(p.mostra)) expect(texto.slice(p.de, p.ate)).toBe(p.mostra)
      }
    }
  })
})

describe("digitar como no Excel dá a mesma conta do Excel", () => {
  it.each([
    "5*q*L^4/(384*E*I)", "a/b*c", "100/2*5", "a/b+c", "x^2+1", "x^(n+1)*2", "(a+b)/(c-d)", "raiz(a^2+b^2)", "(-b+raiz(b^2-4*a*c))/(2*a)", "2*(a+b)*3",
    "soma(a; b)", "se(a>b; 1; 2)", "R$ 9,80/kg*25 kg", "22/12/2026+45 dias", "60 km/h*2 h", "a/raiz(b)", "abs(a-b)", "e^-x", "a/b/c", "((a+b)*c)/d", "Preço do aço = R$ 9,80/kg", "350-15%", "sigma = M*(h/2)/I em MPa", "2*(a/b)+1", "(a/b)*(c/d)", "x/(a/b)",
  ])("%s", (texto) => expect(teclar(texto).texto).toBe(texto))

  it("em inglês também", () => expect(teclar("sqrt(a^2+b^2)/1.5", canetaEm(""), "en").texto).toBe("sqrt(a^2+b^2)/1.5"))

  it("a raiz se abre sozinha ao acabar de escrever o nome dela", () => {
    expect(comCursor(teclar("2*raiz"))).toBe("2*raiz(‸)")
    expect(teclar("2*raiz9").texto).toBe("2*raiz(9)")
    expect(comCursor(teclar("raiz(9)+1"))).toBe("raiz(9)+1‸")
    // Num nome comprido, continua sendo o nome.
    expect(teclar("Taxa raiz").texto).toBe("Taxa raiz")
  })
  it("dois asteriscos elevam, para quem tem o ^ como tecla de acento", () => expect(teclar("x**2+1").texto).toBe("x^2+1"))
  it("a tecla de acento manda duas letras de uma vez", () => expect(digitar(teclar("x"), "^2", "pt-BR").texto).toBe("x^2"))
})

describe("montar pelo desenho", () => {
  it("a barra põe o termo todo em cima e o cursor embaixo", () => {
    const c = teclar("5*q*L^4/")
    expect(desenho(c.texto)).toBe("[5·q·L^{4}|▯]")
    expect(parte(c)).toBe("baixo")
  })
  it("quem volta para uma parte e põe um sinal nela fica nela", () => {
    // ← entra no fim do que está embaixo; o + que se digita ali não sai da fração.
    expect(teclar("a/b→←+c").texto).toBe("a/(b+c)")
    expect(teclar("a/b↑+c").texto).toBe("(a+c)/b")
    expect(teclar("x^2→←+1").texto).toBe("x^(2+1)")
  })
  it("a seta sai da fração, e o que se escreve ali multiplica", () => {
    expect(teclar("a/b→c").texto).toBe("a/b*c")
    expect(teclar("a/b→+c").texto).toBe("a/b+c")
    expect(teclar("(a+b)c").texto).toBe("(a+b)*c")
    expect(teclar("x^2→y").texto).toBe("x^2*y")
  })
  it("Tab vai de cima para baixo e depois para fora", () => {
    const c = porModelo(canetaEm(""), "fracao", "pt-BR")
    expect(parte(c)).toBe("cima")
    expect(teclar("a+b⇥c+d⇥+1", c).texto).toBe("(a+b)/(c+d)+1")
  })
  it("as setas andam pelo desenho sem parar nos parênteses escondidos", () => {
    let c: Caneta | null = canetaEm("(a+b)/(c)", 0, 9)
    const caminho: string[] = []
    while (c) { caminho.push(comCursor(c)); c = andar(c, "direita", "pt-BR") }
    expect(caminho).toEqual(["‸(a+b)/(c)", "(‸a+b)/(c)", "(a‸+b)/(c)", "(a+‸b)/(c)", "(a+b‸)/(c)", "(a+b)/(‸c)", "(a+b)/(c‸)", "(a+b)/(c)‸"])
    let v: Caneta | null = canetaEm("(a+b)/(c)")
    const volta: string[] = []
    while (v) { volta.push(comCursor(v)); v = andar(v, "esquerda", "pt-BR") }
    expect(volta.reverse()).toEqual(caminho)
  })
  it("os parênteses de uma fração sozinha não aparecem nem param o cursor", () => {
    let c: Caneta | null = canetaEm("5*(a/b)", 0)
    const caminho: string[] = []
    while (c) { caminho.push(`${comCursor(c)} ${parte(c)}`); c = andar(c, "direita", "pt-BR") }
    expect(caminho).toEqual(["‸5*(a/b) linha", "5‸*(a/b) linha", "5*‸(a/b) linha", "5*(‸a/b) cima", "5*(a‸/b) cima", "5*(a/‸b) baixo", "5*(a/b‸) baixo", "5*(a/b)‸ linha"])
  })
  it("para cima e para baixo trocam de parte", () => {
    expect(parte(teclar("a/(b+c)←←↑"))).toBe("cima")
    expect(parte(teclar("a/b→↑"))).toBe("cima")
    expect(parte(teclar("a/b→↓"))).toBe("baixo")
    expect(parte(teclar("x^2→↑"))).toBe("expoente")
    expect(andar(canetaEm("a+b"), "cima", "pt-BR")).toBeNull()
  })

  it.each<[Modelo, string, string]>([
    ["fracao", "", "(‸)/()"], ["fracao", "5", "5/(‸)"], ["fracao", "5*", "5*((‸)/())"], ["fracao", "a+", "a+(‸)/()"], ["fracao", "a/b", "a/(b/(‸))"],
    ["quadrado", "x", "x^2‸"], ["quadrado", "", "(‸)^2"], ["expoente", "x", "x^(‸)"], ["raiz", "", "raiz(‸)"], ["raiz", "5", "5*raiz(‸)"], ["raiz", "a/b", "a/(b*raiz(‸))"],
    ["parenteses", "2*", "2*(‸)"], ["modulo", "", "abs(‸)"],
  ])("botão %s depois de «%s»", (modelo, antes, esperado) => expect(comCursor(porModelo(teclar(antes), modelo, "pt-BR"))).toBe(esperado))

  it("o botão envolve o que está selecionado", () => {
    const c: Caneta = { ...canetaEm("a+b", 0), ate: 3 }
    expect(porModelo(c, "fracao", "pt-BR").texto).toBe("(a+b)/()")
    expect(porModelo(c, "raiz", "pt-BR").texto).toBe("raiz(a+b)")
    expect(porModelo(c, "quadrado", "pt-BR").texto).toBe("(a+b)^2")
    expect(digitar(c, "/", "pt-BR").texto).toBe("(a+b)/()")
    expect(digitar(c, "x", "pt-BR").texto).toBe("x")
  })
  it("depois do quadrado, a conta continua na linha", () => expect(teclar("+1", porModelo(teclar("x"), "quadrado", "pt-BR")).texto).toBe("x^2+1"))
  it("a fração do botão fica ao lado do que vem antes do vezes", () => {
    const c = teclar("a⇥b", porModelo(teclar("5*"), "fracao", "pt-BR"))
    expect(desenho(c.texto)).toBe("5·[a|b]")
  })
  it("no meio da conta, a barra abre um lugar vazio em vez de engolir o resto", () => {
    expect(comCursor(teclar("/", canetaEm("a+b", 1)))).toBe("a/(‸)+b")
    expect(comCursor(teclar("(", canetaEm("2*a+b", 2)))).toBe("2*(‸a+b)")
    expect(teclar(")", canetaEm("2*(a+b)", 4)).texto).toBe("2*(a)+b")
  })
})

describe("apagar", () => {
  it("desfaz o que as teclas fizeram, na ordem", () => {
    expect(teclar("a/⌫").texto).toBe("a")
    expect(teclar("x^⌫").texto).toBe("x")
    expect(teclar("2*raiz⌫").texto).toBe("2*")
    expect(teclar("(⌫").texto).toBe("")
    expect(porModelo(canetaEm(""), "fracao", "pt-BR").texto).toBe("()/()")
    expect(apagar(porModelo(canetaEm(""), "fracao", "pt-BR"), "antes", "pt-BR").texto).toBe("")
  })
  it("encostado numa fração, entra nela em vez de sumir com ela", () => {
    const c = teclar("a/(b+c)⌫")
    expect([c.texto, parte(c)]).toEqual(["a/(b+c)", "baixo"])
    expect(teclar("a/(b+c)⌫⌫⌫⌫⌫").texto).toBe("a")
  })
  it("no começo da raiz, solta o que está dentro sem mudar a conta em volta", () => {
    expect(apagar(canetaEm("2*raiz(a+b)", 7), "antes", "pt-BR").texto).toBe("2*(a+b)")
    expect(apagar(canetaEm("raiz(9)", 5), "antes", "pt-BR").texto).toBe("9")
    expect(apagar(canetaEm("(a+b)", 1), "antes", "pt-BR").texto).toBe("a+b")
  })
  it("Delete vai para a frente", () => {
    expect(teclar("⌦", canetaEm("a+b", 1)).texto).toBe("ab")
    expect(parte(teclar("⌦", canetaEm("5+(a+b)/c", 2, 9)))).toBe("cima")
  })
})

it("a seleção pega a fração inteira", () => {
  const b = montarBonita("5+a/(b+c)*2", "pt-BR")
  expect(arrumarSelecao(b, 1, 4)).toEqual([1, 9])
  expect(arrumarSelecao(b, 5, 8)).toEqual([5, 8])
})

it("o que se monta pelos botões calcula igual ao que se digita", () => {
  const botoes = teclar("a^2→+b^2", porModelo(teclar("c = "), "raiz", "pt-BR")).texto, contas = ["a = 3 m", "b = 4 m", botoes].map((t, i) => ({ id: String(i), texto: guardarLinha(t, "pt-BR") }))
  const c = calcular(contas, []).contas.get("2")!
  expect(emTexto(c.valor, c.u, c.tipo, "pt-BR")).toBe("5 m")
})
