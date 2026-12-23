import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, ferramenta: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(ferramenta)
  await busca.getByRole("button", { name: ferramenta, exact: false }).click()
}

test("encontra uma peça, edita a cota no croqui e registra a versão calculada", async ({ page, request }) => {
  const nome = "Projeto de peças " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  const falhas: string[] = []
  page.on("pageerror", (erro) => falhas.push(erro.message))
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Cálculo de peças")
  await page.getByRole("searchbox", { name: "Buscar caso de cálculo" }).fill("parafuso axial")
  await page.getByRole("button", { name: /Parafuso sob tração/ }).first().click()
  await expect(page.getByTestId("status-maquinas")).toBeVisible()
  const cota = page.getByTestId("croqui-maquina").locator('[data-cota="forca_kN"]')
  await cota.click()
  await page.locator("form").getByRole("spinbutton").fill("50")
  await page.getByRole("button", { name: "Aplicar cota" }).click()
  await expect(cota).toContainText("50")
  await expect(page.getByRole("region", { name: "Resultado do cálculo" })).toContainText("12.5 kN")
  await page.getByLabel("Nome do cálculo").fill("Parafusos P1")
  await page.getByRole("button", { name: "Salvar novo cálculo" }).click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial separado", exact: true }).click()
  expect((await download).suggestedFilename()).toBe("memorial-do-componente.docx")
  expect(falhas).toEqual([])
})

test("compara ajustes, calcula aperto e exporta cadeia de cotas", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Ajustes e tolerâncias")
  await expect(page.getByRole("img", { name: "Zonas de tolerância em micrômetros" })).toBeVisible()
  await page.getByRole("combobox", { name: "Ajuste recomendado" }).selectOption("H7/s6")
  await page.getByRole("button", { name: "Aperto", exact: true }).click()
  await expect(page.getByText("Transmissão por atrito", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Escolher ajuste", exact: true }).click()
  await page.getByRole("checkbox", { name: "Considerar torque, escoamento e montagem" }).check()
  await expect(page.getByRole("columnheader", { name: "Transmite" })).toBeVisible()
  await page.getByRole("button", { name: "Cadeia de cotas", exact: true }).click()
  await page.getByLabel("Folga máxima exigida (mm)").fill("0.4")
  await expect(page.getByText("Estatístico máximo", { exact: true })).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "CSV", exact: true }).click()
  expect((await download).suggestedFilename()).toBe("ajustes_e_tolerancias.csv")
})

/** O material do catálogo preenche a peça certa, o seletor mostra o escolhido e solta quando o valor muda. */
test("o material do catálogo vai para cada peça e fica marcado", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Cálculo de peças")
  await page.getByRole("searchbox", { name: "Buscar caso de cálculo" }).fill("pino cisalhamento")
  await page.getByRole("button", { name: /Pino sob cisalhamento/ }).first().click()
  const pino = page.getByTestId("material-principal").getByRole("combobox")
  const chapas = page.getByTestId("material-chapa").getByRole("combobox")
  const syPino = page.getByRole("spinbutton", { name: "Escoamento do pino S_y (MPa)" })
  const syChapas = page.getByRole("spinbutton", { name: "Escoamento das chapas (MPa)" })
  await expect(syPino).toHaveValue("640")

  await chapas.selectOption("ASTM A572 Gr. 50")
  await expect(chapas).toHaveValue("ASTM A572 Gr. 50")
  await expect(syChapas).toHaveValue("345")
  await expect(syPino).toHaveValue("640")  // o pino não muda
  await expect(page.getByTestId("material-chapa")).toContainText("Aplicado")

  await pino.selectOption("AISI 4140 temperado e revenido")
  await expect(pino).toHaveValue("AISI 4140 temperado e revenido")
  await expect(syPino).not.toHaveValue("640")
  await expect(syChapas).toHaveValue("345")

  // Mudar o valor à mão desfaz a marcação: o campo já não é o do material.
  await syChapas.fill("300")
  await expect(chapas).toHaveValue("")
})

test("o arrancamento de rosca também calcula o parafuso que empurra", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Cálculo de peças")
  await page.getByRole("searchbox", { name: "Buscar caso de cálculo" }).fill("parafuso de encosto")
  await page.getByRole("button", { name: /Arrancamento de rosca/ }).first().click()
  await expect(page.getByTestId("material-apoio")).toHaveCount(0)
  await page.getByRole("combobox", { name: "Sentido da força" }).selectOption("Compressão (empurra)")
  await expect(page.getByRole("spinbutton", { name: "Trecho livre L_l (mm)" })).toBeVisible()
  await expect(page.getByTestId("material-apoio")).toBeVisible()
  // O desenho passa a ter o trecho livre e o diâmetro da ponta.
  await expect(page.getByTestId("croqui-maquina").locator('[data-cota="livre_mm"]')).toContainText("30")
  await expect(page.getByTestId("croqui-maquina").locator('[data-cota="dp_mm"]')).toContainText("8")
  const resultado = page.getByRole("region", { name: "Resultado do cálculo" })
  await expect(resultado).toContainText(/flamba|escoa/)
  await page.getByRole("spinbutton", { name: "Trecho livre L_l (mm)" }).fill("150")
  await expect(resultado).toContainText("flamba primeiro")
})
