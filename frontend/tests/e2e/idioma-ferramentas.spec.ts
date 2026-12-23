import { expect, test, type Page } from "@playwright/test"

test.use({ locale: "en-GB" })

async function abrir(page: Page, termo: string, titulo = termo) {
  await page.keyboard.press("Control+k")
  const busca = page.getByRole("dialog", { name: "Find tools" })
  await busca.getByRole("searchbox").fill(termo)
  await busca.getByRole("button", { name: new RegExp(titulo, "i") }).click({ timeout: 10_000 })
}

test("abre Variáveis, Seção, Estruturas, Análise e Montador em inglês", async ({ page, request }) => {
  const nome = "L2 " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: nome }).first().click()
  await abrir(page, "Project variables")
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
  await expect(page.getByText("No section", { exact: true })).toBeVisible()

  await abrir(page, "portico plano", "Structures")
  await page.getByTestId("novo-conjunto").click()
  await expect(page.getByRole("tab", { name: "Build" })).toBeVisible()
  await expect(page.getByRole("tab", { name: "Forces" })).toBeVisible()
  await expect(page.getByRole("tablist", { name: "Load cases" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Report", exact: true })).toBeVisible()

  await abrir(page, "Drawing analysis")
  await page.getByRole("button", { name: "New drawing analysis" }).click()
  await expect(page.getByRole("button", { name: "Open background" })).toBeVisible()
  await expect(page.getByRole("complementary", { name: "Analysis marks" })).toBeVisible()
  const prancheta = page.getByRole("toolbar", { name: "Drawing analysis tools" })
  await expect(prancheta.getByRole("button", { name: "Measure", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Save analysis" })).toBeDisabled()

  await page.getByRole("button", { name: "New assembly", exact: true }).click()
  await page.getByRole("dialog", { name: "New assembly" }).getByRole("button", { name: /^Mechanical/ }).click()
  await expect(page.getByRole("combobox", { name: "Assembly template" })).toBeVisible()
  await expect(page.getByRole("group", { name: "Block detail" }).getByRole("button", { name: "Expanded" })).toBeVisible()
  await page.getByRole("button", { name: "Variable", exact: true }).click()
  await expect(page.getByText("New project variable", { exact: true })).toBeVisible()
})
