import { expect, test, type Page } from "@playwright/test"

async function abrirCircuito(page: Page) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Circuito fechado")
  await busca.getByRole("button", { name: /Circuito fechado/ }).click()
}

test("Circuito fechado: o exemplo atende, um tubo mudado refaz a conta, o tempo toca e o circuito vai para o projeto", async ({ page, request }) => {
  test.setTimeout(120_000)
  const nome = `Resfriamento ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrirCircuito(page)

  // O exemplo do original: duas máquinas em paralelo e um dry cooler.
  const resultado = page.getByTestId("resultado-do-circuito")
  await expect(resultado.getByRole("status")).toHaveText(
    "O circuito atende: pressões, velocidades, temperaturas e vaso dentro dos limites.", { timeout: 30_000 },
  )
  await expect(resultado).toContainText("17,02 m³/h")
  await expect(resultado).toContainText("38,6 °C (Máquina 1)")
  await expect(resultado).toContainText("até 1,55 bar")
  await expect(resultado).toContainText("3,5 min")
  await expect(page.getByTestId("prancheta-do-circuito").locator("svg").first()).toBeAttached()
  await page.getByRole("button", { name: "Ao longo do tempo", exact: true }).click()
  await expect(page.getByTestId("tocador-do-circuito")).toBeAttached()

  // A pressão mínima de 2 bar não passa nos pontos altos: NÃO OK, como na página.
  await page.getByRole("spinbutton", { name: "Pressão mínima (bar)" }).fill("2")
  await expect(resultado.getByRole("status")).toHaveText(
    "O circuito não atende em algum ponto: o que não passa está em vermelho no desenho e NÃO OK na tabela.", { timeout: 30_000 },
  )
  await page.getByRole("spinbutton", { name: "Pressão mínima (bar)" }).fill("0")
  await expect(resultado.getByRole("status")).toHaveText(/O circuito atende/, { timeout: 30_000 })

  // Gravar, registrar e baixar o Word.
  await page.getByRole("textbox", { name: "Nome" }).first().fill("Circuito das injetoras")
  await page.getByRole("button", { name: "Gravar", exact: true }).click()
  await expect(page.getByText("Gravado como versão 1.")).toBeVisible()
  await page.getByRole("button", { name: "Registrar o circuito no projeto" }).click()
  await expect(page.getByText("Registrado no projeto (versão 1).")).toBeVisible()
  const word = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial em Word", exact: true }).click()
  expect((await word).suggestedFilename()).toBe("memorial-circuito-fechado.docx")

  // Reabrir a ferramenta traz o circuito gravado.
  await abrirCircuito(page)
  await expect(page.getByRole("combobox", { name: "Circuito" })).toContainText("Circuito das injetoras")
})

test("Circuito fechado: um tubo sem diâmetro e o desenho vazio dão os erros do original", async ({ page }) => {
  await page.goto("/#overview")
  await abrirCircuito(page)
  const resultado = page.getByTestId("resultado-do-circuito")
  await expect(resultado.getByRole("status")).toBeVisible({ timeout: 30_000 })
  const abaixo = page.getByTestId("lugar-inferior")
  await abaixo.getByRole("tab", { name: /Completar nas tabelas/ }).click()
  const tubos = page.getByRole("table", { name: "Tubo" })
  await tubos.getByRole("spinbutton", { name: "Diâmetro interno (mm)" }).nth(1).fill("0")
  await abaixo.getByRole("tab", { name: "Resultados" }).click()
  await expect(resultado.getByRole("alert").first()).toHaveText("2: informe o diâmetro interno do tubo.")
  await page.getByRole("button", { name: "Limpar o desenho", exact: true }).click()
  await expect(resultado.getByRole("alert").first()).toContainText("Desenhe o circuito")
})
