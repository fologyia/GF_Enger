import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("calcula como a página original, adota o perfil mais leve, grava, registra e reabre pelo explorador", async ({ page, request }) => {
  const nome = `Plataforma metálica ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Vigas de piso")
  const tela = page.getByRole("main", { name: "Vigas de piso" })
  // A resposta e os dados ficam no painel da direita; as tabelas, nas abas de baixo.
  const painel = page.getByTestId("lugar-do-inspetor")
  const abaixo = page.getByTestId("lugar-inferior")
  const resultados = painel.getByRole("region", { name: "Resultados" })

  // Os valores iniciais da página: W 200 x 15,0 com 4 m de vão atende com 96 % (oráculo, caso "padrao").
  await expect(resultados.getByText("96 %", { exact: true })).toBeVisible()
  const desenho = tela.getByRole("group", { name: "Viga de piso biapoiada" })
  await expect(desenho).toBeVisible()

  // O vão se muda no próprio desenho: clicar na cota, digitar e Enter.
  await desenho.getByRole("button", { name: /: L = 4,00 m$/ }).click()
  const caixa = tela.getByRole("dialog", { name: "Vão (m)" })
  await caixa.getByRole("spinbutton", { name: "Vão (m)" }).fill("3.5")
  await caixa.getByRole("spinbutton", { name: "Vão (m)" }).press("Enter")
  await expect(caixa).toHaveCount(0)
  await expect(painel.getByRole("spinbutton", { name: "Vão (m)", exact: true })).toHaveValue("3.5")
  await expect(desenho.getByRole("button", { name: /: L = 3,50 m$/ })).toBeVisible()
  // A carga pontual ainda é zero: não tem rótulo no desenho, e entra pelo botão embaixo dele.
  await tela.getByRole("button", { name: "+ Equipamento no meio do vão (kN)" }).click()
  await tela.getByRole("dialog").getByRole("spinbutton").fill("5")
  await expect(desenho.getByRole("button", { name: /: P = 5,0 kN$/ })).toBeVisible()
  await tela.getByRole("dialog").getByRole("spinbutton").fill("0")
  await tela.getByRole("button", { name: "Fechar a edição" }).click()
  await painel.getByRole("spinbutton", { name: "Vão (m)", exact: true }).fill("4")
  await painel.getByRole("button", { name: "Ajuda: Vão (m)" }).hover()
  await expect(page.getByRole("tooltip")).toContainText("Distância entre os apoios da viga (m)")

  // Com 5,5 m a W 200 x 15,0 reprova e a página oferece a mais leve da família que atende.
  await painel.getByRole("spinbutton", { name: "Vão (m)", exact: true }).fill("5.5")
  await expect(resultados.getByText("277 %", { exact: true })).toBeVisible()
  await resultados.getByRole("button", { name: "Adotar W 200 x 26,6" }).click()
  await expect(painel.getByRole("combobox", { name: "Perfil", exact: true })).toHaveValue("W 200 x 26,6")
  await expect(resultados.getByText("83 %", { exact: true })).toBeVisible()
  const csv = page.waitForEvent("download")
  await expect(abaixo.getByRole("row", { name: /FLT|flambagem lateral/i }).first()).toBeVisible()
  await abaixo.getByRole("button", { name: "Verificações (CSV)" }).click()
  expect((await csv).suggestedFilename()).toBe("viga_de_piso_verificacoes.csv")

  // Tudo o que entrou e saiu também fica embaixo do desenho.
  await abaixo.getByRole("tab", { name: "Dados e resultados" }).click()
  await expect(abaixo.getByRole("region", { name: "Dados usados" }).getByText("W 200 x 26,6")).toBeVisible()

  await tela.getByRole("textbox", { name: "Nome da viga" }).fill("V-101")
  await tela.getByRole("button", { name: "Gravar no projeto" }).click()
  await expect(tela.getByText("Viga gravada no projeto (versão 1).")).toBeVisible()
  await tela.getByRole("button", { name: "Registrar no projeto" }).click()
  await expect(tela.getByText("Versão 1 registrada no projeto", { exact: false })).toBeVisible()
  const word = page.waitForEvent("download")
  await tela.getByRole("button", { name: "Memorial separado (Word)" }).click()
  expect((await word).suggestedFilename()).toBe("memorial-viga-de-piso.docx")

  // Outra viga no mesmo projeto; a primeira volta pelo explorador.
  await tela.getByRole("button", { name: "Nova viga" }).click()
  await expect(tela.getByRole("textbox", { name: "Nome da viga" })).toHaveValue("Viga de piso 2")
  await expect(painel.getByRole("combobox", { name: "Perfil", exact: true })).toHaveValue("W 200 x 15,0")
  await page.locator("[data-testid^='documento-']", { hasText: "V-101" }).click()
  await expect(tela.getByRole("textbox", { name: "Nome da viga" })).toHaveValue("V-101")
  await expect(painel.getByRole("combobox", { name: "Perfil", exact: true })).toHaveValue("W 200 x 26,6")
})

test("sem projeto aberto, mostra os erros de entrada do motor como a página original", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Vigas de piso")
  const tela = page.getByRole("main", { name: "Vigas de piso" })
  await expect(tela.getByText("Sem projeto aberto", { exact: false }).first()).toBeVisible()
  await expect(tela.getByRole("button", { name: "Gravar no projeto" })).toHaveCount(0)
  const painel = page.getByTestId("lugar-do-inspetor")
  await expect(painel.getByRole("region", { name: "Resultados" })).toBeVisible()
  const vao = painel.getByRole("spinbutton", { name: "Vão (m)", exact: true })
  await vao.fill("0.1")
  await expect(tela.getByRole("alert")).toHaveText("O vão precisa estar entre 0,3 e 30 m.")
  await expect(painel.getByRole("region", { name: "Resultados" })).toHaveCount(0)
  await vao.fill("4")
  await expect(painel.getByRole("region", { name: "Resultados" })).toBeVisible()
})
