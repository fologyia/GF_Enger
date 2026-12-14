import { Buffer } from "node:buffer"

import { expect, type Page, test } from "@playwright/test"

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jE1sAAAAASUVORK5CYII="

async function novoProjeto(page: Page, nome: string): Promise<string> {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`${nome} ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  const lerProjeto = () => page.evaluate(() => {
    const salvo = localStorage.getItem("gbenger-studio:estacao")
    return salvo ? (JSON.parse(salvo) as { state: { projetoId?: string | null } }).state.projetoId ?? null : null
  })
  await expect.poll(lerProjeto).not.toBeNull()
  return (await lerProjeto())!
}

async function abrirAnaliseComFundo(page: Page) {
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Análise sobre desenho", exact: true }).click()
  await page.getByRole("button", { name: "Nova análise sobre desenho" }).click()
  const prancheta = page.getByTestId("prancheta-da-analise")
  const abrir = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Abrir fundo" }).click()
  await (await abrir).setFiles({ name: "peca.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") })
  const svg = prancheta.getByLabel("Desenho com as marcas de análise")
  await expect(svg.locator("image")).toHaveCount(1)
  await prancheta.getByRole("button", { name: "Marcar", exact: true }).click()
  return svg
}

test("marcar um ponto pergunta o que é; o pino em corte simples abre com a figura e as cotas", async ({ page }) => {
  await novoProjeto(page, "Peças do desenho")
  const svg = await abrirAnaliseComFundo(page)
  await svg.click({ position: { x: 230, y: 230 } })

  const pergunta = page.getByTestId("o-que-e-isto")
  await expect(pergunta).toBeVisible()
  await expect(pergunta.getByTestId("familia-pino")).toContainText("Pino")
  await expect(pergunta.getByTestId("familia-solda")).toBeVisible()
  await pergunta.getByTestId("familia-pino").click()
  await expect(pergunta.getByTestId("variante-pino-duplo")).toContainText("Duas seções de corte")
  await pergunta.getByTestId("variante-pino-simples").click()

  const ficha = page.getByTestId("ficha-da-peca")
  await expect(ficha).toBeVisible()
  await expect(ficha.getByTestId("figura-da-peca").locator("svg")).toBeVisible()
  // A letra pedida fica na cota dela, com o limite; corte simples não tem a chapa de dentro.
  await expect(ficha.getByTestId("cota-F_lig")).toHaveText("F_lig ≤ 19,6 kN")
  await expect(ficha.getByTestId("cota-t_b")).toHaveCount(0)
  await expect(ficha.getByTestId("resultado-da-ficha")).toHaveText("F_lig ≤ 19,6 kN")

  // Um pino mais grosso, digitado na cota da figura, aguenta mais.
  const diametro = ficha.getByTestId("cota-d_p")
  await diametro.fill("24")
  await diametro.press("Enter")
  await expect(ficha.getByTestId("resultado-da-ficha")).not.toHaveText("F_lig ≤ 19,6 kN")

  // Agora achar o diâmetro, com a força de uma variável criada na hora.
  await ficha.getByTestId("achar-d_p").click()
  await expect(ficha.getByTestId("achar-d_p")).toBeChecked()
  await expect(ficha.getByTestId("cota-d_p")).toContainText("d_p ≥")
  const forca = ficha.getByTestId("cota-F_lig")
  await forca.fill("F_pino = 30")
  await forca.press("Enter")
  await expect(forca).toHaveValue("30")
  await expect(ficha.getByTestId("selo-da-variavel").filter({ hasText: "=F_pino" })).toBeVisible()
  await expect(ficha.getByTestId("resultado-da-ficha")).toContainText("d_p ≥")

  // Conferir: com o diâmetro adotado na figura, passou ou não.
  await ficha.getByTestId("modo-conferir").click()
  await expect(ficha.getByTestId("resultado-da-ficha")).toContainText(/passou|não passou/)

  await ficha.getByRole("button", { name: "Fechar" }).click()
  await expect(page.getByTestId("peca-da-marca")).toHaveText("Pino · Corte simples")
  await expect(page.getByRole("button", { name: /^1 · Pino · corte simples/ })).toBeVisible()

  // Trocar a peça: a coluna em balanço já vem com K = 2.
  await page.getByTestId("abrir-ficha").click()
  await page.getByTestId("trocar-a-peca").click()
  // A troca abre nas formas da peça atual; "Voltar" mostra as outras peças.
  await expect(page.getByTestId("variante-pino-simples")).toBeVisible()
  await page.getByRole("button", { name: "Voltar às peças" }).click()
  await page.getByTestId("familia-coluna").click()
  await page.getByTestId("variante-coluna-balanco").click()
  await expect(ficha.getByTestId("cota-K")).toHaveValue("2")
  await expect(ficha.getByTestId("cota-d")).toContainText("d ≥")
})

test("toda peça que o servidor oferece aparece com figura nos cartões", async ({ page, request }) => {
  const resposta = await request.get("/api/v1/drawing-analysis/sources")
  expect(resposta.ok()).toBeTruthy()
  const { familias } = await resposta.json() as { familias: { id: string; variantes: { id: string }[] }[] }
  expect(familias.length).toBeGreaterThan(0)
  await novoProjeto(page, "Figuras das peças")
  const svg = await abrirAnaliseComFundo(page)
  await svg.click({ position: { x: 230, y: 230 } })
  const pergunta = page.getByTestId("o-que-e-isto")
  await expect(pergunta).toBeVisible()
  for (const familia of familias) {
    const cartao = pergunta.getByTestId(`familia-${familia.id}`)
    await expect(cartao.locator("svg")).toHaveCount(1)
    await cartao.click()
    for (const variante of familia.variantes) {
      await expect(pergunta.getByTestId(`variante-${variante.id}`).locator("svg"), variante.id).toHaveCount(1)
    }
    await pergunta.getByRole("button", { name: "Voltar às peças" }).click()
  }
})

test("o Word leva a figura de cada peça, com as cotas", async ({ page }) => {
  await novoProjeto(page, "Word com figuras")
  const svg = await abrirAnaliseComFundo(page)
  await svg.click({ position: { x: 230, y: 230 } })
  await page.getByTestId("familia-pino").click()
  await page.getByTestId("variante-pino-simples").click()
  const ficha = page.getByTestId("ficha-da-peca")
  await expect(ficha.getByTestId("resultado-da-ficha")).toHaveText("F_lig ≤ 19,6 kN")
  await ficha.getByRole("button", { name: "Fechar" }).click()

  const pedido = page.waitForRequest("**/api/v1/drawing-analysis/report")
  const baixado = page.waitForEvent("download")
  await page.getByRole("button", { name: "Word", exact: true }).click()
  const corpo = (await pedido).postDataJSON() as { marcas: { id: string }[]; figuras: Record<string, string> }
  expect(Object.keys(corpo.figuras)).toEqual([corpo.marcas[0]!.id])
  // PNG em base64, de bom tamanho: a figura com as cotas, três vezes maior que na tela.
  expect(corpo.figuras[corpo.marcas[0]!.id]).toMatch(/^iVBORw0KGgo/)
  expect(corpo.figuras[corpo.marcas[0]!.id]!.length).toBeGreaterThan(10_000)
  expect((await baixado).suggestedFilename()).toBe("analise-sobre-desenho.docx")
})

test("a força do pino vem da estrutura do projeto e atualiza com ela", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Pino da estrutura")
  const portico = {
    formato: "gbenger-studio/conjunto/v2",
    nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 6000, y: 0 }],
    pecas: [{ id: "P1", nome: "Viga", no_i: "N1", no_j: "N2", forma: { tipo: "retangular", medidas: [100, 300] } }],
    apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
    cargas: [{ id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" }],
    casos: ["C1"], combinacoes: [],
  }
  const criado = await request.post(`/api/v1/projects/${projeto}/documents`, { data: { tipo: "assembly", nome: "Viga do galpão", conteudo: { portico } } })
  expect(criado.ok()).toBeTruthy()
  await page.reload()
  const svg = await abrirAnaliseComFundo(page)
  await svg.click({ position: { x: 230, y: 230 } })
  await page.getByTestId("familia-pino").click()
  await page.getByTestId("variante-pino-duplo").click()
  const ficha = page.getByTestId("ficha-da-peca")
  await ficha.getByTestId("achar-d_p").click()
  await expect(ficha.getByTestId("achar-d_p")).toBeChecked()

  // q·L/2 = 10 · 6000 / 2 = 30 kN no pino do apoio N1.
  const esforcos = ficha.getByTestId("esforcos-de-estruturas")
  await expect(esforcos).toContainText("Nó N1")
  await esforcos.getByRole("button", { name: /Força que passa pelo pino do nó N1/ }).click()
  await esforcos.getByTestId("usar-em-F_lig").click()
  await expect(ficha.getByTestId("cota-F_lig")).toHaveValue("30")
  await expect(ficha).toContainText("Viga do galpão · C1 · Nó N1")

  // A carga dobra na estrutura: "Atualizar com a estrutura" traz os 60 kN.
  const doc = await request.get(`/api/v1/projects/${projeto}`)
  const documento = (await doc.json() as { documentos: { id: string; tipo: string; versao: number }[] }).documentos.find((d) => d.tipo === "assembly")!
  const gravado = await request.put(`/api/v1/documents/${documento.id}`, {
    data: { versao: documento.versao, conteudo: { portico: { ...portico, cargas: [{ ...portico.cargas[0], wi: -20 }] } } },
  })
  expect(gravado.ok()).toBeTruthy()
  await ficha.getByTestId("atualizar-de-estruturas").click()
  await expect(ficha.getByTestId("cota-F_lig")).toHaveValue("60")
})
