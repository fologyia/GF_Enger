import { expect, test, type Page } from "@playwright/test"

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } })

const medidas = (page: Page) => page.getByTestId("medidas-da-peca")
const situacao = (page: Page) => page.getByTestId("situacao-do-esboco")
/** A peça na tela já é a das operações de agora. */
const pronta = (page: Page) => expect(page.getByTestId("desenho-da-peca")).toHaveAttribute("data-em-dia", "true", { timeout: 40_000 })

/** Usa uma ferramenta do esboço com dois cliques, em frações da área de desenho. */
async function desenhar(page: Page, tecla: string, de: [number, number], ate: [number, number]) {
  const area = page.getByLabel("Esboço da seção"), c = (await area.boundingBox())!
  await area.focus()
  await page.keyboard.press(tecla)
  for (const [x, y] of [de, ate]) await page.mouse.click(c.x + c.width * x, c.y + c.height * y)
}

async function placaNova(page: Page) {
  await page.goto("/")
  await page.getByTestId("area-gbcad").click()
  await page.getByTestId("peca-nova").click()
  await pronta(page)
  await page.getByRole("button", { name: "Extrusão", exact: true }).click()
  await page.getByTestId("escolher-plano").getByRole("button", { name: "Topo" }).click()
  await expect(situacao(page)).toHaveText("O esboço ainda está vazio.")
  await desenhar(page, "r", [0.35, 0.35], [0.65, 0.65])
  await expect(situacao(page)).toHaveText("1 contorno fechado")
  await page.getByRole("button", { name: "Concluir o esboço" }).click()
  await expect(medidas(page)).toContainText("6 faces")
  await pronta(page)
}

test("desenha uma peça, fura pela face, desfaz, e ela continua lá depois do F5", async ({ page }) => {
  await placaNova(page)
  await expect(medidas(page)).toContainText("× 10 mm")

  await page.getByRole("button", { name: "Topo", exact: true }).click()
  const tela = (await page.getByTestId("peca-3d").boundingBox())!
  await page.mouse.click(tela.x + tela.width / 2, tela.y + tela.height / 2)
  await expect(page.getByTestId("face-escolhida")).toContainText("Face plana")
  await page.getByRole("button", { name: "Corte", exact: true }).click()
  await expect(page.getByText("Face de Extrusão 1")).toBeVisible()
  await desenhar(page, "c", [0.5, 0.5], [0.53, 0.5])
  await expect(situacao(page)).toHaveText("1 contorno fechado")
  await page.getByRole("button", { name: "Concluir o esboço" }).click()
  await page.getByLabel("Até onde").selectOption("tudo")
  await expect(medidas(page)).toContainText("7 faces")

  // A espessura muda e o furo continua na face de cima, atravessando a peça.
  await page.getByTestId("arvore").getByRole("button", { name: "Extrusão 1" }).click()
  await page.getByTestId("distancia").fill("40")
  await page.getByTestId("distancia").press("Enter")
  await expect(medidas(page)).toContainText("× 40 mm")
  await expect(medidas(page)).toContainText("7 faces")
  await expect(page.locator('[data-operacao][data-situacao="ok"]')).toHaveCount(2)

  await page.keyboard.press("Control+z")
  await expect(medidas(page)).toContainText("× 10 mm")
  await page.keyboard.press("Control+y")
  await expect(medidas(page)).toContainText("× 40 mm")

  // Sem a placa, o corte não procura outra face: para e diz por quê.
  await page.getByRole("button", { name: "Suprimir" }).click()
  await expect(page.locator('[data-operacao][data-situacao="falha"]')).toContainText("A face deste esboço não existe mais.")
  await page.getByRole("button", { name: "Voltar", exact: true }).click()
  await expect(medidas(page)).toContainText("7 faces")

  await expect(page.getByTestId("gravacao")).toHaveText("Salva")
  const antes = await medidas(page).innerText()
  await page.reload()
  await expect(medidas(page)).toContainText("7 faces", { timeout: 40_000 })
  expect(antes).toContain((await medidas(page).innerText()).split("\n")[0])
})

test("baixa em STEP, abre o arquivo como peça nova e apaga", async ({ page }, info) => {
  await placaNova(page)
  const lados = (await medidas(page).innerText()).split("\n")[0]!
  const nome = `Placa ${Date.now()}`
  await page.getByTestId("nome-da-peca").fill(nome)
  await page.getByTestId("nome-da-peca").press("Enter")
  await expect(page.getByTestId("gravacao")).toHaveText("Salva")
  const [baixado] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "STEP", exact: true }).click()])
  expect(baixado.suggestedFilename()).toBe(`${nome}.step`)
  const arquivo = info.outputPath("placa-importada.step")
  await baixado.saveAs(arquivo)

  await page.getByTestId("casa-da-area").click()
  const pecas = page.getByTestId("pecas-do-gbcad")
  await expect(pecas.getByText(nome).first()).toBeVisible()
  await expect(pecas.locator("li").filter({ hasText: nome }).locator("img")).toBeVisible()
  await page.getByLabel("Arquivo STEP").setInputFiles(arquivo)
  await expect(page.getByTestId("arvore")).toBeVisible()
  await expect(medidas(page)).toContainText(lados, { timeout: 40_000 })
  await expect(page.getByRole("button", { name: "Importar STEP" })).toBeDisabled()

  await expect(page.getByTestId("gravacao")).toHaveText("Salva")
  page.once("dialog", (d) => void d.accept())
  await page.getByRole("button", { name: "Apagar a peça" }).click()
  await expect(pecas.getByText(nome).first()).toBeVisible()
  await expect(pecas.getByText("placa-importada")).toHaveCount(0)
})
