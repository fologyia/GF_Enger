import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

const referencia = JSON.parse(readFileSync(new URL("../../../fixtures/referencias/modelo_estrutural.json", import.meta.url), "utf8"))
const arquivos = referencia.solidworks.arquivos as Record<string, string>

/** A lista de corte e o esqueleto como a macro os deixa, com o nome da peça na frente. */
const daMacro = (peca: string) => ([["lista_de_corte", referencia.materiais.csv], ["esqueleto", arquivos["portico_esqueleto.csv"]]] as [string, string][])
  .map(([fim, texto]) => ({ name: `${peca.replaceAll(" ", "_")}_${fim}.csv`, mimeType: "text/csv", buffer: Buffer.from(texto, "latin1") }))
const enviar = (page: Page, peca: string) => page.getByLabel("Lista de corte e esqueleto", { exact: true }).setInputFiles(daMacro(peca))
const cartao = (page: Page, nome: string) =>
  page.getByTestId("projetos-de-estrutura").getByRole("listitem").filter({ has: page.getByRole("button", { name: `Ações do projeto ${nome}`, exact: true }) })
const etapas = (page: Page) => page.getByTestId("sequencia-do-modelo")
const voltar = (page: Page) => page.getByTestId("casa-da-area").click()

test("a peça solta vira projeto, e o cartão dele traz a foto do 3D e a etapa em que está", async ({ page }) => {
  const nome = `Suporte ${Date.now()}`
  await page.goto("/#area:estruturas_metalicas")
  await enviar(page, nome)
  // O projeto abre na sequência, com a peça dentro.
  await expect(etapas(page).getByRole("listitem").filter({ hasText: "Lista de corte e esqueleto" })).toContainText(`${nome.replaceAll(" ", "_")}_esqueleto.csv`)
  await expect(page.getByTestId("projeto-aberto")).toContainText(nome)

  await voltar(page)
  const dele = cartao(page, nome)
  await expect(dele).toContainText("1 de 11 etapas concluídas")
  await expect(dele).toContainText("Aberto")
  await expect.poll(() => dele.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(720)
  await expect(dele.locator("img")).toHaveCSS("opacity", "1")

  // O atalho do rodapé vai direto à próxima etapa; o cartão, à página com todas.
  await dele.getByRole("button", { name: /Cargas do esqueleto/ }).click()
  await expect(page.getByTestId("faixa-da-etapa")).toContainText("Cargas do esqueleto")
  await voltar(page)
  await dele.getByRole("button", { name: new RegExp(`${nome}.*etapas concluídas`) }).click()
  await expect(etapas(page)).toBeVisible()
})

test("a mesma peça de novo atualiza o projeto dela ou cria outro, a escolha", async ({ page }) => {
  const nome = `Mezanino ${Date.now()}`
  await page.goto("/#area:estruturas_metalicas")
  await enviar(page, nome)
  await expect(etapas(page)).toBeVisible()
  await voltar(page)

  await enviar(page, nome)
  const pergunta = page.getByRole("alert").filter({ hasText: `Já existe o projeto “${nome}”.` })
  await pergunta.getByRole("button", { name: "Cancelar" }).click()
  await expect(pergunta).toHaveCount(0)
  await enviar(page, nome)
  const [atualizou] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/import/solidworks") && r.request().method() === "POST"),
    pergunta.getByRole("button", { name: "Atualizar o modelo dele" }).click(),
  ])
  expect(atualizou.ok()).toBe(true)
  await expect(etapas(page)).toBeVisible()

  await voltar(page)
  await enviar(page, nome)
  await pergunta.getByRole("button", { name: `Criar “${nome} (2)”` }).click()
  await expect(etapas(page)).toBeVisible()
  await expect(page.getByTestId("projeto-aberto")).toContainText(`${nome} (2)`)
  await voltar(page)
  await expect(cartao(page, nome)).toHaveCount(1)
  await expect(cartao(page, `${nome} (2)`)).toHaveCount(1)
})

test("arquivos que não são da peça dizem por quê; o projeto em branco começa sem foto, é achado na busca e sai pelo menu", async ({ page }) => {
  const nome = `Passarela ${Date.now()}`
  await page.goto("/#area:estruturas_metalicas")
  await page.getByLabel("Lista de corte e esqueleto", { exact: true }).setInputFiles(
    Object.entries(arquivos).filter(([n]) => !n.includes("esqueleto")).map(([name, texto]) => ({ name, mimeType: "text/csv", buffer: Buffer.from(texto, "latin1") })))
  await expect(page.getByText("Estes arquivos são resultados de um estudo.")).toBeVisible()

  await page.getByRole("textbox", { name: "Nome do novo projeto" }).fill(nome)
  await page.getByRole("button", { name: "Criar em branco" }).click()
  await expect(etapas(page)).toBeVisible()
  await voltar(page)
  await expect(cartao(page, nome)).toContainText("Sem estrutura ainda")
  await expect(cartao(page, nome).locator("img")).toHaveCount(0)

  // A mesma busca acha projeto e ferramenta.
  const busca = page.getByRole("searchbox", { name: "Buscar projeto ou ferramenta" })
  await busca.fill(nome)
  await expect(page.getByTestId("projetos-de-estrutura").getByRole("listitem")).toHaveCount(1)
  await busca.fill("terças")
  await expect(page.getByTestId("projetos-de-estrutura")).toHaveCount(0)
  await expect(page.getByTestId("ferramentas-da-area").getByRole("button", { name: "Terças e travessas" })).toBeVisible()
  await busca.fill("")

  page.once("dialog", (d) => void d.accept())
  await cartao(page, nome).getByRole("button", { name: `Ações do projeto ${nome}` }).click()
  await page.getByRole("menuitem", { name: "Excluir projeto" }).click()
  await expect(cartao(page, nome)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Estruturas metálicas", level: 1 })).toBeVisible()
})
