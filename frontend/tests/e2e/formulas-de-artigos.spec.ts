import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

async function abrirFerramenta(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).first().click()
}

/** Projeto novo, com uma folha de fórmulas vazia aberta. */
async function abrirFolha(page: Page, request: APIRequestContext) {
  const projeto = `Artigos ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome: projeto } })).ok()).toBe(true)
  await page.goto("/")
  await page.getByRole("button", { name: new RegExp(projeto) }).first().click()
  await abrirFerramenta(page, "Fórmulas de artigos")
  await page.getByRole("button", { name: "Nova folha de fórmulas" }).click()
  await expect(page.getByRole("heading", { name: "A folha está vazia" }).first()).toBeVisible()
  return projeto
}

async function incluir(page: Page, texto: string, blocos: number) {
  await page.getByTestId("nova-formula").fill(texto)
  await expect(page.getByTestId("incluir-formula")).toBeEnabled()
  await page.getByTestId("nova-formula").press("Enter")
  await expect(nos(page)).toHaveCount(blocos)
}

async function preencher(page: Page, valores: Record<string, string>) {
  for (const [letra, valor] of Object.entries(valores)) {
    const campo = page.getByTestId(`valor-${letra}`)
    await campo.fill(valor)
    await campo.press("Enter")
    await expect(page.getByText("Fazendo a conta…")).toHaveCount(0)
  }
}

const nos = (page: Page) => page.locator(".react-flow__node")
const fios = (page: Page) => page.locator(".react-flow__edge")
const resposta = (page: Page) => page.getByTestId("resposta-da-folha")

test("digita, preenche e vê o mesmo resultado nos dois modos de tela", async ({ page, request }) => {
  await abrirFolha(page, request)
  await page.evaluate(() => localStorage.removeItem("gbenger-studio:folha-simples"))
  await incluir(page, "M = q*L^2/8", 1)
  await incluir(page, "σ = M*c/I", 2)
  await expect(fios(page)).toHaveCount(1) // a letra igual já nasce ligada
  await preencher(page, { q: "10 kN/m", L: "6 m", c: "150 mm", I: "8000 cm⁴" })
  await expect(resposta(page)).toContainText("84,38 MPa")

  const painel = page.getByTestId("resultado-da-folha")
  await expect(painel.getByTestId("passo-1")).toContainText("M = 45 kN·m")
  await painel.getByRole("tab", { name: "Fórmula geral" }).click()
  await expect(painel.getByTestId("formula-geral")).toBeVisible()
  await painel.getByRole("tab", { name: "Gráfico" }).click()
  await expect(painel.locator(".js-plotly-plot")).toBeVisible()
  await painel.getByRole("checkbox", { name: "Ver em tabela" }).check()
  await expect(painel.getByTestId("tabela-do-grafico").locator("tbody tr")).toHaveCount(13)
  await painel.getByRole("tab", { name: "Casos" }).click()
  await painel.getByRole("button", { name: "Novo caso" }).click()
  await painel.getByRole("textbox", { name: "Caso 1: L" }).fill("12")
  await painel.getByRole("textbox", { name: "Caso 1: L" }).press("Enter")
  await expect(painel.getByTestId("tabela-de-casos").locator("tbody tr")).toContainText("337,5")

  await page.getByRole("button", { name: "Simples", exact: true }).click()
  await expect(nos(page)).toHaveCount(2)
  await expect(fios(page)).toHaveCount(1)
  await expect(page.locator(".react-flow__handle.folha-alca").first()).toBeAttached()
  await expect(resposta(page)).toContainText("84,38 MPa")
  // Fórmula escolhida no modo simples mostra as variáveis dela.
  await page.getByTestId("bloco-n1").click()
  await expect(page.getByTestId("variavel-q")).toBeVisible()
  await expect(page.getByTestId("variavel-c")).toHaveCount(0)
})

test("no modo simples, ligar pergunta a letra e a linha se apaga inteira", async ({ page, request }) => {
  await abrirFolha(page, request)
  await page.getByRole("button", { name: "Simples", exact: true }).click()
  await incluir(page, "M_f = P*a", 1)
  await incluir(page, "σ = M_1/W + M_2/W", 2)
  await expect(fios(page)).toHaveCount(0)
  await page.getByRole("button", { name: "Organizar" }).first().click()
  await page.waitForTimeout(500)
  const origem = (await page.getByTestId("bloco-n1").boundingBox())!
  const destino = (await page.getByTestId("bloco-n2").boundingBox())!
  await page.mouse.move(origem.x + origem.width - 3, origem.y + origem.height / 2)
  await page.mouse.down()
  await page.mouse.move(destino.x + 20, destino.y + 12, { steps: 8 })
  await page.mouse.up()
  const pergunta = page.getByRole("dialog", { name: "Escolher a letra" })
  await pergunta.getByRole("button", { name: "M_1", exact: true }).click()
  await expect(fios(page)).toHaveCount(1)

  // Clicar na linha mostra o que passa por ela; apagar solta a letra.
  await fios(page).first().click({ force: true })
  await expect(page.getByTestId("passa-pela-linha")).toHaveCount(1)
  await page.getByRole("button", { name: "Apagar a ligação" }).click()
  await expect(fios(page)).toHaveCount(0)
  await expect(nos(page)).toHaveCount(2)
})

test("cola LaTeX e a equação da web, compara e mostra o erro da fórmula", async ({ page, request }) => {
  await abrirFolha(page, request)
  await incluir(page, "\\tau_1 = \\frac{F}{A}\n\\tau_2 = \\frac{4 F}{3 A}", 2)
  await page.getByTestId("nova-formula").focus()
  await page.evaluate(() => {
    const dados = new DataTransfer()
    dados.setData("text/html", "<math><mi>W</mi><mo>=</mo><mfrac><mrow><mi>b</mi><msup><mi>h</mi><mn>2</mn></msup></mrow><mn>6</mn></mfrac></math>")
    dados.setData("text/plain", "W=bh26")
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }))
  })
  await expect(page.getByTestId("nova-formula")).toHaveValue(/h\^2/)
  await page.getByTestId("nova-formula").fill("x = (a + ")
  await expect(page.getByTestId("previa-da-formula").locator(".text-err")).toBeVisible()
  await expect(page.getByTestId("incluir-formula")).toBeDisabled()
  await page.getByTestId("nova-formula").fill("")

  await page.getByTestId("bloco-n1").click()
  await page.getByTestId("bloco-n2").click({ modifiers: ["Shift"] })
  await page.getByRole("button", { name: "Comparar", exact: true }).click()
  await expect(nos(page)).toHaveCount(3)
  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } })
  await preencher(page, { F: "9 kN", A: "300 mm²" })
  const painel = page.getByTestId("resultado-da-folha")
  await painel.getByRole("tab", { name: "Comparação" }).click()
  await expect(painel.getByRole("table", { name: "Comparar" })).toContainText("+33,3 %")
})

test("só salva com assunto e subtítulo, e a fórmula vira um bloco do Montador", async ({ page, request }) => {
  const projeto = await abrirFolha(page, request)
  const assunto = `Pino ${Date.now()}`
  await incluir(page, "σ_e = F/(d*t)", 1)
  await page.getByRole("button", { name: "Salvar na biblioteca" }).click()
  const janela = page.getByRole("dialog", { name: "O que esta fórmula verifica" })
  const salvar = janela.getByTestId("confirmar-identificacao")
  await expect(salvar).toBeDisabled()
  await expect(salvar).toHaveText("Falta dizer o que verifica")
  await janela.getByLabel(/O que verifica \(assunto\)/).fill(assunto)
  await expect(salvar).toHaveText("Falta dizer o que atende")
  await janela.getByLabel(/O que atende/).fill("Esmagamento na chapa")
  await salvar.click()
  await expect(janela).toHaveCount(0)
  await expect(page.getByTestId("formulas-salvas")).toContainText("sem fonte · versão 1")

  // No Montador, fica na seção dela, por assunto.
  await page.getByRole("button", { name: "Projetos", exact: true }).first().click()
  await page.getByRole("button", { name: new RegExp(projeto) }).first().click()
  await page.getByRole("button", { name: "Nova montagem", exact: true }).first().click()
  await page.getByTestId("nova-montagem-solidos").click()
  await expect(page.getByTestId("parte-da-montagem")).toBeVisible()
  await page.getByRole("button", { name: "Limpar a prancheta" }).click()
  await page.getByRole("textbox", { name: "Buscar na biblioteca" }).fill(assunto)
  await expect(page.getByTestId("assunto")).toContainText(assunto)
  await page.locator('[data-testid^="biblioteca-artigo:"]').click()
  await expect(page.getByTestId("bloco-c1")).toContainText(assunto)
  await expect(page.getByTestId("bloco-c1")).toContainText("Esmagamento na chapa")
  // A segunda vez traz letras que já existem: pergunta antes de misturar.
  await page.locator('[data-testid^="biblioteca-artigo:"]').click()
  const repetidas = page.getByRole("dialog", { name: "Letras que a montagem já tem" })
  await repetidas.getByRole("group", { name: "d", exact: true }).getByLabel("É outra, separar").check()
  await repetidas.getByRole("button", { name: "Confirmar" }).click()
  await expect(page.getByTestId("bloco-c2")).toContainText("d_2")
})

test("a folha salva no projeto reabre igual", async ({ page, request }) => {
  await abrirFolha(page, request)
  await incluir(page, "M = q*L^2/8", 1)
  await preencher(page, { q: "10", L: "6" })
  await expect(resposta(page)).toContainText("45 kN·m")
  await page.keyboard.press("Control+s")
  await expect(page.getByText("Montagem salva.").first()).toBeVisible()
  await page.reload()
  await expect(resposta(page)).toContainText("45 kN·m")
  await expect(nos(page)).toHaveCount(1)
})

test("a folha que termina numa verificação baixa o memorial e a planilha", async ({ page, request }) => {
  await abrirFolha(page, request)
  await incluir(page, "σ = F/A", 1)
  await incluir(page, "σ <= f_y", 2)
  await page.getByRole("tab", { name: "Memorial" }).click()
  const word = page.getByRole("button", { name: "Baixar em Word" })
  await expect(word).toBeDisabled()
  await preencher(page, { F: "100", A: "1000", f_y: "250" })
  await expect(resposta(page)).toContainText("MPa")
  for (const [botao, arquivo] of [[word, "formulas-de-artigos.docx"],
    [page.getByRole("button", { name: "Baixar em Excel" }), "formulas-de-artigos.xlsx"]] as const) {
    const baixado = page.waitForEvent("download")
    await botao.click()
    expect((await baixado).suggestedFilename()).toBe(arquivo)
  }
})

test("diz o resultado que quer e vê quanto cada incógnita pode valer", async ({ page, request }) => {
  await abrirFolha(page, request)
  await incluir(page, "σ = F*sen(2*θ)/A", 1)
  await preencher(page, { F: "100 kN", A: "1000 mm²", θ: "30 °" })
  const painel = page.getByTestId("resultado-da-folha")
  await painel.getByRole("tab", { name: "Testar faixa" }).click()
  const querido = painel.getByLabel("Resultado desejado")
  await querido.fill("50")
  await querido.press("Enter")
  // O ângulo tem duas respostas; a força, uma.
  await expect(painel.getByTestId("faixa-θ")).toContainText("15 ou 75 °")
  await expect(painel.getByTestId("faixa-F")).toContainText("57,735 kN")

  await painel.getByTestId("tipo-da-faixa").selectOption("entre")
  await painel.getByLabel("Maior resultado").fill("80")
  await painel.getByLabel("Maior resultado").press("Enter")
  await expect(painel.getByTestId("faixa-F")).toContainText("57,735 a 92,376 kN")
  await expect(painel.getByTestId("niveis-da-faixa").locator("tbody tr")).toHaveCount(9)
  await expect(painel.locator(".js-plotly-plot")).toHaveCount(3)

  await painel.getByTestId("par-x").selectOption("θ")
  await painel.getByTestId("par-y").selectOption("F")
  await expect(painel.getByRole("figure", { name: "F que serve para cada θ" })).toBeVisible()

  // O valor achado vai para a folha e dá o resultado pedido.
  await painel.getByRole("button", { name: "Pôr 57,735 kN em F na folha" }).click()
  await expect(resposta(page)).toContainText("50 MPa")

  // E o memorial leva o teste.
  await painel.getByRole("tab", { name: "Memorial" }).click()
  await expect(painel).toContainText("levam também a faixa testada")
  const pedido = page.waitForRequest((r) => r.url().endsWith("/formulas/report/docx"))
  const baixado = page.waitForEvent("download")
  await painel.getByRole("button", { name: "Baixar em Word" }).click()
  expect((await pedido).postDataJSON().faixa).toMatchObject({ tipo: "entre", par: ["θ", "F"] })
  await baixado
})

test("conta de custo na parte Geral vai para Fluidos e Contabilidade e abre de lá", async ({ page, request }) => {
  const projeto = `Custos ${Date.now()}`
  expect((await request.post("/api/v1/projects", { data: { nome: projeto } })).ok()).toBe(true)
  await page.goto("/")
  await page.getByRole("button", { name: new RegExp(projeto) }).first().click()
  await abrirFerramenta(page, "Fórmulas de artigos")
  await page.getByLabel("Parte (unidades da folha)").selectOption({ label: "Geral (sem unidade)" })
  await page.getByRole("button", { name: "Nova folha de fórmulas" }).click()
  await incluir(page, "L = p*q - C_f", 1)
  await preencher(page, { p: "20,5", q: "2000", C_f: "10000" })
  await expect(resposta(page)).toContainText("31.000") // centavos inteiros, sem arredondar a 4 algarismos
  await page.getByTestId("bloco-n1").click()
  const rotulo = page.getByLabel("Rótulo de p")
  await rotulo.fill("R$")
  await rotulo.press("Enter")
  await expect(page.getByText("Fazendo a conta…")).toHaveCount(0)
  await expect(rotulo).toHaveValue("R$")

  const assunto = `Custos ${Date.now()}`
  await page.getByRole("button", { name: "Salvar na biblioteca" }).click()
  const janela = page.getByRole("dialog", { name: "O que esta fórmula verifica" })
  await janela.getByLabel(/O que verifica \(assunto\)/).fill(assunto)
  await janela.getByLabel(/O que atende/).fill("Lucro")
  const destinos = janela.getByTestId("enviar-para")
  await expect(destinos.getByLabel("Geral")).toBeChecked()
  await expect(destinos.getByLabel("Montador de fórmulas")).toHaveCount(0) // não há Montador na Geral
  await destinos.getByLabel("Geral").uncheck()
  await expect(janela.getByTestId("confirmar-identificacao")).toHaveText("Marque ao menos uma área")
  await destinos.getByLabel("Fluidos").check()
  await janela.getByLabel("Outra área, como Contabilidade").fill("Contabilidade")
  await janela.getByLabel("Outra área, como Contabilidade").press("Enter")
  await expect(destinos.getByLabel("Contabilidade")).toBeChecked()
  await janela.getByTestId("confirmar-identificacao").click()
  await expect(janela).toHaveCount(0)

  // Em Fluidos, a fórmula chega em Fórmulas recebidas e abre numa folha nova do projeto.
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  const trilho = page.getByRole("navigation", { name: "Módulos de engenharia" })
  await trilho.getByRole("button", { name: "Fluidos", exact: true }).click()
  await page.getByRole("button", { name: /Fórmulas recebidas/ }).first().click()
  const recebidas = page.getByTestId("formulas-recebidas")
  await expect(recebidas.getByRole("region", { name: assunto })).toContainText("Lucro")
  await recebidas.getByRole("region", { name: assunto }).getByRole("button", { name: /Lucro/ }).click()
  await expect(nos(page)).toHaveCount(1)
  await expect(page.getByTestId("variavel-p")).toBeVisible()

  // A área escrita à mão fica no próprio módulo Fórmulas.
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await trilho.getByRole("button", { name: "Fórmulas", exact: true }).click()
  await page.getByRole("button", { name: /Fórmulas recebidas/ }).first().click()
  await page.getByRole("combobox", { name: "Área", exact: true }).selectOption("Contabilidade")
  await expect(page.getByTestId("formulas-recebidas").getByRole("region", { name: assunto })).toContainText("Lucro")
})
