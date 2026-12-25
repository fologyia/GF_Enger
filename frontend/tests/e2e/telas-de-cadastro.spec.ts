/** Materiais do projeto, Cálculos externos, Configurações e Fórmulas recebidas: lista e ficha, sem formulário comprido. */
import { expect, test } from "@playwright/test"

const MATERIAIS = "/#ferramenta:plataforma/materiais_tecnicos"
const EXTERNOS = "/#ferramenta:plataforma/calculos_manuais"

test.beforeEach(async ({ page, request }) => {
  const nome = `Cadastro ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await expect(page.getByTestId("pagina-do-projeto")).toBeVisible()
})

test("cadastra um material a partir de uma referência, compara, corrige e remove", async ({ page }) => {
  await page.goto(MATERIAIS)
  // Sem nenhum material, o cadastro já vem aberto.
  await page.getByRole("combobox", { name: "Partir de uma referência" }).selectOption("AISI 1020 laminado a quente")
  await expect(page.getByRole("spinbutton", { name: "Limite de escoamento Sy (MPa)" })).toHaveValue("210")
  await page.getByLabel("Nome", { exact: true }).fill("Barra da mesa")
  await page.getByRole("button", { name: "Salvar material do projeto" }).click()
  const ficha = page.getByRole("article")
  await expect(ficha.getByRole("heading", { name: "Barra da mesa" })).toBeVisible()
  await expect(ficha).toContainText("210")
  await expect(ficha).toContainText("Identificar a organização ou fonte emissora.")

  await page.getByRole("checkbox", { name: "Comparar Barra da mesa" }).check()
  await page.getByRole("combobox", { name: "Referência para comparar" }).selectOption({ index: 3 })
  const lado = page.getByRole("region", { name: "Lado a lado" })
  await expect(lado.getByRole("columnheader")).toHaveCount(3)
  await expect(lado.getByRole("row", { name: /Limite de escoamento Sy/ })).toContainText("210")

  // Mudança não gravada: trocar de ficha pergunta antes.
  await ficha.getByRole("button", { name: "Editar", exact: true }).click()
  await page.getByRole("spinbutton", { name: "Limite de escoamento Sy (MPa)" }).fill("235")
  page.once("dialog", (d) => void d.dismiss())
  await page.getByRole("button", { name: "Cancelar", exact: true }).click()
  await expect(page.getByRole("spinbutton", { name: "Limite de escoamento Sy (MPa)" })).toHaveValue("235")
  await page.getByRole("button", { name: "Salvar material do projeto" }).click()
  await expect(ficha).toContainText("235")

  page.once("dialog", (d) => void d.accept())
  await ficha.getByRole("button", { name: "Remover", exact: true }).click()
  await expect(page.getByRole("form", { name: "Novo material do projeto" })).toBeVisible()
})

test("cadastra um cálculo externo pelo modelo, registra no memorial, duplica e remove", async ({ page }) => {
  await page.goto(EXTERNOS)
  await page.getByRole("group", { name: "Modelo" }).getByRole("button", { name: "Ligação estrutural" }).click()
  await page.getByLabel("Título do cálculo", { exact: true }).fill("Chapa de topo")
  await expect(page.getByRole("textbox", { name: "Saídas 2: Grandeza" })).toHaveValue("Aproveitamento")
  await page.getByRole("combobox", { name: "Situação", exact: true }).selectOption("Informado")
  await page.getByRole("combobox", { name: "Resultado técnico", exact: true }).selectOption("Atende")
  await expect(page.getByText("Informe ao menos um valor em Saídas")).toBeVisible()
  await page.getByRole("textbox", { name: "Saídas 2: Valor" }).fill("0,72")
  await expect(page.getByText("Informe ao menos um valor em Saídas")).toHaveCount(0)
  await page.getByRole("button", { name: "Salvar cálculo externo", exact: true }).click()

  const ficha = page.getByRole("article", { name: "Ficha do cálculo" })
  await expect(ficha.getByRole("row", { name: /Aproveitamento/ })).toContainText("0,72")
  await ficha.getByTestId("registrar-no-projeto").click()
  const lista = page.getByRole("button", { name: /Chapa de topo/ })
  await expect(lista.getByLabel("No memorial")).toBeVisible()

  await ficha.getByRole("button", { name: "Duplicar para outra peça" }).click()
  await expect(ficha.getByRole("heading", { name: "Chapa de topo (cópia)" })).toBeVisible()
  await expect(ficha).toContainText("Ainda é um rascunho")
  await expect(ficha.getByTestId("registrar-no-projeto")).toBeDisabled()
  page.once("dialog", (d) => void d.accept())
  await ficha.getByRole("button", { name: "Remover", exact: true }).click()
  await expect(lista).toHaveCount(1)

  // Pelo explorador, abre a ficha do cálculo pedido.
  await page.getByRole("button", { name: "Novo cálculo" }).click()
  await page.getByLabel("Título do cálculo", { exact: true }).fill("Outro cálculo")
  await page.getByRole("button", { name: "Salvar cálculo externo", exact: true }).click()
  await expect(ficha.getByRole("heading", { name: "Outro cálculo" })).toBeVisible()
  await page.goto("/#settings")
  await page.getByRole("button", { name: /^Chapa de topo/ }).click()
  await expect(ficha.getByRole("heading", { name: "Chapa de topo" })).toBeVisible()

  // O que já está no memorial avisa que sai de lá.
  let pergunta = ""
  page.once("dialog", (d) => { pergunta = d.message(); void d.dismiss() })
  await ficha.getByRole("button", { name: "Remover", exact: true }).click()
  expect(pergunta).toContain("sai do memorial")
  await expect(lista).toHaveCount(1)
})

test("o favorito marcado em Configurações aparece na entrada, e o nome entra nos cadastros", async ({ page }) => {
  await page.goto("/#settings")
  await expect(page.getByRole("heading", { name: "Configurações", level: 1 })).toBeVisible()
  await expect(page.getByRole("region", { name: "Cópia de segurança" })).toBeVisible()
  // O servidor de teste não copia o banco: a opção nem aparece, em vez de um aviso vermelho.
  await expect(page.getByRole("button", { name: "Copiar o banco" })).toHaveCount(0)
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(page.getByText("Manifesto (sha256)")).toBeHidden()

  const favoritos = page.getByRole("region", { name: "Favoritos" })
  await favoritos.getByRole("searchbox").fill("placa")
  await favoritos.getByRole("button", { name: "Placas de base", exact: true }).click()
  await expect(favoritos.getByRole("button", { name: "Placas de base", exact: true })).toHaveAttribute("aria-pressed", "true")
  await page.getByLabel("Seu nome", { exact: true }).fill("Ana")
  await page.getByLabel("Seu nome", { exact: true }).press("Enter")

  await page.goto(EXTERNOS)
  await expect(page.getByLabel("Responsável pelo cálculo", { exact: true })).toHaveValue("Ana")

  await page.goto("/#settings")
  await page.getByRole("button", { name: "Início", exact: true }).click()
  await page.getByRole("region", { name: "Favoritos" }).getByRole("button", { name: "Placas de base" }).click()
  await expect(page).toHaveURL(/metalica\/placa_de_base/)
})

test("sem fórmula nenhuma, a área diz como elas chegam", async ({ page }) => {
  await page.goto("/#ferramenta:termica/formulas_recebidas_termica")
  await expect(page.getByTestId("sem-recebidas").getByRole("listitem")).toHaveCount(3)
  await page.getByRole("button", { name: "Criar fórmula" }).click()
  await expect(page).toHaveURL(/formulas\/formulas_de_artigos/)
})
