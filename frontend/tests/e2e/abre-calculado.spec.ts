import { expect, test } from "@playwright/test"

/** As ferramentas que abrem já calculadas com os valores iniciais, com desenho no meio e a resposta à direita. */
const ACO = [
  "contraventamento_estrutura", "degrau_escada", "escada_marinheiro", "estruturas_aco", "forcas_localizadas", "monovia", "viga_mista",
  "contencao_lateral", "aberturas_alma", "tercas", "ligacoes_estruturais", "projeto_parafusos", "emenda_pilar", "ligacao_rigida",
  "nos_tubulares", "ligacao_contraventamento", "placa_de_base", "fadiga_estrutural", "incendio",
]
const ANALISES = ["analise_estatica", "circulo_mohr", "analise_fadiga", "analise_sensibilidade"]
const EXEMPLO = "Valores iniciais de exemplo: troque pelos da sua peça."

test("as ferramentas da Estrutura metálica abrem calculadas, com desenho", async ({ page }) => {
  test.setTimeout(150_000)
  await page.goto("/#overview")
  for (const id of ACO) {
    await test.step(id, async () => {
      await page.goto(`/#ferramenta:metalica/${id}`)
      const painel = page.getByTestId("lugar-do-inspetor")
      await expect(painel.getByText(EXEMPLO)).toBeVisible()
      await expect(page.getByTestId("lugar-inferior").getByRole("table").first()).toBeVisible()
      await expect(page.getByRole("main").locator("svg[role=img], svg[aria-label], img, canvas, [data-testid*=cena]").first()).toBeVisible()
      await expect(page.getByText("Preencha os dados no painel da direita e clique em Calcular.")).toHaveCount(0)
    })
  }
})

test("sem esforço nenhum a tela diz que está sem carga, e não que atende", async ({ page }) => {
  await page.goto("/#ferramenta:metalica/estruturas_aco")
  const resposta = page.getByTestId("lugar-do-inspetor").getByRole("region", { name: "Resultados" })
  await expect(resposta.getByText("Sem carga")).toBeVisible()
  await page.getByTestId("lugar-do-inspetor").getByRole("spinbutton", { name: /^Esforço axial de cálculo/ }).fill("50")
  // Com 3 m a barra passa da esbeltez limite: a resposta diz o motivo, e não só que reprovou.
  await expect(resposta.getByText(/^não atende$/i)).toBeVisible()
  await expect(resposta.getByRole("status")).toContainText("Esbeltez KL/r > 200")
  await expect(resposta.getByText("Sem carga")).toHaveCount(0)
  await page.getByTestId("lugar-do-inspetor").getByRole("spinbutton", { name: /^Comprimento L \(m\)/ }).fill("2")
  await expect(resposta.getByText(/^atende$/i)).toBeVisible()
})

test("as análises avançadas e o vento em edificações abrem calculados", async ({ page }) => {
  await page.goto("/#overview")
  for (const id of ANALISES) {
    await test.step(id, async () => {
      await page.goto(`/#ferramenta:analises/${id}`)
      await expect(page.getByTestId("lugar-do-inspetor").getByText(EXEMPLO)).toBeVisible()
    })
  }
  await page.goto("/#ferramenta:cargas/vento_nbr6123")
  await expect(page.getByTestId("lugar-do-inspetor").getByText(EXEMPLO)).toBeVisible()
})

test("mudar um dado refaz a conta sozinha, sem apagar o resultado, e um dado inválido avisa", async ({ page }) => {
  await page.goto("/#ferramenta:metalica/projeto_parafusos")
  const painel = page.getByTestId("lugar-do-inspetor"), centro = page.getByRole("main")
  await expect(centro.getByTestId("junta-mecanica")).toContainText("4 × M16 8.8")
  await painel.getByRole("spinbutton", { name: /^Número de parafusos/ }).fill("6")
  await expect(centro.getByTestId("junta-mecanica")).toContainText("6 × M16 8.8")
  await expect(painel.getByText(EXEMPLO)).toHaveCount(0)
  await expect(centro.getByRole("button", { name: "Baixar Word" })).toBeEnabled()

  await painel.getByRole("spinbutton", { name: /^Número de parafusos/ }).fill("0")
  await expect(centro.getByRole("alert")).toBeVisible()
  await expect(centro.getByRole("button", { name: "Baixar Word" })).toBeDisabled()
  await expect(centro.getByTestId("junta-mecanica")).toBeVisible()
  await painel.getByRole("spinbutton", { name: /^Número de parafusos/ }).fill("8")
  await expect(centro.getByRole("alert")).toHaveCount(0)
  await expect(centro.getByRole("button", { name: "Baixar Word" })).toBeEnabled()
})
