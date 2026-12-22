import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("confere o uso de ciclos informados e os gráficos de incêndio com exportação", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Fadiga da estrutura")
  await page.getByLabel("Número total de ciclos", { exact: true }).fill("60000")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await page.getByRole("tab", { name: /Tabelas/ }).click()
  await expect(page.getByText("60.000", { exact: true }).first()).toBeVisible()
  await expect(page.locator('img[src^="data:image/png"]').first()).toBeVisible()
  await abrir(page, "Estrutura em incêndio")
  await page.getByRole("combobox", { name: "Proteção", exact: true }).selectOption({ label: "Sem proteção" })
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.locator('img[src^="data:image/png"]')).toHaveCount(2)
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Baixar Word", exact: true }).click()
  expect((await download).suggestedFilename()).toBe("incendio.docx")
})
