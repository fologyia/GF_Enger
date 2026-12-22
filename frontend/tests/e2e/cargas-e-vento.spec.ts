import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("calcula a grade, registra o memorial e envia as ações ao plano", async ({ page, request }) => {
  const nome = `Plataforma de cargas ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Cargas do esqueleto")
  await page.getByRole("button", { name: "Calcular e salvar", exact: true }).click()
  await expect(page.getByText("Versão 1 salva no projeto.")).toBeVisible()
  await expect(page.locator("canvas").first()).toBeVisible()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  await page.getByRole("button", { name: "Enviar ao plano de cargas" }).click()
  await expect(page.getByText("Ações enviadas ao plano de cargas.")).toBeVisible()
  await abrir(page, "Plano de cargas")
  await expect(page.getByRole("tab", { name: "Combinações normativas", exact: true })).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Baixar plano-de-cargas.xlsx" }).click()
  expect((await download).suggestedFilename()).toBe("plano-de-cargas.xlsx")
})

test("alterna as zonas de pressão da edificação e consulta as reações do pórtico", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Vento em edificações")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.locator("canvas").first()).toBeVisible()
  await page.getByRole("combobox", { name: "Vista", exact: true }).selectOption({ index: 1 })
  await expect(page.getByRole("button", { name: "Calcular", exact: true })).toBeEnabled()
  await page.getByRole("tab", { name: "Reações do pórtico" }).click()
  await expect(page.getByRole("table")).toBeVisible()
  await page.getByText("Diagrama M", { exact: true }).click()
  await expect(page.getByRole("img", { name: "Diagrama M", exact: true })).toBeVisible()
})

test("calcula vento aberto pela grade e combina um caso informado", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Vento em estruturas abertas")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await page.getByRole("tab", { name: "Resultados", exact: true }).click()
  await expect(page.getByTestId("lugar-inferior").getByText("22,8027", { exact: true })).toBeVisible()
  await page.getByRole("combobox", { name: "Vista", exact: true }).selectOption("Y")
  await expect(page.getByRole("button", { name: "Calcular", exact: true })).toBeEnabled()
  await page.getByRole("tab", { name: "Aplicação simplificada por nível" }).click()
  await expect(page.getByRole("table")).toBeVisible()

  await abrir(page, "Casos e combinações de carga")
  await page.getByRole("button", { name: "Adicionar caso de carga" }).click()
  await page.getByLabel("Nome", { exact: true }).fill("Peso da plataforma")
  await page.getByRole("spinbutton", { name: "Força Z (kN)", exact: true }).fill("-10")
  await page.getByRole("button", { name: "Adicionar combinação" }).click()
  await page.getByRole("spinbutton", { name: "Fator de Peso da plataforma" }).fill("1.25")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.getByRole("cell", { name: "-12,5", exact: true })).toBeVisible()
})
