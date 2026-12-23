import { expect, test } from "@playwright/test"

const parte = (page: import("@playwright/test").Page, nome: string) =>
  page.getByTestId("pagina-do-projeto").getByRole("navigation").getByRole("button", { name: nome, exact: true }).click()

test("da lista à página do projeto: dados em rascunho, tarefa, registro no memorial e busca", async ({ page, request }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  const nome = "Página " + Date.now()
  await page.goto("/#overview")
  await page.getByTestId("nome-do-projeto").fill(nome)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("pagina-do-projeto")).toContainText(nome)

  // O que se escreveu continua ali depois de passar por outra parte, e só vai ao servidor ao salvar.
  await parte(page, "Dados do projeto")
  await page.getByLabel("Cliente", { exact: true }).fill("Usina Norte")
  await parte(page, "Planejamento")
  await expect(page).toHaveURL(/gestao_projetos\/planejamento$/)
  await parte(page, "Dados do projeto")
  await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue("Usina Norte")
  await expect(page.getByText("Há mudanças não gravadas")).toBeVisible()
  await page.getByRole("button", { name: "Salvar cadastro" }).click()
  await expect(page.getByText("Tudo gravado")).toBeVisible()

  await parte(page, "Tarefas")
  await page.getByLabel("Título da tarefa").fill("Conferir a solda")
  await page.getByRole("button", { name: "Adicionar tarefa" }).click()
  const situacao = page.getByRole("combobox", { name: "Situação: Conferir a solda" })
  await situacao.selectOption("Concluído")
  await page.reload()
  await expect(situacao).toHaveValue("Concluído")

  // O texto do memorial grava sem emitir e não some ao salvar o cadastro.
  await parte(page, "Memorial e entrega")
  await page.getByLabel("Conclusão geral").fill("Atende com folga.")
  await page.getByRole("button", { name: "Gravar", exact: true }).click()
  await expect(page.getByText("Há mudanças não gravadas")).toBeHidden()
  await parte(page, "Dados do projeto")
  await page.getByLabel("Código", { exact: true }).first().fill("MC-7")
  await page.getByRole("button", { name: "Salvar cadastro" }).click()
  await expect(page.getByText("Tudo gravado")).toBeVisible()
  await page.reload()
  await parte(page, "Memorial e entrega")
  await expect(page.getByLabel("Conclusão geral")).toHaveValue("Atende com folga.")

  // A lista acha pelo cliente, em cartões ou em linhas, e o menu do cartão renomeia.
  await page.getByRole("button", { name: "Todos os projetos" }).click()
  await page.getByRole("searchbox").fill("usina norte")
  await expect(page.getByTestId("projetos").getByRole("listitem")).toHaveCount(1)
  await page.getByRole("button", { name: "Lista", exact: true }).click()
  await expect(page.getByTestId("projetos-em-linhas").getByRole("row")).toHaveCount(2)
  await page.getByRole("button", { name: "Mais ações" }).click()
  await page.getByRole("menuitem", { name: "Renomear" }).click()
  await page.getByTestId("novo-nome").fill(nome + " B")
  await page.getByTestId("novo-nome").press("Enter")
  await expect(page.getByTestId("projetos-em-linhas").getByRole("button", { name: nome + " B" })).toBeVisible()
  const projetos = await (await request.get("/api/v1/projects")).json() as { nome: string }[]
  expect(projetos.some((p) => p.nome === nome + " B")).toBe(true)
  expect(erros).toEqual([])
})
