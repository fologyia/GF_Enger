import { beforeEach, describe, expect, it, vi } from "vitest"

const respostas: object[] = []
const pedidos: { geometrias: string[] }[] = []

vi.mock("@/modules/plataforma/projeto-consultas", () => ({
  pedido: vi.fn(async (_rota: string, _metodo: string, corpo: { geometrias: string[] }) => {
    pedidos.push(corpo)
    return respostas.shift()
  }),
}))

const { pedirCampo } = await import("@/modules/analises/fea/modelo")

const forma = { vertices: "V", triangulos: "T", faces: "F", contorno: "C", nomes_das_faces: ["Raiz"] }
const vazia = { vertices: "", triangulos: "", faces: "", contorno: "", nomes_das_faces: [] }

describe("forma do 3D guardada na tela", () => {
  beforeEach(() => { respostas.length = 0; pedidos.length = 0 })

  it("guarda a forma recebida e a usa quando o servidor não a manda de novo", async () => {
    respostas.push({ geometria: "g1", geometria_repetida: false, valores: "a", ...forma })
    expect(await pedirCampo({ etapa: 1 })).toMatchObject({ valores: "a", ...forma })
    respostas.push({ geometria: "g1", geometria_repetida: true, valores: "b", ...vazia })
    expect(await pedirCampo({ etapa: 2 })).toMatchObject({ valores: "b", geometria_repetida: false, ...forma })
    expect(pedidos.map((p) => p.geometrias)).toEqual([[], ["g1"]])
  })

  it("pede de novo com a forma quando ela não está mais guardada", async () => {
    respostas.push({ geometria: "outra", geometria_repetida: true, valores: "c", ...vazia },
      { geometria: "outra", geometria_repetida: false, valores: "c", ...forma })
    expect(await pedirCampo({ etapa: 3 })).toMatchObject({ valores: "c", ...forma })
    expect(pedidos.at(-1)!.geometrias).toEqual([])
  })
})
