import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("calcula a grade, registra o memorial e envia as ações ao plano", async ({ page, request }) => {
  const nome = `Plataforma de cargas ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Cargas do esqueleto")
  await page.getByRole("button", { name: "Calcular e salvar", exact: true }).click()
  await expect(page.getByText("Versão 1 salva no projeto.")).toBeVisible()
  await expect(page.locator("canvas").first()).toBeVisible()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  await page.getByRole("button", { name: "Enviar ao plano de cargas" }).click()
  await expect(page.getByText("Ações enviadas ao plano de cargas.")).toBeVisible()
  await abrir(page, "Plano de cargas")
  await expect(page.getByRole("tab", { name: "Combinações normativas", exact: true })).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Baixar plano-de-cargas.xlsx" }).click()
  expect((await download).suggestedFilename()).toBe("plano-de-cargas.xlsx")
})

test("alterna as zonas de pressão da edificação e consulta as reações do pórtico", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Vento em edificações")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.locator("canvas").first()).toBeVisible()
  await page.getByRole("combobox", { name: "Vista", exact: true }).selectOption({ index: 1 })
  await expect(page.getByRole("button", { name: "Calcular", exact: true })).toBeEnabled()
  await page.getByRole("tab", { name: "Reações do pórtico" }).click()
  await expect(page.getByRole("table")).toBeVisible()
  await page.getByText("Diagrama M", { exact: true }).click()
  await expect(page.getByRole("img", { name: "Diagrama M", exact: true })).toBeVisible()
})

test("calcula vento aberto pela grade e combina um caso informado", async ({ page }) => {
  await page.goto("/#overview")
  await abrir(page, "Vento em estruturas abertas")
  await expect(page.getByRole("combobox", { name: "Como calcular o vento" })).toHaveValue("grade")
  await page.getByText("O que esta página não faz", { exact: true }).click()
  await expect(page.getByText(/geometrias irregulares ou vento diagonal/i)).toBeVisible()
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await page.getByRole("tab", { name: "Resultados", exact: true }).click()
  await expect(page.getByTestId("lugar-inferior").getByText("22,8027", { exact: true })).toBeVisible()
  await page.getByRole("combobox", { name: "Direção mostrada", exact: true }).selectOption("Y")
  await expect(page.getByRole("button", { name: "Calcular", exact: true })).toBeEnabled()
  await page.getByRole("tab", { name: "Forças por nível", exact: true }).click()
  await expect(page.getByRole("columnheader", { name: "Cortante do andar (kN)" })).toBeVisible()
  await page.getByRole("tab", { name: "Forças nos nós", exact: true }).click()
  await expect(page.getByRole("columnheader", { name: "Por pilar (kN)" })).toBeVisible()
  await page.getByRole("tab", { name: "Coeficientes", exact: true }).click()
  await expect(page.getByRole("columnheader", { name: "η", exact: true })).toBeVisible()
  await page.getByRole("tab", { name: "Aplicação simplificada por nível" }).click()
  await expect(page.getByRole("table")).toBeVisible()

  await abrir(page, "Casos e combinações de carga")
  await page.getByRole("button", { name: "Adicionar caso de carga" }).click()
  await page.getByLabel("Nome", { exact: true }).fill("Peso da plataforma")
  await page.getByRole("spinbutton", { name: "Força Z (kN)", exact: true }).fill("-10")
  await page.getByRole("button", { name: "Adicionar combinação" }).click()
  await page.getByRole("spinbutton", { name: "Fator de Peso da plataforma" }).fill("1.25")
  await page.getByRole("button", { name: "Calcular", exact: true }).click()
  await expect(page.getByRole("cell", { name: "-12,5", exact: true })).toBeVisible()
})

test("vento viga a viga usa o esqueleto do projeto, e a grade guarda o perfil escolhido", async ({ page, request }) => {
  const nome = `Vento com esqueleto ${Date.now()}`
  const { id } = await (await request.post("/api/v1/projects", { data: { nome } })).json()
  const arquivo = JSON.parse(readFileSync(new URL("../../../fixtures/referencias/modelo_estrutural.json", import.meta.url), "utf8"))
    .solidworks.arquivos["portico_esqueleto.csv"] as string
  const importado = await request.post(`/api/v1/modelo/projects/${id}/import/solidworks`, {
    multipart: { versao: "0", arquivos: { name: "portico_esqueleto.csv", mimeType: "text/csv", buffer: Buffer.from(arquivo) } },
  })
  expect(importado.ok(), await importado.text()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Vento em estruturas abertas")
  const inspetor = page.getByTestId("lugar-do-inspetor")
  const metodo = inspetor.getByRole("combobox", { name: "Como calcular o vento" })
  const origem = inspetor.getByRole("combobox", { name: "Origem das barras" })
  const calcular = inspetor.getByRole("button", { name: "Calcular", exact: true })

  // Com o esqueleto no projeto a tela já abre calculada, na direção que mais carrega.
  await expect(metodo).toHaveValue("barras")
  await expect(origem).toHaveValue("modelo")
  await expect(page.locator("canvas").first()).toBeVisible()
  await expect(inspetor.getByText("Direção governante (°)")).toBeVisible()
  await page.getByRole("tab", { name: "Cargas nas barras", exact: true }).click()
  await expect(page.getByRole("cell").first()).toBeVisible()

  // O desenho da frente acompanha a direção escolhida.
  await page.getByRole("button", { name: "O que o vento vê", exact: true }).click()
  const frente = page.getByRole("img", { name: "O que o vento vê", exact: true })
  await expect(frente).toBeVisible()
  const antes = await frente.getAttribute("src")
  await page.getByRole("combobox", { name: "Direção mostrada", exact: true }).selectOption("W0")
  await expect(frente).not.toHaveAttribute("src", antes!)

  await page.getByRole("button", { name: "Estrutura em 3D", exact: true }).click()
  await expect(page.locator("canvas").first()).toBeVisible()

  // Tira uma barra do vento e troca o perfil de outra; as mudanças valem na conta e ficam gravadas.
  await page.getByRole("tab", { name: "Barras do modelo", exact: true }).click()
  await page.getByRole("checkbox", { name: "Recebe vento: Pilar[1]", exact: true }).uncheck()
  const perfilDaBarra = page.getByRole("combobox", { name: "Perfil: Pilar[2]", exact: true })
  await perfilDaBarra.fill("W 310 x 32,7")
  await perfilDaBarra.press("Enter")
  await expect(page.getByText(/^2 de \d+ barras com mudança$/)).toBeVisible()
  await page.getByRole("button", { name: "Recalcular com as mudanças" }).click()
  await expect(page.getByRole("spinbutton", { name: "Medida maior (mm): Pilar[2]", exact: true })).toHaveValue("313")
  await page.getByRole("button", { name: "Calcular e salvar", exact: true }).click()
  await expect(page.getByText("Versão 1 salva no projeto.")).toBeVisible()
  await expect(page.getByRole("checkbox", { name: "Recebe vento: Pilar[1]", exact: true })).not.toBeChecked()
  await page.getByRole("tab", { name: "Cargas nas barras", exact: true }).click()
  await expect(page.getByRole("cell", { name: "Pilar[1]", exact: true })).toHaveCount(0)
  await expect(page.getByRole("cell", { name: "Pilar[2]", exact: true }).first()).toBeVisible()

  await origem.selectOption("digitadas")
  await inspetor.getByRole("button", { name: "Adicionar barra", exact: true }).click()
  await calcular.click()
  await expect(page.getByRole("cell", { name: "Barra", exact: true }).first()).toBeVisible()

  await metodo.selectOption({ label: "Pórticos regulares (grade)" })
  const perfil = inspetor.getByRole("combobox", { name: "Perfil das vigas" })
  await perfil.selectOption("W 310 x 32,7")
  await expect(inspetor.getByRole("spinbutton", { name: /Altura das vigas/ })).toHaveCount(0)
  await calcular.click()
  await page.getByRole("tab", { name: "Forças por nível", exact: true }).click()
  await expect(page.getByRole("img", { name: "Diagrama das forças por nível" })).toBeVisible()
  await metodo.selectOption({ label: "Viga a viga, pilar a pilar" })
  await metodo.selectOption({ label: "Pórticos regulares (grade)" })
  await expect(perfil).toHaveValue("W 310 x 32,7")
})
