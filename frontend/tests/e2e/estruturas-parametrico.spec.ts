import { expect, test, type Page } from "@playwright/test"

/**
 * Estruturas paramétrico: carga medida "de tal lugar" (fim da peça), comprimento ligado a uma
 * variável criada no campo (vao = 3000), repetir com padrão digitado e prévia antes de confirmar,
 * as variáveis no desenho e a mudança da variável levando tudo junto.
 */

async function novoProjeto(page: Page, nome: string): Promise<string> {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`${nome} ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  await expect(page.getByRole("button", { name: "Engenharia", exact: true })).toBeVisible()
  const lerProjeto = () => page.evaluate(() => {
    const salvo = localStorage.getItem("gbenger-studio:estacao")
    return salvo ? (JSON.parse(salvo) as { state: { projetoId?: string | null } }).state.projetoId ?? null : null
  })
  await expect.poll(lerProjeto).not.toBeNull()
  return (await lerProjeto())!
}

interface PorticoGravado {
  nos: { id: string; x: number; y: number }[]
  pecas: { id: string; no_i: string; no_j: string }[]
  cargas: { id: string; tipo: string; peca?: string; s?: number; ancora?: { de: string; d: number } }[]
}

test("carga medida do fim, comprimento por variável, repetir com prévia e variáveis no desenho", async ({ page, request }) => {
  const projeto = await novoProjeto(page, "Paramétrico")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByTestId("novo-conjunto").click()
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const inicial = (await prancheta.boundingBox())!
  const k = Math.min(inicial.width / 3000, inicial.height / 1500)
  const tela = async (x: number, y: number) => {
    const caixa = (await prancheta.boundingBox())!
    return { x: caixa.x + caixa.width / 2 + (x - 1000) * k, y: caixa.y + caixa.height / 2 - (y - 400) * k }
  }
  const clicar = async (x: number, y: number) => { const p = await tela(x, y); await page.mouse.click(p.x, p.y) }
  // Depois que a vista se reenquadra, os cliques vão pelo que está desenhado.
  const centro = async (testId: string) => {
    const b = (await page.getByTestId(testId).locator("rect, circle").first().boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  /** Clica na peça entre os nós i e j, a uma fração do caminho. */
  const clicarNaPeca = async (i: string, j: string, f = 0.2) => {
    const a = await centro(`no-${i}`), b = await centro(`no-${j}`)
    await page.mouse.click(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f)
  }
  const clicarNaForca = async () => { await page.getByTestId("carga-F1").locator("polygon").click() }

  // Viga de 2 m sobre pino e rolete, com uma força a 1,5 m que vem de P = 10 (criada no valor).
  await page.getByTestId("ferramenta-peca").click()
  await clicar(0, 0); await clicar(2000, 0)
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(1)
  await page.getByTestId("ferramenta-apoio:pino").click()
  await clicar(0, 0)
  await page.getByTestId("ferramenta-apoio:rolete").click()
  await clicar(2000, 0)
  await page.getByTestId("ferramenta-forca").click()
  await clicar(1500, 0); await clicar(1500, -600)
  const valor = page.getByTestId("valor-da-carga-campo")
  await expect(valor).toBeVisible()
  await valor.fill("P = 10")
  await valor.press("Enter")
  await expect(page.getByText("Variável criada: P = 10 kN").first()).toBeVisible()

  // A força fica medida do fim: 500 mm.
  await page.getByTestId("ferramenta-selecionar").click()
  await clicarNaForca()
  await expect(page.getByTestId("forca-intensidade")).toHaveValue("10")
  await page.getByTestId("posicao-da-carga-de").selectOption("fim")
  await expect(page.getByTestId("posicao-da-carga-valor")).toHaveValue("500")

  // Comprimento da peça por "vao = 3000": a variável nasce e a peça fica ligada a ela.
  await clicarNaPeca("N1", "N2")
  const comprimento = page.getByTestId("comprimento-da-peca")
  await expect(comprimento).toHaveValue("2000")
  await comprimento.fill("vao = 3000")
  await comprimento.press("Enter")
  await expect(comprimento).toHaveValue("3000")
  await expect(page.getByTestId("painel-do-conjunto").getByText("=vao")).toBeVisible()

  // A força continua a 500 mm do fim (s = 2.500).
  await clicarNaForca()
  await expect(page.getByTestId("posicao-da-carga-valor")).toHaveValue("500")
  await expect(page.getByTestId("posicao-da-carga")).toContainText("s = 2.500 mm do início")

  // Repetir: com a peça escolhida, digitar 2 abre o padrão; a prévia aparece e nada muda até confirmar.
  await clicarNaPeca("N1", "N2")
  await expect(page.getByTestId("comprimento-da-peca")).toBeVisible()
  await page.keyboard.press("2")
  const painel = page.getByTestId("painel-de-repeticao")
  await expect(painel).toBeVisible()
  await expect(page.getByTestId("padrao-de-repeticao")).toHaveValue("2")
  await expect(page.getByTestId("resumo-da-repeticao")).toContainText("2 cópias a cada 3.000 mm para a direita (lado a lado)")
  await expect(page.getByTestId("previa-da-repeticao")).toBeVisible()
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(1)
  await page.getByTestId("padrao-de-repeticao").pressSequentially("x a cada =vao")
  await expect(page.getByTestId("resumo-da-repeticao")).toContainText("ligadas à variável")
  // Esc desiste sem mudar nada; abrir de novo pelo número e confirmar com Enter.
  await page.getByTestId("padrao-de-repeticao").press("Escape")
  await expect(painel).toHaveCount(0)
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(1)
  await page.keyboard.press("2")
  await page.getByTestId("padrao-de-repeticao").pressSequentially("x a cada =vao")
  await page.getByTestId("padrao-de-repeticao").press("Enter")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(3)
  await expect(painel).toHaveCount(0)

  // Variáveis no desenho: as etiquetas e o destaque do que vao move.
  await page.getByTestId("ver-variaveis").click()
  const lista = page.getByTestId("lista-de-variaveis")
  await expect(lista).toContainText("vao")
  await expect(lista).toContainText("P")
  await expect(page.getByTestId("etiqueta-variavel-P1")).toContainText("L = vao")
  await expect(page.getByTestId("etiqueta-variavel-P3")).toContainText("L = vao")
  await expect(page.getByTestId("etiqueta-variavel-F1")).toContainText("F = P")
  await page.getByTestId("variavel-no-desenho-vao").hover()
  await expect(page.getByTestId("realce-da-variavel")).toHaveAttribute("data-itens", "3")
  await page.getByTestId("variavel-no-desenho-P").hover()
  await expect(page.getByTestId("realce-da-variavel")).toHaveAttribute("data-itens", "3")
  await page.mouse.move(5, 5)
  await expect(page.getByTestId("realce-da-variavel")).toHaveCount(0)

  // vao passa a 4000: Atualizar leva as três peças e as forças (sempre a 500 mm do fim).
  await page.getByTestId("nova-variavel-na-hora").click()
  await page.getByTestId("texto-da-nova-variavel").fill("vao = 4000")
  await page.getByTestId("texto-da-nova-variavel").press("Enter")
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("aviso-de-variaveis")).toBeVisible()
  await page.getByTestId("atualizar-variaveis").click()
  await expect(page.getByTestId("aviso-de-variaveis")).toHaveCount(0)
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()

  const resumo = await (await request.get(`/api/v1/projects/${projeto}`)).json() as { documentos: { id: string; tipo: string }[] }
  const doc = resumo.documentos.find((d) => d.tipo === "assembly")!
  const gravado = await (await request.get(`/api/v1/documents/${doc.id}`)).json() as { conteudo: { portico: PorticoGravado; variaveis: Record<string, unknown> } }
  const p = gravado.conteudo.portico
  expect(p.nos.map((n) => n.x).sort((a, b) => a - b)).toEqual([0, 4000, 8000, 12000])
  const forcas = p.cargas.filter((c) => c.tipo === "forca")
  expect(forcas).toHaveLength(3)
  for (const f of forcas) {
    expect(f.s).toBeCloseTo(3500, 6)
    expect(f.ancora).toEqual({ de: "fim", d: 500 })
  }
  expect(Object.keys(gravado.conteudo.variaveis).sort()).toEqual(
    expect.arrayContaining(["P1:comprimento", "P2:comprimento", "P3:comprimento", "F1:intensidade"]))
})

test("nó ligado no meio da peça acompanha; medida digitada com =variável liga a peça", async ({ page }) => {
  await novoProjeto(page, "Nó preso")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByTestId("novo-conjunto").click()
  const prancheta = page.getByTestId("prancheta-do-conjunto")
  const inicial = (await prancheta.boundingBox())!
  const k = Math.min(inicial.width / 3000, inicial.height / 1500)
  const tela = async (x: number, y: number) => {
    const caixa = (await prancheta.boundingBox())!
    return { x: caixa.x + caixa.width / 2 + (x - 1000) * k, y: caixa.y + caixa.height / 2 - (y - 400) * k }
  }
  const clicar = async (x: number, y: number) => { const p = await tela(x, y); await page.mouse.click(p.x, p.y) }

  // A viga sai da medida digitada "comp = 2000": nasce ligada a comp.
  await page.getByTestId("ferramenta-peca").click()
  await clicar(0, 0)
  await page.keyboard.press("2")
  await expect(page.getByTestId("entrada-numerica")).toBeVisible()
  await page.getByTestId("entrada-a").fill("comp = 2000")
  await page.getByTestId("entrada-b").fill("0")
  await page.getByTestId("entrada-b").press("Enter")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(1)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")

  // Um tirante pendurado no meio da viga (ligação em T).
  await page.getByTestId("ferramenta-peca").click()
  await clicar(1000, 0); await clicar(1000, 800)
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-testid^='peca-']")).toHaveCount(2)
  await page.getByTestId("ferramenta-selecionar").click()

  // O nó do T fica preso: medido do fim, a viga crescendo leva o nó (e o tirante) junto.
  const no = page.locator("[data-testid^='ligacao-em-t-']")
  await expect(no).toHaveCount(1)
  const id = (await no.getAttribute("data-testid"))!.replace("ligacao-em-t-", "")
  await page.getByTestId(`no-${id}`).locator("circle").last().click()
  await expect(page.getByTestId("no-distancia-valor")).toHaveValue("1000")
  await page.getByTestId("no-distancia-de").selectOption("fim")
  await expect(page.getByTestId("no-distancia-valor")).toHaveValue("1000")

  await clicar(300, 0)
  const comprimento = page.getByTestId("comprimento-da-peca")
  await expect(comprimento).toHaveValue("2000")
  await expect(page.getByTestId("painel-do-conjunto").getByText("=comp")).toBeVisible()
  await comprimento.fill("2600")
  await comprimento.press("Enter")
  await page.getByTestId(`no-${id}`).locator("circle").last().click()
  await expect(page.getByTestId("no-x")).toHaveValue("1600")
  await expect(page.getByTestId("no-distancia-valor")).toHaveValue("1000")
})
