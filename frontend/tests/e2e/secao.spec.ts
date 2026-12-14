import { expect, test } from "@playwright/test"

/** Valores do programa original (fixtures/referencias/secoes_tela.json, modelo I). */
test("aplica um modelo, muda uma medida, salva e reabre a seção do projeto", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  const prancheta = page.getByTestId("prancheta-da-secao")
  await expect(prancheta.getByLabel("Esboço da seção")).toBeVisible()
  const cartoes = page.getByTestId("cartoes-da-secao")
  await expect(cartoes).toContainText("58,08")
  await expect(cartoes).toContainText("malha")

  for (const [medida, valor] of [["d", "330"], ["bf", "165"], ["tf", "13,2"], ["tw", "8,8"]]) {
    const campo = page.getByTestId(`medida-${medida}`)
    await campo.fill(valor)
    await campo.press("Enter")
  }
  await page.getByTestId("aplicar-modelo").click()
  await expect(cartoes).toContainText("70,28")

  await page.getByRole("tab", { name: "Propriedades" }).click()
  await expect(page.getByTestId("propriedades-da-secao")).toContainText("7.027,68")
  await expect(page.getByText("Pelo contorno (motor exato)")).toBeVisible()
  const teste = page.getByTestId("teste-do-desenho")
  await expect(teste).toContainText("graus livres")
  await expect(teste).toContainText("Ponha uma letra numa cota")

  await page.getByTestId("salvar-secao").click()
  await expect(page.getByText("Seção salva no projeto.").first()).toBeVisible()
  await page.reload()
  await page.getByRole("tab", { name: "Geometria" }).click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("70,28")
})

test("abre um DXF, salva no catálogo, reabre e encosta um perfil", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção DXF ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  await page.getByTestId("arquivo-dxf").setInputFiles("../fixtures/exemplos/secao_chapa_furada.dxf")
  await page.getByRole("checkbox", { name: "COTAS" }).uncheck()
  await page.getByTestId("abrir-dxf").click()
  await expect(page.getByText("2 entidades entraram")).toBeVisible()
  const cartoes = page.getByTestId("cartoes-da-secao")
  await expect(cartoes).toContainText("187,43") // 200×100 − furo Ø40, em cm²

  const nome = `Chapa E2E ${Date.now()}`
  await page.getByTestId("nome-no-catalogo").fill(nome)
  await page.getByTestId("salvar-no-catalogo").click()
  await expect(page.getByText(`${nome} salva no catálogo`)).toBeVisible()
  await page.getByTestId("abrir-salva").selectOption(nome)
  await expect(cartoes).toContainText("187,43")

  await page.getByTestId("perfil-do-catalogo").selectOption("Barra 100×16")
  await page.getByTestId("por-perfil").click()
  await expect(page.getByText("Barra 100×16 entrou encostado")).toBeVisible()
})

test("calcula as tensões da seção com os mapas e as junções", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção tensões ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")

  await page.getByRole("tab", { name: "Análise" }).click()
  const cartoes = page.getByTestId("cartoes-de-tensao")
  await expect(cartoes).toContainText("16,9") // Mx = 10 kN·m, como na tela original
  await expect(page.getByTestId("mapa-de-tensoes")).toBeVisible()
  const vy = page.getByTestId("esforco-vy")
  await vy.fill("50")
  await vy.press("Enter")
  await expect(page.getByText("Cisalhamento nas junções (para a solda)")).toBeVisible()
  await page.getByRole("tab", { name: "von Mises" }).click()
  const mapa = page.getByTestId("mapa-de-tensoes")
  await expect(mapa).toHaveAttribute("data-tipo", "mises")
  await expect(page.getByTestId("rodape-do-mapa")).toContainText("von Mises máx.")
  // Parado sobre o centro da seção, o mapa lê as tensões do ponto.
  const caixa = (await mapa.locator("canvas").boundingBox())!
  await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2)
  await expect(page.getByTestId("leitura-do-mapa")).toContainText("VM")
  // A figura do memorial continua à mão.
  await page.getByTestId("figura-original").check()
  await expect(page.getByTestId("figura-de-tensoes")).toHaveAttribute("alt", "Mapa de von Mises")
  await expect(page.getByTestId("verificacoes-de-tensao")).toContainText("Tensão normal")
})

test("testa o desenho com letras: faixa, regras e configurações", async ({ page, request }) => {
  const { readFileSync } = await import("node:fs")
  const ref = JSON.parse(readFileSync("../fixtures/referencias/secoes_teste.json", "utf-8"))
  const nome = `Chapa com letras ${Date.now()}`
  const salvo = await request.post("/api/v1/sections/catalog", { data: { nome, esboco: ref.faixa.base } })
  expect(salvo.ok()).toBeTruthy()

  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção letras ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()
  await page.getByTestId("abrir-salva").selectOption(nome)
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("18,36")

  await page.getByRole("tab", { name: "Propriedades" }).click()
  const teste = page.getByTestId("teste-do-desenho")
  await expect(teste).toContainText("d = 10 mm: de quase zero, até 20 mm")
  await expect(page.getByTestId("configuracoes")).toContainText("18,43")
  await page.getByTestId("regras-de-projeto").fill("parede >= 1,5*d")
  await page.getByTestId("aplicar-regras").click()
  await expect(teste).toContainText("furada agora (folga de -16,00)")
  await expect(teste).toContainText("O desenho de agora já não passa")
})

test("gera o memorial da seção: Word e desenho", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Seção memorial ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")

  await page.getByRole("tab", { name: "Memorial" }).click()
  await expect(page.getByTestId("desenho-da-secao")).toBeVisible()
  const [png] = await Promise.all([page.waitForEvent("download"), page.getByTestId("baixar-desenho").click()])
  expect(png.suggestedFilename()).toBe("secao_desenhada.png")
  const [word] = await Promise.all([page.waitForEvent("download"), page.getByTestId("gerar-word").click()])
  expect(word.suggestedFilename()).toBe("secao_desenhada.docx")
})

test("três ferramentas em abas no mesmo projeto e a documentação reunida", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Projeto completo ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByTestId("nova-montagem").click()
  await page.getByTestId("nova-montagem-solidos").click()
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")

  await page.getByRole("button", { name: "Análise sobre desenho", exact: true }).click()
  await page.getByRole("button", { name: "Nova análise sobre desenho" }).click()
  await expect(page.getByTestId("prancheta-da-analise")).toBeVisible()

  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")
  await page.getByRole("tab", { name: "Propriedades" }).click()

  // A troca de aba preserva o modo de cada documento.
  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await page.getByRole("tab", { name: /^Seção/ }).click()
  await expect(page.getByRole("tab", { name: "Propriedades" })).toHaveAttribute("aria-selected", "true")

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByTestId("resumo-da-documentacao")).toHaveText(
    "Montador de fórmulas: 1 · Análise sobre desenho: 1 · Desenhar seção: 1 · Estruturas: 0")
  await page.getByRole("list", { name: "Desenhar seção" }).getByRole("button", { name: /^Abrir / }).click()
  await expect(page.getByTestId("desenho-da-secao")).toBeVisible()
  await expect(page.getByTestId("gerar-word")).toBeEnabled()
})

test("Estudo de seção nas Estruturas: polígono livre fecha e vira seção", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Polígono E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByRole("button", { name: "Estudo de seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  const prancheta = page.getByTestId("prancheta-da-secao")
  const esboco = prancheta.getByLabel("Esboço da seção")
  await expect(esboco).toBeVisible()
  await prancheta.locator('[data-f="poligono_livre"]').first().click()
  const caixa = (await esboco.boundingBox())!
  const cx = caixa.x + caixa.width / 2
  const cy = caixa.y + caixa.height / 2
  for (const [dx, dy] of [[-120, 80], [120, 80], [60, -90], [-80, -60]]) await page.mouse.click(cx + dx, cy + dy)
  await page.keyboard.press("Enter")
  // Fechou só o esboço: os cantos se escolhem antes de confirmar.
  await expect(esboco.locator(".previa-fixa")).toHaveCount(1)
  await prancheta.locator('[data-opcao="canto"]').selectOption("arredondar")
  await prancheta.locator('[data-opcao="cantoValor"]').fill("8")
  await expect(esboco.locator(".previa-fixa")).toHaveAttribute("d", /A/)
  await prancheta.getByRole("button", { name: "Confirmar" }).click()
  await expect(esboco.locator(".previa-fixa")).toHaveCount(0)
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("malha")
})

test("polígono regular: centro, vértice, esboço, lados e confirmação", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Polígono regular E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByRole("button", { name: "Estudo de seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  const prancheta = page.getByTestId("prancheta-da-secao")
  const esboco = prancheta.getByLabel("Esboço da seção")
  await expect(esboco).toBeVisible()
  await prancheta.locator('[data-abre="poli"]').click()
  await prancheta.locator('[data-menu="poli"] [data-f="poligono"]').click()
  const caixa = (await esboco.boundingBox())!
  const cx = caixa.x + caixa.width / 2
  const cy = caixa.y + caixa.height / 2
  await page.mouse.click(cx, cy)
  await page.mouse.click(cx + 100, cy)
  // Ainda é só o esboço: nada entrou no desenho.
  await expect(esboco.locator(".previa-fixa")).toHaveCount(1)
  await expect(prancheta.getByRole("button", { name: "Confirmar" })).toBeVisible()
  const lados = prancheta.locator('[data-opcao="lados"]')
  await lados.fill("8")
  await expect(esboco.locator("text", { hasText: "8 lados" })).toBeVisible()
  await prancheta.locator('[data-opcao="canto"]').selectOption("chanfrar")
  await prancheta.locator('[data-opcao="cantoValor"]').fill("6")
  await prancheta.getByRole("button", { name: "Confirmar" }).click()
  await expect(esboco.locator(".previa-fixa")).toHaveCount(0)
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("malha")
})

test("polígono livre: o comprimento do lado digitado vira cota", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Lado digitado E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByRole("button", { name: "Estudo de seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  const prancheta = page.getByTestId("prancheta-da-secao")
  const esboco = prancheta.getByLabel("Esboço da seção")
  await expect(esboco).toBeVisible()
  await prancheta.locator('[data-f="poligono_livre"]').first().click()
  const caixa = (await esboco.boundingBox())!
  const cx = caixa.x + caixa.width / 2 - 100
  const cy = caixa.y + caixa.height / 2 + 60
  await page.mouse.click(cx, cy)
  // Aponta a direção com o mouse e digita o lado: 100 deitado, 60 em pé, 100 de volta.
  // Aponta a direção com o mouse, a partir do último vértice, e digita o lado.
  for (const [dx, dy, medida] of [[150, 0, "100"], [0, -150, "60"], [-150, 0, "100"]] as const) {
    const vertice = (await esboco.locator('circle.encaixe[r="3"]').last().boundingBox())!
    await page.mouse.move(vertice.x + vertice.width / 2 + dx, vertice.y + vertice.height / 2 + dy)
    await page.keyboard.type(medida)
    await page.keyboard.press("Enter")
  }
  await page.keyboard.press("Enter")
  await expect(esboco.locator(".previa-fixa")).toHaveCount(1)
  await prancheta.getByRole("button", { name: "Confirmar" }).click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("60,00")
})

test("clicar numa curva e virar construção (e voltar)", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Construção E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByRole("button", { name: "Estudo de seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()

  const prancheta = page.getByTestId("prancheta-da-secao")
  const esboco = prancheta.getByLabel("Esboço da seção")
  await expect(esboco).toBeVisible()
  await prancheta.locator('[data-f="circulo"]').first().click()
  const caixa = (await esboco.boundingBox())!
  const cx = caixa.x + caixa.width / 2
  const cy = caixa.y + caixa.height / 2
  await page.mouse.click(cx, cy)
  await page.mouse.click(cx + 80, cy)
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("malha")

  await prancheta.locator('[data-f="selecionar"]').first().click()
  const curva = esboco.locator("circle.curva").first()
  await expect(curva).toBeVisible()
  const circulo = (await curva.boundingBox())!
  await page.mouse.click(circulo.x + circulo.width / 2, circulo.y + 1)
  await prancheta.getByRole("button", { name: /Virar construção/ }).click()
  await expect(esboco.locator(".curva.construcao")).toHaveCount(1)
  await prancheta.getByRole("button", { name: /Voltar a ser contorno/ }).click()
  await expect(esboco.locator(".curva.construcao")).toHaveCount(0)
})
