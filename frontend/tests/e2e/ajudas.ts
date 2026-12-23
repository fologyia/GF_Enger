/** Caminhos que muitos testes fazem: a troca de área na barra do alto e o módulo dentro dela. */
import type { Page } from "@playwright/test"

const AREA_DO_MODULO = {
  metalica: "estruturas_metalicas", estruturas: "estruturas_metalicas", cargas: "estruturas_metalicas", modelo: "estruturas_metalicas",
  analises: "estruturas_metalicas", maquinas: "maquinas", calculo: "maquinas", fluidos: "fluidos_termica", termica: "fluidos_termica",
  formulas: "formulas", pecas: "pecas",
} as const

export async function irParaArea(page: Page, area: string) {
  await page.getByTestId("trocar-area").click()
  await page.getByTestId(`ir-para-${area}`).click()
}

/** Projetos, Bibliotecas e Documentação servem a todas as áreas e ficam no mesmo menu. */
export async function irParaTela(page: Page, nome: "Projetos" | "Bibliotecas" | "Documentação") {
  await page.getByTestId("trocar-area").click()
  await page.getByRole("menuitem", { name: nome, exact: true }).click()
}

/** Abre um módulo pela área dele e pelo trilho da esquerda. */
export async function abrirModulo(page: Page, id: keyof typeof AREA_DO_MODULO) {
  await irParaArea(page, AREA_DO_MODULO[id])
  await page.getByTestId(`modulo-${id}`).click()
}
