/** Cálculos: conta rápida, conta na forma bonita, estudo em matriz e a lista dos cadernos. */
import { expect, test, type Page } from "@playwright/test"

const editor = (page: Page) => page.getByTestId("editor-da-linha")
const linha = (page: Page, nome: string) => page.locator(`[data-testid="linha-de-conta"][data-nome="${nome}"]`)
const resultado = (page: Page, nome: string) => page.getByTestId(`valor-${nome}`)
const salvo = (page: Page) => expect(page.getByTestId("situacao-do-caderno")).toHaveAttribute("data-situacao", "salvo")

async function abrirArea(page: Page) {
  await page.goto("/")
  await page.getByTestId("area-calculos").click()
  await expect(page.getByRole("heading", { name: "Cálculos", level: 1 })).toBeVisible()
}
async function novaLinha(page: Page, texto: string) {
  await page.getByTestId("nova-linha").click()
  await editor(page).pressSequentially(texto)
}

test("a conta rápida responde na hora, e o Enter a abre num caderno que se guarda sozinho", async ({ page }) => {
  await abrirArea(page)
  const rapida = page.getByTestId("conta-rapida"), resposta = page.getByTestId("resultado-rapido")
  await rapida.pressSequentially("15 kW/1750 rpm em N·m")
  await expect(resposta).toContainText("81,85")
  await rapida.fill("")
  await rapida.pressSequentially("Preço = R$ 48/(1-12%-9%-20%)")
  await expect(resposta).toContainText("81,36")
  await rapida.press("Enter")

  await expect(page.getByTestId("nome-do-caderno")).toHaveValue("Preço")
  await expect(page).toHaveURL(/#caderno:[0-9a-f]+$/)
  await novaLinha(page, "Ganho = Preço*20%")
  await expect(resultado(page, "Ganho")).toContainText("16,27")
  await editor(page).press("Enter")
  await salvo(page)

  await page.reload()
  await expect(resultado(page, "Ganho")).toContainText("16,27")
  // O Voltar do navegador chega na lista, com o resultado principal ao lado do nome.
  await page.getByRole("button", { name: "Todos os cadernos" }).click()
  await expect(page.getByTestId("lista-de-cadernos").getByRole("listitem").first()).toContainText("R$ 16,27")
})

test("a conta aparece na forma bonita enquanto se escreve, pelas teclas ou pelos botões", async ({ page }) => {
  await abrirArea(page)
  await page.getByRole("button", { name: "Caderno em branco" }).or(page.getByTestId("modelos").getByRole("button").first()).first().click()
  await expect(page.getByTestId("caderno")).toBeVisible()
  await novaLinha(page, "p = 6 cm")
  await editor(page).press("Enter")

  // Digitando como no Excel: a fração, o expoente e a raiz aparecem, e a conta é a mesma.
  await editor(page).pressSequentially("x1 = (p+raiz(p^2+64 cm^2))/(2")
  const aberta = page.locator('[data-testid="linha-de-conta"]:has([data-testid="editor-da-linha"])')
  await expect(aberta.locator(".conta-fracao .conta-raiz .conta-expoente")).toHaveCount(1)
  await expect(aberta.locator(".conta-baixo [data-cursor]")).toHaveCount(1)
  await expect(resultado(page, "x1")).toContainText("8")
  await editor(page).press("Enter")

  // Só pelos botões, sem escrever um sinal de fração nem de raiz.
  await editor(page).pressSequentially("y1 = ")
  await page.getByRole("button", { name: "Fração" }).click()
  await editor(page).pressSequentially("p")
  await page.getByRole("button", { name: "Ao quadrado" }).click()
  await editor(page).press("Tab")
  await page.getByRole("button", { name: "Raiz quadrada" }).click()
  await editor(page).pressSequentially("16")
  await expect(resultado(page, "y1")).toContainText("9")
  await expect(editor(page)).toHaveValue("y1 = (p^2)/(raiz(16))")

  // Clicar noutra linha põe o nome dela na conta que espera um valor.
  await editor(page).press("Enter")
  await editor(page).pressSequentially("z1 = 2*")
  await linha(page, "x1").click({ position: { x: 24, y: 20 } })
  await expect(editor(page)).toHaveValue("z1 = 2*x1")
  await editor(page).press("Enter")
  await expect(resultado(page, "z1")).toContainText("16")

  // Clicar embaixo da barra põe o cursor lá, e um sinal digitado ali fica lá.
  const baixo = linha(page, "x1").locator(".conta-baixo"), caixa = (await baixo.boundingBox())!
  await page.mouse.click(caixa.x + caixa.width / 2 + 6, caixa.y + caixa.height / 2)
  await editor(page).pressSequentially("*2")
  await expect(resultado(page, "x1")).toContainText("4")
  await editor(page).press("Control+z")
  await editor(page).press("Control+z")
  await expect(resultado(page, "x1")).toContainText("8")
})

test("um estudo mostra a matriz e o gráfico, e um clique leva o caderno para a célula", async ({ page }) => {
  await abrirArea(page)
  await page.getByTestId("modelos").getByRole("button", { name: /Viga de madeira/ }).click()
  const matriz = page.getByTestId("matriz"), lugar = page.getByTestId("lugar-do-estudo")
  await expect(matriz.locator("[data-agora]")).toHaveText("13,02")
  await expect(lugar).toContainText("Atende")
  await expect(page.getByTestId("grafico").locator("svg")).toBeVisible()

  // L = 5 m e h = 20 cm não passa em L/300.
  const celula = matriz.locator('[data-celula="6-3"]')
  await expect(celula).toHaveAttribute("data-passa", "false")
  await celula.click()
  await expect(resultado(page, "L")).toContainText("5")
  await expect(resultado(page, "Flecha")).toContainText("31,79")
  await expect(linha(page, "Flecha")).toContainText("+144%")
  await page.keyboard.press("Control+z")
  await expect(resultado(page, "Flecha")).toContainText("13,02")

  // Quanto h precisa ser para a flecha dar 10 mm.
  await resultado(page, "Flecha").click()
  await page.getByLabel("O que pode mudar").selectOption({ label: "h" })
  await page.getByLabel("Resultado que você quer").fill("10")
  await page.getByRole("button", { name: "Usar", exact: true }).click()
  await expect(resultado(page, "h")).toContainText("21,84")
  await expect(resultado(page, "Flecha")).toContainText("10")

  // Outra conta entra no estudo só trocando a frase.
  await page.getByRole("button", { name: "Voltar ao que era" }).click()
  await page.getByTestId("estudo").getByLabel("Resultado do estudo").selectOption({ label: "Limite" })
  await expect(page.getByTestId("grafico")).toContainText("Limite (mm)")
})

test("os cadernos têm pasta, cópia e exclusão que se desfaz", async ({ page, request }) => {
  const nome = `Conta de teste ${Date.now()}`
  const criado = await request.post("/api/v1/notebooks", { data: { nome, conteudo: { contas: [{ id: "a", texto: "a = 2" }], blocos: [] } } })
  expect(criado.ok()).toBe(true)
  await abrirArea(page)
  const item = page.getByTestId("lista-de-cadernos").getByRole("listitem").filter({ hasText: nome })
  await item.getByRole("button", { name: "Sem pasta" }).click()
  await page.getByLabel("Nova pasta (Enter cria)").fill("Obra")
  await page.getByLabel("Nova pasta (Enter cria)").press("Enter")
  await expect(item).toContainText("Obra")
  await page.getByRole("button", { name: "Obra", exact: true }).first().click()
  await item.getByRole("button", { name: "Fazer uma cópia" }).click()
  await expect(item).toHaveCount(2)
  await item.first().getByRole("button", { name: "Excluir o caderno" }).click()
  await expect(item).toHaveCount(1)
  await page.getByRole("button", { name: "Desfazer" }).click()
  await expect(item).toHaveCount(2)
})
