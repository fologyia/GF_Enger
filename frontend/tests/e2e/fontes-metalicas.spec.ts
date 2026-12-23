import { expect, test } from "@playwright/test"

test("usa a base técnica ao calcular o contraventamento", async ({ page, request }) => {
  const nome = "Projeto de contraventamento " + Date.now()
  const criou = await request.post("/api/v1/projects", { data: { nome } })
  expect(criou.ok()).toBe(true)
  const { id } = await criou.json()
  const rota = "/api/v1/projects/" + id + "/design-basis"
  const consulta = await request.get(rota)
  expect(consulta.ok()).toBe(true)
  const base = (await consulta.json()).padroes.anglo
  expect((await request.put(rota, { data: { versao: 0, base } })).ok()).toBe(true)

  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Contraventamento")
  await busca.getByText("Contraventamento", { exact: true }).click()
  await page.getByRole("combobox", { name: "Trazer do modelo" }).selectOption("base")
  await expect(page.getByText("A base técnica fornece", { exact: false })).toBeVisible()
  const [resposta] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/source-preview")),
    page.getByRole("button", { name: "Calcular", exact: true }).click(),
  ])
  expect(resposta.ok()).toBe(true)
  await expect(page.getByRole("region", { name: "Resultados", exact: true })).toBeVisible()
  const resultado = await resposta.json()
  await page.getByRole("button", { name: "Levar para a ligação de contraventamento" }).click()
  const verificacao = page.getByRole("heading", { name: "Ligação de contraventamento", exact: true })
  await expect(verificacao).toBeVisible()
  const [ligacao] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/ligacao_contraventamento/preview") && r.method() === "POST"),
    page.getByRole("button", { name: "Calcular", exact: true }).click(),
  ])
  expect(ligacao.postDataJSON().entrada).toMatchObject({
    P_tracao_kN: resultado.forcas_para_chapa.P_tracao_kN,
    P_compressao_kN: resultado.forcas_para_chapa.P_compressao_kN,
    theta_graus: resultado.forcas_para_chapa.theta_graus,
    criterio_anglo: true, metodo: "LRFD",
  })
})
