import { beforeEach, describe, expect, it } from "vitest"

import { enderecoDe, lerEndereco } from "@/layouts/endereco"
import { quando } from "@/lib/quando"
import { AREAS, areaDoModulo, combina, maisUsados, modulosDaArea } from "@/modules/inicio/areas"
import type { ModuloDoCatalogo } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

const aba = { documentoId: "d1", projetoId: "p1", tipo: "formula", nome: "Eixo" } as const

describe("endereço de cada tela", () => {
  it("a entrada não tem nada depois do endereço, e as outras telas vão e voltam", () => {
    expect(enderecoDe({ modulo: "inicio", abas: [aba], abaAtiva: "d1" })).toBe("")
    for (const modulo of ["overview", "library", "area:maquinas", "ferramenta:metalica/viga_de_piso", "modulo:cargas"] as const) {
      expect(lerEndereco(enderecoDe({ modulo, abas: [], abaAtiva: null }))).toEqual({ modulo })
    }
  })
  it("a tela de documento leva o documento aberto", () => {
    expect(enderecoDe({ modulo: "formula", abas: [aba], abaAtiva: "d1" })).toBe("#formula:d1")
    expect(lerEndereco("#formula:d1")).toEqual({ modulo: "formula", documento: "d1" })
    // A aba ativa é de outra ferramenta: o endereço não a cita.
    expect(enderecoDe({ modulo: "drawing", abas: [aba], abaAtiva: "d1" })).toBe("#drawing")
  })
  it("a viga abre em Estruturas, com o endereço dela", () => {
    expect(enderecoDe({ modulo: "assembly", abas: [{ ...aba, tipo: "beam" }], abaAtiva: "d1" })).toBe("#assembly:d1")
  })
  it("o endereço de uma ferramenta que mudou de módulo abre no lugar novo", () => {
    expect(lerEndereco("#ferramenta:analises/resultados_solidworks")).toEqual({ modulo: "ferramenta:pecas/resultados_solidworks" })
    expect(lerEndereco("#area:pecas")).toEqual({ modulo: "area:pecas" })
  })
  it("endereço que não é de tela nenhuma volta para a entrada", () => {
    for (const texto of ["", "#", "#qualquer", "#area:inexistente", "#ferramenta:../x", "#javascript:alert(1)"]) expect(lerEndereco(texto)).toBeNull()
  })
})

describe("áreas de trabalho", () => {
  const modulo = (id: string, areas: string[], ordem = 0) => ({ id, areas, ordem }) as unknown as ModuloDoCatalogo
  const [estruturas, maquinas] = AREAS
  it("um módulo de duas áreas fica na que já estava aberta", () => {
    const analises = modulo("analises", ["estruturas_metalicas", "maquinas"])
    expect(areaDoModulo(analises, "maquinas")?.id).toBe("maquinas")
    expect(areaDoModulo(analises, "formulas")?.id).toBe("estruturas_metalicas")
    expect(areaDoModulo(modulo("plataforma", []), "maquinas")).toBeUndefined()
  })
  it("os módulos seguem a ordem da área, e um novo vai para o fim", () => {
    const catalogo = [modulo("analises", ["estruturas_metalicas"], 70), modulo("novo", ["estruturas_metalicas"], 5),
      modulo("metalica", ["estruturas_metalicas"], 50), modulo("fluidos", ["fluidos_termica"], 80)]
    expect(modulosDaArea(catalogo, estruturas!).map((m) => m.id)).toEqual(["metalica", "analises", "novo"])
    expect(modulosDaArea(catalogo, maquinas!)).toEqual([])
  })
  it("os mais usados vêm primeiro e os de sempre completam", () => {
    const itens = ["a", "b", "c", "d", "e"]
    const deSempre = ["a", "b", "c"]
    expect(maisUsados(itens, (i) => i, {}, deSempre, 3)).toEqual(["a", "b", "c"])
    expect(maisUsados(itens, (i) => i, { e: 5, b: 2 }, deSempre, 3)).toEqual(["e", "b", "a"])
    expect(maisUsados(itens, (i) => i, { d: 1 }, deSempre, 10)).toEqual(["d", "a", "b", "c"])
  })
  it("a busca não liga para acento, maiúscula nem ordem das palavras", () => {
    expect(combina("Mola helicoidal de compressão", "COMPRESSAO mola")).toBe(true)
    expect(combina("Mola helicoidal de compressão", "mola tração")).toBe(false)
    expect(combina("qualquer", "  ")).toBe(true)
  })
})

describe("quando", () => {
  const agora = new Date(2026, 11, 22, 14, 30)
  const em = (...p: [number, number, number, number?, number?]) => quando(new Date(...p), agora, "pt-BR")
  it("fala como gente: agora, há minutos, hoje, ontem e o dia", () => {
    expect(quando(new Date(agora.getTime() - 20_000), agora, "pt-BR")).toBe("agora")
    expect(quando(new Date(agora.getTime() - 12 * 60_000), agora, "pt-BR")).toMatch(/^há 12 min/)
    expect(em(2026, 11, 22, 9, 5)).toBe("hoje, 09:05")
    expect(em(2026, 11, 21, 17, 40)).toBe("ontem, 17:40")
    expect(em(2026, 11, 18)).toBe("18/12")
    expect(em(2025, 11, 18)).toBe("18/12/2025")
  })
  it("lê a hora do servidor com o fuso dela", () => {
    expect(quando("2026-12-22T17:29:50Z", new Date("2026-12-22T17:30:00Z"), "pt-BR")).toBe("agora")
  })
})

describe("estação", () => {
  beforeEach(() => useEstacao.setState({ modulo: "inicio", area: null, usos: {}, passoAPasso: true }))
  it("ir para uma área guarda a área e sai do passo a passo", () => {
    useEstacao.getState().irPara("area:maquinas")
    expect(useEstacao.getState()).toMatchObject({ modulo: "area:maquinas", area: "maquinas", passoAPasso: false })
  })
  it("conta quantas vezes cada ferramenta foi aberta", () => {
    const { contarUso } = useEstacao.getState()
    contarUso("formula")
    contarUso("formula")
    expect(useEstacao.getState().usos).toEqual({ formula: 2 })
  })
})
