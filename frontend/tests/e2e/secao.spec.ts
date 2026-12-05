import { expect, test } from "@playwright/test"

/** Valores do programa original (fixtures/referencias/secoes_tela.json, modelo I). */
test("aplica um modelo, muda uma medida, salva e reabre a seção do projeto", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  const prancheta = page.getByTestId("prancheta-da-secao")
  await expect(prancheta.getByLabel("Esboço da seção")).toBeVisible()
  const cartoes = page.getByTestId("cartoes-da-secao")
  await expect(cartoes).toContainText("58,08")
  await expect(cartoes).toContainText("malha")

  for (const [medida, valor] of [["d", "330"], ["bf", "165"], ["tf", "13,2"], ["tw", "8,8"]]) {
    const campo = page.getByTestId(`medida-${medida}`)
    await campo.fill(valor)
    await campo.press("Enter")
  }
  await page.getByTestId("aplicar-modelo").click()
  await expect(cartoes).toContainText("70,28")

  await page.getByRole("tab", { name: "Propriedades" }).click()
  await expect(page.getByTestId("propriedades-da-secao")).toContainText("7.027,68")
  await expect(page.getByText("Pelo contorno (motor exato)")).toBeVisible()

  await page.getByTestId("salvar-secao").click()
  await expect(page.getByText("Seção salva no projeto.")).toBeVisible()
  await page.reload()
  await page.getByRole("tab", { name: "Geometria" }).click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("70,28")
})
