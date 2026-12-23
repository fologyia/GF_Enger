import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

const referencia = JSON.parse(readFileSync(new URL("../../../fixtures/referencias/modelo_estrutural.json", import.meta.url), "utf8"))
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } })

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).click()
}

test("importa o esqueleto, consulta nomes e registra o modelo 3D do projeto", async ({ page, request }) => {
  const nome = "Modelo estrutural " + Date.now()
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Nomes das barras")
  await page.getByLabel("Escolher arquivos", { exact: true }).first().setInputFiles({
    name: "portico_esqueleto.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(referencia.solidworks.arquivos["portico_esqueleto.csv"], "utf8"),
  })
  await page.getByRole("button", { name: "Importar", exact: true }).click()
  await expect(page.getByRole("img", { name: "Planta do modelo" })).toBeVisible()
  await abrir(page, "Modelo em 3D")
  await expect(page.getByTestId("prancheta-3d").locator("canvas")).toBeVisible()
  await page.getByRole("button", { name: "Salvar consulta" }).click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Memorial separado" }).click()
  expect((await download).suggestedFilename()).toBe("memorial-do-componente.docx")
})
