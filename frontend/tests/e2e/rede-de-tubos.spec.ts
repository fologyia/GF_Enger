import { expect, test, type Page } from "@playwright/test"

async function abrirRede(page: Page) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Rede de tubos")
  await busca.getByRole("button", { name: /Rede de tubos/ }).click()
}

test("Rede de tubos: o exemplo resolve, o painel muda um nó, o dia toca e a rede vai para o projeto", async ({ page, request }) => {
  const nome = `Água da planta ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrirRede(page)

  // O exemplo do original: duas malhas, dois reservatórios.
  const resultado = page.getByTestId("resultado-da-rede")
  await expect(resultado.getByRole("status")).toHaveText("A rede atende: pressões e velocidades dentro dos limites.")
  await expect(resultado).toContainText("23,00 L/s")
  await expect(resultado).toContainText("32,3 m (B)")
  await expect(page.getByTestId("prancheta-da-rede").locator("svg").first()).toBeAttached()

  // Um clique num nó do desenho abre os dados dele ali mesmo.
  const no = page.getByTestId("prancheta-da-rede").locator("svg circle").first()
  await no.click({ force: true })
  const noDesenho = page.getByRole("dialog", { name: "Item selecionado" })
  await expect(noDesenho.getByTestId("item-no-desenho")).toBeVisible()
  await noDesenho.getByRole("button", { name: "Fechar a edição" }).click()
  await expect(noDesenho).toBeHidden()

  // A retirada do nó B mudada na tabela: a conta refaz.
  const abaixo = page.getByTestId("lugar-inferior")
  const aba = (nome: string | RegExp) => abaixo.getByRole("tab", { name: nome }).click()
  await aba(/Completar nas tabelas/)
  const nos = page.getByRole("table", { name: "Nó" })
  const linhaB = nos.getByRole("row").filter({ has: page.getByRole("textbox", { name: "Nó" }).and(page.locator("[value='B']")) })
  await linhaB.getByRole("spinbutton", { name: "Retirada (L/s)" }).fill("30")
  await aba("Resultados")
  await expect(resultado).toContainText("45,00 L/s")
  await expect(resultado).toContainText("28,5 m (B)")

  // O dia: o tanque R1 desce com o padrão de exemplo e a simulação para no mínimo.
  await aba(/ao longo do dia/i)
  await page.getByRole("checkbox", { name: "Nível variável R1" }).check()
  await page.getByRole("button", { name: "Padrão de exemplo", exact: true }).click()
  const dia = page.getByTestId("resultado-do-dia")
  await expect(dia).toContainText("O tanque R1 chega ao nível mínimo (42,00 m)", { timeout: 30_000 })
  await expect(dia).toContainText("Tanque R1 no fim")
  await page.getByRole("button", { name: "Ao longo do dia", exact: true }).click()
  await expect(page.getByTestId("tocador-da-rede")).toBeAttached()

  // CSV com o nome do original.
  await aba("Resultados")
  const csv = page.waitForEvent("download")
  await page.getByRole("button", { name: "Resultados da rede (CSV)", exact: true }).click()
  expect((await csv).suggestedFilename()).toBe("rede_de_tubos.csv")

  // Gravar, registrar (a rede e o dia) e baixar o Word.
  await page.getByRole("textbox", { name: "Nome" }).first().fill("Rede de água")
  await page.getByRole("button", { name: "Gravar", exact: true }).click()
  await expect(page.getByText("Gravada como versão 1.")).toBeVisible()
  await page.getByRole("button", { name: "Registrar a rede no projeto" }).click()
  await expect(page.getByText("Registrado no projeto: 2 registro(s) desta versão.")).toBeVisible()
  const word = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial em Word 1" }).click()
  expect((await word).suggestedFilename()).toBe("memorial-rede-de-tubos.docx")

  // Reabrir a ferramenta traz a rede gravada, com a retirada mudada.
  await abrirRede(page)
  await expect(page.getByRole("combobox", { name: "Rede" })).toContainText("Rede de água")
  await expect(page.getByTestId("resultado-da-rede")).toContainText("45,00 L/s")
})

test("Rede de tubos: desenho vazio pede o desenho, e um tubo sem diâmetro dá o erro do original", async ({ page }) => {
  await page.goto("/#overview")
  await abrirRede(page)
  const resultado = page.getByTestId("resultado-da-rede")
  await expect(resultado).toBeVisible()
  const abaixo = page.getByTestId("lugar-inferior")
  await abaixo.getByRole("tab", { name: "Completar nas tabelas" }).click()
  const tubos = page.getByRole("table", { name: "Tubo" })
  await tubos.getByRole("spinbutton", { name: "Diâmetro interno (mm)" }).nth(2).fill("0")
  await abaixo.getByRole("tab", { name: "Resultados" }).click()
  await expect(resultado.getByRole("alert").first()).toHaveText("O tubo 3 não tem diâmetro: preencha ao lado ou na tabela.")
  await page.getByRole("button", { name: "Limpar o desenho", exact: true }).click()
  await expect(page.getByRole("note")).toHaveText(
    "Desenhe ao menos um reservatório, um nó e um tubo entre eles: o resultado aparece aqui e no próprio desenho.",
  )
})
