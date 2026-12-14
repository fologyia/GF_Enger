import { expect, test } from "@playwright/test"

test("registra Montador, Estruturas e Seção pelo documento e baixa os três memoriais", async ({ page, request }) => {
  const nome = `Memoriais ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  const { id } = await projeto.json()
  async function criar(tipo: string, nome: string, conteudo: object): Promise<string> {
    const doc = await request.post(`/api/v1/projects/${id}/documents`, { data: { tipo, nome, conteudo } })
    expect(doc.ok()).toBe(true)
    return (await doc.json()).id
  }

  const modelo = await request.post("/api/v1/formulas/solve", {
    data: { acoes: [{ acao: "modelo", nome: "Fórmula própria" }] },
  })
  const conta = await request.post("/api/v1/formulas/solve", { data: { estado: (await modelo.json()).estado } })
  expect(conta.ok()).toBe(true)
  const montagem = await conta.json()
  const idMontagem = await criar("formula", "Montagem do memorial", {
    estado: montagem.estado, assinatura: montagem.resultado.assinatura,
  })
  const secao = await request.post("/api/v1/sections/model", { data: { id: "i", medidas: {} } })
  expect(secao.ok()).toBe(true)
  const idSecao = await criar("section", "Seção do memorial", {
    formato: "gbenger-studio/secao/v1", esboco: (await secao.json()).esboco,
  })
  const estrutura = await request.post("/api/v1/assemblies/frame/from-beam", { data: {
    L_m: 6, apoios: [{ id: "A", tipo: "pino", x_m: 0 }, { id: "B", tipo: "rolete", x_m: 6 }],
    cargas: [{ id: "q", tipo: "distribuida", x_m: 0, x2_m: 6, valor: -10 }],
  } })
  expect(estrutura.ok()).toBe(true)
  const idEstrutura = await criar("assembly", "Viga do memorial", { portico: await estrutura.json() })

  await page.goto("/")
  await page.getByRole("button", { name: new RegExp(nome) }).click()
  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByRole("button", { name: "Memorial geral em Word" })).toBeDisabled()

  async function registrar(documento: string) {
    const gravou = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/documents/${documento}/records`))
    await page.getByTestId("registrar-no-projeto").click()
    expect((await gravou).ok()).toBe(true)
  }
  await page.getByTestId(`documento-${idMontagem}`).click()
  await page.getByRole("button", { name: "Memorial", exact: true }).click()
  await registrar(idMontagem)
  await page.getByTestId(`documento-${idSecao}`).click()
  await page.getByRole("tab", { name: "Memorial", exact: true }).click()
  await registrar(idSecao)
  await page.getByTestId(`documento-${idEstrutura}`).click()
  await expect(page.getByTestId("reacao-A")).toContainText("30 kN")
  await registrar(idEstrutura)

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  const registros = page.getByRole("list", { name: "Registros técnicos" })
  await expect(registros.getByRole("listitem")).toHaveCount(3)

  const baixar = async (rotulo: string, arquivo: string) => {
    const [download] = await Promise.all([
      page.waitForEvent("download"), page.getByRole("button", { name: rotulo, exact: true }).click(),
    ])
    expect(download.suggestedFilename()).toBe(arquivo)
  }
  await baixar("Memorial separado de Seção do memorial", "memorial-do-componente.docx")
  await baixar("Memorial geral em Word", "memorial-geral.docx")
  await page.getByRole("checkbox", { name: "Para incluir em outro documento" }).check()
  await baixar("Memorial geral em PDF", "memorial-geral.pdf")
})
