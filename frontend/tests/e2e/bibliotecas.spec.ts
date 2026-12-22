import { expect, test, type Page } from "@playwright/test"

async function ferramenta(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("converte temperatura, consulta o perfil Gerdau e baixa o CSV", async ({ page }) => {
  await page.goto("/#overview")
  await ferramenta(page, "Conversor de unidades")
  await page.getByRole("combobox", { name: "Grandeza", exact: true }).selectOption("Temperatura")
  await page.getByRole("combobox", { name: "Unidade de origem" }).selectOption("°F")
  await page.getByRole("combobox", { name: "Unidade de destino" }).selectOption("°C")
  await page.getByRole("spinbutton", { name: "Valor", exact: true }).fill("212")
  await expect(page.getByLabel("Resultado técnico")).toHaveText("100 °C")

  await ferramenta(page, "Catálogo de perfis")
  await page.getByLabel("Buscar pelo nome", { exact: true }).fill("W 310 x 32,7")
  await page.getByRole("button", { name: "W 310 x 32,7", exact: true }).click()
  const imagem = page.getByRole("img", { name: "Desenho do perfil W 310 x 32,7" })
  await expect(imagem).toBeVisible()
  await expect.poll(() => imagem.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Baixar catálogo em CSV", exact: true }).click()
  expect((await download).suggestedFilename()).toBe("catalogo-perfis.csv")
})

test("vincula uma norma, registra o material do projeto e exporta a carteira", async ({ page, request }) => {
  const nome = `Biblioteca técnica ${Date.now()}`
  const resposta = await request.post("/api/v1/projects", { data: { nome } })
  expect(resposta.ok()).toBe(true)
  const projeto = await resposta.json() as { id: string }
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()

  await ferramenta(page, "Normas técnicas")
  await page.getByRole("button", { name: "Adicionar à matriz normativa" }).click()
  await expect(page.getByRole("button", { name: "Referência vinculada" })).toBeDisabled()

  await ferramenta(page, "Materiais do projeto")
  await page.getByLabel("Nome", { exact: true }).fill("Chapa do lote A")
  await page.getByRole("combobox", { name: "Tipo de origem", exact: true }).selectOption("Certificado do lote / MTR")
  await page.getByLabel("Lote", { exact: true }).fill("A")
  await page.getByLabel("Fonte", { exact: true }).fill("Certificado da usina")
  await page.getByRole("spinbutton", { name: /Limite de escoamento Sy/ }).fill("250")
  await page.getByRole("spinbutton", { name: /Resistência à tração Sut/ }).fill("400")
  await page.getByRole("button", { name: "Salvar material do projeto" }).click()
  await expect(page.getByRole("row", { name: /Chapa do lote A/ })).toBeVisible()
  const materiais = await request.get(`/api/v1/projects/${projeto.id}/project-materials`)
  expect((await materiais.json()).materiais[0]).toMatchObject({ nome: "Chapa do lote A", lote: "A" })

  await ferramenta(page, "Configurações")
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Exportar carteira", exact: true }).click()
  expect((await download).suggestedFilename()).toMatch(/^carteira-.+\.gbenger\.json$/)
})

test("o guia abre o exemplo em 3D e o assistente salva o roteiro inicial", async ({ page }) => {
  await page.goto("/#overview")
  await ferramenta(page, "Guia geral")
  await page.getByRole("combobox", { name: "Capítulo", exact: true }).selectOption("Base técnica do projeto")
  await page.getByRole("button", { name: "Abrir o exemplo 3D" }).click()
  await expect(page.locator("canvas").first()).toBeVisible()

  await ferramenta(page, "Assistente de projeto")
  await page.getByLabel("Nome", { exact: true }).fill("Projeto com roteiro inicial")
  await page.getByRole("button", { name: "Próximo", exact: true }).click()
  await expect(page.getByRole("combobox", { name: "Objetivo", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Próximo", exact: true }).click()
  await page.getByRole("checkbox", { name: "Casos de carga", exact: true }).check()
  await page.getByRole("button", { name: "Próximo", exact: true }).click()
  const criacao = page.waitForResponse((r) => r.url().endsWith("/assistant/projects") && r.request().method() === "POST")
  await page.getByRole("button", { name: "Criar projeto com roteiro", exact: true }).click()
  expect((await criacao).ok()).toBe(true)
  await ferramenta(page, "Assistente de projeto")
  await expect(page.getByText("Roteiro salvo no projeto aberto", { exact: true })).toBeVisible()
})
