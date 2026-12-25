import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("calcula como a página original, troca de caso, grava, registra e reabre pelo explorador", async ({ page, request }) => {
  const nome = `Travamentos ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Contenção lateral")
  const tela = page.getByRole("main", { name: "Contenção lateral (travamentos)" })
  // A resposta e os dados ficam no painel da direita; as tabelas, nas abas de baixo.
  const painel = page.getByTestId("lugar-do-inspetor")
  const abaixo = page.getByTestId("lugar-inferior")
  const resultado = painel.getByRole("region", { name: "Resultado" })

  // Os valores iniciais da página (referência, caso "padrao"): viga, contenção de translação.
  await expect(resultado.getByText("28 %", { exact: true })).toBeVisible()
  await expect(resultado.getByText("O elemento atende a todas as verificações aplicáveis", { exact: false })).toBeVisible()
  await expect(resultado.getByText("Valores iniciais de exemplo: troque pelos da sua peça.")).toBeVisible()
  await expect(abaixo.getByRole("cell", { name: "32,91 kN" })).toBeVisible()
  await expect(tela.getByRole("img", { name: "Contenção lateral: a barra travada e o corte" })).toBeVisible()
  await painel.getByRole("button", { name: "Ajuda: Distância entre contenções (mm)" }).hover()
  await expect(page.getByRole("tooltip")).toContainText("Distância entre os pontos travados")

  // A distância também muda na etiqueta em cima do desenho, e o desenho acompanha.
  await tela.getByRole("button", { name: /Distância entre contenções: 2000 mm/ }).click()
  const caixa = tela.getByRole("dialog", { name: "Distância entre contenções (mm)" })
  await caixa.getByRole("spinbutton").fill("1500")
  await caixa.getByRole("spinbutton").press("Enter")
  await expect(painel.getByRole("spinbutton", { name: "Distância entre contenções (mm)" })).toHaveValue("1500")
  await expect(tela.getByText("L_b = 1500 mm")).toBeVisible()
  await expect(resultado.getByText("Valores iniciais de exemplo: troque pelos da sua peça.")).toHaveCount(0)
  await painel.getByRole("spinbutton", { name: "Distância entre contenções (mm)" }).fill("2000")

  // Caso "torcao_continua": a barra some e entra a contenção de torção.
  await expect(painel.getByRole("region", { name: "3. Barra de contenção" })).toBeVisible()
  await painel.getByRole("combobox", { name: "Tipo de contenção" }).selectOption("Viga — contenção de torção contínua")
  await expect(painel.getByRole("region", { name: "3. Barra de contenção" })).toHaveCount(0)
  await painel.getByRole("spinbutton", { name: "β (kN·m/rad)" }).fill("2000")
  await expect(resultado.getByText("212 %", { exact: true })).toBeVisible()
  await expect(resultado.getByText("O elemento não atende: Distorção da alma.")).toBeVisible()

  const word = page.waitForEvent("download")
  await tela.getByRole("button", { name: "Baixar o memorial (Word)" }).click()
  expect((await word).suggestedFilename()).toBe("memorial_contencao_lateral.docx")

  await tela.getByRole("textbox", { name: "Nome" }).fill("Laje sobre V-1")
  await tela.getByRole("button", { name: "Gravar no projeto" }).click()
  await expect(tela.getByText("Gravado (versão 1).")).toBeVisible()
  await tela.getByRole("button", { name: "Registrar a contenção no projeto ativo" }).click()
  await expect(tela.getByText("Registrado (versão 1)")).toBeVisible()
  const doRegistro = page.waitForEvent("download")
  await tela.getByRole("button", { name: "Word do registro" }).click()
  expect((await doRegistro).suggestedFilename()).toBe("memorial_contencao_lateral.docx")

  // Outra contenção no mesmo projeto; a primeira volta pelo explorador.
  await tela.getByRole("button", { name: "Novo" }).click()
  await expect(tela.getByRole("textbox", { name: "Nome" })).toHaveValue("Contenção 2")
  await expect(painel.getByRole("combobox", { name: "Tipo de contenção" }))
    .toHaveValue("Viga — contenção de translação (mesa comprimida)")
  await page.locator("[data-testid^='documento-']", { hasText: "Laje sobre V-1" }).click()
  await expect(tela.getByRole("textbox", { name: "Nome" })).toHaveValue("Laje sobre V-1")
  await expect(painel.getByRole("combobox", { name: "Tipo de contenção" })).toHaveValue("Viga — contenção de torção contínua")
})

test("a Flambagem de colunas abre a contenção com N_Sd, o maior trecho e os travamentos", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Flambagem de colunas")
  const coluna = page  // os dados ficam no painel da direita, a resposta no centro
  // Caso "travamentos_padrao" da referência do botão: perfil I, 4 m, um travamento no meio.
  await coluna.getByRole("combobox", { name: "Tipo de seção" }).selectOption("Perfil I (por dimensões)")
  await coluna.getByRole("spinbutton", { name: "Comprimento total da coluna L (mm)" }).fill("4000")
  await coluna.getByRole("switch", { name: "Informar onde a coluna é travada (alturas, em x e em y)" }).check()
  await coluna.getByRole("button", { name: "Verificar a barra de travamento" }).click()

  await expect(page.getByRole("main", { name: "Contenção lateral (travamentos)" })).toBeVisible()
  const tela = page.getByTestId("lugar-do-inspetor")
  await expect(tela.getByRole("combobox", { name: "Tipo de contenção" })).toHaveValue("Pilar ou barra comprimida (translação)")
  await expect(tela.getByRole("spinbutton", { name: "N_Sd (kN)" })).toHaveValue("72")
  await expect(tela.getByRole("spinbutton", { name: "Distância entre contenções (mm)" })).toHaveValue("2000")
  await expect(tela.getByRole("spinbutton", { name: "Número de contenções" })).toHaveValue("1")
  await expect(tela.getByRole("region", { name: "Resultado" })).toBeVisible()
})

test("sem projeto: o erro de perfil para a conta, como na página", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Contenção lateral")
  const tela = page.getByRole("main", { name: "Contenção lateral (travamentos)" })
  await expect(tela.getByText("Sem projeto aberto", { exact: false })).toBeVisible()
  const painel = page.getByTestId("lugar-do-inspetor")
  await painel.getByRole("radio", { name: "Soldado (informar)" }).check()
  await painel.getByRole("spinbutton", { name: "d (mm)" }).fill("20")
  await expect(tela.getByRole("alert")).toHaveText("Perfil: As mesas ocupam toda a altura do perfil.")
  await expect(painel.getByRole("region", { name: "Resultado" })).toHaveCount(0)
})

test.describe("em inglês", () => {
  test.use({ locale: "en-GB" })

  test("a tela e as escolhas em inglês", async ({ page }) => {
    await page.goto("/#overview")
    await page.getByRole("button", { name: "Find tools", exact: true }).click()
    const busca = page.getByRole("dialog", { name: "Find tools" })
    await busca.getByRole("searchbox").fill("Lateral restraints")
    await busca.getByRole("button", { name: /Lateral restraints/ }).click()
    const tela = page.getByRole("main", { name: "Lateral restraints" })
    const painel = page.getByTestId("lugar-do-inspetor")
    await expect(painel.getByRole("region", { name: "1. What is braced" })).toBeVisible()
    await expect(painel.getByRole("combobox", { name: "Type of restraint" }))
      .toContainText("Beam — translational brace (compression flange)")
    await expect(painel.getByRole("region", { name: "Result" }).getByText(/^passes$/i)).toBeVisible()
    await expect(tela.getByRole("button", { name: "Download the report (Word)" })).toBeVisible()
  })
})

test("se a rede falha na primeira conta, a tela pede de novo sozinha", async ({ page }) => {
  let pedidos = 0
  await page.route("**/lateral-restraint/calculate", (rota) => ++pedidos === 1 ? rota.abort() : rota.continue())
  await page.goto("/#overview")
  await abrir(page, "Contenção lateral")
  await expect(page.getByTestId("lugar-do-inspetor").getByRole("region", { name: "Resultado" }).getByText("28 %", { exact: true })).toBeVisible()
  expect(pedidos).toBeGreaterThan(1)
  await expect(page.getByRole("alert")).toHaveCount(0)
})
