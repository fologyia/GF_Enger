import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

const referencia = JSON.parse(readFileSync(new URL("../../../fixtures/referencias/modelo_estrutural.json", import.meta.url), "utf8"))
const arquivos = referencia.solidworks.arquivos as Record<string, string>
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } })
test.setTimeout(150_000)

const csv = (name: string, texto: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(texto, "latin1") })
const faixa = (page: Page) => page.getByTestId("faixa-da-etapa")

test("a peça entra, os casos saem para o SolidWorks e os resultados voltam, sem sair da sequência", async ({ page, request }) => {
  const nome = "Mesa passo a passo " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()

  // Da tela do projeto à página com as etapas, na ordem do trabalho.
  await page.getByRole("button", { name: "Ver todas as etapas" }).click()
  const pagina = page.getByTestId("sequencia-do-modelo")
  await expect(pagina.getByRole("heading", { level: 2 })).toHaveText(["Preparar", "Cargas", "SolidWorks", "Verificar", "Memorial"])
  await pagina.getByRole("button", { name: /Lista de corte e esqueleto/ }).click()

  // 1. A lista de corte e o esqueleto entram juntos e a peça aparece.
  await expect(faixa(page)).toContainText("Etapa 2 de 15")
  await page.getByLabel("Escolher arquivos", { exact: true }).setInputFiles([
    csv("portico_lista_de_corte.csv", referencia.materiais.csv), csv("portico_esqueleto.csv", arquivos["portico_esqueleto.csv"]),
  ])
  await page.getByRole("button", { name: "Importar", exact: true }).click()
  await expect(faixa(page)).toContainText("Esqueleto: portico_esqueleto.csv · Lista de corte recebida")
  await expect(page.getByTestId("prancheta-3d").locator("canvas")).toBeVisible()

  // 2. As cargas já abrem com a peça; um clique calcula, salva e manda ao plano.
  const lista = page.getByRole("navigation", { name: "Estrutura metálica passo a passo" })
  for (const etapa of ["Cargas do esqueleto", "Vento"]) {
    await lista.getByRole("button", { name: new RegExp(etapa) }).first().click()
    await expect(page.getByText("Em uso: portico_esqueleto.csv")).toBeVisible()
    if (etapa === "Cargas do esqueleto") {
      // O guarda-corpo suposto aparece com o peso dele e sai num clique, refazendo a conta.
      const suposto = page.getByRole("note").filter({ hasText: "supôs guarda-corpo" })
      await expect(suposto).toContainText("kN a mais no plano")
      await suposto.getByRole("button", { name: "Não tem guarda-corpo" }).click()
      await expect(suposto).toBeHidden()
      await page.getByRole("tab", { name: "Peso do guarda-corpo por viga" }).click()
      await expect(page.getByTestId("lugar-inferior").getByText("Nenhum item.")).toBeVisible()
    }
    await page.getByRole("button", { name: "Enviar ao plano de cargas" }).click()
    await expect(page.getByText("Ações enviadas ao plano de cargas. Cálculo registrado para o memorial.")).toBeVisible()
    await expect(faixa(page)).toContainText("No plano:")
  }
  await expect(faixa(page)).toContainText("W0, W90, W180, W270")
  await page.getByRole("button", { name: "Próxima: Plano de cargas" }).click()
  await expect(faixa(page)).toContainText("Casos prontos para o SolidWorks")

  // 3. Os casos saem e os resultados voltam na mesma tela.
  await page.getByRole("button", { name: "Próxima: Rodar no SolidWorks" }).click()
  await expect(page.getByText("Sem sobrecarga (SC)")).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Baixar os casos (CSV)" }).click()
  expect((await download).suggestedFilename()).toBe("solidworks-casos.csv")
  const recebidos = page.getByRole("region", { name: "O que já voltou do SolidWorks" })
  await expect(recebidos.getByRole("row").filter({ hasText: "PP" })).toContainText("falta")
  await page.getByLabel("Escolher arquivos", { exact: true }).setInputFiles(
    ["PP-forcas.csv", "PP-reacoes.csv"].map((n) => csv(n, arquivos[n])))
  await page.getByRole("button", { name: "Importar", exact: true }).click()
  await expect(recebidos.getByRole("row").filter({ hasText: "PP" })).toContainText(/8 barras.*recebidas/)
  await expect(faixa(page)).toContainText("Faltam forças ou reações")

  // 4. As verificações abrem com os resultados, e o memorial é a última etapa.
  await page.getByRole("button", { name: "Próxima: Esforços e barras" }).click()
  await expect(page.getByRole("tab", { name: /Casos importados/ })).toBeVisible()
  await lista.getByRole("button", { name: /Reações nas bases/ }).click()
  await page.getByRole("button", { name: "Salvar e registrar" }).click()
  await expect(faixa(page)).toContainText("Registrado no projeto")

  // O memorial leva as cargas, o vento e o plano, sem ninguém ter registrado um a um.
  const projetos = await (await request.get("/api/v1/projects")).json()
  const id = projetos.find((p: { nome: string }) => p.nome === nome).id
  const registros = await (await request.get(`/api/v1/projects/${id}/records`)).json()
  expect(registros.filter((r: { situacao: string }) => r.situacao === "atual").map((r: { capacidade: string }) => r.capacidade).sort())
    .toEqual(expect.arrayContaining(["cargas.esqueleto"]))
  expect(registros.filter((r: { situacao: string }) => r.situacao === "atual").length).toBeGreaterThanOrEqual(4)
  await expect(lista.getByRole("listitem").filter({ hasText: "Memorial" })).toBeVisible()

  // O ícone do módulo devolve a lista de ferramentas de sempre.
  await page.getByRole("button", { name: "Modelo estrutural", exact: true }).first().click()
  await expect(lista).toBeHidden()
})

test("no envio do Robot a etapa continua à vista antes da primeira remessa", async ({ page, request }) => {
  const nome = "Robot passo a passo " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await page.getByTestId("passo-a-passo").click()
  await page.getByTestId("sequencia-do-modelo").getByRole("button", { name: /Lista de corte e esqueleto/ }).click()
  await page.getByRole("button", { name: "Autodesk Robot" }).click()
  await expect(page.getByLabel("Nome do modelo")).toBeVisible()
  await expect(faixa(page)).toContainText("Etapa 2 de 15")
  await expect(page.getByRole("button", { name: "Autodesk Robot" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "SolidWorks Simulation" }).click()
  await expect(page.getByRole("link", { name: "Baixar macro de lista de corte" })).toBeVisible()
})
