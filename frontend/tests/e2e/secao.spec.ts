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

test("abre um DXF, salva no catálogo, reabre e encosta um perfil", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção DXF ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  await page.getByTestId("arquivo-dxf").setInputFiles("../fixtures/exemplos/secao_chapa_furada.dxf")
  await page.getByRole("checkbox", { name: "COTAS" }).uncheck()
  await page.getByTestId("abrir-dxf").click()
  await expect(page.getByText("2 entidades entraram")).toBeVisible()
  const cartoes = page.getByTestId("cartoes-da-secao")
  await expect(cartoes).toContainText("187,43") // 200×100 − furo Ø40, em cm²

  const nome = `Chapa E2E ${Date.now()}`
  await page.getByTestId("nome-no-catalogo").fill(nome)
  await page.getByTestId("salvar-no-catalogo").click()
  await expect(page.getByText(`${nome} salva no catálogo`)).toBeVisible()
  await page.getByTestId("abrir-salva").selectOption(nome)
  await expect(cartoes).toContainText("187,43")

  await page.getByTestId("perfil-do-catalogo").selectOption("Barra 100×16")
  await page.getByTestId("por-perfil").click()
  await expect(page.getByText("Barra 100×16 entrou encostado")).toBeVisible()
})

test("calcula as tensões da seção com os mapas e as junções", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção tensões ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")

  await page.getByRole("tab", { name: "Análise" }).click()
  const cartoes = page.getByTestId("cartoes-de-tensao")
  await expect(cartoes).toContainText("16,9") // Mx = 10 kN·m, como na tela original
  await expect(page.getByTestId("mapa-de-tensoes")).toBeVisible()
  const vy = page.getByTestId("esforco-vy")
  await vy.fill("50")
  await vy.press("Enter")
  await expect(page.getByText("Cisalhamento nas junções (para a solda)")).toBeVisible()
  await page.getByRole("tab", { name: "von Mises" }).click()
  await expect(page.getByTestId("mapa-de-tensoes")).toHaveAttribute("alt", "Mapa de von Mises")
  await expect(page.getByTestId("verificacoes-de-tensao")).toContainText("Tensão normal")
})
