import { expect, test, type Page } from "@playwright/test"

async function abrirTanques(page: Page) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Tanques e linhas")
  await busca.getByRole("button", { name: /Tanques e linhas no tempo/ }).click()
}

test("Tanques e linhas: as quatro abas do exemplo, os vasos e o cálculo no projeto", async ({ page, request }) => {
  test.setTimeout(120_000)
  const nome = `Caixa d'água ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrirTanques(page)

  // O tanque do original: 2 m de diâmetro, 2,5 m de água, furo de 50 mm no fundo.
  const resultado = page.getByTestId("resultado-dos-tanques")
  await expect(resultado).toContainText("Esvazia em", { timeout: 30_000 })
  await expect(resultado).toContainText("30,6 min")
  await expect(page.getByTestId("tocador-dos-tanques")).toBeAttached()

  // Vasos comunicantes: o segundo tanque aparece e a conta passa a igualar os níveis.
  await page.getByRole("combobox", { name: "Saída" }).selectOption("vasos")
  await expect(page.getByText("Tanque 2 (cilíndrico vertical)")).toBeVisible()
  await expect(resultado).toContainText("15,8 min", { timeout: 30_000 })
  await expect(resultado).toContainText("1,708 m")

  await page.getByRole("tab", { name: "Tanque: temperatura" }).click()
  await expect(resultado).toContainText("Termostato segura em", { timeout: 30_000 })
  await expect(resultado).toContainText("3,16 h")

  await page.getByRole("tab", { name: "Partida da linha" }).click()
  await expect(resultado).toContainText("16,86 L/s", { timeout: 30_000 })

  // A água quente com a pergunta e o prazo: vira uma verificação.
  await page.getByRole("tab", { name: "Água quente chegando" }).click()
  await page.getByRole("spinbutton", { name: "Temperatura na saída (°C)" }).fill("50")
  await page.getByRole("spinbutton", { name: "Prazo (opcional)" }).fill("5")
  await expect(resultado).toContainText("4,33 min", { timeout: 30_000 })
  await expect(resultado).toContainText("26,0 L")
  await expect(resultado.getByRole("table")).toBeVisible()

  // Gravar, registrar a aba aberta e baixar o Word.
  await page.getByRole("textbox", { name: "Nome" }).first().fill("Chuveiro do vestiário")
  await page.getByRole("button", { name: "Gravar", exact: true }).click()
  await expect(page.getByText("Gravado como versão 1.")).toBeVisible()
  await page.getByRole("button", { name: "Registrar no projeto ativo" }).click()
  await expect(page.getByText("Registrado (versão 1).")).toBeVisible()
  const word = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial em Word", exact: true }).click()
  expect((await word).suggestedFilename()).toBe("memorial-tanques-e-linhas.docx")

  // Reabrir traz o cálculo gravado, na aba do tubo.
  await abrirTanques(page)
  await expect(page.getByRole("combobox", { name: "Cálculo" })).toContainText("Chuveiro do vestiário")
  await expect(page.getByRole("tab", { name: "Água quente chegando" })).toHaveAttribute("aria-selected", "true")
})

test("Tanques e linhas: nível acima da altura dá o erro do original", async ({ page }) => {
  await page.goto("/#overview")
  await abrirTanques(page)
  await page.getByRole("spinbutton", { name: "Nível inicial (m)" }).fill("5")
  await expect(page.getByTestId("resultado-dos-tanques").getByRole("alert"))
    .toHaveText("O nível inicial precisa ficar entre 0 e 3,00 m.", { timeout: 30_000 })
})
