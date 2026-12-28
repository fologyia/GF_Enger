import { expect, test, type Page } from "@playwright/test"

/**
 * Estruturas: o que se muda fica gravado (sozinho, pelo Ctrl+S, com duas janelas e na volta da seção) e os gráficos da
 * peça se deixam ler (a leitura não empurra o gráfico para fora do cursor).
 */

const VIGA = {
  formato: "gbenger-studio/conjunto/v2",
  nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 6000, y: 0 }],
  pecas: [{ id: "P1", nome: "Viga", no_i: "N1", no_j: "N2", forma: { tipo: "retangular", medidas: [100, 300] } }],
  apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
  cargas: [
    { id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" },
    { id: "F1", tipo: "forca", no: "N2", s: 0, fx: 20000, fy: 0, direcao: "global", caso: "C1" },
  ],
  casos: ["C1"], combinacoes: [{ nome: "ELU", fatores: { C1: 1.4 } }, { nome: "Serviço", fatores: { C1: 1 } }],
}
type Portico = { pecas: { id: string; nome?: string; secao?: { nome?: string } | null }[]; apoios: { id: string }[] }

/** Um projeto com a viga, aberto em Estruturas como quem volta a ele (a aba já está na estação). */
async function abrirViga(page: Page, nome: string) {
  const projeto = (await (await page.request.post("/api/v1/projects", { data: { nome: `${nome} ${Date.now()}` } })).json()) as { id: string }
  const doc = (await (await page.request.post(`/api/v1/projects/${projeto.id}/documents`, {
    data: { tipo: "assembly", nome: "Viga", conteudo: { portico: VIGA } },
  })).json()) as { id: string }
  await abrirNaEstacao(page, projeto.id, doc.id)
  return doc.id
}
async function abrirNaEstacao(page: Page, projetoId: string, documentoId: string) {
  // Antes de a página abrir, e uma vez só: com ela aberta, a estação gravaria por cima; ao recarregar, vale o que ficou.
  await page.addInitScript(([projeto, documento]) => {
    if (sessionStorage.getItem("estacao-pronta")) return
    sessionStorage.setItem("estacao-pronta", "1")
    localStorage.setItem("gbenger-studio:estacao", JSON.stringify({
      state: { modulo: "assembly", area: "estruturas_metalicas", projetoId: projeto, abaAtiva: documento,
        abas: [{ documentoId: documento, projetoId: projeto, tipo: "assembly", nome: "Viga" }] },
      version: 4,
    }))
  }, [projetoId, documentoId])
  await page.goto("/#assembly")
  await expect(page.getByTestId("estado-do-conjunto")).toHaveText("Isostático")
}
const gravado = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/v1/documents/${id}`)).json()) as { versao: number; projeto_id: string; conteudo: { portico: Portico } }
async function escolherViga(page: Page) {
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("peca-P1").locator("line").first().click({ force: true })
}
const nomeDaPeca = (page: Page) => page.getByTestId("painel-do-conjunto").locator("input").first()

test("os gráficos da peça não saem do lugar com o mouse, e a leitura é a do ponto", async ({ page }) => {
  await abrirViga(page, "Leitura nos gráficos")
  await page.getByTestId("modo-Forças").click()
  await page.getByTestId("maximos-P1").click()
  const leitura = page.getByTestId("leitura-nos-graficos")
  await expect(leitura).toContainText("Passe o mouse nos gráficos")

  // Os gráficos vão de s = 0 a s = L entre as margens de 4 em 300.
  const grafico = (g: string) => page.getByTestId(`grafico-${g}`).locator("svg")
  const irPara = async (g: string, fracao: number, altura = 0.5) => {
    await grafico(g).scrollIntoViewIfNeeded()
    const c = (await grafico(g).boundingBox())!
    await page.mouse.move(c.x + c.width * (4 + fracao * 292) / 300, c.y + c.height * altura)
    return c.y
  }
  for (const g of ["N", "V", "M", "flecha"]) {
    const y = await irPara(g, 0.1)
    for (let i = 1; i <= 8; i++) {
      await irPara(g, i / 9, 0.1 + 0.1 * i)
      await expect(leitura).toContainText("No ponto do cursor")
      expect(Math.abs((await grafico(g).boundingBox())!.y - y)).toBeLessThan(1)
    }
  }

  // Viga de 6 m, 10 kN/m e 20 kN de tração, em s = 1,5 m: V = 30 − 15 e M = 30·1,5 − 10·1,5²/2.
  await irPara("M", 0.25)
  await expect(leitura).toContainText("1.500 mm")
  await expect(leitura).toContainText("20 kN")
  await expect(leitura).toContainText("15 kN")
  await expect(leitura).toContainText("33,75 kN·m")
  await expect(page.getByTestId("grafico-M-no-cursor")).toHaveText("33,75")
  await expect(page.getByTestId("grafico-V-no-cursor")).toHaveText("15")
  // O normal é constante: não há um ponto de máximo para marcar. O momento tem um.
  await expect(page.getByTestId("grafico-N-marca")).toHaveCount(0)
  await expect(page.getByTestId("grafico-M-marca")).toHaveCount(1)

  // Clicar fixa a seção: sem o mouse, a leitura continua nela.
  await irPara("M", 0.5)
  await page.mouse.down()
  await page.mouse.up()
  await page.mouse.move(5, 500)
  await expect(leitura).toContainText("Na seção fixada")
  // O clique cai a poucos milímetros do meio do vão, conforme a largura do painel.
  await expect(leitura).toContainText(/4(5|4,9\d*) kN·m/)

  // Corpo livre: o valor da força deitada na ponta cabe no quadro.
  const quadro = (await page.getByTestId("corpo-livre").boundingBox())!
  for (const no of ["N1", "N2"]) {
    const r = (await page.getByTestId(`corpo-livre-l-${no}`).boundingBox())!
    expect(r.x).toBeGreaterThanOrEqual(quadro.x - 1)
    expect(r.x + r.width).toBeLessThanOrEqual(quadro.x + quadro.width + 1)
  }

  // Na envoltória, o maior e o menor no ponto.
  await page.getByTestId("caso-mostrado").selectOption("__envoltoria")
  const envoltoria = page.getByTestId("envoltoria-M").locator("svg")
  const c = (await envoltoria.boundingBox())!
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2)
  await expect(page.getByTestId("leitura-da-envoltoria")).toContainText("3.000 mm")
  await expect(page.getByTestId("envoltoria-M-no-cursor")).toHaveText("63")
  await expect(page.getByTestId("envoltoria-M-no-cursor-menor")).toHaveText("45")
})

test("o que muda na estrutura é gravado sozinho e pelo Ctrl+S, com o campo que está sendo digitado", async ({ page }) => {
  const id = await abrirViga(page, "Gravação")
  await escolherViga(page)

  // Ctrl+S com o nome ainda sendo digitado: ele entra na gravação.
  await nomeDaPeca(page).fill("Viga principal")
  await page.keyboard.press("Control+s")
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()
  expect((await gravado(page, id)).conteudo.portico.pecas[0]!.nome).toBe("Viga principal")

  // O disquete do alto também vale para a estrutura.
  await expect(page.getByRole("banner").getByRole("button", { name: /^Salvar/ })).toBeEnabled()

  // Sem salvar: poucos segundos depois a mudança já está no projeto, e recarregar a traz de volta.
  const { versao } = await gravado(page, id)
  await nomeDaPeca(page).fill("Viga do mezanino")
  await nomeDaPeca(page).press("Tab")
  await expect(page.getByTestId("salvar-conjunto")).toHaveText("Salvar estrutura")
  await expect(page.getByTestId("salvar-conjunto")).toHaveText("Salvo")
  expect(await gravado(page, id)).toMatchObject({ versao: versao + 1, conteudo: { portico: { pecas: [{ nome: "Viga do mezanino" }] } } })
  await page.reload()
  await escolherViga(page)
  await expect(nomeDaPeca(page)).toHaveValue("Viga do mezanino")

  // Trocar de tela logo depois de mudar não espera: grava na saída.
  await nomeDaPeca(page).fill("Viga da saída")
  await nomeDaPeca(page).press("Tab")
  await page.getByRole("button", { name: "Início" }).click()
  await expect.poll(async () => (await gravado(page, id)).conteudo.portico.pecas[0]!.nome, { timeout: 2000 }).toBe("Viga da saída")
})

test("a cota arrastada fica onde foi deixada, ao trocar de modo e ao recarregar", async ({ page }) => {
  await abrirViga(page, "Cotas")
  await page.getByTestId("ferramenta-selecionar").click()
  await page.getByTestId("cotas-das-pecas").click()
  const texto = page.getByTestId("cota-P1-1").locator("text").first()
  const lugar = async () => (await texto.boundingBox())!.y
  const antes = (await texto.boundingBox())!
  await page.mouse.move(antes.x + antes.width / 2, antes.y + antes.height / 2)
  await page.mouse.down()
  await page.mouse.move(antes.x + antes.width / 2, antes.y - 60, { steps: 6 })
  await page.mouse.up()
  const deslocada = await lugar()
  expect(antes.y - deslocada).toBeGreaterThan(40)
  await page.getByTestId("modo-Avançado").click()
  await page.getByTestId("modo-Montar").click()
  await expect.poll(async () => Math.abs((await lugar()) - deslocada)).toBeLessThan(2)
  await page.reload()
  await expect.poll(async () => Math.abs((await lugar()) - deslocada)).toBeLessThan(2)
})

test("duas janelas na mesma estrutura: a segunda escolhe entre a dela e a de lá", async ({ page, context }) => {
  const id = await abrirViga(page, "Duas janelas")
  const outra = await context.newPage()
  await abrirNaEstacao(outra, (await gravado(page, id)).projeto_id, id)
  const renomear = async (p: Page, nome: string) => {
    await escolherViga(p)
    await nomeDaPeca(p).fill(nome)
    await nomeDaPeca(p).press("Tab")
  }
  await renomear(outra, "Da outra")
  await expect(outra.getByTestId("salvar-conjunto")).toHaveText("Salvo")

  // Aqui a versão é a antiga: nada é gravado por cima sem perguntar.
  await renomear(page, "Desta")
  const aviso = page.getByTestId("aviso-da-gravacao")
  await expect(aviso).toContainText("salva em outra janela")
  expect((await gravado(page, id)).conteudo.portico.pecas[0]!.nome).toBe("Da outra")
  await aviso.getByRole("button", { name: "Ficar com esta" }).click()
  await expect(aviso).toHaveCount(0)
  await expect.poll(async () => (await gravado(page, id)).conteudo.portico.pecas[0]!.nome).toBe("Desta")

  // Do outro lado, abrir a que foi gravada.
  await renomear(outra, "Da outra de novo")
  await outra.getByTestId("aviso-da-gravacao").getByRole("button", { name: "Abrir a de lá" }).click()
  await expect(outra.getByTestId("aviso-da-gravacao")).toHaveCount(0)
  await escolherViga(outra)
  await expect(nomeDaPeca(outra)).toHaveValue("Desta")
  expect((await gravado(page, id)).conteudo.portico.pecas[0]!.nome).toBe("Desta")
})

test("sem resposta do servidor, a tela avisa, não perde nada e grava quando ele volta", async ({ page }) => {
  const id = await abrirViga(page, "Sem servidor")
  await page.route(`**/api/v1/documents/${id}`, (rota) => (rota.request().method() === "PUT" ? rota.abort() : rota.continue()))
  await escolherViga(page)
  await nomeDaPeca(page).fill("Sem rede")
  await nomeDaPeca(page).press("Tab")
  await expect(page.getByTestId("aviso-da-gravacao")).toContainText("ainda não foi salva")
  await expect(page.getByTestId("salvar-conjunto")).toHaveText("Salvar estrutura")
  await page.unroute(`**/api/v1/documents/${id}`)
  await expect(page.getByTestId("aviso-da-gravacao")).toHaveCount(0)
  await expect(page.getByTestId("salvar-conjunto")).toHaveText("Salvo")
  expect((await gravado(page, id)).conteudo.portico.pecas[0]!.nome).toBe("Sem rede")
})

test("a seção desenhada chega à peça mesmo depois de recarregar a página", async ({ page }) => {
  const id = await abrirViga(page, "Volta da seção")
  await escolherViga(page)
  await page.getByTestId("desenhar-secao-da-peca").click()
  await expect(page.getByTestId("modelo-de-secao")).toBeVisible()
  await page.goto("/#section")
  await page.reload()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")
  const nome = `I da viga ${Date.now()}`
  await page.getByTestId("nome-no-catalogo").fill(nome)
  await page.getByTestId("salvar-e-voltar").click()
  await expect(page.getByText(`A seção ${nome} já está na peça do conjunto.`)).toBeVisible()
  await expect.poll(async () => (await gravado(page, id)).conteudo.portico.pecas[0]!.secao?.nome).toBe(nome)
})
