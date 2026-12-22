import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("calcula como a página original, compara normas, grava, registra e reabre pelo explorador", async ({ page, request }) => {
  const nome = `Pórtico de colunas ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Flambagem de colunas")
  const tela = page.getByRole("main", { name: "Flambagem de colunas" })
  // A resposta e os dados ficam no painel da direita; as tabelas, nas abas de baixo.
  const painel = page.getByTestId("lugar-do-inspetor")
  const abaixo = page.getByTestId("lugar-inferior")
  const resultados = painel.getByRole("region", { name: "Resultados da verificação" })

  // Os valores iniciais da página (oráculo, caso "padrao"): barra circular Ø50 com 2 m.
  await expect(resultados.getByText("60%", { exact: true })).toBeVisible()
  await expect(resultados.getByText("120,71 kN", { exact: true })).toBeVisible()
  await painel.getByRole("button", { name: "Ajuda: Comprimento total da coluna L (mm)" }).hover()
  await expect(page.getByRole("tooltip")).toContainText("Altura real da coluna, de apoio a apoio")

  // Caso "composta_em_t": duas cantoneiras em T, NBR 8800:2025, 3 m.
  await painel.getByRole("combobox", { name: "Tipo de seção" }).selectOption("Perfil composto (2 cantoneiras ou 2 perfis U)")
  await painel.getByRole("combobox", { name: "Norma", exact: true }).selectOption("NBR8800_2024")
  await painel.getByRole("spinbutton", { name: "Comprimento total da coluna L (mm)" }).fill("3000")
  await expect(resultados.getByText("41%", { exact: true })).toBeVisible()
  await expect(resultados.getByText("174,03 kN", { exact: true })).toBeVisible()
  await expect(resultados.getByText("2 a cada 1000 mm", { exact: true })).toBeVisible()

  await abaixo.getByRole("tab", { name: "Comparar" }).click()
  await abaixo.getByRole("button", { name: "Comparar normas" }).click()
  const normas = abaixo.getByRole("region", { name: "Mesma coluna nas três normas" })
  await expect(normas.getByRole("row")).toHaveCount(4)
  await expect(normas.getByRole("cell", { name: "AISC 360-16 (LRFD)" })).toBeVisible()

  const csv = page.waitForEvent("download")
  await abaixo.getByRole("tab", { name: /Tabela de verificações/ }).click()
  await abaixo.getByRole("button", { name: "Baixar verificações em CSV" }).click()
  expect((await csv).suggestedFilename()).toBe("flambagem_colunas.csv")

  await tela.getByRole("textbox", { name: "Nome da coluna" }).fill("C-1")
  await tela.getByRole("button", { name: "Gravar no projeto" }).click()
  await expect(tela.getByText("Coluna gravada no projeto (versão 1).")).toBeVisible()
  await tela.getByRole("button", { name: "Registrar no projeto" }).click()
  await expect(tela.getByText("Versão 1 registrada no projeto", { exact: false })).toBeVisible()
  const word = page.waitForEvent("download")
  await tela.getByRole("button", { name: "Memorial separado (Word)" }).click()
  expect((await word).suggestedFilename()).toBe("memorial-flambagem-de-coluna.docx")

  // Outra coluna no mesmo projeto; a primeira volta pelo explorador.
  await tela.getByRole("button", { name: "Nova coluna" }).click()
  await expect(tela.getByRole("textbox", { name: "Nome da coluna" })).toHaveValue("Coluna 2")
  await expect(painel.getByRole("combobox", { name: "Tipo de seção" })).toHaveValue("Barra circular maciça")
  await page.locator("[data-testid^='documento-']", { hasText: "C-1" }).click()
  await expect(tela.getByRole("textbox", { name: "Nome da coluna" })).toHaveValue("C-1")
  await expect(painel.getByRole("combobox", { name: "Tipo de seção" }))
    .toHaveValue("Perfil composto (2 cantoneiras ou 2 perfis U)")
})

test("sem projeto aberto, mostra os erros de entrada do motor como a página original", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Flambagem de colunas")
  const tela = page.getByRole("main", { name: "Flambagem de colunas" })
  const painel = page.getByTestId("lugar-do-inspetor")
  await expect(tela.getByText("Sem projeto aberto", { exact: false }).first()).toBeVisible()
  await expect(tela.getByRole("button", { name: "Gravar no projeto" })).toHaveCount(0)
  await painel.getByRole("combobox", { name: "Tipo de seção" }).selectOption("Tubo circular")
  await painel.getByRole("spinbutton", { name: "Diâmetro externo D (mm)" }).fill("20")
  await painel.getByRole("spinbutton", { name: "Espessura t (mm)" }).fill("12")
  await expect(tela.getByRole("alert")).toHaveText("A espessura do tubo (t) deve ser menor que metade do diâmetro.")
  await painel.getByRole("spinbutton", { name: "Espessura t (mm)" }).fill("3")
  await expect(painel.getByRole("region", { name: "Resultados da verificação" })).toBeVisible()
})
