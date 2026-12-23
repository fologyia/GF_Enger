import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

for (const [ferramenta, modelo] of [
  ["Montador de fluidos", "Vazão num tubo por gravidade"],
  ["Montador térmico", "Aquecer água: vazão pelo calor"],
  ["Montador de processos", "Resfriar com água: vazão e diâmetro do tubo"],
] as const) {
  test(`${ferramenta}: cria a montagem no projeto e abre no primeiro modelo da parte`, async ({ page, request }) => {
    const nome = `Utilidades ${Date.now()}`
    expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
    await page.goto("/#overview")
    await page.getByRole("button", { name: new RegExp(nome) }).first().click()
    await abrir(page, ferramenta)
    const porta = page.getByRole("main", { name: ferramenta })
    await expect(porta.getByText("Nenhuma montagem desta parte no projeto ainda.")).toBeVisible()
    await porta.getByRole("button", { name: `Nova montagem — ${ferramenta}` }).click()
    await expect(page.getByRole("tab", { name: new RegExp(`${ferramenta} 1`) })).toBeVisible()
    await expect(page.getByRole("combobox").filter({ hasText: modelo }).first()).toHaveValue(modelo)

    // A montagem aparece na porta da parte e só nela.
    await abrir(page, ferramenta)
    await expect(page.getByRole("main", { name: ferramenta }).getByRole("button", { name: `${ferramenta} 1` })).toBeVisible()
  })
}

test("Nova montagem pergunta o tipo e abre com a biblioteca da parte", async ({ page, request }) => {
  const nome = `Tipos ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await page.getByRole("button", { name: "Nova montagem", exact: true }).first().click()
  const dialogo = page.getByRole("dialog", { name: "Nova montagem" })
  await expect(dialogo.getByRole("button")).toHaveCount(6) // os quatro tipos, as fórmulas de artigos e Fechar
  await dialogo.getByRole("button", { name: /^Fluidos/ }).click()
  await expect(page.getByTestId("parte-da-montagem")).toHaveText("Fluidos")
  await expect(page.getByTestId("modelo")).toHaveValue("Vazão num tubo por gravidade")

  // De dentro do Montador, o botão "Nova" faz a mesma pergunta.
  await page.getByRole("button", { name: "Nova", exact: true }).click()
  await dialogo.getByRole("button", { name: /^Térmica/ }).click()
  await expect(page.getByTestId("parte-da-montagem")).toHaveText("Térmica")
})
