import { expect, test, type Page } from "@playwright/test"

/**
 * Estruturas: Vigas e eixos e Conjuntos numa ferramenta só (2D). A viga antiga abre aqui como
 * estrutura; desenhando, as reações aparecem no próprio desenho sem trocar de modo; a peça pode ter a
 * seção pela forma; o torque num pórtico fica marcado como o que impede a conta.
 */

async function novoProjeto(page: Page, nome: string): Promise<string> {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`${nome} ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByRole("button", { name: "Engenharia", exact: true })).toBeVisible()
  return page.evaluate(() => JSON.parse(localStorage.getItem("gbenger-studio:estacao")!).state.projetoId as string)
}

test("a viga de Vigas e eixos abre em Estruturas e é gravada como estrutura", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Viga antiga")
  // Biapoiada de 6 m com 10 kN/m: 30 kN em cada apoio.
  const modelo = {
    L_m: 6, apoios: [{ id: "A", tipo: "pino", x_m: 0 }, { id: "B", tipo: "rolete", x_m: 6 }],
    cargas: [{ id: "q1", tipo: "distribuida", x_m: 0, x2_m: 6, valor: -10 }],
  }
  const criado = await request.post(`/api/v1/projects/${projeto}/documents`, {
    data: { tipo: "beam", nome: "Viga do piso", conteudo: { formato: "gbenger-studio/viga/v1", modelo } },
  })
  expect(criado.ok()).toBeTruthy()
  const doc = (await criado.json()) as { id: string }

  await page.reload()
  await page.locator('button[title^="Estrutura (viga) · versão"]').click()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
  // As reações já estão no desenho, no modo Montar.
  await expect(page.getByTestId("modo-Montar")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByTestId("reacao-A")).toContainText("30 kN")
  await expect(page.getByTestId("reacao-B")).toContainText("30 kN")

  // A peça veio com a forma e o material da viga.
  await page.getByTestId("ferramenta-selecionar").click()
  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  await page.getByTestId("enquadrar").click()
  await page.getByTestId(/^peca-/).first().locator("line").first().click({ force: true })
  await expect(page.getByTestId("secao-por-forma")).toHaveClass(/text-accent/)
  await expect(page.getByTestId("propriedades-da-secao")).toContainText("mm²")
  expect(caixa.width).toBeGreaterThan(100)

  // Uma mudança e salvar: o documento passa a guardar a estrutura.
  await page.getByTestId("ferramenta-forca").click()
  const meio = { x: caixa.x + caixa.width / 2, y: caixa.y + caixa.height / 2 }
  await page.mouse.click(meio.x, meio.y)
  await page.mouse.click(meio.x, meio.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("reacao-A")).toContainText(/3[45](,\d+)? kN/)
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()
  const salvo = (await (await request.get(`/api/v1/documents/${doc.id}`)).json()) as { conteudo: { portico?: { pecas: unknown[] } } }
  expect(salvo.conteudo.portico?.pecas.length).toBeGreaterThan(0)
  await page.reload()
  await expect(page.getByTestId("reacao-A")).toContainText(/3[45](,\d+)? kN/)
})

test("desenhando: reações no desenho, forma da seção, deslizante e torque marcado num pórtico", async ({ page }) => {
  await novoProjeto(page, "Estruturas")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()

  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number, fy = 0.6) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * fy })
  const [a, b, c, f] = [ponto(0.25), ponto(0.65), ponto(0.65, 0.25), ponto(0.45)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-apoio:pino").click()
  await page.mouse.click(a.x, a.y)
  await page.getByTestId("ferramenta-apoio:rolete").click()
  await page.mouse.click(b.x, b.y)
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(f.x, f.y)
  await page.mouse.click(f.x, f.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
  // Sem trocar de modo, as reações (verdes) já estão no desenho: somam os 10 kN.
  await expect(page.getByTestId("reacao-A1")).toContainText("kN")
  await expect(page.getByTestId("reacao-A2")).toContainText("kN")

  // A seção pela forma: A, I e W saem do interpretador do original.
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("peca-P1").locator("line").first().click({ force: true })
  await page.getByTestId("secao-por-forma").click()
  await expect(page.getByTestId("propriedades-da-secao")).toContainText("A 20000 mm²")

  // Torque na barra reta vale; com uma coluna, vira pórtico e o torque fica marcado.
  await page.getByTestId("ferramenta-torque").click()
  await page.mouse.click(ponto(0.35).x, ponto(0.35).y)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(b.x, b.y)
  await page.mouse.click(c.x, c.y)
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("guia-do-que-falta")).toContainText("Torque só vale numa barra reta")
  await expect(page.getByTestId("destaque-T1")).toBeVisible()
  // Desfazer tira a coluna e a conta volta.
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")

  // O deslizante: o trilho no painel.
  await page.getByTestId("ferramenta-apoio:deslizante").click()
  await page.mouse.click(ponto(0.45).x, ponto(0.45).y)
  // Trilho ao longo da barra: o núcleo de vigas não tem esse apoio, e o torque diz por quê.
  await expect(page.getByTestId("guia-do-que-falta")).toContainText("deslizante")
  await page.getByTestId("trilho-do-apoio").fill("90")
  await page.getByTestId("trilho-do-apoio").press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText(/Hiperestático/)
})
