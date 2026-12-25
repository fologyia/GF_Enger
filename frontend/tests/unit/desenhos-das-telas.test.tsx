import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { DesenhoDoModelo, MODELOS_COM_DESENHO } from "@/modules/formula-studio/desenhosDosModelos"
import { ASSUNTOS, PROPRIA } from "@/modules/formula-studio/modelosPorAssunto"
import { ContencaoDesenhada } from "@/modules/metalica/ContencaoDesenhada"
import { centrosDosParafusos, JuntaMecanica } from "@/modules/metalica/JuntaMecanica"

const QUEBRADO = /NaN|Infinity|undefined/

describe("desenhos dos modelos prontos", () => {
  it("todo modelo com assunto tem o desenho dele, e nenhum quebra", () => {
    for (const nome of [...Object.values(ASSUNTOS).flat(), PROPRIA]) expect(MODELOS_COM_DESENHO, nome).toContain(nome)
    for (const nome of [...MODELOS_COM_DESENHO, "um modelo novo do motor"]) {
      const svg = renderToStaticMarkup(<DesenhoDoModelo nome={nome} />)
      expect(svg, nome).toContain("<svg")
      expect(svg, nome).not.toMatch(QUEBRADO)
    }
  })
})

describe("junta mecânica", () => {
  it("põe os parafusos no círculo, começando à direita, ou nas coordenadas digitadas", () => {
    const quatro = centrosDosParafusos({ numero_parafusos: 4, diametro_circulo_mm: 100, coordenadas_mm: [] }).map((p) => p.map(Math.round))
    expect(quatro).toEqual([[50, -0], [0, -50], [-50, -0], [-0, 50]].map((p) => p.map((v) => expect.closeTo(v, 5))))
    expect(centrosDosParafusos({ numero_parafusos: 4, coordenadas_mm: [[-40, 0], [40, 10]] })).toEqual([[-40, 0], [40, 10]])
  })
  it("aguenta campo vazio, zero e valor enorme", () => {
    for (const v of [undefined, null, 0, -3, 1e9, 1e-6]) {
      expect(renderToStaticMarkup(<JuntaMecanica entrada={{ numero_parafusos: v, diametro_circulo_mm: v, espessura_chapa_mm: v, diametro_furo_mm: v,
        distancia_centro_borda_mm: v, carga_axial_kN: v, carga_cortante_kN: v, rosca: v }} />), String(v)).not.toMatch(QUEBRADO)
    }
  })
})

describe("contenção lateral", () => {
  it("desenha os quatro casos com qualquer valor", () => {
    for (const caso of ["pilar", "translacao", "torcao", "continua"] as const) {
      for (const v of [undefined, null, 0, 50, 1e9]) {
        expect(renderToStaticMarkup(<ContencaoDesenhada caso={caso} entrada={{ n: v, L_b: v, angulo: v, N_Sd: v, M_Sd: v, t_st: v, par_de_enrijecedores: !!v }} />), `${caso} ${v}`)
          .not.toMatch(QUEBRADO)
      }
    }
  })
})
