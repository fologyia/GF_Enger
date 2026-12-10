import { expect, test, type Page } from "@playwright/test"

/**
 * Vigas e eixos: a barra nova já resolve (biapoiada com 10 kN/m), uma força posta com um clique e o
 * valor logo ali, arrastada com encaixe, o apoio fora da barra aponta o culpado e o desfazer volta,
 * o comprimento leva a ponta junto, a consulta da seção oferece o Montador, o texto vira desenho e a
 * barra sobrevive ao recarregar.
 */
const MARGEM_ESQ = 64
const MARGEM_DIR = 40

async function prancheta(page: Page, L: number) {
  await page.getByTestId("prancheta-da-viga").scrollIntoViewIfNeeded()
  const caixa = (await page.getByTestId("prancheta-da-viga").boundingBox())!
  const px = (x: number) => caixa.x + MARGEM_ESQ + (x / L) * (caixa.width - MARGEM_ESQ - MARGEM_DIR)
  return { px, y: (dy: number) => caixa.y + 120 + dy }
}

const reacao = (page: Page, apoio: string) => page.getByTestId(`linha-reacao-${apoio}`).locator("td").nth(2)

test("vigas e eixos: desenhar, resolver, consultar e guardar a barra", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Vigas ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-beam").click()
  await page.getByTestId("nova-viga").click()

  // A barra nova: 6 m, pino e rolete, 10 kN/m. Reações 30 e 30, M máximo 45 kN·m.
  await expect(page.getByTestId("estado-da-viga")).toHaveText("Isostática")
  await expect(reacao(page, "A")).toHaveText("30")
  await expect(reacao(page, "B")).toHaveText("30")
  await expect(page.getByTestId("extremo-momento")).toContainText("45 kN·m")
  await expect(page.getByTestId("grafico-M")).toBeVisible()
  await expect(page.getByTestId("reacao-A")).toContainText("30 kN ↑")

  // Força no meio: um clique e o valor logo ali (para baixo, como veio).
  let p = await prancheta(page, 6)
  await page.getByTestId("ferramenta-viga-forca").click()
  await page.mouse.click(p.px(3), p.y(0))
  await expect(page.getByTestId("valor-rapido-campo")).toBeFocused()
  await page.getByTestId("valor-rapido-campo").fill("20")
  await page.getByTestId("valor-rapido-campo").press("Enter")
  await expect(reacao(page, "A")).toHaveText("40")
  await expect(reacao(page, "B")).toHaveText("40")

  // Arrastar a força para 1,5 m: encaixa na grade e as reações mudam (45 e 35).
  await page.getByTestId("ferramenta-viga-selecionar").click()
  await page.mouse.move(p.px(3), p.y(-30))
  await page.mouse.down()
  await page.mouse.move(p.px(2.2), p.y(-30), { steps: 4 })
  await page.mouse.move(p.px(1.5) + 1, p.y(-30), { steps: 4 })
  await page.mouse.up()
  await expect(page.getByTestId("x-do-item")).toHaveValue("1,5")
  await expect(reacao(page, "A")).toHaveText("45")
  await expect(reacao(page, "B")).toHaveText("35")

  // O rolete fora da barra: a mensagem diz quem é e o desfazer volta.
  await page.mouse.click(p.px(6), p.y(14))
  await expect(page.getByTestId("tipo-do-apoio")).toHaveValue("rolete")
  await page.getByTestId("x-do-item").fill("8")
  await page.getByTestId("x-do-item").press("Enter")
  await expect(page.getByTestId("erro-da-viga")).toContainText("B")
  await expect(page.getByTestId("estado-da-viga")).toHaveText("Não resolve")
  await page.getByTestId("desfazer-viga").click()
  await expect(page.getByTestId("estado-da-viga")).toHaveText("Isostática")
  await expect(reacao(page, "B")).toHaveText("35")

  // O comprimento: o rolete da ponta acompanha.
  await page.getByTestId("comprimento-da-barra").fill("8")
  await page.getByTestId("comprimento-da-barra").press("Enter")
  await expect(page.getByTestId("comprimento-na-prancheta")).toHaveText("L = 8 m")
  await expect(page.getByTestId("linha-reacao-B").locator("td").nth(1)).toHaveText("8")

  // A consulta da seção: um clique no extremo do momento e as contas do Montador que ela preenche.
  await page.getByTestId("extremo-momento").click()
  await expect(page.getByTestId("valores-da-consulta")).toBeVisible()
  await expect(page.getByTestId("levar-ao-montador")).toContainText("Barra retangular: achar a altura")
  await page.getByTestId("eixo-girante").check()
  await expect(page.getByTestId("fadiga-da-consulta")).toContainText("σa")

  // Delete apaga a força; Ctrl+Z traz de volta.
  p = await prancheta(page, 8)
  await page.mouse.click(p.px(1.5), p.y(-30))
  await expect(page.getByTestId("x-do-item")).toHaveValue("1,5")
  await page.keyboard.press("Delete")
  await expect(page.getByTestId("item-P1")).toHaveCount(0)
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("item-P1")).toHaveCount(1)

  // Distribuída em dois cliques (2 a 6 m) no lugar de q1.
  await page.mouse.click(p.px(4), p.y(-20))
  await expect(page.getByTestId("x2-do-item")).toBeVisible()
  await page.keyboard.press("Delete")
  await page.getByTestId("ferramenta-viga-distribuida").click()
  await page.mouse.click(p.px(2), p.y(0))
  await expect(page.getByTestId("dica-da-viga")).toContainText("Clique no fim do trecho")
  await page.mouse.click(p.px(6), p.y(0))
  await page.getByTestId("valor-rapido-campo").fill("5")
  await page.getByTestId("valor-rapido-campo").press("Enter")
  // P = 20 kN em 1,5 e 5 kN/m de 2 a 6 m (20 kN no centro, 4 m): B = (20·1,5 + 20·4)/8 = 13,75.
  await expect(reacao(page, "B")).toHaveText("13,75")
  await expect(reacao(page, "A")).toHaveText("26,25")

  // O modelo em texto vira desenho.
  await page.getByTestId("abrir-texto-da-viga").click()
  await expect(page.getByTestId("texto-da-viga")).toHaveValue(/apoio 0 pino/)
  const engastada = "viga 4\nsecao retangular 50 100\nmaterial aco\napoio 0 engaste\nP 2 -3"
  await page.getByTestId("texto-da-viga").fill(engastada)
  await page.getByTestId("aplicar-texto").click()
  await expect(page.getByTestId("comprimento-na-prancheta")).toHaveText("L = 4 m")
  await expect(page.getByTestId("linha-reacao-A").locator("td").nth(4)).toHaveText("6")
  await page.getByTestId("texto-da-viga").fill(engastada.replace("P 2", "PP 2"))
  await page.getByTestId("aplicar-texto").click()
  await expect(page.getByTestId("erro-do-texto")).toContainText("Linha 5")

  // O Word da barra.
  const [word] = await Promise.all([page.waitForEvent("download"), page.getByTestId("word-da-viga").click()])
  expect(word.suggestedFilename()).toMatch(/\.docx$/)

  // Guardada: recarregar traz o engaste com a força.
  await expect(page.getByTestId("gravacao-da-viga")).toHaveText("Gravado")
  await page.reload()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-beam").click()
  await expect(page.getByTestId("comprimento-na-prancheta")).toHaveText("L = 4 m")
  await expect(page.getByTestId("linha-reacao-A").locator("td").nth(4)).toHaveText("6")
})
