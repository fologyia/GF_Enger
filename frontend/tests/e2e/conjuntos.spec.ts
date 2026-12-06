import { expect, test } from "@playwright/test"

/**
 * Adendo A, P2: a viga biapoiada com pinos e chapas (fixtures/exemplos). Com F = 40λ e Q = 20λ kN
 * a 0,5 m e 1,5 m, R_A = 35λ e R_B = 25λ kN; com F = 80λ, R_A = 0,75·80 + 0,25·20 = 65λ kN.
 */
test("Avançado: carrega o exemplo, resolve, edita a força, salva e reabre o conjunto", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Conjuntos", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await page.getByTestId("modo-Avançado").click()

  await page.getByTestId("carregar-exemplo").click()
  await expect(page.getByTestId("caixa-chapaB")).toBeVisible()
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("estado-do-resultado")).toHaveText("Válido")
  await expect(page.getByTestId("reacao-i1-uy")).toContainText("35λ kN")
  await expect(page.getByTestId("reacao-i3-uy")).toContainText("25λ kN")
  await expect(page.getByTestId("caminho-de-carga")).toContainText("viga → i1 → pinoA → i2 → chapaA → i5 → solo")
  await expect(page.getByTestId("interface-i5")).toHaveAttribute("data-caminho", "sim")

  // Mover uma caixa muda só o esquema: nenhum pedido de conta sai.
  const pedidos: string[] = []
  page.on("request", (r) => {
    if (r.url().includes("/assemblies/solve")) pedidos.push(r.url())
  })
  const caixa = page.getByTestId("caixa-pinoA").locator("rect")
  const viga = page.getByTestId("caixa-viga").locator("rect")
  await expect(page.getByTestId("estado-do-avancado")).toHaveText("Válido")
  const distancia = async () => (await caixa.boundingBox())!.x - (await viga.boundingBox())!.x
  const inicial = await distancia()
  // O esquema reenquadra depois de soltar: o que conta é a posição em relação à viga.
  await expect(async () => {
    const b = (await caixa.boundingBox())!
    await page.mouse.move(b.x + 20, b.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x + 70, b.y + 25, { steps: 4 })
    await page.mouse.move(b.x + 120, b.y + 40, { steps: 4 })
    await page.mouse.up()
    expect(await distancia()).toBeGreaterThan(inicial + 20)
  }).toPass({ timeout: 10_000 })
  await page.waitForTimeout(400)
  expect(pedidos).toEqual([])

  await page.getByTestId("avancado-Modelo").click()
  await page.getByRole("tab", { name: "Fontes e casos" }).click()
  const fy = page.getByTestId("Fontes-0-fy")
  await fy.fill("-80")
  await fy.press("Enter")
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("reacao-i1-uy")).toContainText("65λ kN")

  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Conjunto salvo no projeto.").first()).toBeVisible()
  await page.reload()
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("reacao-i1-uy")).toContainText("65λ kN")
  await expect(page.getByTestId("reacao-i5-uy")).toContainText("65λ kN")
})

/** Montar só com o mouse: viga, pino, rolete e força; Forças mostra reações, corpo livre e diagramas. */
test("desenha uma viga biapoiada e vê as forças", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto desenhado ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Conjuntos", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await expect(page.getByTestId("guia-do-que-falta")).toContainText("Desenhe uma peça")

  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * 0.5 })
  const [a, b, f] = [ponto(0.25), ponto(0.75), ponto(0.4)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-apoio:pino").click()
  await page.mouse.click(a.x, a.y)
  await page.getByTestId("ferramenta-apoio:rolete").click()
  await page.mouse.click(b.x, b.y)
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(f.x, f.y)
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")

  await page.getByTestId("modo-Forças").click()
  await expect(page.getByTestId("tabela-de-reacoes")).toBeVisible()
  const ry = async (linha: string) =>
    Number((await page.getByTestId(linha).locator("td").nth(2).innerText()).replace(/\./g, "").replace(",", "."))
  await expect(async () => {
    expect((await ry("linha-reacao-A1")) + (await ry("linha-reacao-A2"))).toBeCloseTo(10, 2)
  }).toPass()
  await page.getByTestId("maximos-P1").click()
  await expect(page.getByTestId("corpo-livre")).toBeVisible()
  await expect(page.getByTestId("conferencia-corpo-livre")).toContainText("conferidos")
  await expect(page.getByTestId("grafico-M")).toBeVisible()

  // A peça vai ao Montador com M e V já preenchidos; o conjunto continua aberto noutra aba.
  await page.getByTestId("verificar-Base conhecida: achar a altura").click()
  await expect(page.getByText(/Montagem "Barra retangular: achar a altura" aberta/).first()).toBeVisible()
  await page.getByRole("tab", { name: /^Conjunto/ }).first().click()

  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Conjunto salvo no projeto.").first()).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
})
