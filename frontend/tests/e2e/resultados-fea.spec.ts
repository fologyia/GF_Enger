import { readFileSync } from "node:fs"

import { expect, test, type Locator, type Page } from "@playwright/test"

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } })

/** Bloco de 40 × 20 × 10 com a tensão subindo em X de 40 a 240 MPa, a deformação e o STL. */
const PACOTE = "tests/e2e/dados/bloco-solidworks.zip"

/** A Análise de peças, pela busca: a bancada abre vazia. */
async function abrirBancada(page: Page) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Resultados do SolidWorks")
  await busca.getByRole("button", { name: "Resultados do SolidWorks" }).click()
  await expect(page.getByRole("heading", { name: "Do SolidWorks ao memorial" })).toBeVisible()
}

/** Mostra uma parte dos dados. O nome do botão termina com as pendências dela, quando há. */
async function abrirParte(page: Page, nome: string) {
  const botao = page.getByRole("navigation", { name: "Dados do estudo" }).getByRole("button", { name: new RegExp(`^${nome}(:|$)`) })
  if (await botao.getAttribute("aria-pressed") !== "true") await botao.click()
}

/** O meio da peça vista inteira: o centro do que as barras e a escala deixam livre. */
async function meioDaPeca(cena: Locator) {
  const [topo, direita, base, esquerda] = (await cena.getAttribute("data-margens"))!.split(" ").map(Number) as [number, number, number, number]
  const { width, height } = (await cena.boundingBox())!
  return { x: esquerda + (width - esquerda - direita) / 2, y: topo + (height - topo - base) / 2 }
}

const parteDaTela = async (page: Page, cena: Locator) => {
  const { width, height } = (await cena.boundingBox())!, tela = page.viewportSize()!
  return width * height / (tela.width * tela.height)
}

test("lê os resultados do SolidWorks, mostra a peça em 3D, emite o Word e guarda no projeto", async ({ page, request }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  const projeto = "Projeto FEA " + Date.now()
  expect((await request.post("/api/v1/projects", { data: { nome: projeto } })).ok()).toBe(true)
  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(projeto) }).first().click()
  await abrirBancada(page)

  await page.locator("input[type=file]").setInputFiles(PACOTE)
  const cena = page.getByTestId("campo-na-peca")
  await expect(cena).toHaveAttribute("data-superficie", "stl")
  await expect(cena).toHaveAttribute("data-pronto", "true")
  await abrirParte(page, "Material")
  await page.getByLabel("fy, escoamento (MPa)").fill("200")
  const resposta = page.getByRole("region", { name: "Conclusão da análise" })
  await expect(resposta).toContainText("240,0 MPa")
  await expect(page.getByRole("button", { name: "Só acima de 200,0 MPa" })).toBeVisible()
  // O roteiro leva ao campo onde a pendência se resolve.
  await resposta.getByRole("listitem").filter({ hasText: "Escopo do estudo definido" }).getByRole("button", { name: "Resolver" }).click()
  await expect(page.getByRole("region", { name: "Escopo do estudo" }).getByRole("textbox", { name: "Peça" })).toBeFocused()

  // Clicar no meio da peça, vista de frente, lê o nó do centro da face.
  await page.getByRole("button", { name: "Frontal", exact: true }).click()
  await page.waitForTimeout(300)
  await cena.locator("canvas").click({ position: await meioDaPeca(cena) })
  await expect(page.getByLabel("Ponto escolhido")).toContainText("140,0 MPa em (20,00; 10,00; 10,00) mm")

  await page.getByRole("tab", { name: /^Faces/ }).click()
  await page.getByRole("textbox", { name: /Nome da face/ }).first().fill("Face de apoio")
  await expect(page.getByLabel("Ponto escolhido")).toContainText("Face de apoio")
  await page.getByRole("tab", { name: /^Distribuição/ }).click()
  await expect(page.getByRole("figure", { name: "Quantos nós em cada faixa de tensão" }).locator("svg").first()).toBeVisible()
  await expect(page.getByRole("figure", { name: /Tensão ao longo de X/ })).toContainText("fy")

  const download = page.waitForEvent("download")
  await page.getByLabel("Nome do estudo").fill("Bloco de teste")
  await page.getByRole("button", { name: "Memorial em Word" }).click()
  expect((await download).suggestedFilename()).toBe("Bloco de teste.docx")

  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByTestId("estado-do-estudo")).toHaveText("Salvo")
  await page.getByTestId("mais-acoes").click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
  await page.keyboard.press("Escape")
  // Os arquivos enviados viajam com o projeto, mas não aparecem como documentos; o estudo abre de lá na bancada.
  await page.goto("/#documentation")
  await expect(page.getByTestId(/^documento-/)).toHaveCount(1)
  await page.getByTestId(/^documento-/).filter({ hasText: "Bloco de teste" }).click()
  await expect(resposta).toContainText("240,0 MPa")

  await page.getByTestId("abrir-estudo").click()
  await page.getByRole("menuitem", { name: "Novo estudo" }).click()
  await expect(page.getByRole("heading", { name: "Do SolidWorks ao memorial" })).toBeVisible()
  await page.getByTestId("abrir-estudo").click()
  await page.getByRole("menuitem", { name: /^Bloco de teste/ }).click()
  await expect(resposta).toContainText("240,0 MPa")

  // A tela da área mostra o estudo com a figura da peça, e um clique abre de novo.
  await page.getByTestId("casa-da-area").click()
  const cartao = page.getByTestId("estudos-de-pecas").getByRole("button").filter({ hasText: projeto })
  await expect(cartao).toContainText("Bloco de teste")
  // 240 MPa com fy de 200 numa análise linear: a mesma situação que a bancada mostra.
  await expect(cartao).toContainText("Bloqueado")
  await expect.poll(() => cartao.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(200)
  await cartao.click()
  await expect(resposta).toContainText("240,0 MPa")
  expect(erros).toEqual([])
})

test("lê o pacote da macro: deformada, reações, diferença entre rodadas, forças e ponto crítico", async ({ page }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  await page.goto("/#overview")
  await abrirBancada(page)
  // Barra 100 × 20 × 10 tracionada com 40 kN (200 MPa) e a mesma barra com 10 % a mais.
  await page.locator("input[type=file]").setInputFiles("tests/e2e/dados/barra-da-macro.zip")
  const cena = page.getByTestId("campo-na-peca")
  await expect(cena).toHaveAttribute("data-pronto", "true")
  for (const nome of ["Baixar a macro de exportação", "Planilha para preencher forças"]) {
    const baixar = page.waitForEvent("download")
    await page.getByRole("link", { name: nome }).click()
    expect(await (await baixar).failure()).toBeNull()
  }
  await abrirParte(page, "Cargas")
  await page.getByLabel("Unidade da carga").first().fill("kN")
  await expect(page.getByLabel("Reação na etapa 2").first()).toHaveAttribute("placeholder", "40,000")

  await page.getByRole("button", { name: "Deformada", exact: true }).click()
  await page.getByRole("button", { name: "Exibição", exact: true }).click()
  await page.getByRole("checkbox", { name: "Reações", exact: true }).check()
  await page.keyboard.press("Escape")
  await expect(page.getByText(/deformada 50×, máximo real 0,098 mm/)).toBeVisible()
  await expect(cena.getByText("30,00 kN")).toBeVisible()
  await page.getByRole("combobox", { name: "Diferença para" }).selectOption({ label: "barra2 · NL 1, etapa 2" })
  await expect(cena.getByText(/Maior diferença -20,0 MPa/)).toBeVisible()
  await page.getByRole("combobox", { name: "Diferença para" }).selectOption("")

  await page.getByRole("tab", { name: /^Forças/ }).click()
  await expect(page.getByRole("cell", { name: "75,0" }).first()).toBeVisible()
  await page.getByRole("tab", { name: /^Ponto crítico/ }).click()
  await expect(page.getByText("O ponto trabalha em tração.")).toBeVisible()
  await expect(page.getByRole("figure", { name: /Círculos de Mohr/ }).locator("svg").first()).toBeVisible()
  await page.getByRole("tab", { name: /^Etapas/ }).click()
  await expect(page.getByRole("figure", { name: "Tensão de von Mises por etapa" })).toContainText("fy")
  expect(erros).toEqual([])
})

test("macro nova: o estudo se preenche, mostra as peças e acompanha os ciclos", async ({ page }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  await page.goto("/#overview")
  await abrirBancada(page)
  // Chave elastoplástica e porca elástica, com torque de 1 kN·m em 0-1-0-1-0.
  await page.locator("input[type=file]").setInputFiles("tests/e2e/dados/ciclos-da-macro.zip")
  const cena = page.getByTestId("campo-na-peca")
  await expect(cena).toHaveAttribute("data-pronto", "true")
  const resposta = page.getByRole("region", { name: "Conclusão da análise" })
  // Sem escopo nada é obrigatório: o parecer não aprova.
  await expect(resposta).toContainText("Incompleto")
  await abrirParte(page, "Escopo")
  await page.getByLabel("Peça", { exact: true }).fill("Chave de contra-aperto")
  await page.getByLabel("Uso previsto").fill("Ensaio do programa")
  await page.getByLabel(/^Deformação plástica excessiva/).check()
  await page.getByLabel(/^Justificativa para usar o limite plástico/).fill("Limite aceito no ensaio")
  await abrirParte(page, "Cargas")
  await page.getByRole("group", { name: "Porca-1" }).getByLabel("Por que fica fora da verificação").fill("Elástica; só transmite o torque.")
  await expect(resposta).toContainText("Aprovado")

  // Nada foi digitado: material, cargas, fases e peças vieram do estudo.
  await expect(page.getByLabel("Carga na etapa 2")).toHaveValue("1")
  await expect(page.getByLabel("Fase da etapa 3")).toHaveValue("alivio")
  const porca = page.getByRole("group", { name: "Porca-1" })
  await expect(porca.getByRole("checkbox", { name: "Verificar" })).not.toBeChecked()

  // Trocar o fy do material troca o da peça feita dele.
  await abrirParte(page, "Material")
  await expect(page.getByLabel("fy, escoamento (MPa)")).toHaveValue("350")
  await page.getByLabel("fy, escoamento (MPa)").fill("360")
  await abrirParte(page, "Cargas")
  await expect(page.getByRole("group", { name: "Chave-1" }).getByLabel("fy (MPa)")).toHaveValue("360")
  await expect(porca.getByLabel("fy (MPa)")).toHaveValue("710")

  await page.getByRole("combobox", { name: "Peças", exact: true }).selectOption({ label: "Porca-1 (fora da verificação)" })
  await expect(cena.getByText(/Máx\. 90\d,\d MPa/)).toBeVisible()

  await page.getByRole("tab", { name: /^Peças e ciclos/ }).click()
  await expect(page.getByText("Peça que mais se deforma: Chave-1.", { exact: false })).toBeVisible()
  await expect(page.getByRole("cell", { name: "0,860 %" }).first()).toBeVisible()
  await page.getByRole("button", { name: "Ver no 3D" }).click()
  await expect(page.getByRole("list", { name: "Escala de cores" })).toContainText("Acomodou")
  await expect(page.getByRole("combobox", { name: "Campo", exact: true })).toHaveValue("regime")
  await expect(page.getByRole("figure", { name: "Carga por deslocamento" }).locator("svg").first()).toBeVisible()
  await page.getByRole("tab", { name: /^Forças/ }).click()
  await expect(page.getByRole("cell", { name: /0,00 s: 0 % · 1,00 s: 100 %/ })).toBeVisible()
  expect(erros).toEqual([])
})

test("estudo de fadiga do SolidWorks: a vida contra a exigida, a curva S-N e a ressalva justificada", async ({ page }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  await page.goto("/#overview")
  await abrirBancada(page)
  // Barra de 100 a 280 MPa, de zero ao máximo, com Goodman e Kf = 1: a ressalva do Kf fica aberta.
  await page.locator("input[type=file]").setInputFiles("tests/e2e/dados/fadiga-da-macro.zip")
  const cena = page.getByTestId("campo-na-peca")
  await expect(cena).toHaveAttribute("data-pronto", "true")
  await abrirParte(page, "Escopo")
  await page.getByLabel("Peça", { exact: true }).fill("Barra")
  await page.getByLabel("Uso previsto").fill("Ensaio do programa")
  await page.getByRole("checkbox", { name: /^Fadiga/ }).check()
  const resposta = page.getByRole("region", { name: "Conclusão da análise" })
  await expect(resposta).toContainText("Incompleto")

  await page.getByRole("tab", { name: /^Fadiga/ }).click()
  const aba = page.getByRole("region", { name: "Fadiga 1" })
  await expect(aba.getByRole("heading").first()).toContainText("Atende, com ressalvas a justificar")
  await expect(aba.getByRole("figure", { name: "Curva S-N usada no estudo" })).toContainText("exigidos")
  await expect(aba.getByRole("cell", { name: "confere", exact: true })).toBeVisible()
  await aba.getByRole("button", { name: "Ver no 3D" }).first().click()
  await expect(page.getByRole("combobox", { name: "Campo", exact: true })).toHaveValue("fadiga_vida")
  await expect(cena.getByText(/Mín\. .* ciclos/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Só abaixo de 50.000 ciclos" })).toBeVisible()

  await aba.getByRole("button", { name: "Resolver" }).click()
  await expect(page.getByLabel("Por que a vida vale mesmo com as ressalvas")).toBeFocused()
  await page.getByLabel("Por que a vida vale mesmo com as ressalvas").fill("A curva S-N já é a do componente acabado.")
  await expect(resposta).toContainText("Aprovado")
  // Exigir mais do que a peça aguenta reprova.
  await abrirParte(page, "Critérios")
  await page.getByLabel("Ciclos de carga exigidos").fill("5000000")
  await expect(resposta).toContainText("Reprovado")
  expect(erros).toEqual([])
})

test("a bancada: arquivos soltos na tela, peça com o máximo de espaço, F5 e endereço antigo", async ({ page }) => {
  const erros: string[] = []
  page.on("pageerror", (e) => erros.push(e.message))
  // O favorito de quando a ferramenta ficava nas Análises avançadas abre no módulo novo.
  await page.goto("/#ferramenta:analises/resultados_solidworks")
  await expect(page.getByTestId("trocar-area")).toContainText("Análise de peças")
  await expect(page).toHaveURL(/#ferramenta:pecas\/resultados_solidworks$/)

  const solto = await page.evaluateHandle((b64) => {
    const dados = new DataTransfer()
    dados.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "bloco-solidworks.zip"))
    return dados
  }, readFileSync(PACOTE).toString("base64"))
  const bancada = page.getByTestId("bancada")
  await bancada.dispatchEvent("dragover", { dataTransfer: solto })
  await expect(page.getByText("Pode soltar")).toBeVisible()
  await bancada.dispatchEvent("drop", { dataTransfer: solto })
  const cena = page.getByTestId("campo-na-peca")
  await expect(cena).toHaveAttribute("data-pronto", "true")

  // Com os dois painéis abertos a peça já é a maior parte; recolher um deles entrega o espaço todo a ela.
  const cheia = await parteDaTela(page, cena)
  await page.keyboard.press("Control+b")
  const semDados = await parteDaTela(page, cena)
  expect(semDados).toBeGreaterThan(cheia + 0.1)
  await page.keyboard.press("Control+Shift+M")
  expect(await parteDaTela(page, cena)).toBeGreaterThan(0.85)
  await expect(page.getByRole("region", { name: "Conclusão da análise" })).toHaveCount(0)
  await page.keyboard.press("Control+Shift+M")
  expect(await parteDaTela(page, cena)).toBeCloseTo(semDados, 2)

  // A pendência traz o painel recolhido, já no campo dela.
  const resposta = page.getByRole("region", { name: "Conclusão da análise" })
  await resposta.getByRole("listitem").filter({ hasText: "Escopo do estudo definido" }).getByRole("button", { name: "Resolver" }).click()
  await expect(page.getByRole("textbox", { name: "Peça" })).toBeFocused()
  await page.getByRole("textbox", { name: "Peça" }).fill("Bloco")

  // Os resultados embaixo da peça, sem montar a cena de novo.
  await cena.evaluate((el) => { el.dataset.mesma = "sim" })
  await page.getByRole("button", { name: "Resultados embaixo da peça" }).click()
  await expect(page.getByRole("complementary", { name: "Resultados" })).toBeVisible()
  const peca = (await cena.boundingBox())!, resultados = (await page.getByRole("complementary", { name: "Resultados" }).boundingBox())!
  expect(resultados.y).toBeGreaterThanOrEqual(peca.y + peca.height)
  await expect(cena).toHaveAttribute("data-mesma", "sim")

  // Nada foi salvo, e o F5 volta com o estudo, o arranjo e o que foi digitado.
  await expect(page.getByTestId("estado-do-estudo")).toContainText("não salvo")
  await page.reload()
  await expect(cena).toHaveAttribute("data-pronto", "true")
  await expect(page.getByRole("textbox", { name: "Peça" })).toHaveValue("Bloco")
  expect((await cena.boundingBox())!.height).toBeCloseTo(peca.height, 0)

  // Ctrl+S logo depois de digitar grava, mesmo com a tela ainda recalculando. Sem projeto aberto, cria um com o nome do estudo.
  const nome = `Suporte ${Date.now()}`
  await page.getByLabel("Nome do estudo").fill(nome)
  await page.getByRole("textbox", { name: "Peça" }).fill("Bloco de apoio")
  await page.keyboard.press("Control+s")
  await expect(page.getByTestId("estado-do-estudo")).toHaveText("Salvo")
  await expect(page.getByTestId("projeto-aberto")).toContainText(nome)
  await page.reload()
  await expect(page.getByTestId("estado-do-estudo")).toHaveText("Salvo")
  await expect(page.getByRole("textbox", { name: "Peça" })).toHaveValue("Bloco de apoio")
  expect(erros).toEqual([])
})
