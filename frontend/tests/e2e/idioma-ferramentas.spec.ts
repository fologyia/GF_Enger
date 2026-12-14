import { expect, test, type Page } from "@playwright/test"

test.use({ locale: "en-GB" })

async function abrir(page: Page, termo: string) {
  await page.keyboard.press("Control+k")
  const busca = page.getByRole("dialog", { name: "Find tools" })
  await busca.getByRole("searchbox").fill(termo)
  await busca.getByRole("button", { name: new RegExp(termo, "i") }).first().click()
}

test("abre e usa Variáveis, Seção, Estruturas e Análise com a interface em inglês", async ({ page, request }) => {
  const nome = "L2 " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/")
  await page.getByRole("button", { name: nome }).first().click()
  await abrir(page, "Variables")
  await expect(page.getByRole("button", { name: "Start with an example" })).toBeVisible()
  await page.getByRole("button", { name: "Empty table" }).click()
  await expect(page.getByRole("table", { name: "Project variables" })).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Variable 1 name" })).toBeVisible()

  await abrir(page, "Draw cross-section")
  await page.getByTestId("nova-secao").click()
  await expect(page.getByRole("tab", { name: "Geometry" })).toBeVisible()
  await page.getByRole("tab", { name: "Properties" }).click()
  await expect(page.getByText("No properties", { exact: true })).toBeVisible()
  await page.getByRole("tab", { name: "Report", exact: true }).click()
  await expect(page.getByRole("button", { name: "Generate Word" })).toBeVisible()

  await abrir(page, "Structures")
  await page.getByTestId("novo-conjunto").click()
  await expect(page.getByRole("tab", { name: "Build" })).toBeVisible()
  await expect(page.getByRole("tab", { name: "Forces" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Report", exact: true })).toBeVisible()

  await abrir(page, "Drawing analysis")
  await page.getByRole("button", { name: "New drawing analysis" }).click()
  await expect(page.getByRole("button", { name: "Open background" })).toBeVisible()
  await expect(page.getByRole("complementary", { name: "Analysis marks" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Save analysis" })).toBeDisabled()
})
