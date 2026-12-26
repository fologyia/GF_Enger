import { expect, test, type Page } from "@playwright/test"

import { abrirModulo } from "./ajudas"

/**
 * Estruturas 2D: seleção por janela e edição em lote, cotas que mudam a medida (paramétricas),
 * encaixe visível, entrada numérica ao desenhar e o cartão de leitura dos resultados (modo Forças).
 */

async function novoProjeto(page: Page, nome: string): Promise<string> {
  await page.goto("/#overview")
  await page.getByTestId("nome-do-projeto").fill(`${nome} ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("pagina-do-projeto")).toBeVisible()
  await expect(page.getByTestId("trocar-area")).toBeVisible()
  const lerProjeto = () => page.evaluate(() => {
    const salvo = localStorage.getItem("gbenger-studio:estacao")
    return salvo ? (JSON.parse(salvo) as { state: { projetoId?: string | null } }).state.projetoId ?? null : null
  })
  await expect.poll(lerProjeto).not.toBeNull()
  return (await lerProjeto())!
}

test("janela de seleção, edição em lote, cotas paramétricas, encaixe e entrada numérica", async ({ page }) => {
  await novoProjeto(page, "Estruturas 2D")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const inicial = (await prancheta.boundingBox())!
  const k = Math.min(inicial.width / 3000, inicial.height / 1500)
  const tela = async (x: number, y: number) => {
    const caixa = (await prancheta.boundingBox())!
    return { x: caixa.x + caixa.width / 2 + (x - 1000) * k, y: caixa.y + caixa.height / 2 - (y - 400) * k }
  }
  const clicar = async (x: number, y: number) => { const p = await tela(x, y); await page.mouse.click(p.x, p.y) }
  const ir = async (x: number, y: number) => { const p = await tela(x, y); await page.mouse.move(p.x, p.y) }

  // Um pórtico: dois pilares e a viga, desenhados com o mouse.
  await page.getByTestId("ferramenta-peca").click()
  await clicar(0, 0); await clicar(0, 1000); await clicar(2000, 1000); await clicar(2000, 0)
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(3)

  // Encaixe visível: o tipo do que o cursor pegou aparece na marca.
  await page.getByTestId("ferramenta-peca").click()
  const marca = page.getByTestId("marca-do-encaixe")
  await ir(0, 1000)
  await expect(marca).toHaveAttribute("data-tipo", "no")
  await ir(1000, 1000)
  await expect(marca).toHaveAttribute("data-tipo", "meio")
  await expect(page.getByTestId("dica-do-cursor")).toContainText("ponto médio")
  await ir(15, -600)  // fora das peças, na vertical do pilar: alinha com ele
  await expect(marca).toHaveAttribute("data-tipo", "alinhado")
  await ir(1337, -700)
  await expect(marca).toHaveAttribute("data-tipo", "grade")
  await page.keyboard.press("g")
  await expect(page.getByTestId("encaixe-na-grade")).toHaveAttribute("aria-pressed", "false")
  await page.keyboard.press("g")
  await expect(page.getByTestId("encaixe-na-grade")).toHaveAttribute("aria-pressed", "true")

  // Cotas das peças e dos eixos.
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("cotas-das-pecas").click()
  await expect(page.getByTestId("cota-P1-1")).toContainText("1.000 mm")
  await expect(page.getByTestId("cota-P2-1")).toContainText("2.000 mm")
  await page.getByTestId("cotas-dos-eixos").click()
  await expect(page.getByTestId("cota-eixo-x-1")).toContainText("2.000 mm")
  await expect(page.getByTestId("cota-eixo-y-1")).toContainText("1.000 mm")

  // Clicar no número da cota abre o campo ali mesmo: a viga passa a 1,5 m e o pilar da direita
  // anda junto, em pé. A ferramenta Medir saiu: a cota é a medida.
  await expect(page.getByTestId("ferramenta-medir")).toHaveCount(0)
  await page.getByTestId("editar-cota-P2-1").click({ force: true })
  const campo = page.getByTestId("editor-da-cota-campo")
  await expect(campo).toHaveValue("2000")
  await campo.fill("1,5 m")
  await expect(page.getByTestId("editor-da-cota-previa")).toContainText("1.500")
  await campo.press("Enter")
  await expect(page.getByTestId("editor-da-cota")).toHaveCount(0)
  await expect(page.getByTestId("cota-P2-1")).toContainText("1.500 mm")
  await expect(page.getByTestId("cota-P3-1")).toContainText("1.000 mm")
  await expect(page.getByTestId("cota-eixo-x-1")).toContainText("1.500 mm")
  // A cota do eixo também muda: a linha de nós da direita e o que está além dela andam.
  await page.getByTestId("editar-cota-eixo-x-1").click({ force: true })
  await expect(campo).toHaveValue("1500")
  await campo.fill("1800")
  await campo.press("Enter")
  await expect(page.getByTestId("cota-P2-1")).toContainText("1.800 mm")
  await page.keyboard.press("Control+z")
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("cota-P2-1")).toContainText("2.000 mm")
  await page.getByTestId("cotas-das-pecas").click()
  await page.getByTestId("cotas-dos-eixos").click()
  await expect(page.getByTestId("cotas")).toHaveCount(0)

  // Janela da esquerda para a direita: só o pilar esquerdo (inteiro dentro) e os nós dele.
  await page.getByTestId("ferramenta-selecionar").click()
  const a = await tela(-300, 1300), b = await tela(300, -300)
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 })
  await expect(page.getByTestId("janela-de-selecao")).toBeVisible()
  await page.mouse.up()
  await expect(page.getByTestId("resumo-da-selecao")).toContainText("1 peça")
  await expect(page.getByTestId("resumo-da-selecao")).toContainText("2 nós")

  // Duplo clique numa peça escolhe a estrutura ligada a ela (aí é só arrastar).
  await page.getByTestId("peca-P2").locator("line").first().dblclick({ force: true })
  await expect(page.getByTestId("resumo-da-selecao")).toContainText("3 peças")

  // Ctrl+A pega tudo; mover por valor leva a seleção toda e é uma só entrada no desfazer.
  await page.keyboard.press("Control+a")
  await expect(page.getByTestId("resumo-da-selecao")).toContainText("3 peças")
  const antes = (await page.getByTestId("no-N1").locator("rect").boundingBox())!
  await page.getByTestId("mover-dx").fill("500")
  await page.getByTestId("aplicar-mover").click()
  await expect.poll(async () => (await page.getByTestId("no-N1").locator("rect").boundingBox())!.x - antes.x).toBeGreaterThan(450 * k)
  await page.keyboard.press("Control+z")
  await expect.poll(async () => Math.abs((await page.getByTestId("no-N1").locator("rect").boundingBox())!.x - antes.x)).toBeLessThan(2)

  // Duplicar copia peças com nós novos; Delete apaga a cópia (que fica escolhida).
  await page.getByTestId("duplicar-selecao").click()
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(6)
  await page.getByTestId("espelhar-vertical").click()  // não quebra e a cópia continua escolhida
  await expect(page.getByTestId("resumo-da-selecao")).toContainText("3 peças")
  await page.keyboard.press("Delete")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(3)

  // Entrada numérica: digitar 1500 e ângulo 0 cria a peça de 1,5 m a partir do ponto clicado.
  await page.getByTestId("ferramenta-peca").click()
  await clicar(500, -500)
  await page.keyboard.press("1")
  await expect(page.getByTestId("entrada-numerica")).toBeVisible()
  await page.keyboard.type("500")
  await page.keyboard.press("Tab")
  await page.keyboard.type("0")
  await page.keyboard.press("Enter")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(4)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("cotas-das-pecas").click()
  await expect(page.getByTestId("cota-P4-1")).toContainText("1.500 mm")
  await expect(page.getByTestId("cota-eixo-x-1")).toHaveCount(0)
})

test("modo Forças: cartão de leitura com legenda, extremos e valor sob o cursor; texto ajustável", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Leitura")
  const portico = {
    formato: "gbenger-studio/conjunto/v2",
    nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 6000, y: 0 }],
    pecas: [{ id: "P1", no_i: "N1", no_j: "N2", forma: { tipo: "retangular", medidas: [100, 300] } }],
    apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
    cargas: [{ id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" }],
    casos: ["C1"], combinacoes: [],
  }
  const criado = await request.post(`/api/v1/projects/${projeto}/documents`, { data: { tipo: "assembly", nome: "Viga", conteudo: { portico } } })
  expect(criado.ok()).toBeTruthy()
  await page.reload()
  await page.getByTestId("pagina-do-projeto").getByRole("row", { name: /^Viga / }).getByRole("button", { name: "Viga", exact: true }).click()
  await page.getByTestId("modo-Forças").click()

  const cartao = page.getByTestId("cartao-de-leitura")
  await expect(cartao).toContainText("Momento fletor")
  await expect(cartao).toContainText("Caso C1")
  // M = q·L²/8 = 10·6²/8 = 45 kN·m, no meio do vão.
  await expect(page.getByTestId("extremos-do-diagrama")).toContainText("45 kN·m")
  await expect(page.getByTestId("extremos-do-diagrama")).toContainText("s = 3 m")
  await expect(page.getByTestId("legenda-do-diagrama")).toContainText("lado tracionado")
  await expect(page.getByTestId("leitura-vazia")).toContainText("Passe o mouse")

  await page.getByTestId("mostrar-deformada").check()
  await expect(page.getByTestId("fator-da-deformada")).toContainText("deformada ampliada")

  const barra = (await page.getByTestId("peca-P1").locator("line").first().boundingBox())!
  await page.mouse.move(barra.x + barra.width / 2, barra.y + barra.height / 2)
  await expect(page.getByTestId("leitura-da-peca")).toContainText("M = 4")
  // O texto do cartão é legível: 13 px ou mais.
  expect(await cartao.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13)

  // A+ aumenta os textos do desenho.
  const tamanho = () => page.getByTestId("rotulo-P1-mais").getAttribute("font-size").then(Number)
  const antes = await tamanho()
  await page.getByTestId("texto-maior").click()
  await expect(page.getByTestId("tamanho-do-texto")).toHaveText("125%")
  expect(await tamanho()).toBeGreaterThan(antes)

  // Recolher o cartão deixa só o título.
  await page.getByTestId("recolher-leitura").click()
  await expect(page.getByTestId("extremos-do-diagrama")).toHaveCount(0)
})

test("cotas ficam translúcidas, arrastam e, clicadas, mudam a medida (com variável)", async ({ page }) => {
  await novoProjeto(page, "Cotas")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const i = (await prancheta.boundingBox())!
  const k = Math.min(i.width / 3000, i.height / 1500)
  const tela = (x: number, y: number) => ({ x: i.x + i.width / 2 + (x - 1000) * k, y: i.y + i.height / 2 - (y - 400) * k })
  await page.getByTestId("ferramenta-peca").click()
  for (const [x, y] of [[0, 0], [2000, 0]] as const) await page.mouse.click(tela(x, y).x, tela(x, y).y)
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("cotas-das-pecas").click()
  const cota = page.getByTestId("cota-P1-1")
  expect(await cota.evaluate((el) => parseFloat(getComputedStyle(el).opacity))).toBeLessThan(0.9)
  const linha = async () => (await cota.locator("line").nth(2).boundingBox())!
  const antes = await linha()
  const alca = (await page.getByTestId("pegar-cota-P1-1").boundingBox())!
  const x0 = alca.x + alca.width / 2, y0 = alca.y + alca.height / 2
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x0, y0 + 60, { steps: 5 }); await page.mouse.up()
  expect(Math.abs((await linha()).y - antes.y)).toBeGreaterThan(40)
  // Arrastar não abre o campo; clicar abre. Esc desiste sem mudar nada.
  const editor = page.getByTestId("editor-da-cota")
  await expect(editor).toHaveCount(0)
  await page.getByTestId("editar-cota-P1-1").click({ force: true })
  const campo = page.getByTestId("editor-da-cota-campo")
  await expect(campo).toHaveValue("2000")
  await campo.fill("999")
  await campo.press("Escape")
  await expect(editor).toHaveCount(0)
  await expect(cota).toContainText("2.000 mm")
  // "vao = 2,5 m" cria a variável e liga a peça a ela; a cota abre de novo mostrando o vínculo.
  await page.getByTestId("editar-cota-P1-1").click({ force: true })
  await campo.fill("vao = 2,5 m")
  await campo.press("Enter")
  await expect(page.getByText("Variável criada: vao = 2500 mm").first()).toBeVisible()
  await expect(cota).toContainText("2.500 mm")
  await page.getByTestId("editar-cota-P1-1").click({ force: true })
  await expect(campo).toHaveValue("=vao")
  await campo.press("Escape")
})

test("modo Forças: peças pintadas pela utilização U = S/R, com resumo e legenda", async ({ page }) => {
  await novoProjeto(page, "Utilização")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()
  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number, fy = 0.6) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * fy })
  const [a, b, f] = [ponto(0.25), ponto(0.65), ponto(0.45)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y); await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-apoio:pino").click(); await page.mouse.click(a.x, a.y)
  await page.getByTestId("ferramenta-apoio:rolete").click(); await page.mouse.click(b.x, b.y)
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(f.x, f.y); await page.mouse.click(f.x, f.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")

  // Sem seção: a peça fica sem verificação e o resumo diz o que falta.
  await page.getByTestId("modo-Forças").click()
  await expect(page.getByTestId("mostrar-utilizacao")).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByTestId("resumo-da-utilizacao")).toContainText("Dê seção e material")
  await expect(page.getByTestId("peca-P1")).toHaveAttribute("data-faixa", "sem")

  // Com a seção pela forma (aço): tensão e flecha entram e a peça ganha cor e rótulo.
  await page.getByTestId("modo-Montar").click()
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("peca-P1").locator("line").first().click({ force: true })
  await page.getByTestId("secao-por-forma").click()
  await expect(page.getByTestId("propriedades-da-secao")).toContainText("mm²")
  await page.getByTestId("modo-Forças").click()
  await expect(page.getByTestId("uso-P1")).toContainText(/U \d+,\d\d/)
  await expect(page.getByTestId("peca-P1")).toHaveAttribute("data-faixa", /ok|atencao|falha/)
  await expect(page.getByTestId("pior-utilizacao")).toContainText("Peça 1")
  await expect(page.getByTestId("legenda-da-utilizacao")).toContainText("U > 1")

  // Desligar tira as cores.
  await page.getByTestId("mostrar-utilizacao").click()
  await expect(page.getByTestId("uso-P1")).toHaveCount(0)
  await expect(page.getByTestId("resumo-da-utilizacao")).toHaveCount(0)
  await page.getByTestId("mostrar-utilizacao").click()
})

test("peça que não passa: a lâmpada abre a sugestão de seção, e usar a sugestão faz a peça passar", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Sugestão")
  // 50 × 100 em aço com 10 kN/m em 6 m: a flecha (≈ 200 mm contra 24) e a tensão passam muito de 1.
  const portico = {
    formato: "gbenger-studio/conjunto/v2",
    nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 6000, y: 0 }],
    pecas: [{ id: "P1", no_i: "N1", no_j: "N2", forma: { tipo: "retangular", medidas: [50, 100] }, material: { tipo: "pronto", nome: "aco", linha: "" } }],
    apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
    cargas: [{ id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" }],
    casos: ["C1"], combinacoes: [],
  }
  const criado = await request.post(`/api/v1/projects/${projeto}/documents`, { data: { tipo: "assembly", nome: "Viga fraca", conteudo: { portico } } })
  expect(criado.ok()).toBeTruthy()
  await page.reload()
  await page.getByTestId("pagina-do-projeto").getByRole("row", { name: /^Viga fraca / }).getByRole("button", { name: "Viga fraca", exact: true }).click()
  await page.getByTestId("modo-Forças").click()

  await expect(page.getByTestId("peca-P1")).toHaveAttribute("data-faixa", "falha")
  // A dica do U traz cada verificação, inclusive o cisalhamento que vem do servidor.
  await expect(page.getByTestId("uso-P1").locator("title")).toContainText("governa flecha")
  await expect(page.getByTestId("uso-P1").locator("title")).toContainText("Cisalhamento: τ")

  await page.getByTestId("sugerir-P1").click()
  const sugestao = page.getByTestId("sugestao-de-secao")
  await expect(sugestao).toContainText("não passa")
  await expect(sugestao).toContainText("governa flecha")
  const primeira = page.getByTestId("opcoes-de-secao").locator("li").first()
  await expect(primeira).toContainText(/Retangular \d+ × \d+/)
  await expect(sugestao).toContainText("A mesma forma, maior")

  // Esc fecha; a lâmpada abre de novo (a busca já está guardada).
  await page.keyboard.press("Escape")
  await expect(sugestao).toHaveCount(0)
  await page.getByTestId("sugerir-P1").click()
  await expect(primeira).toBeVisible()

  await page.getByTestId("usar-secao-0").click()
  await expect(sugestao).toHaveCount(0)
  await expect(page.getByTestId("peca-P1")).toHaveAttribute("data-faixa", /^(ok|atencao)$/)
  await expect(page.getByTestId("sugerir-P1")).toHaveCount(0)
})

test("o que segura a peça de lado: a flambagem lateral reprova, o travamento resolve e a seção digitada diz o que falta", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Travamento")
  const aco = { tipo: "pronto", nome: "aco", linha: "" }
  const portico = {
    formato: "gbenger-studio/conjunto/v2",
    nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 8000, y: 0 }, { id: "N3", x: 0, y: -3000 }, { id: "N4", x: 1500, y: -3000 }],
    pecas: [
      { id: "P1", nome: "Viga", no_i: "N1", no_j: "N2", forma: { tipo: "perfil", perfil: "W 310 x 38,7" }, material: aco },
      { id: "P2", nome: "Chapa", no_i: "N3", no_j: "N4", material: aco,
        secao: { nome: "manual", origem: "manual", area_mm2: 2000, inercia_mm4: 1.6667e6, modulo_resistente_mm3: 33333 } },
    ],
    apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }, { id: "A3", no: "N3", tipo: "pino" }, { id: "A4", no: "N4", tipo: "rolete" }],
    cargas: [
      { id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" },
      { id: "F1", tipo: "forca", no: "N4", fx: -60000, fy: 0, caso: "C1" },
    ],
    casos: ["C1"], combinacoes: [], limite_flecha: 150,
  }
  const criado = await request.post(`/api/v1/projects/${projeto}/documents`, { data: { tipo: "assembly", nome: "Travada", conteudo: { portico } } })
  expect(criado.ok()).toBeTruthy()
  await page.reload()
  await page.getByTestId("pagina-do-projeto").getByRole("row", { name: /^Travada / }).getByRole("button", { name: "Travada", exact: true }).click()
  await page.getByTestId("modo-Forças").click()

  // A viga de 8 m solta flamba de lado; a chapa digitada só com A, I e W não pode sair como aprovada.
  await expect(page.getByTestId("peca-P1")).toHaveAttribute("data-faixa", "falha")
  await expect(page.getByTestId("uso-P1").locator("title")).toContainText("governa flambagem lateral")
  await expect(page.getByTestId("uso-P1").locator("title")).toContainText("L_b = 8,00 m, C_b = 1,14")
  await expect(page.getByTestId("peca-P2")).toHaveAttribute("data-faixa", "parcial")
  await expect(page.getByTestId("uso-P2")).toContainText("U ≥ 0,13")
  await expect(page.getByTestId("pecas-incompletas")).toHaveText("1 peça com verificação faltando")
  await expect(page.getByTestId("legenda-da-utilizacao")).toContainText("falta conferir")

  // Travada a cada 2 m, a viga passa, e os travamentos aparecem no desenho.
  await page.getByTestId("modo-Montar").click()
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("peca-P1").locator("line").first().click({ force: true })
  await page.getByTestId("travamento-modo").selectOption("every")
  await page.getByTestId("travamento-distancia").fill("2000")
  await page.getByTestId("travamento-distancia").press("Enter")
  await expect(page.getByTestId("travamentos-P1")).toHaveAttribute("data-quantos", "3")

  // Na chapa, a inércia do outro eixo mostra o que o A, I, W escondia: ela flamba de lado.
  await page.getByTestId("peca-P2").locator("line").first().click({ force: true })
  await expect(page.getByTestId("falta-conferir")).toContainText("flambagem fora do plano (falta a inércia do outro eixo)")
  await page.getByTestId("inercia-do-outro-eixo").fill("6,6667")
  await page.getByTestId("inercia-do-outro-eixo").press("Enter")
  await expect(page.getByTestId("falta-conferir")).toHaveCount(0)
  await page.getByTestId("modo-Forças").click()
  await expect(page.getByTestId("peca-P1")).toHaveAttribute("data-faixa", /^(ok|atencao)$/)
  await expect(page.getByTestId("peca-P2")).toHaveAttribute("data-faixa", "falha")
  await expect(page.getByTestId("uso-P2")).toContainText("U 1,03")
})

test("clicar no módulo aberto esconde o painel da esquerda; o painel de dados alarga arrastando", async ({ page }) => {
  await novoProjeto(page, "Espaço")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()
  const explorador = page.locator('[data-panel-id="explorador"]')
  const larguraDo = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())?.width ?? 0
  expect(await larguraDo(explorador)).toBeGreaterThan(50)
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const antes = await larguraDo(prancheta)

  // O mesmo ícone esconde e mostra.
  await page.getByTestId("modulo-estruturas").click()
  await expect.poll(() => larguraDo(explorador)).toBeLessThan(2)
  await expect.poll(() => larguraDo(prancheta)).toBeGreaterThan(antes + 50)
  await page.getByTestId("modulo-estruturas").click()
  await expect.poll(() => larguraDo(explorador)).toBeGreaterThan(50)

  // A borda do painel de dados arrasta; o duplo clique volta ao padrão.
  const painel = page.getByTestId("painel-do-conjunto")
  const l0 = await larguraDo(painel)
  const puxador = page.getByTestId("puxador-conjunto-montar")
  const c = (await puxador.boundingBox())!
  await page.mouse.move(c.x + c.width / 2, c.y + 200)
  await page.mouse.down()
  await page.mouse.move(c.x + c.width / 2 - 150, c.y + 200, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => larguraDo(painel)).toBeGreaterThan(l0 + 120)
  await puxador.dblclick()
  await expect.poll(() => larguraDo(painel)).toBeLessThan(l0 + 5)
})
