import { expect, test } from "@playwright/test"

import { irParaTela } from "./ajudas"

test.use({ locale: "en-GB" })

test("usa o navegador, muda a plataforma inteira e guarda a preferência sem recarregar", async ({ page, request }) => {
  const nome = `Projeto idioma ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)

  await page.goto("/#overview")
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible()
  await page.getByRole("button", { name: new RegExp(nome) }).click()
  await page.getByRole("button", { name: /^Switch area/ }).click()
  await page.getByRole("menuitem", { name: "Documentation", exact: true }).click()
  await expect(page.getByText("The project has no documents yet.", { exact: true })).toBeVisible()

  await page.keyboard.press("Control+k")
  const busca = page.getByRole("dialog", { name: "Find tools" })
  await busca.getByRole("searchbox").fill("enrugamento da alma")
  await expect(busca.getByRole("listitem")).toHaveCount(1)
  await expect(busca.getByRole("listitem")).toContainText("Concentrated web forces")
  await expect(busca.getByRole("listitem")).toContainText("Steel structures")
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: "Settings", exact: true }).click()
  const seletor = page.getByRole("combobox", { name: "Language", exact: true })
  await expect(seletor).toHaveValue("navegador")
  await seletor.selectOption("pt-BR")
  await expect(page.getByRole("combobox", { name: "Idioma", exact: true })).toHaveValue("pt-BR")
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR")
  await irParaTela(page, "Documentação")
  await expect(page.getByText("O projeto ainda não tem documentos.", { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR")
  await page.getByRole("button", { name: "Configurações", exact: true }).click()
  await page.getByRole("combobox", { name: "Idioma", exact: true }).selectOption("navegador")
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(page.getByRole("combobox", { name: "Language", exact: true })).toHaveValue("navegador")
})

test("traduz o erro pelo código e preserva os diagnósticos técnicos livres", async ({ page }) => {
  await page.route("**/api/v1/projects", async (rota) => {
    await rota.fulfill({ status: 404, json: {
      codigo: "projeto_nao_encontrado",
      mensagem: "Texto de diagnóstico alternativo em português.",
      detail: "Texto de diagnóstico alternativo em português.",
      parametros: {},
    } })
  })
  await page.goto("/#overview")
  await expect(page.getByText("The API did not respond. Project not found.", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("combobox", { name: "Language", exact: true }).selectOption("pt-BR")
  await irParaTela(page, "Projetos")
  await expect(page.getByText(/Texto de diagnóstico alternativo em português\./)).toBeVisible()

  await page.unroute("**/api/v1/projects")
  await page.route("**/api/v1/projects", async (rota) => {
    await rota.fulfill({ status: 422, json: {
      codigo: "mensagem_da_operacao",
      mensagem: "Resultado do núcleo em português.",
      detail: "Resultado do núcleo em português.",
      parametros: {},
    } })
  })
  await page.getByRole("button", { name: "Configurações", exact: true }).click()
  await page.getByRole("combobox", { name: "Idioma", exact: true }).selectOption("en")
  await page.reload()
  await page.getByRole("navigation", { name: "Global navigation" }).getByRole("button", { name: /^Switch area/ }).click()
  await page.getByRole("menuitem", { name: "Projects", exact: true }).click()
  await expect(page.getByText("The API did not respond. Resultado do núcleo em português.", { exact: true })).toBeVisible()
})

test.describe("navegador em um idioma sem catálogo", () => {
  test.use({ locale: "fr-FR" })
  test("carrega pt-BR como idioma padrão", async ({ page }) => {
    await page.goto("/#overview")
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR")
    await expect(page.getByRole("heading", { name: "Projetos", exact: true })).toBeVisible()
  })
})
