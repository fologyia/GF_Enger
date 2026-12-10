import { expect, test } from "@playwright/test"

/**
 * Adendo A, P2: a viga biapoiada com pinos e chapas (fixtures/exemplos). Com F = 40λ e Q = 20λ kN
 * a 0,5 m e 1,5 m, R_A = 35λ e R_B = 25λ kN; com F = 80λ, R_A = 0,75·80 + 0,25·20 = 65λ kN.
 */
test("Avançado: carrega o exemplo, resolve, edita a força, salva e reabre o conjunto", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await page.getByTestId("modo-Avançado").click()

  await page.getByTestId("carregar-exemplo-viga-pinos-chapas").click()
  await expect(page.getByTestId("caixa-chapaB")).toBeVisible()
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("estado-do-resultado")).toHaveText("Válido")
  await expect(page.getByTestId("reacao-i1-uy")).toContainText("35λ kN")
  await expect(page.getByTestId("reacao-i3-uy")).toContainText("25λ kN")
  await expect(page.getByTestId("caminho-de-carga")).toContainText("viga → i1 → pinoA → i2 → chapaA → i5 → solo")
  await expect(page.getByTestId("interface-i5")).toHaveAttribute("data-caminho", "sim")

  // Mover uma caixa muda só o esquema: nenhum pedido de conta sai.
  const pedidos: string[] = []
  page.on("request", (r) => {
    if (r.url().includes("/assemblies/solve")) pedidos.push(r.url())
  })
  const caixa = page.getByTestId("caixa-pinoA").locator("rect")
  const viga = page.getByTestId("caixa-viga").locator("rect")
  await expect(page.getByTestId("estado-do-avancado")).toHaveText("Válido")
  const distancia = async () => (await caixa.boundingBox())!.x - (await viga.boundingBox())!.x
  const inicial = await distancia()
  // O esquema reenquadra depois de soltar: o que conta é a posição em relação à viga.
  await expect(async () => {
    const b = (await caixa.boundingBox())!
    await page.mouse.move(b.x + 20, b.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x + 70, b.y + 25, { steps: 4 })
    await page.mouse.move(b.x + 120, b.y + 40, { steps: 4 })
    await page.mouse.up()
    expect(await distancia()).toBeGreaterThan(inicial + 20)
  }).toPass({ timeout: 10_000 })
  await page.waitForTimeout(400)
  expect(pedidos).toEqual([])

  await page.getByTestId("avancado-Modelo").click()
  await page.getByRole("tab", { name: /Cargas e casos/ }).click()
  const fy = page.getByTestId("Fontes-0-fy")
  await fy.fill("-80")
  await fy.press("Enter")
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("reacao-i1-uy")).toContainText("65λ kN")

  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()
  await page.reload()
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("reacao-i1-uy")).toContainText("65λ kN")
  await expect(page.getByTestId("reacao-i5-uy")).toContainText("65λ kN")
})

/** Montar só com o mouse: viga, pino, rolete e força; Forças mostra reações, corpo livre e diagramas. */
test("desenha uma viga biapoiada e vê as forças", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto desenhado ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await expect(page.getByTestId("guia-do-que-falta")).toContainText("Desenhe uma peça")

  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * 0.5 })
  const [a, b, f] = [ponto(0.25), ponto(0.75), ponto(0.4)]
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
  await page.mouse.click(f.x, f.y + 80)  // 2º clique: para onde a força aponta (para baixo)
  await page.getByTestId("valor-da-carga-campo").press("Enter")  // 10 kN
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")

  await page.getByTestId("modo-Forças").click()
  await expect(page.getByTestId("tabela-de-reacoes")).toBeVisible()
  const ry = async (linha: string) =>
    Number((await page.getByTestId(linha).locator("td").nth(2).innerText()).replace(/\./g, "").replace(",", "."))
  await expect(async () => {
    expect((await ry("linha-reacao-A1")) + (await ry("linha-reacao-A2"))).toBeCloseTo(10, 2)
  }).toPass()
  await page.getByTestId("maximos-P1").click()
  await expect(page.getByTestId("corpo-livre")).toBeVisible()
  await expect(page.getByTestId("conferencia-corpo-livre")).toContainText("conferidos")
  await expect(page.getByTestId("grafico-M")).toBeVisible()

  // A peça vai ao Montador com M e V já preenchidos; o conjunto continua aberto noutra aba.
  await page.getByTestId("verificar-Base conhecida: achar a altura").click()
  await expect(page.getByText(/Montagem "Barra retangular: achar a altura" aberta/).first()).toBeVisible()
  await page.getByRole("tab", { name: /^Estrutura/ }).first().click()

  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
})

/**
 * Duas peças ligadas por pino (viga Gerber): engaste em A (x = 0), pino em B (x = 1 m), rolete em
 * C (x = 2 m) e 10 kN para baixo a 0,5 m de B. Na peça BC: R_C = V_B = 5 kN. Na AB (balanço com
 * 5 kN na ponta): R_A = 5 kN e M_A = 5·1 = 5 kN·m. O momento no pino é zero; o máximo da BC é
 * 5·0,5 = 2,5 kN·m.
 */
test("duas peças ligadas por pino: reações, momento e salvar/reabrir", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto com pino ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await expect(page.getByTestId("guia-do-que-falta")).toContainText("Desenhe uma peça")

  // Conjunto vazio: a vista fica centrada em (1000; 400) mm com k = min(w/3000, h/1500) px/mm, fixado
  // na primeira medida. A faixa "o que falta" muda de altura e move a prancheta: a caixa se mede a
  // cada clique, com o mesmo k.
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const inicial = (await prancheta.boundingBox())!
  const k = Math.min(inicial.width / 3000, inicial.height / 1500)
  const clicar = async (x: number, y = 0) => {
    const caixa = (await prancheta.boundingBox())!
    await page.mouse.click(caixa.x + caixa.width / 2 + (x - 1000) * k, caixa.y + caixa.height / 2 - (y - 400) * k)
  }

  await page.getByTestId("ferramenta-peca").click()
  await clicar(0)
  await clicar(1000)
  await clicar(2000)  // a segunda peça continua da ponta da primeira
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-ligacao:pino").click()
  await clicar(1000)
  await expect(page.getByTestId("ligacao-do-no")).toHaveValue("pino")
  await page.getByTestId("ferramenta-apoio:engaste").click()
  await clicar(0)
  await page.getByTestId("ferramenta-apoio:rolete").click()
  await clicar(2000)
  await page.getByTestId("ferramenta-forca").click()
  await clicar(1500)
  await clicar(1500, -300)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  const posicao = page.getByLabel("Posição na peça")
  await posicao.fill("500")
  await posicao.press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")

  const numero = (texto: string) => Number(texto.replace(/[^\d,.\-−]/g, "").replace("−", "-").replace(/\./g, "").replace(",", "."))
  const celula = (linha: string, coluna: number) => page.getByTestId(linha).locator("td").nth(coluna)
  const conferirReacoes = async () => {
    await expect(page.getByTestId("tabela-de-reacoes")).toBeVisible()
    await expect(async () => {
      expect(numero(await celula("linha-reacao-A1", 2).innerText())).toBeCloseTo(5, 2)  // R_A
      expect(Math.abs(numero(await celula("linha-reacao-A1", 3).innerText()))).toBeCloseTo(5, 2)  // M_A
      expect(numero(await celula("linha-reacao-A2", 2).innerText())).toBeCloseTo(5, 2)  // R_C
    }).toPass()
  }

  await page.getByTestId("modo-Forças").click()
  await conferirReacoes()
  expect(Math.abs(numero(await celula("maximos-P2", 3).innerText()))).toBeCloseTo(2.5, 2)

  await page.getByTestId("maximos-P1").click()
  await expect(page.getByTestId("conferencia-corpo-livre")).toContainText("conferidos")
  // O M desta peça é só negativo: o cabeçalho do gráfico mostra o mínimo.
  await expect(page.getByTestId("grafico-M-extremos")).toHaveText(/^mín -5$/)
  // O pino não passa momento: a força da ligação B sobre a peça AB não tem M.
  const linhaDoPino = page.getByRole("table", { name: "Forças das ligações sobre a peça" }).locator("tr", { hasText: /^N2/ })
  expect(Math.abs(numero(await linhaDoPino.locator("td").nth(4).innerText()))).toBeCloseTo(0, 3)

  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
  await page.getByTestId("modo-Forças").click()
  await conferirReacoes()
})

/**
 * Adendo A, P3 (§10.6): na trajetória comum, λ = 1,40 com a chapa A governando (F = 56 e Q = 28 kN,
 * total 84 kN). Reforçando a chapa A para 63 kN, λ = 1,60 e a viga passa a governar (total 96 kN).
 */
test("P3: λ máximo, governante e a troca de governante com a chapa A reforçada", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Trajetória ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await page.getByTestId("modo-Avançado").click()
  await page.getByTestId("carregar-exemplo-viga-pinos-chapas").click()
  await page.getByTestId("avancado-Resultados").click()

  await expect(page.getByTestId("valor-da-trajetoria")).toHaveText("λ = 1,4")
  await expect(page.getByTestId("governante")).toContainText("chapaA (Esmagamento da chapa A)")
  await expect(page.getByTestId("total-das-acoes")).toHaveText("total 84 kN")
  await expect(page.getByTestId("condicao-k3-c1")).toHaveAttribute("data-ativo", "sim")
  await expect(page.getByTestId("condicao-k1-c1")).toHaveAttribute("data-ativo", "nao")
  await page.getByTestId("condicao-k3-c1").click()
  await expect(page.getByTestId("trilha-k3-c1")).toContainText("i2")
  await expect(page.getByTestId("curvas-de-utilizacao").locator(".main-svg").first()).toBeVisible()

  await page.getByTestId("guardar-referencia").click()
  await page.getByTestId("avancado-Modelo").click()
  await page.getByRole("tab", { name: /Verificações/ }).click()
  const limite = page.getByTestId("Verificações-2-limite")
  await limite.fill("63")
  await limite.press("Enter")
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("valor-da-trajetoria")).toHaveText("λ = 1,6")
  await expect(page.getByTestId("governante")).toContainText("viga (Momento na viga)")
  await expect(page.getByTestId("total-das-acoes")).toHaveText("total 96 kN")
  await expect(page.getByTestId("governante-mudou")).toContainText("k3 → k1")
  await expect(page.getByTestId("comparacao-valor")).toHaveText("1,6")

  await page.getByTestId("restaurar-referencia").click()
  await expect(page.getByTestId("valor-da-trajetoria")).toHaveText("λ = 1,4")
})

/** Adendo A, P4 (§10.6): duas molas paralelas, F = 100 kN, k₁ = 200 e k₂ = 100 kN/mm. */
test("P4: duas molas paralelas dividem a força pela rigidez", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Molas ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await page.getByTestId("modo-Avançado").click()
  await page.getByTestId("carregar-exemplo-duas-molas").click()
  await page.getByTestId("avancado-Resultados").click()

  await expect(page.getByTestId("metodo-do-conjunto")).toBeVisible()
  await expect(page.getByTestId("reacao-m1-uy")).toContainText("66,667 kN")
  await expect(page.getByTestId("reacao-m2-uy")).toContainText("33,333 kN")
  await expect(page.getByTestId("deslocamento-placa-uy")).toContainText("-0,33333 mm")

  // Molas iguais: metade para cada uma e 0,25 mm.
  await page.getByTestId("avancado-Modelo").click()
  await page.getByRole("tab", { name: /Ligações/ }).click()
  const k2 = page.getByTestId("Interfaces-1-rigidez")
  await k2.fill("200 kN/mm")
  await k2.press("Enter")
  await page.getByTestId("avancado-Resultados").click()
  await expect(page.getByTestId("reacao-m2-uy")).toContainText("50 kN")
  await expect(page.getByTestId("deslocamento-placa-uy")).toContainText("-0,25 mm")
})

/**
 * E7: a seção desenhada para a peça volta com o vínculo de versão. Se a seção mudar depois, a peça
 * avisa e o memorial consolidado não sai até atualizar (ou manter fixada). O conjunto tem o Word dele.
 */
test("vínculo da peça com a seção, memorial do conjunto e consolidado", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto com seção ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()

  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * 0.5 })
  const [a, b, f, meio] = [ponto(0.25), ponto(0.75), ponto(0.4), ponto(0.6)]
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
  await page.mouse.click(f.x, f.y + 80)  // 2º clique: para onde a força aponta (para baixo)
  await page.getByTestId("valor-da-carga-campo").press("Enter")  // 10 kN
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
  const escolherPeca = async () => {
    await page.getByTestId("ferramenta-selecionar").click()
    await page.mouse.click(meio.x, meio.y)
    await expect(page.getByTestId("desenhar-secao-da-peca")).toBeVisible()
  }

  // O Word do conjunto, antes de salvar.
  const [word] = await Promise.all([page.waitForEvent("download"), page.getByTestId("memorial-do-conjunto").click()])
  expect(word.suggestedFilename()).toMatch(/\.docx$/)

  await escolherPeca()
  await page.getByTestId("desenhar-secao-da-peca").click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")
  const nome = `I da peça ${Date.now()}`
  await page.getByTestId("nome-no-catalogo").fill(nome)
  await page.getByTestId("salvar-e-voltar").click()
  await expect(page.getByText(`A seção ${nome} já está na peça do conjunto.`)).toBeVisible()
  await escolherPeca()
  await expect(page.getByTestId("vinculo-da-peca")).toContainText("Vinculada ao documento de seção")
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()

  // A seção muda e é salva no projeto: a peça fica desatualizada e o consolidado, bloqueado.
  await page.getByRole("tab", { name: /^Seção/ }).click()
  await page.getByTestId("modelo-de-secao").selectOption("u")
  await page.getByTestId("aplicar-modelo").click()
  await page.getByTestId("salvar-secao").click()
  await expect(page.getByText("Seção salva no projeto.").first()).toBeVisible()
  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByTestId("memorial-bloqueado")).toBeVisible()
  await expect(page.getByTestId("emitir-memorial")).toBeDisabled()

  await page.getByRole("tab", { name: /^Estrutura/ }).first().click()
  await escolherPeca()
  await expect(page.getByTestId("vinculo-da-peca")).toContainText(`A seção ${nome} mudou depois de ir para a peça`)
  await page.getByTestId("atualizar-secao-da-peca").click()
  await expect(page.getByText(`A seção ${nome} foi atualizada na peça.`)).toBeVisible()
  await expect(page.getByTestId("vinculo-da-peca")).toContainText("Vinculada ao documento de seção")
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByTestId("memorial-bloqueado")).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Estruturas" })).toBeVisible()
  const [zip] = await Promise.all([page.waitForEvent("download"), page.getByTestId("emitir-memorial").click()])
  expect(zip.suggestedFilename()).toBe("memorial-consolidado.zip")
})

/** Item 6 e 7: peça que nasce no meio de uma peça inclinada fica ligada; cargas com dois cliques; casos; "resiste a". */
test("liga no meio da peça inclinada, cargas com dois cliques, casos e resiste a", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Conjunto ligado ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const inicial = (await prancheta.boundingBox())!
  const k = Math.min(inicial.width / 3000, inicial.height / 1500)
  const tela = async (x: number, y: number) => {
    const caixa = (await prancheta.boundingBox())!
    return { x: caixa.x + caixa.width / 2 + (x - 1000) * k, y: caixa.y + caixa.height / 2 - (y - 400) * k }
  }
  const clicar = async (x: number, y: number) => { const p = await tela(x, y); await page.mouse.click(p.x, p.y) }

  // Braço inclinado (0;0)→(2000;1000) e um montante de (1000;0) que termina NO MEIO do braço.
  await page.getByTestId("ferramenta-peca").click()
  await clicar(0, 0)
  await clicar(2000, 1000)
  await page.keyboard.press("Escape")
  await clicar(1000, 0)
  const sobre = await tela(1000, 500)
  await page.mouse.move(sobre.x, sobre.y)
  await expect(page.getByTestId("dica-do-cursor")).toContainText("liga a ela")
  await page.mouse.click(sobre.x, sobre.y)
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-testid^='ligacao-em-t-']")).toHaveCount(1)

  await page.getByTestId("ferramenta-apoio:pino").click()
  await clicar(0, 0)
  await page.getByTestId("ferramenta-apoio:rolete").click()
  await clicar(2000, 1000)
  await page.getByTestId("ferramenta-apoio:pino").click()
  await clicar(1000, 0)

  // Distribuída do início ao fim de um trecho do braço, com o valor digitado logo ali.
  await page.getByTestId("ferramenta-distribuida").click()
  await clicar(200, 100)
  await clicar(1800, 900)
  await page.getByTestId("valor-da-carga-campo").fill("4")
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("w-inicio")).toHaveValue("-4")
  await expect(page.getByTestId("estado-do-conjunto")).not.toHaveText("Mecanismo")

  // Momento: ponto e um giro anti-horário do mouse em volta dele.
  await page.getByTestId("ferramenta-momento").click()
  const m = await tela(2000, 1000)
  await page.mouse.click(m.x, m.y)
  await page.mouse.move(m.x + 40, m.y)
  await page.mouse.move(m.x + 28, m.y - 28)
  await page.mouse.move(m.x, m.y - 40)
  await page.mouse.click(m.x, m.y - 40)
  await page.getByTestId("valor-da-carga-campo").fill("2")
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByLabel("M (anti-horário +)")).toHaveValue("2")

  // "Resiste a" no apoio do montante: 1 kN, pouco de propósito.
  await page.getByTestId("ferramenta-selecionar").click()
  const base = await tela(1000, 0)
  await page.mouse.click(base.x, base.y + 14)
  await page.getByTestId("resiste-forca").fill("1")
  await page.getByTestId("resiste-forca").press("Enter")
  await page.mouse.click(base.x, base.y)
  await expect(page.getByTestId("liga-as-pecas")).toContainText("Só uma peça")

  // Um segundo caso: a força nova entra nele.
  await page.getByTestId("novo-caso").click()
  await page.getByTestId("ferramenta-forca").click()
  await clicar(2000, 1000)
  await clicar(2000, 700)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("caso-da-carga")).toHaveValue("C2")

  await page.getByTestId("modo-Forças").click()
  await page.getByTestId("caso-mostrado").selectOption("C1")
  await expect(page.getByTestId("usos-das-capacidades")).toBeVisible()
  await expect(page.getByTestId("uso-A3")).toContainText("✗")
})

test("começa de um modelo pronto: mão francesa com escora articulada", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Mão francesa ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("button", { name: "Estruturas", exact: true }).click()
  await page.getByTestId("novo-conjunto").click()
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("modelo-pronto-mao-francesa").click()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
  await expect(page.getByTestId("ponta-articulada-P2-i")).toBeAttached()
  await expect(page.getByTestId("ligacao-em-t-N4")).toBeAttached()
  await page.getByTestId("modo-Forças").click()
  const ry = Number((await page.getByTestId("linha-reacao-A2").locator("td").nth(2).innerText()).replace(",", "."))
  expect(ry).toBeCloseTo(15, 2)
})
