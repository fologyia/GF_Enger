import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

const entrada = (page: Page) => page.getByRole("heading", { name: "Onde você vai trabalhar?" })
const lista = (page: Page) => page.getByTestId("ferramentas-da-area")

async function projeto(request: APIRequestContext, nome: string) {
  const criado = await request.post("/api/v1/projects", { data: { nome } })
  expect(criado.ok()).toBe(true)
  return ((await criado.json()) as { id: string }).id
}

test("começa sempre pela entrada, e cada retângulo mostra só o que é da área", async ({ page }) => {
  await page.goto("/")
  await expect(entrada(page)).toBeVisible()
  for (const area of ["estruturas_metalicas", "maquinas", "pecas", "gbcad", "fluidos_termica", "formulas", "calculos"]) await expect(page.getByTestId(`area-${area}`)).toBeVisible()

  await page.getByTestId("area-estruturas_metalicas").click()
  await expect(page.getByRole("heading", { name: "Estruturas metálicas", level: 1 })).toBeVisible()
  const trilho = page.getByRole("navigation", { name: "Módulos da área" })
  await expect(trilho.getByTestId("modulo-metalica")).toBeVisible()
  await expect(trilho.getByTestId("modulo-maquinas")).toHaveCount(0)
  await lista(page).getByRole("button", { name: "Terças e travessas" }).click()
  await expect(page.getByRole("main", { name: "Terças e travessas" })).toBeVisible()

  // O F5 fica na ferramenta; o Voltar do navegador passa pela área e chega na entrada.
  await page.reload()
  await expect(page.getByRole("main", { name: "Terças e travessas" })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("heading", { name: "Estruturas metálicas", level: 1 })).toBeVisible()
  await page.goBack()
  await expect(entrada(page)).toBeVisible()

  // Abrir o programa de novo volta à entrada, mesmo com uma ferramenta usada antes.
  await page.goForward()
  await lista(page).getByRole("button", { name: "Placas de base" }).click()
  await expect(page.getByRole("main", { name: "Placas de base" })).toBeVisible()
  await page.goto("about:blank")
  await page.goto("/")
  await expect(entrada(page)).toBeVisible()
})

test("Máquinas abre o cálculo direto da lista e guarda os mais usados", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("area-maquinas").click()
  await expect(page.getByRole("region", { name: "Para começar" })).toBeVisible()
  await page.getByRole("searchbox", { name: "Buscar por peça, esforço ou outro nome" }).fill("belleville")
  await expect(lista(page).getByRole("button")).toHaveCount(1)
  await page.getByRole("searchbox", { name: "Buscar por peça, esforço ou outro nome" }).fill("")
  await lista(page).getByRole("button", { name: "Engrenagem cilíndrica" }).click()
  await expect(page.getByRole("heading", { name: "Engrenagem cilíndrica", level: 2 })).toBeVisible()

  await page.getByTestId("casa-da-area").click()
  const usadas = page.getByRole("region", { name: "Mais usadas" })
  await expect(usadas.getByRole("button").first()).toContainText("Engrenagem cilíndrica")
  await expect(usadas.getByRole("button")).toHaveCount(8)
})

test("um modelo de Fluidos já abre montado, na área dele", async ({ page, request }) => {
  const nome = `Entrada fluidos ${Date.now()}`
  await projeto(request, nome)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).click()
  await page.getByTestId("inicio").click()
  await page.getByTestId("area-fluidos_termica").click()
  await lista(page).getByRole("button", { name: "Golpe de aríete" }).click()
  await expect(page.locator(".react-flow__node")).toHaveCount(3)
  await expect(page.getByTestId("trocar-area")).toContainText("Fluidos e térmica")
  await expect(page.getByTestId("modulo-fluidos")).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByTestId("projeto-aberto")).toContainText(nome)
})

test("a tela das Fórmulas começa pela fórmula digitada", async ({ page, request }) => {
  const nome = `Entrada fórmulas ${Date.now()}`
  await projeto(request, nome)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).click()
  await page.getByTestId("trocar-area").click()
  await page.getByTestId("ir-para-formulas").click()
  const campo = page.getByLabel("Digite ou cole uma fórmula")
  await campo.fill("M = q*L^2/")
  await expect(page.getByRole("button", { name: "Abrir a folha" })).toBeDisabled()
  await campo.fill("M = q*L^2/8")
  await expect(page.getByTestId("previa-da-formula").locator(".katex").first()).toBeVisible()
  await page.getByRole("button", { name: "Abrir a folha" }).click()
  await expect(page.locator(".react-flow__node")).toHaveCount(1)
  await expect(page.getByTestId("variavel-q")).toBeVisible()
  await expect(page.getByTestId("trocar-area")).toContainText("Fórmulas")
})

test("Continuar abre o documento, diz se atende, e a busca acha projeto e documento", async ({ page, request }) => {
  const marca = Date.now()
  const id = await projeto(request, `Ponte ${marca}`)
  for (const [nome, entradaDaPeca] of [[`Rolamento ${marca}`, {}], [`Parafuso ${marca}`, { forca_kN: 5000 }]] as const) {
    const salvo = await request.post(`/api/v1/machines/assistente_cargas/projects/${id}`, {
      data: { modo: nome.startsWith("Rol") ? "rolamento" : "parafuso_axial", entrada: entradaDaPeca, nome, versao: 0 },
    })
    expect(salvo.ok()).toBe(true)
  }
  await page.goto("/")
  const continuar = page.getByTestId("continuar")
  await expect(continuar.getByRole("button", { name: new RegExp(`Parafuso ${marca}`) })).toContainText("Não atende")
  const rolamento = continuar.getByRole("button", { name: new RegExp(`Rolamento ${marca}`) })
  await expect(rolamento).toContainText("Atende")
  await expect(rolamento).toContainText("agora")
  await rolamento.click()
  await expect(page.locator("#calculo-aberto option:checked")).toHaveText(`Rolamento ${marca}`)
  await expect(page.getByRole("heading", { name: "Seleção de rolamento", level: 2 })).toBeVisible()

  await page.getByTestId("inicio").click()
  await page.getByRole("button", { name: /^Buscar ferramenta, projeto ou documento/ }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(String(marca))
  await expect(busca.getByRole("listitem").filter({ hasText: "2 documentos" })).toContainText(`Ponte ${marca}`)
  await busca.getByRole("button", { name: new RegExp(`^Parafuso ${marca}`) }).click()
  await expect(page.locator("#calculo-aberto option:checked")).toHaveText(`Parafuso ${marca}`)
})
