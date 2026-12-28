import { expect, test, type Page } from "@playwright/test"

/**
 * Desenhar seção e Análise sobre desenho: o que se muda fica gravado (sozinho, pelo Ctrl+S, na saída da tela e com duas
 * janelas), como em Estruturas; e só abrir não grava nada.
 */

const quadrado = (lado: number) => ({
  versao: 1, pontos: { O: [0, 0], A: [lado, 0], B: [lado, lado], C: [0, lado] },
  curvas: [["O", "A"], ["A", "B"], ["B", "C"], ["C", "O"]].map(([a, b], i) => ({ id: `L${i + 1}`, tipo: "linha", pontos: [a, b] })),
  restricoes: [], cotas: [], variaveis: [],
})
const TELAS = {
  section: {
    area: "bibliotecas", nome: "Seção", conteudo: { formato: "gbenger-studio/secao/v1", esboco: quadrado(50), modelo: null, configuracoes: [], catalogo: null },
    botao: "salvar-secao", porSalvar: "Salvar seção", salvo: "Seção salva no projeto.", conflito: "Esta seção foi salva em outra janela", falhou: "A seção ainda não foi salva",
  },
  drawing: {
    area: "calculo", nome: "Análise", conteudo: { formato: "gbenger-studio/analise-desenho/v1", estado: { fundo: null, escala: null, marcas: [
      { id: "m1", x: 100, y: 100, nome: "Pino" }] } },
    botao: "salvar-analise", porSalvar: "Salvar análise", salvo: "Análise salva no projeto.", conflito: "Esta análise foi salva em outra janela", falhou: "A análise ainda não foi salva",
  },
} as const
type Tipo = keyof typeof TELAS

const gravado = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/v1/documents/${id}`)).json()) as { versao: number; projeto_id: string; conteudo: Record<string, unknown> }

async function novo(page: Page, tipo: Tipo) {
  const projeto = (await (await page.request.post("/api/v1/projects", { data: { nome: `Gravação ${tipo} ${Date.now()}` } })).json()) as { id: string }
  const doc = (await (await page.request.post(`/api/v1/projects/${projeto.id}/documents`, {
    data: { tipo, nome: TELAS[tipo].nome, conteudo: TELAS[tipo].conteudo },
  })).json()) as { id: string }
  await abrir(page, tipo, projeto.id, doc.id)
  return doc.id
}
async function abrir(page: Page, tipo: Tipo, projetoId: string, documentoId: string) {
  // Antes de a página abrir, e uma vez só: ao recarregar, vale o que ficou.
  await page.addInitScript(([modulo, area, projeto, documento]) => {
    if (sessionStorage.getItem("estacao-pronta")) return
    sessionStorage.setItem("estacao-pronta", "1")
    localStorage.setItem("gbenger-studio:estacao", JSON.stringify({
      state: { modulo, area, projetoId: projeto, abaAtiva: documento, abas: [{ documentoId: documento, projetoId: projeto, tipo: modulo, nome: "Doc" }] },
      version: 4,
    }))
  }, [tipo, TELAS[tipo].area, projetoId, documentoId])
  await page.goto(`/#${tipo}`)
  await expect(page.getByTestId(TELAS[tipo].botao)).toBeVisible()
}

/** Muda uma coisa que se lê de volta: o tamanho do retângulo do modelo, ou o nome da marca. */
async function mudar(page: Page, tipo: Tipo, valor: number) {
  if (tipo === "section") {
    await page.getByTestId("modelo-de-secao").selectOption("i")
    await page.getByTestId("medida-d").fill(String(valor))
    await page.getByTestId("medida-d").press("Enter")
    await page.getByTestId("aplicar-modelo").click()
    return
  }
  const nome = page.getByRole("textbox", { name: "Nome da marca" })
  if (!(await nome.isVisible())) await page.getByRole("button", { name: /^1|Pino|Marca/ }).first().click()
  await nome.fill(`Marca ${valor}`)
  await nome.press("Tab")
}
function lido(tipo: Tipo, conteudo: Record<string, unknown>): number {
  if (tipo === "drawing") return Number((conteudo.estado as { marcas: { nome: string }[] }).marcas[0]!.nome.replace(/\D/g, ""))
  const pontos = Object.values((conteudo.esboco as { pontos: Record<string, [number, number]> }).pontos).map((q) => q[1])
  return Math.round(Math.max(...pontos) - Math.min(...pontos))
}

for (const tipo of ["section", "drawing"] as const) {
  const tela = TELAS[tipo]

  test(`${tipo}: grava sozinho, pelo Ctrl+S e ao sair; só abrir não grava`, async ({ page }) => {
    const id = await novo(page, tipo)
    const { versao } = await gravado(page, id)
    await page.waitForTimeout(3500)  // mais que a espera da gravação automática
    expect((await gravado(page, id)).versao).toBe(versao)

    await mudar(page, tipo, 310)
    await expect(page.getByTestId(tela.botao)).toHaveText(tela.porSalvar)
    await expect(page.getByTestId(tela.botao)).toHaveText("Salva")
    const depois = await gravado(page, id)
    expect(lido(tipo, depois.conteudo)).toBe(310)
    expect(depois.versao).toBe(versao + 1)
    await page.reload()
    await expect(page.getByTestId(tela.botao)).toHaveText("Salva")

    await mudar(page, tipo, 320)
    await expect(page.getByTestId(tela.botao)).toHaveText(tela.porSalvar)
    await page.keyboard.press("Control+s")
    await expect(page.getByText(tela.salvo).first()).toBeVisible()
    expect(lido(tipo, (await gravado(page, id)).conteudo)).toBe(320)
    await expect(page.getByRole("banner").getByRole("button", { name: /^Salvar/ })).toBeEnabled()

    await mudar(page, tipo, 330)
    await expect(page.getByTestId(tela.botao)).toHaveText(tela.porSalvar)
    await page.getByRole("button", { name: "Início" }).click()
    await expect.poll(async () => lido(tipo, (await gravado(page, id)).conteudo), { timeout: 2000 }).toBe(330)
  })

  test(`${tipo}: com duas janelas, a segunda escolhe`, async ({ page, context }) => {
    const id = await novo(page, tipo)
    const outra = await context.newPage()
    await abrir(outra, tipo, (await gravado(page, id)).projeto_id, id)
    await mudar(outra, tipo, 410)
    await expect.poll(async () => lido(tipo, (await gravado(page, id)).conteudo)).toBe(410)

    await mudar(page, tipo, 420)
    const aviso = page.getByTestId("aviso-da-gravacao")
    await expect(aviso).toContainText(tela.conflito)
    expect(lido(tipo, (await gravado(page, id)).conteudo)).toBe(410)
    await aviso.getByRole("button", { name: "Ficar com esta" }).click()
    await expect(aviso).toHaveCount(0)
    await expect.poll(async () => lido(tipo, (await gravado(page, id)).conteudo)).toBe(420)

    // Do outro lado, abrir a que foi gravada: a prancheta mostra a de lá e nada é gravado por cima.
    await mudar(outra, tipo, 430)
    await outra.getByTestId("aviso-da-gravacao").getByRole("button", { name: "Abrir a de lá" }).click()
    await expect(outra.getByTestId("aviso-da-gravacao")).toHaveCount(0)
    if (tipo === "drawing") await expect(outra.getByRole("button", { name: /Marca 420/ })).toBeVisible()
    await outra.waitForTimeout(3500)
    expect(lido(tipo, (await gravado(page, id)).conteudo)).toBe(420)
  })

  test(`${tipo}: sem resposta do servidor avisa, e grava quando ele volta`, async ({ page }) => {
    const id = await novo(page, tipo)
    await page.route(`**/api/v1/documents/${id}`, (rota) => (rota.request().method() === "PUT" ? rota.abort() : rota.continue()))
    await mudar(page, tipo, 510)
    await expect(page.getByTestId("aviso-da-gravacao")).toContainText(tela.falhou)
    await page.unroute(`**/api/v1/documents/${id}`)
    await expect(page.getByTestId("aviso-da-gravacao")).toHaveCount(0, { timeout: 12_000 })
    expect(lido(tipo, (await gravado(page, id)).conteudo)).toBe(510)
  })
}
