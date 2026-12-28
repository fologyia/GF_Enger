import { expect, test, type Page } from "@playwright/test"

import { abrirModulo } from "./ajudas"

/**
 * Estruturas: Vigas e eixos e Conjuntos numa ferramenta só (2D). A viga antiga abre aqui como
 * estrutura; desenhando, as reações aparecem no próprio desenho sem trocar de modo; a peça pode ter a
 * seção pela forma; o torque num pórtico fica marcado como o que impede a conta.
 */

async function novoProjeto(page: Page, nome: string): Promise<string> {
  await page.goto("/#overview")
  await page.getByTestId("nome-do-projeto").fill(`${nome} ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("pagina-do-projeto")).toBeVisible()  // projeto criado e aberto
  await expect(page.getByTestId("trocar-area")).toBeVisible()
  const lerProjeto = () => page.evaluate(() => {
    const salvo = localStorage.getItem("gbenger-studio:estacao")
    return salvo ? (JSON.parse(salvo) as { state: { projetoId?: string | null } }).state.projetoId ?? null : null
  })
  await expect.poll(lerProjeto).not.toBeNull()
  return (await lerProjeto())!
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
  await page.getByTestId("pagina-do-projeto").getByRole("row", { name: /^Viga do piso / }).getByRole("button", { name: "Viga do piso", exact: true }).click()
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
  await abrirModulo(page, "estruturas")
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

test("diagramas nas barras: valor nos extremos, leitura sob o mouse, escala e envoltória das combinações", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Diagramas")
  // Biapoiada de 6 m: 10 kN/m (C1) e 5 kN/m (C2). ELU = 1,4·(C1 + C2) → M = 21·6²/8 = 94,5 kN·m.
  const portico = {
    formato: "gbenger-studio/conjunto/v2",
    nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 6000, y: 0 }],
    pecas: [{ id: "P1", no_i: "N1", no_j: "N2", forma: { tipo: "retangular", medidas: [100, 300] } }],
    apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
    cargas: [
      { id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" },
      { id: "q2", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -5, wf: null, caso: "C2" },
    ],
    casos: ["C1", "C2"],
    combinacoes: [{ nome: "ELU", fatores: { C1: 1.4, C2: 1.4 } }, { nome: "Só C1", fatores: { C1: 1 } }],
  }
  const criado = await request.post(`/api/v1/projects/${projeto}/documents`, { data: { tipo: "assembly", nome: "Viga", conteudo: { portico } } })
  expect(criado.ok()).toBeTruthy()
  await page.reload()
  await page.getByTestId("pagina-do-projeto").getByRole("row", { name: /^Viga / }).getByRole("button", { name: "Viga", exact: true }).click()
  await page.getByTestId("modo-Forças").click()

  await page.getByTestId("caso-mostrado").selectOption("ELU")
  // M do lado tracionado, com o valor no maior ponto.
  await expect(page.getByTestId("rotulo-P1-mais")).toHaveText("94,5 kN·m")

  await page.getByTestId("escala-mais").click()
  await expect(page.getByTestId("escala-do-desenho")).toHaveText("2×")
  await page.getByTestId("mostrar-deformada").check()
  await expect(page.getByTestId("fator-da-deformada")).toContainText("deformada ampliada")

  // Parado sobre a barra: N, V, M e δ naquele ponto.
  const barra = (await page.getByTestId("peca-P1").locator("line").first().boundingBox())!
  await page.mouse.move(barra.x + barra.width / 2, barra.y + barra.height / 2)
  await expect(page.getByTestId("leitura-da-peca")).toContainText("M = 9")
  await expect(page.getByTestId("leitura-da-peca")).toContainText(/s = (2,9|3)[\d,]* m/)

  // Detalhe da barra: diagramas alinhados com máx/mín e a consulta numa seção (núcleo do original).
  await page.getByTestId("peca-P1").locator("line").first().click({ force: true })
  await expect(page.getByTestId("grafico-M-extremos")).toContainText("máx 94,5")
  await page.getByTestId("secoes-notaveis-da-peca").selectOption({ label: "Maior M (94,5 kN·m)" })
  await expect(page.getByTestId("s-da-consulta")).toHaveValue("3")
  await expect(page.getByTestId("consulta-peca-M")).toContainText("94,5")
  await expect(page.getByTestId("consulta-peca-σ")).toContainText("63")  // M/W = 94,5e6 / (100·300²/6)
  await page.getByTestId("peca-girante").check()
  await expect(page.getByTestId("fadiga-da-peca")).toContainText("σa")
  await expect(page.getByTestId("consulta-ao-montador").getByRole("button").first()).toBeVisible()
  // Digitar s também consulta.
  await page.getByTestId("s-da-consulta").fill("1,5")
  await page.getByTestId("s-da-consulta").press("Enter")
  await expect(page.getByTestId("consulta-peca-M")).toContainText("70,8")

  // Envoltória: a curva do maior e a do menor, com o aviso de que não são simultâneas.
  await page.getByTestId("caso-mostrado").selectOption("__envoltoria")
  await expect(page.getByTestId("envoltoria-M")).toBeVisible()
  await page.getByText("← Resumo da envoltória").click()
  await expect(page.getByTestId("diagrama-P1-max")).toBeVisible()
  await expect(page.getByTestId("diagrama-P1-min")).toBeAttached()
  await expect(page.getByTestId("nota-da-envoltoria")).toContainText("não acontecem juntos")
  await expect(page.getByTestId("governantes-da-estrutura")).toContainText("ELU")
})

test("modelos do original e a barra em texto: copiar, trocar o desenho e desenhar o texto de volta", async ({ page }) => {
  await novoProjeto(page, "Texto")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()

  // Um modelo de barra do programa original vira estrutura.
  await page.getByTestId("modelo-do-original-0").click()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText(/Isostático|Hiperestático/)
  const estado = await page.getByTestId("estado-do-conjunto").innerText()
  const texto = page.getByTestId("texto-da-estrutura")
  await expect(texto).toHaveValue(/\S/)
  const escrito = await texto.inputValue()

  // Um pórtico não tem texto (e o painel diz por quê).
  page.once("dialog", (d) => void d.accept())
  await page.getByTestId("modelo-pronto-portico").click()
  await expect(page.getByTestId("texto-indisponivel")).toContainText("pórtico")

  // Colar o texto e desenhar: a barra volta.
  await texto.fill(escrito)
  page.once("dialog", (d) => void d.accept())
  await page.getByTestId("desenhar-texto").click()
  await expect(page.getByText("Texto desenhado como estrutura.").first()).toBeVisible()
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText(estado)
  await expect(texto).toHaveValue(escrito)
})

test("apoio distribuído: dois cliques na peça, rigidez, reação no desenho e no memorial", async ({ page }) => {
  await novoProjeto(page, "Apoio distribuído")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()

  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number, fy = 0.5) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * fy })
  const [a, b, c] = [ponto(0.25), ponto(0.7), ponto(0.55)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")

  // A letra B escolhe a ferramenta; o início e o fim do trecho na mesma peça e a rigidez ao lado.
  await page.keyboard.press("b")
  await expect(page.getByTestId("ferramenta-apoio-distribuido")).toHaveAttribute("aria-pressed", "true")
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(c.x, c.y)
  await page.getByTestId("valor-da-carga-campo").fill("200")
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("apoio-distribuido-D1")).toBeVisible()
  await expect(page.getByTestId("base-k")).toHaveValue("200")
  await expect(page.getByTestId("base-kt")).toHaveValue("200")

  // Só com ele a estrutura já tem solução; a força de 10 kN volta inteira pela base.
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(b.x, b.y)
  await page.mouse.click(b.x, b.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toContainText("Hiperestático")
  await expect(page.getByTestId("reacao-distribuida-D1")).toContainText("10 kN")

  // No painel: a conta do calço (E·b/h) dá a rigidez, e 0 ao longo deixa a peça deslizar.
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("apoio-distribuido-D1").click()
  await page.getByTestId("rigidez-do-calco").locator("summary").click()
  await page.getByTestId("calco-e").fill("400")
  await page.getByTestId("calco-b").fill("60")
  await page.getByTestId("calco-h").fill("50")
  await expect(page.getByTestId("k-do-calco")).toContainText("480")
  await page.getByTestId("usar-k-do-calco").click()
  await expect(page.getByTestId("base-k")).toHaveValue("480")
  await page.getByTestId("base-largura").fill("60")
  await page.getByTestId("base-largura").press("Enter")

  // Em Forças: a resultante, onde ela passa, a força por metro e a pressão.
  await page.getByTestId("modo-Forças").click()
  const linha = page.getByTestId("linha-reacao-distribuida-D1")
  await expect(linha).toContainText("10")
  await expect(linha.locator("td").last()).not.toHaveText("—")
  await expect(page.getByTestId("tabela-de-reacoes")).toHaveCount(0)  // não há apoio em nó
  await linha.click()  // o painel só dele, e a volta ao resumo
  await expect(page.getByRole("heading", { name: "Reação do apoio", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "← Resumo do conjunto" }).click()
  await expect(page.getByRole("heading", { name: "Reações dos apoios distribuídos" })).toBeVisible()

  await page.getByTestId("modo-Montar").click()
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("apoio-distribuido-D1")).toBeVisible()
  await expect(page.getByTestId("reacao-distribuida-D1")).toContainText("10 kN")

  const [baixado] = await Promise.all([page.waitForEvent("download"), page.getByTestId("memorial-do-conjunto").click()])
  expect(baixado.suggestedFilename()).toMatch(/\.docx$/)
})

test("apoio distribuído rígido: na caixa do valor, no painel, na reação em pontos e em inglês", async ({ page }) => {
  await novoProjeto(page, "Apoio rígido")
  await abrirModulo(page, "estruturas")
  await page.getByTestId("novo-conjunto").click()
  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number, fy = 0.5) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * fy })
  const [a, b, c] = [ponto(0.25), ponto(0.7), ponto(0.45)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")
  await page.keyboard.press("b")
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(c.x, c.y)
  await page.getByTestId("base-rigida").click()
  await expect(page.getByTestId("valor-da-carga")).toHaveCount(0)
  await expect(page.getByTestId("base-tipo")).toHaveValue("rigido")
  await expect(page.getByTestId("base-k")).toHaveCount(0)

  // Balanço: isostático, e a borda do trecho segura os 10 kN com o momento do engaste.
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(b.x, b.y)
  await page.mouse.click(b.x, b.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  await expect(page.getByTestId("estado-do-conjunto")).toContainText("Isostático")
  await expect(page.getByTestId("reacao-em-ponto-D1-0")).toContainText("10 kN")
  await expect(page.getByTestId("reacao-em-ponto-D1-0")).toContainText("kN·m")

  // Deslizando, sem outro apoio, a peça corre; de volta ao elástico, a rigidez continua a de antes.
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("apoio-distribuido-D1").click()
  await page.getByTestId("base-ao-longo").selectOption("desliza")
  await expect(page.getByTestId("estado-do-conjunto")).toContainText("Mecanismo")
  await page.getByTestId("base-ao-longo").selectOption("preso")
  await page.getByTestId("base-tipo").selectOption("elastico")
  await expect(page.getByTestId("estado-do-conjunto")).toContainText("Hiperestático")
  await expect(page.getByTestId("base-k")).toHaveValue("1000")
  await page.getByTestId("base-tipo").selectOption("rigido")

  await page.getByTestId("modo-Forças").click()
  const linha = page.getByTestId("tabela-de-reacoes-em-pontos").locator("tbody tr")
  await expect(linha).toHaveCount(1)
  await expect(linha).toContainText("10")
  const memorial = page.waitForEvent("download")
  await page.getByTestId("memorial-do-conjunto").click()
  expect((await memorial).suggestedFilename()).toMatch(/\.docx$/)
})
