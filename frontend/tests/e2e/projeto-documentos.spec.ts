import { expect, test, type Page } from "@playwright/test"

async function abrirFerramenta(page: Page, nome: string) {
  await page.keyboard.press("Control+k")
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("a base técnica muda o resultado vinculado e a revisão aparece na carteira", async ({ page, request }) => {
  const nome = "Passarela / frente B"
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrirFerramenta(page, "Base técnica do projeto")
  await page.getByRole("combobox", { name: "Critério do cliente", exact: true }).selectOption("anglo")
  await expect(page.getByLabel("Local", { exact: true })).toHaveValue("Conceição do Mato Dentro-MG")
  await page.getByRole("button", { name: "Gravar base técnica" }).click()
  await expect(page.getByText("Valores usados no projeto")).toBeVisible()
  await expect(page.getByRole("img", { name: "Pressão do vento por altura" })).toBeVisible()

  await abrirFerramenta(page, "Painel industrial")
  await page.getByRole("button", { name: "Vínculos e execução", exact: true }).click()
  await page.getByLabel("Título do item").fill("Limite da passarela")
  await page.getByRole("button", { name: "Criar verificação" }).click()
  await expect(page.getByRole("strong").filter({ hasText: "Limite da passarela" })).toBeVisible()
  await page.getByRole("button", { name: "Executar", exact: true }).click()
  await expect(page.getByText(/δ ≤ 15 mm/)).toBeVisible()
  await page.getByTestId("registrar-no-projeto").click()
  await expect(page.getByRole("button", { name: "Memorial separado" })).toBeEnabled()

  await abrirFerramenta(page, "Base técnica do projeto")
  await page.getByRole("combobox", { name: "Critério do cliente", exact: true }).selectOption("nenhum")
  await page.getByRole("combobox", { name: "Tipo de estrutura", exact: true }).selectOption({ label: "NBR — galpão ou edificação de um pavimento" })
  await page.getByRole("button", { name: "Gravar base técnica" }).click()
  await expect(page.getByText(/δ ≤ H\/300/)).toBeVisible()
  await abrirFerramenta(page, "Painel industrial")
  await page.getByRole("button", { name: "Vínculos e execução", exact: true }).click()
  await expect(page.getByText("Desatualizado", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Executar", exact: true }).click()
  await expect(page.getByText(/δ ≤ 20 mm/)).toBeVisible()

  await abrirFerramenta(page, "Gestão de projetos")
  await page.getByRole("button", { name: "Revisões", exact: true }).click()
  await page.getByLabel("Motivo", { exact: true }).fill("Base de emissão")
  await page.getByRole("button", { name: "Gravar revisão", exact: true }).click()
  await expect(page.getByRole("row", { name: /Base de emissão/ })).toBeVisible()
})

test("registra um cálculo de fornecedor e baixa seu memorial separado", async ({ page, request }) => {
  const nome = "Fornecimento / frente B"
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrirFerramenta(page, "Cálculos manuais ou externos")
  await page.getByLabel("Título do cálculo", { exact: true }).fill("Nota de cálculo 041")
  await page.getByLabel("Documento de origem", { exact: true }).fill("Relatório do fornecedor")
  await page.getByRole("combobox", { name: "Situação", exact: true }).selectOption("Informado")
  await page.getByRole("button", { name: "Salvar cálculo externo", exact: true }).click()
  const registro = page.getByRole("article", { name: "Ficha do cálculo" })
  await expect(registro.getByRole("heading", { name: "Nota de cálculo 041" })).toBeVisible()
  await registro.getByTestId("registrar-no-projeto").click()
  await expect(registro.getByRole("button", { name: "Memorial separado" })).toBeEnabled()
  const download = page.waitForEvent("download")
  await registro.getByRole("button", { name: "Memorial separado" }).click()
  expect((await download).suggestedFilename()).toMatch(/\.docx$/)
})
