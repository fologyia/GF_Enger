import { expect, test } from "@playwright/test"

test("registra Montador, Estruturas e Seção e emite os memoriais dos componentes e do projeto", async ({ page, request }) => {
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
  const idEstrutura = await criar("assembly", "Viga do memorial", { portico: {
    formato: "gbenger-studio/conjunto/v2",
    nos: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1500, y: 0 }, { id: "C", x: 3000, y: 0 }],
    pecas: [{ id: "P1", no_i: "A", no_j: "B", nome: "Barra oeste" },
            { id: "P2", no_i: "B", no_j: "C", nome: "Barra leste" }],
    apoios: [{ id: "X", no: "A", tipo: "pino" }, { id: "Y", no: "C", tipo: "rolete" }],
    cargas: [{ id: "F", tipo: "forca", no: "B", fy: -10000 }],
  } })

  await page.goto("/")
  await page.getByRole("button", { name: new RegExp(nome) }).click()
  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByRole("button", { name: "Memorial geral em Word" })).toBeDisabled()

  async function registrar(documento: string) {
    const gravou = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/documents/${documento}/records`))
    await page.getByTestId("registrar-no-projeto").click()
    expect((await gravou).ok()).toBe(true)
  }
  const baixar = async (rotulo: string, arquivo: string) => {
    const [download] = await Promise.all([
      page.waitForEvent("download"), page.getByRole("button", { name: rotulo, exact: true }).click(),
    ])
    expect(download.suggestedFilename()).toBe(arquivo)
    expect(await download.failure()).toBeNull()
  }
  await page.getByTestId(`documento-${idMontagem}`).click()
  await page.getByRole("button", { name: "Memorial", exact: true }).click()
  await registrar(idMontagem)
  await baixar("Memorial separado", "memorial-do-componente.docx")
  await page.getByTestId(`documento-${idSecao}`).click()
  await page.getByRole("tab", { name: "Memorial", exact: true }).click()
  await registrar(idSecao)
  await baixar("Memorial separado", "memorial-do-componente.docx")
  await page.getByTestId(`documento-${idEstrutura}`).click()
  await expect(page.getByTestId("reacao-X")).toContainText("5 kN")
  await registrar(idEstrutura)
  await page.getByRole("button", { name: "Memorial separado", exact: true }).click()
  const [trechoDaBarra] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("menuitem", { name: "Barra leste" }).click(),
  ])
  expect(trechoDaBarra.suggestedFilename()).toBe("memorial-do-componente.docx")
  expect(await trechoDaBarra.failure()).toBeNull()

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  const registros = page.getByRole("list", { name: "Registros técnicos" })
  await expect(registros.getByRole("listitem")).toHaveCount(4)

  await baixar("Memorial separado de Seção do memorial", "memorial-do-componente.docx")
  // Antes de emitir, a tela diz o que sairia "[a preencher]" e o que ficou desmarcado; a conclusão se escreve aqui.
  const antes = page.getByTestId("antes-de-emitir")
  await expect(antes).toContainText("Código, Cliente")
  await expect(antes).toContainText("Conclusão geral, Recomendações")
  await page.getByRole("textbox", { name: /^Conclusão geral/ }).fill("A viga atende às cargas deste memorial.")
  await page.getByRole("textbox", { name: /^Recomendações/ }).fill("Conferir os apoios na montagem.")
  await expect(antes).not.toContainText("Conclusão geral")
  const naSelecao = page.getByRole("checkbox", { name: /Seção do memorial/ })
  await naSelecao.uncheck()
  await expect(antes).toContainText("1 cálculo atual está desmarcado e não sai: Seção do memorial")
  await naSelecao.check()
  await expect(antes).not.toContainText("desmarcado")
  await baixar("Memorial geral em Word", "memorial-geral.docx")
  // Os perfis da Central de relatórios do original; a escolha dos cálculos e o perfil ficam no projeto.
  await page.getByRole("combobox", { name: "Perfil do memorial" }).selectOption("outro_documento")
  await expect(page.getByText("4 de 4 cálculos atuais no memorial")).toBeVisible()
  await page.getByText("Identificação do documento", { exact: true }).click()
  await page.getByRole("textbox", { name: "Código do documento" }).fill("MC 001/A")
  await page.getByRole("textbox", { name: "Revisão" }).fill("2")
  await baixar("Memorial geral em PDF", "MC-001-A_Rev2_memorial-geral.pdf")
  // Sem modelo estrutural, o pacote de entrega leva só o memorial, nos dois formatos.
  await expect(page.getByTestId("no-pacote")).toHaveText("O pacote leva: memorial em PDF e Word.")
  await baixar("Pacote de entrega (ZIP)", "MC-001-A_Rev2_pacote-de-entrega.zip")
  // O caminho para completar o cadastro, e o que se escreveu continua na volta.
  await antes.getByRole("button", { name: "Preencher os dados do projeto" }).click()
  await expect(page.getByRole("textbox", { name: "Vida requerida" })).toBeVisible()
  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByRole("textbox", { name: /^Conclusão geral/ })).toHaveValue("A viga atende às cargas deste memorial.")
})
