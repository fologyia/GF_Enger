import { expect, test } from "@playwright/test"

import { irParaTela } from "./ajudas"

/** Botão direito na aba e no explorador renomeia o documento; a versão não muda e o nome fica gravado. */
test("renomeia o documento pela aba e pelo explorador", async ({ page }) => {
  await page.goto("/#overview")
  await page.getByTestId("nome-do-projeto").fill(`Renomear ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("pagina-do-projeto")).toBeVisible()  // projeto criado e aberto
  await page.getByTestId("nova-montagem").click()
  await page.getByTestId("nova-montagem-solidos").click()
  const aba = page.getByRole("tablist", { name: "Documentos abertos" })
  await expect(aba.getByRole("tab", { name: "Montagem" })).toBeVisible()

  await aba.getByRole("tab", { name: "Montagem" }).click({ button: "right" })
  await page.getByTestId("menu-de-contexto").getByRole("menuitem", { name: "Renomear" }).click()
  await page.getByTestId("novo-nome").fill("Eixo da bomba")
  await page.getByTestId("novo-nome").press("Enter")
  await expect(aba.getByRole("tab", { name: "Eixo da bomba" })).toBeVisible()
  const explorador = page.locator("[data-testid^='documento-']", { hasText: "Eixo da bomba" })
  await expect(explorador).toBeVisible()

  await explorador.click({ button: "right" })
  await page.getByTestId("menu-de-contexto").getByRole("menuitem", { name: "Renomear" }).click()
  await page.getByTestId("novo-nome").fill("Eixo intermediário")
  await page.getByTestId("novo-nome").press("Enter")
  await expect(aba.getByRole("tab", { name: "Eixo intermediário" })).toBeVisible()

  // Esc desiste e o duplo clique também abre a edição.
  await aba.getByRole("tab", { name: "Eixo intermediário" }).dblclick()
  await page.getByTestId("novo-nome").fill("Não grava")
  await page.getByTestId("novo-nome").press("Escape")
  await expect(aba.getByRole("tab", { name: "Eixo intermediário" })).toBeVisible()

  await page.reload()
  await expect(page.locator("[data-testid^='documento-']", { hasText: "Eixo intermediário" })).toBeVisible()
})

/** E7/E8: o projeto vai para um arquivo e volta como projeto novo, com os documentos e as versões. */
test("exporta o projeto num arquivo e importa como projeto novo", async ({ page }) => {
  await page.goto("/#overview")
  const nome = `Backup ${Date.now()}`
  await page.getByTestId("nome-do-projeto").fill(nome)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("pagina-do-projeto")).toBeVisible()  // projeto criado e aberto
  await page.getByTestId("nova-montagem").click()
  await page.getByTestId("nova-montagem-solidos").click()
  // A montagem abre quando o servidor responde; só então ir para Projetos (senão ela puxa a tela de volta).
  await expect(page.getByRole("tab", { name: /Montagem/ }).first()).toBeVisible()
  await irParaTela(page, "Projetos")
  await page.getByTestId("projetos").getByRole("button", { name: new RegExp(nome) }).click()
  await expect(page.locator("tbody tr", { hasText: "Montagem" })).toHaveCount(1)

  const [baixado] = await Promise.all([page.waitForEvent("download"), page.getByTestId("exportar-projeto").click()])
  expect(baixado.suggestedFilename()).toBe(`${nome}.gbenger.json`)
  await expect(page.getByText(`Projeto ${nome} exportado (1 documentos`).first()).toBeVisible()

  await irParaTela(page, "Projetos")
  await page.getByTestId("arquivo-de-projeto").setInputFiles(await baixado.path())
  await expect(page.getByText(`Projeto ${nome} importado como projeto novo.`).first()).toBeVisible()
  // O importado já abre na página dele.
  await expect(page.locator("tbody tr", { hasText: "Montagem" })).toHaveCount(1)
  await irParaTela(page, "Projetos")
  await expect(page.getByTestId("projetos").getByRole("button", { name: new RegExp(nome) })).toHaveCount(2)

  await page.getByTestId("arquivo-de-projeto").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("não é json") })
  await expect(page.getByText("O arquivo não é um projeto do GBEnger Studio.").first()).toBeVisible()
})

/** Exclui a montagem pelo explorador (com confirmação, e Cancelar não apaga) e depois o projeto inteiro. */
test("exclui a montagem e o projeto, sempre perguntando antes", async ({ page }) => {
  await page.goto("/#overview")
  const nome = `Excluir ${Date.now()}`
  await page.getByTestId("nome-do-projeto").fill(nome)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("pagina-do-projeto")).toBeVisible()
  await page.getByTestId("nova-montagem").click()
  await page.getByTestId("nova-montagem-solidos").click()
  const aba = page.getByRole("tablist", { name: "Documentos abertos" })
  await expect(aba.getByRole("tab", { name: "Montagem" })).toBeVisible()
  const explorador = page.locator("[data-testid^='documento-']", { hasText: "Montagem" })

  // Cancelar a pergunta não apaga nada.
  page.once("dialog", (d) => { expect(d.message()).toContain("Excluir a montagem"); void d.dismiss() })
  await explorador.click({ button: "right" })
  await page.getByTestId("menu-de-contexto").getByRole("menuitem", { name: "Excluir montagem" }).click()
  await expect(explorador).toBeVisible()

  page.once("dialog", (d) => void d.accept())
  await explorador.click({ button: "right" })
  await page.getByTestId("menu-de-contexto").getByRole("menuitem", { name: "Excluir montagem" }).click()
  await expect(page.getByText('"Montagem" foi excluído.').first()).toBeVisible()
  await expect(explorador).toHaveCount(0)
  await expect(aba.getByRole("tab", { name: "Montagem" })).toHaveCount(0)

  await irParaTela(page, "Projetos")
  await expect(page.getByTestId("projetos").getByRole("button", { name: new RegExp(nome) })).toHaveCount(1)
  await page.getByTestId("projetos").getByRole("button", { name: new RegExp(nome) }).click()
  page.once("dialog", (d) => { expect(d.message()).toContain("Exportar antes"); void d.accept() })
  await page.getByTestId("excluir-projeto").click()
  await expect(page.getByText(`Projeto "${nome}" excluído.`).first()).toBeVisible()
  await expect(page.getByTestId("projetos").getByRole("button", { name: new RegExp(nome) })).toHaveCount(0)

  await page.reload()
  await expect(page.getByTestId("projetos").getByRole("button", { name: new RegExp(nome) })).toHaveCount(0)
})
