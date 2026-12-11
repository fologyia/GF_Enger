import { Buffer } from "node:buffer"

import { expect, test } from "@playwright/test"

test("importa o desenho, analisa uma marca e reabre o documento do projeto", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Desenho E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Análise sobre desenho", exact: true }).click()
  await page.getByRole("button", { name: "Nova análise sobre desenho" }).click()
  const prancheta = page.getByTestId("prancheta-da-analise")
  await expect(prancheta).toBeVisible()

  const abrir = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Abrir fundo" }).click()
  await (await abrir).setFiles({
    name: "linha.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jE1sAAAAASUVORK5CYII=", "base64"),
  })
  await expect(page.getByText("linha.png", { exact: true })).toBeVisible()
  const svg = prancheta.getByLabel("Desenho com as marcas de análise")
  await expect(svg.locator("image")).toHaveCount(1)
  await prancheta.getByRole("button", { name: "Escala", exact: true }).click()
  await svg.click({ position: { x: 180, y: 230 } })
  await svg.click({ position: { x: 280, y: 230 } })
  await prancheta.getByRole("textbox", { name: "Valor da medida em mm" }).fill("50")
  await prancheta.getByRole("button", { name: "Pôr a escala" }).click()

  await prancheta.getByRole("button", { name: "Marcar", exact: true }).click()
  await svg.click({ position: { x: 230, y: 230 } })
  // "O que é isto?" abre na marca nova; fechada, a marca fica com a análise padrão.
  await expect(page.getByTestId("o-que-e-isto")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("o-que-e-isto")).toHaveCount(0)
  const resultado = page.getByTestId("resultado-da-marca")
  await expect(resultado).toHaveText("F_lig ≤ 25,2 kN")
  const nome = page.getByRole("textbox", { name: "Nome da marca" })
  await nome.fill("Pino superior")
  await nome.press("Tab")
  await page.getByRole("combobox", { name: "Modo" }).selectOption("conferir")
  await expect(resultado).toContainText("passou")

  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Word", exact: true }).click()
  expect((await download).suggestedFilename()).toBe("analise-sobre-desenho.docx")
  await page.getByRole("button", { name: "Salvar análise" }).click()
  await expect(page.getByText("Análise salva no projeto.")).toBeVisible()
  await page.reload()
  await expect(page.getByText("linha.png", { exact: true })).toBeVisible()
  await expect(svg.locator("image")).toHaveCount(1)
  await page.getByRole("button", { name: /Pino superior/ }).click()
  await expect(resultado).toContainText("passou")
})

test("abre a marca no Montador numa montagem nova com os mesmos números", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Desenho para o Montador ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Análise sobre desenho", exact: true }).click()
  await page.getByRole("button", { name: "Nova análise sobre desenho" }).click()
  const prancheta = page.getByTestId("prancheta-da-analise")
  const abrir = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Abrir fundo" }).click()
  await (await abrir).setFiles({
    name: "linha.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jE1sAAAAASUVORK5CYII=", "base64"),
  })
  const svg = prancheta.getByLabel("Desenho com as marcas de análise")
  await expect(svg.locator("image")).toHaveCount(1)
  await prancheta.getByRole("button", { name: "Marcar", exact: true }).click()
  await svg.click({ position: { x: 230, y: 230 } })
  await page.getByTestId("o-que-e-isto").getByRole("button", { name: "Fechar" }).click()
  await expect(page.getByTestId("resultado-da-marca")).toHaveText("F_lig ≤ 25,2 kN")

  await page.getByRole("button", { name: "Salvar análise" }).click()
  await expect(page.getByText("Análise salva no projeto.")).toBeVisible()

  await page.getByTestId("abrir-no-montador").click()
  await expect(page.getByTestId("modelo")).toHaveValue("Pino: força máxima")
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("25,2")
  await expect(page.getByRole("tab", { name: /^Montagem — Pino/ })).toBeVisible()

  // A volta: o diâmetro muda no Montador e a marca recebe os números.
  const diametro = page.getByTestId("valor-d_p")
  await diametro.fill("24")
  await diametro.press("Enter")
  await expect(page.getByTestId("quadro-de-condicoes")).not.toContainText("25,2")
  await page.getByTestId("voltar-ao-desenho").click()
  await expect(page.getByText(/^Os números voltaram para a marca /)).toBeVisible()
  await expect(page.getByTestId("prancheta-da-analise")).toBeVisible()
  await page.getByRole("button", { name: /^1 · / }).click()
  await expect(page.getByTestId("resultado-da-marca")).not.toHaveText("F_lig ≤ 25,2 kN")
  await expect(page.getByTestId("resultado-da-marca")).toContainText("F_lig ≤")
})
