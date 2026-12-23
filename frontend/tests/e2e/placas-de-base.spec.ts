import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

const referencia = JSON.parse(readFileSync(new URL("../../../fixtures/referencias/modelo_estrutural.json", import.meta.url), "utf8"))

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).first().click()
}

test("padroniza a placa nos pés do modelo, busca a mais leve e cobre o passo das bases", async ({ page, request }) => {
  const nome = "Bases do pórtico " + Date.now()
  const criou = await request.post("/api/v1/projects", { data: { nome } })
  expect(criou.ok()).toBe(true)
  const { id } = await criou.json()
  const formulario = new FormData()
  formulario.set("versao", "0")
  for (const [arquivo, texto] of Object.entries(referencia.robot.arquivos as Record<string, string>)) {
    formulario.append("arquivos", new File([texto], arquivo, { type: "text/plain" }))
  }
  const importou = await request.post(`/api/v1/modelo/projects/${id}/import/robot`, { multipart: formulario })
  expect(importou.ok(), await importou.text()).toBe(true)
  const pilares = ["1", "3"].map((barra) => ({ barra, eixo_forte: "Momento 2", perfil: "W 250 x 32,7" }))
  const vista = await importou.json()
  expect((await request.put(`/api/v1/modelo/projects/${id}`, {
    data: { versao: vista.documento.versao, membros: pilares },
  })).ok()).toBe(true)

  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await page.getByRole("button", { name: "Ver todas as etapas" }).click()
  const sequencia = page.getByTestId("sequencia-do-modelo")
  await expect(sequencia.getByRole("listitem").filter({ hasText: "Placas de base" })).toContainText("0 de 2 pés")

  await abrir(page, "Placas de base")
  // Abre com a placa padronizada dos dois pilares W 250 x 32,7 e o quadro dos pés, sem o das talas de emenda.
  await expect(page.getByTestId("talas-sugeridas")).toHaveCount(0)
  await expect(page.getByRole("combobox", { name: "Origem do perfil e das combinações" })).toHaveValue("padronizada")
  await expect(page.getByRole("combobox", { name: "Perfil dos pilares" })).toContainText("W 250 x 32,7 — 2 pés (Nó 1, Nó 4)")
  await expect(page.getByTestId("pes-do-modelo").getByRole("row")).toHaveCount(3)
  const [calculo] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/source-preview") && r.method() === "POST"),
    page.getByRole("button", { name: "Calcular", exact: true }).click(),
  ])
  expect(calculo.postDataJSON().repasse).toBe("padronizada:W 250 x 32,7")
  await page.getByRole("tab", { name: /Tabelas/ }).click()
  await expect(page.getByRole("heading", { name: "Pé a pé: a mesma placa em cada pé da estrutura" })).toBeVisible()

  const [busca] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/source-lightest")),
    page.getByRole("button", { name: "Buscar a base mais leve" }).click(),
  ])
  const leve = await busca.json()
  expect(leve.encontrada).toBe(true)
  await expect(page.getByTestId("base-mais-leve")).toContainText(`× ${leve.espessura_mm.toFixed(1).replace(".", ",")} mm`)
  const [adotada] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/source-preview") && r.method() === "POST"),
    page.getByRole("button", { name: "Adotar e calcular" }).click(),
  ])
  expect(adotada.postDataJSON().entrada).toMatchObject(leve.adotar)
  await expect(page.getByText("Pé a pé: a mesma placa em cada pé da estrutura")).toBeVisible()

  await page.getByLabel("Nome do documento").fill("Base W 250 padronizada")
  await page.getByRole("button", { name: "Salvar verificação" }).click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  await abrir(page, "Roteiro do projeto")
  await expect(sequencia.getByRole("listitem").filter({ hasText: "Placas de base" })).toContainText("2 de 2 pés com placa verificada")
})
