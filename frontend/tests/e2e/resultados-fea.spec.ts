import { expect, test } from "@playwright/test"

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } })

/** Bloco de 40 × 20 × 10 com a tensão subindo em X de 40 a 240 MPa, a deformação e o STL. */
const PACOTE = "tests/e2e/dados/bloco-solidworks.zip"

test("lê os resultados do SolidWorks, mostra a peça em 3D, emite o Word e guarda no projeto", async ({ page, request }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  const projeto = "Projeto FEA " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome: projeto } })).ok()).toBe(true)
  await page.goto("/")
  await page.getByRole("button", { name: new RegExp(projeto) }).first().click()
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Resultados do SolidWorks")
  await busca.getByRole("button", { name: "Resultados do SolidWorks" }).click()

  await page.locator("input[type=file]").setInputFiles(PACOTE)
  const cena = page.getByTestId("campo-na-peca")
  await expect(cena).toHaveAttribute("data-superficie", "stl")
  await expect(cena).toHaveAttribute("data-pronto", "true")
  await page.getByLabel("fy, escoamento (MPa)").fill("200")
  const resposta = page.getByRole("region", { name: "Conclusão da análise" })
  await expect(resposta).toContainText("240,0 MPa")
  await expect(page.getByRole("checkbox", { name: /Só acima de 200,0 MPa/ })).toBeVisible()

  // Clicar no meio da peça, vista de frente, lê o nó do centro da face.
  await page.getByRole("button", { name: "Frontal", exact: true }).click()
  await page.waitForTimeout(300)
  await cena.locator("canvas").click()
  await expect(page.getByLabel("Ponto escolhido")).toContainText("140,0 MPa em (20,00; 10,00; 10,00) mm")

  await page.getByRole("tab", { name: /^Faces/ }).click()
  await page.getByRole("textbox", { name: /Nome da face/ }).first().fill("Face de apoio")
  await expect(page.getByLabel("Ponto escolhido")).toContainText("Face de apoio")
  await page.getByRole("tab", { name: /^Distribuição/ }).click()
  await expect(page.getByRole("figure", { name: "Quantos nós em cada faixa de tensão" }).locator("svg").first()).toBeVisible()
  await expect(page.getByRole("figure", { name: /Tensão ao longo de X/ })).toContainText("fy")

  const download = page.waitForEvent("download")
  await page.getByLabel("Nome do estudo").fill("Bloco de teste")
  await page.getByRole("button", { name: "Memorial em Word" }).click()
  expect((await download).suggestedFilename()).toBe("Bloco de teste.docx")

  await page.getByRole("button", { name: "Guardar como novo" }).click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  // Os arquivos enviados viajam com o projeto, mas não aparecem como documentos.
  await expect(page.getByTestId(/^documento-/)).toHaveCount(1)

  await page.getByRole("combobox", { name: "Abrir estudo" }).selectOption("")
  await expect(page.getByRole("heading", { name: "Do SolidWorks ao memorial" })).toBeVisible()
  await page.getByRole("combobox", { name: "Abrir estudo" }).selectOption({ label: "Bloco de teste" })
  await expect(resposta).toContainText("240,0 MPa")
  expect(erros).toEqual([])
})
