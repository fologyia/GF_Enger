import { readFileSync } from "node:fs"
import { expect, test } from "@playwright/test"

test("importa um plano do SolidWorks e adota perfis em um pórtico no navegador", async ({ page, request }) => {
  const nome = `Perfis por grupo ${Date.now()}`
  const novo = await request.post("/api/v1/projects", { data: { nome } })
  expect(novo.ok()).toBe(true)
  const projeto = (await novo.json()).id as string
  const arquivo = JSON.parse(readFileSync(new URL("../../../fixtures/referencias/modelo_estrutural.json", import.meta.url), "utf8"))
    .solidworks.arquivos["portico_esqueleto.csv"] as string
  const importado = await request.post(`/api/v1/modelo/projects/${projeto}/import/solidworks`, {
    multipart: { versao: "0", arquivos: { name: "portico_esqueleto.csv", mimeType: "text/csv", buffer: Buffer.from(arquivo) } },
  })
  expect(importado.ok()).toBe(true)

  const perfil = "W 200 x 46,1 (H)"
  const estrutura = await request.post(`/api/v1/projects/${projeto}/documents`, { data: {
    tipo: "assembly", nome: "Pórtico para conferir", conteudo: {
      portico: {
        formato: "gbenger-studio/conjunto/v2",
        nos: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 0, y: 3000 }, { id: "C", x: 6000, y: 3000 }, { id: "D", x: 6000, y: 0 }],
        pecas: [["P1", "Pilar 1", "A", "B"], ["V", "Viga", "B", "C"], ["P2", "Pilar 2", "D", "C"]]
          .map(([id, nome, no_i, no_j]) => ({ id, nome, no_i, no_j, forma: { tipo: "perfil", perfil } })),
        apoios: [{ id: "S1", no: "A", tipo: "engaste" }, { id: "S2", no: "D", tipo: "engaste" }],
        cargas: [{ id: "F", tipo: "forca", no: "B", fx: 2000, fy: -5000 }], peso_proprio: true,
      },
    },
  } })
  expect(estrutura.ok()).toBe(true)
  const documento = (await estrutura.json()).id as string

  await page.goto("/")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByRole("button", { name: "Importar esqueleto" }).click()
  const importacao = page.getByRole("dialog", { name: "Importar esqueleto" })
  await expect(importacao.getByLabel("Plano do esqueleto")).toBeVisible()
  await importacao.getByRole("button", { name: "Criar pórtico com este plano" }).click()
  await expect(page.getByTestId("prancheta-do-conjunto")).toBeVisible()
  await expect(page.locator("[data-testid^='peca-B']").first()).toBeVisible()

  await page.getByRole("button", { name: /Pórtico para conferir/ }).first().click()
  await page.getByRole("button", { name: "Dimensionar grupos" }).click()
  const dimensionamento = page.getByRole("dialog", { name: "Dimensionar grupos" })
  await dimensionamento.getByRole("combobox", { name: "Pilar 1", exact: true }).selectOption("0")
  await dimensionamento.getByRole("combobox", { name: "Pilar 2", exact: true }).selectOption("0")
  await dimensionamento.getByRole("combobox", { name: "Viga", exact: true }).selectOption("1")
  await dimensionamento.getByRole("combobox", { name: "Grupo 1", exact: true }).selectOption(perfil)
  await dimensionamento.getByRole("combobox", { name: "Grupo 2", exact: true }).selectOption("W 150 x 13,0")
  await dimensionamento.getByRole("button", { name: "Calcular alternativas" }).click()
  await expect(dimensionamento.getByText("Estrutura atual")).toBeVisible()
  await dimensionamento.getByRole("button", { name: "Adotar" }).click()
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.")).toBeVisible()
  const salvo = await request.get(`/api/v1/documents/${documento}`)
  expect((await salvo.json()).conteudo.portico.pecas.find((p: { id: string }) => p.id === "V").forma.perfil).toBe("W 150 x 13,0")
})
