import { expect, test, type Page } from "@playwright/test"

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } })

async function abrirModelo(page: Page) {
  await page.goto("/")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  const trilho = page.getByRole("navigation", { name: "Módulos de engenharia" })
  await trilho.getByRole("button", { name: "Modelo estrutural" }).click()
  await page.getByRole("button", { name: "Modelo em 3D", exact: true }).click()
  return page.getByTestId("prancheta-3d")
}

test("visualiza o modelo em WebGL, seleciona o painel e emite a vista em Word", async ({ page }) => {
  const prancheta = await abrirModelo(page)
  await expect(prancheta).toHaveAttribute("data-barras-solidas", "8")
  await expect(prancheta.locator("canvas")).toBeVisible()
  await expect(prancheta.locator("svg")).toHaveCount(0)
  await expect(prancheta.getByText("Cota +3,20 m", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Superior", exact: true }).click()
  await prancheta.locator("canvas").click()
  await expect(page.getByLabel("Seleção na cena")).toHaveText("Piso · Painéis")
  await page.getByRole("checkbox", { name: "Rótulos" }).uncheck()
  await expect(prancheta.getByText("Cota +3,20 m", { exact: true })).toBeHidden()

  const caixa = (await prancheta.locator("canvas").boundingBox())!
  await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2)
  await page.mouse.down()
  await page.mouse.move(caixa.x + caixa.width / 2 + 65, caixa.y + caixa.height / 2 - 55, { steps: 6 })
  await page.mouse.up()
  await page.mouse.wheel(0, -170)

  const [pedido, download] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/modelo/scenes/report/docx")),
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Baixar imagem em Word" }).click(),
  ])
  expect(pedido.postDataJSON().cena.titulo).toBe("Plataforma de exemplo")
  expect(Math.abs(pedido.postDataJSON().azimute + 90)).toBeGreaterThan(10)
  expect(download.suggestedFilename()).toBe("modelo-3d.docx")
  expect(await download.failure()).toBeNull()
})

test("renderiza o maior cenário original, 2.500 colunas, sem reduzir os perfis a linhas", async ({ page }, info) => {
  const prancheta = await abrirModelo(page)
  await expect(prancheta).toHaveAttribute("data-barras-solidas", "8")

  // Mesma malha e perfil de backend/tests/test_cena_3d.py.
  const barras = Array.from({ length: 2500 }, (_, i) => {
    const x = i % 50
    const y = Math.floor(i / 50)
    return [`P${i}`, [x, y, 0], [x, y, 4], ["I", 0.2, 0.15, 0.006, 0.01], [1, 0, 0], "#8a929c", "", false, ""]
  })
  const inicio = performance.now()
  await page.getByTestId("arquivo-cena-3d").setInputFiles({
    name: "2500-colunas.cena.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ barras, titulo: "2.500 colunas" })),
  })
  await expect(prancheta).toHaveAttribute("data-barras-solidas", "2500")
  const medicao = {
    milissegundos: Math.round(performance.now() - inicio),
    triangulos: Number(await prancheta.getAttribute("data-triangulos")),
    chamadas: Number(await prancheta.getAttribute("data-chamadas")),
  }
  expect(medicao.triangulos).toBe(110_000)
  expect(medicao.chamadas).toBeLessThanOrEqual(4)
  expect(medicao.milissegundos).toBeLessThan(12_000)
  await info.attach("medição da cena", { body: JSON.stringify(medicao), contentType: "application/json" })
  console.log("Cena de 2.500 colunas", medicao)

  await page.getByRole("button", { name: "Voltar ao exemplo" }).click()
  await expect(prancheta).toHaveAttribute("data-barras-solidas", "8")
})
