import { expect, test } from "@playwright/test"

test("calcula o pórtico e mostra a deformada e os esforços", async ({ page }) => {
  await page.goto("/#overview")
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Barras, treliças e pórticos")
  await busca.getByRole("button", { name: /Barras, treliças e pórticos/ }).click()
  await page.getByRole("combobox", { name: "Modo de cálculo" }).selectOption("portico")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  const figura = page.getByRole("img", { name: "Forma original e deformada" })
  await expect(figura).toBeVisible()
  await expect.poll(() => figura.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  // As tabelas ficam na aba de baixo.
  await page.getByRole("tab", { name: /Tabelas/ }).click()
  await expect(page.getByRole("heading", { name: "Esforços dos elementos" })).toBeVisible()
})

test("calcula e guarda uma monovia com memorial próprio", async ({ page, request }) => {
  const nome = "Projeto de monovia " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Viga de monovia")
  await busca.getByRole("button", { name: /Viga de monovia/ }).click()
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.getByRole("region", { name: "Resultados", exact: true })).toBeVisible()
  await page.getByLabel("Nome do documento").fill("Monovia A")
  await page.getByRole("button", { name: "Salvar verificação", exact: true }).click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial separado", exact: true }).click()
  expect((await download).suggestedFilename()).toBe("memorial-do-componente.docx")
})

test("edita a altura da alma direto na seção da terça e baixa o PDF", async ({ page }) => {
  await page.goto("/#overview")
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Terças e travessas")
  await busca.getByText("Terças e travessas", { exact: true }).click()
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  const cota = page.getByRole("button", { name: /Editar Altura da alma.*200 mm/ })
  await cota.click()
  const edicao = page.getByRole("dialog", { name: "Altura da alma b_w (mm)" })
  await edicao.getByRole("spinbutton").fill("225")
  await edicao.getByRole("spinbutton").press("Enter")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.getByRole("button", { name: /Editar Altura da alma.*225 mm/ })).toBeVisible()
  const [pdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Memorial em PDF", exact: true }).click(),
  ])
  expect(pdf.suggestedFilename()).toBe("memorial_terca.pdf")
  expect(await pdf.failure()).toBeNull()
})
