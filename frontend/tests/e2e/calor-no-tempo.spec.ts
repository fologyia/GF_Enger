import { expect, test, type Page } from "@playwright/test"

async function abrirCalor(page: Page) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Calor no tempo")
  await busca.getByRole("button", { name: /Calor no tempo/ }).click()
}

test("Calor no tempo: a peça do exemplo, a pergunta com prazo, a seção e o cálculo no projeto", async ({ page, request }) => {
  test.setTimeout(120_000)
  const nome = `Forno ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrirCalor(page)

  // O cilindro maciço do original: aço carbono, 100 mm, ar a 150 °C com h = 500.
  const resultado = page.getByTestId("resultado-do-calor")
  await expect(resultado).toContainText("17,4 min", { timeout: 30_000 })
  await expect(resultado).toContainText("149,4 °C")
  await expect(resultado).toContainText("Número de Biot: Bi = 0,207.")
  await expect(page.getByTestId("tocador-do-calor")).toBeAttached()

  // A esfera, com o centro a 100 °C em até 10 min: vira uma verificação.
  await page.getByRole("combobox", { name: "Forma" }).selectOption("esfera")
  await page.getByRole("spinbutton", { name: "Temperatura a alcançar (°C)" }).fill("100")
  await page.getByRole("spinbutton", { name: "Prazo (opcional)" }).fill("10")
  await expect(resultado).toContainText("Centro a 100,0 °C", { timeout: 30_000 })
  await expect(resultado).toContainText("2,2 min")
  await expect(resultado.getByRole("table")).toBeVisible()

  // A seção desenhada: o tubo redondo do original, com o fluido quente por dentro.
  await page.getByRole("tab", { name: "Seção desenhada" }).click()
  await expect(resultado).toContainText("120,2 s", { timeout: 30_000 })
  await expect(resultado).toContainText("Grade de 880 células")

  // Gravar, registrar a aba aberta e baixar o Word.
  await page.getByRole("textbox", { name: "Nome" }).first().fill("Tubo de vapor")
  await page.getByRole("button", { name: "Gravar", exact: true }).click()
  await expect(page.getByText("Gravado como versão 1.")).toBeVisible()
  await page.getByRole("button", { name: "Registrar a aba aberta no projeto" }).click()
  await expect(page.getByText("Registrado no projeto (versão 1).")).toBeVisible()
  const word = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial em Word", exact: true }).click()
  expect((await word).suggestedFilename()).toBe("memorial-calor-no-tempo.docx")

  // Reabrir traz o cálculo gravado, na aba da seção.
  await abrirCalor(page)
  await expect(page.getByRole("combobox", { name: "Cálculo" })).toContainText("Tubo de vapor")
  await expect(page.getByRole("tab", { name: "Seção desenhada" })).toHaveAttribute("aria-selected", "true")
})

test("Calor no tempo: um tubo de parede que não cabe dá o erro do original", async ({ page }) => {
  await page.goto("/#overview")
  await abrirCalor(page)
  await page.getByRole("tab", { name: "Seção desenhada" }).click()
  await page.getByRole("spinbutton", { name: "Parede (mm)" }).fill("90")
  await expect(page.getByTestId("resultado-do-calor").getByRole("alert")).toHaveText("A parede não cabe nesse diâmetro.",
    { timeout: 30_000 })
})
