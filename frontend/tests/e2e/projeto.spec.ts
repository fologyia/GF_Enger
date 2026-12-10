import { expect, test } from "@playwright/test"

/** E7/E8: o projeto vai para um arquivo e volta como projeto novo, com os documentos e as versões. */
test("exporta o projeto num arquivo e importa como projeto novo", async ({ page }) => {
  await page.goto("/")
  const nome = `Backup ${Date.now()}`
  await page.getByTestId("nome-do-projeto").fill(nome)
  await page.getByTestId("criar-projeto").click()
  await page.getByTestId("nova-montagem").click()
  await page.getByRole("button", { name: "Projetos", exact: true }).click()
  await expect(page.locator("tbody tr", { hasText: "Montagem" })).toHaveCount(1)

  const [baixado] = await Promise.all([page.waitForEvent("download"), page.getByTestId("exportar-projeto").click()])
  expect(baixado.suggestedFilename()).toBe(`${nome}.gbenger.json`)
  await expect(page.getByText(`Projeto ${nome} exportado (1 documentos`).first()).toBeVisible()

  await page.getByTestId("arquivo-de-projeto").setInputFiles(await baixado.path())
  await expect(page.getByText(`Projeto ${nome} importado como projeto novo.`).first()).toBeVisible()
  await expect(page.getByRole("button", { name: new RegExp(`^${nome}`) })).toHaveCount(2)
  await expect(page.locator("tbody tr", { hasText: "Montagem" })).toHaveCount(1)

  await page.getByTestId("arquivo-de-projeto").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("não é json") })
  await expect(page.getByText("O arquivo não é um projeto do GBEnger Studio.").first()).toBeVisible()
})
