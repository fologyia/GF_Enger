import { expect, test } from "@playwright/test"

import { irParaArea, irParaTela } from "./ajudas"

const motivo = "Módulo Cálculo e desenho não liberado para esta conta"

test("mostra o bloqueio, preserva documentos e desativa o atalho de Estruturas para o Montador", async ({ page, request }) => {
  const nome = `Liberação ${Date.now()}`
  const projeto = await request.post("/api/v1/projects", { data: { nome } })
  expect(projeto.ok()).toBe(true)
  const caminho = `/api/v1/projects/${(await projeto.json()).id}/documents`
  const conta = await request.post("/api/v1/formulas/solve", {
    data: { acoes: [{ acao: "modelo", nome: "Fórmula própria" }] },
  })
  expect(conta.ok()).toBe(true)
  const conteudo = { estado: (await conta.json()).estado }
  const montagem = await request.post(caminho, { data: { tipo: "formula", nome: "Montagem guardada", conteudo } })
  expect(montagem.ok()).toBe(true)
  const montagemId = (await montagem.json()).id as string
  const estrutura = await request.post(caminho, { data: {
    tipo: "assembly", nome: "Viga biapoiada",
    conteudo: { portico: {
      formato: "gbenger-studio/conjunto/v2",
      nos: [{ id: "N1", x: 0, y: 0 }, { id: "N2", x: 6000, y: 0 }],
      pecas: [{ id: "P1", no_i: "N1", no_j: "N2", forma: { tipo: "retangular", medidas: [100, 300] } }],
      apoios: [{ id: "A1", no: "N1", tipo: "pino" }, { id: "A2", no: "N2", tipo: "rolete" }],
      cargas: [{ id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -10, wf: null, caso: "C1" }],
      casos: ["C1"],
    } },
  } })
  expect(estrutura.ok()).toBe(true)
  const estruturaId = (await estrutura.json()).id as string

  // A decisão real da API é verificada no backend. Aqui, simula-se o catálogo de uma conta
  // que pode usar Estruturas e não pode usar Cálculo e desenho.
  const catalogoUrl = "**/api/v1/platform/modules"
  await page.route(catalogoUrl, async (rota) => {
    const resposta = await rota.fetch()
    const catalogo = (await resposta.json()) as { id: string; liberado: boolean; motivo_bloqueio: string | null }[]
    await rota.fulfill({ response: resposta, json: catalogo.map((m) =>
      m.id === "calculo" ? { ...m, liberado: false, motivo_bloqueio: motivo } : m) })
  })
  const contasBloqueadas: string[] = []
  page.on("request", (req) => {
    const url = new URL(req.url())
    if (/\/api\/v1\/(?:components$|formulas\/(?!received)|drawing-analysis\/)/.test(url.pathname)) contasBloqueadas.push(url.pathname)
  })

  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).click()
  const novaMontagem = page.getByTestId("nova-montagem")
  await expect(novaMontagem).toBeDisabled()
  await expect(novaMontagem).toHaveAttribute("title", motivo)
  const trilho = page.getByRole("navigation", { name: "Módulos da área" })
  await irParaArea(page, "estruturas_metalicas")
  await expect(trilho.getByTestId("cadeado-estruturas")).toHaveCount(0)
  await irParaArea(page, "maquinas")
  await expect(trilho.getByTestId("cadeado-calculo")).toBeVisible()
  // Na tela da área a ferramenta aparece fechada, com o motivo; o módulo no trilho diz o mesmo.
  const montador = page.getByTestId("ferramentas-da-area").getByRole("button", { name: "Montador de fórmulas" })
  await expect(montador).toBeDisabled()
  await expect(montador).toHaveAttribute("title", motivo)
  await trilho.getByTestId("modulo-calculo").click()
  await expect(page.getByRole("main")).toContainText(motivo)

  await page.keyboard.press("Control+k")
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill("Montador de fórmulas")
  const resultado = busca.getByRole("listitem").filter({ hasText: "Montador de fórmulas" })
  await expect(resultado).toContainText("Não liberado")
  await expect(resultado.getByRole("button")).toHaveCount(0)
  await page.keyboard.press("Escape")

  await irParaTela(page, "Documentação")
  await expect(page.getByTestId("emitir-memorial")).toBeDisabled()
  await expect(page.getByTestId("memorial-bloqueado-por-modulo")).toContainText(motivo)
  await page.getByRole("button", { name: "Abrir Montagem guardada" }).click()
  const centro = page.getByRole("main")
  await expect(centro).toContainText("Documento não liberado")
  await expect(centro).toContainText("Montagem guardada")
  await expect(page.getByRole("tab", { name: "Montagem guardada" })).toBeVisible()
  await expect(page.getByTestId("modelo")).toHaveCount(0)

  await page.getByTestId(`documento-${estruturaId}`).click()
  await expect(page.getByTestId("reacao-A1")).toContainText("30 kN")
  await page.getByTestId("modo-Forças").click()
  await page.getByTestId("maximos-P1").click()
  const atalho = page.getByRole("button", { name: "Verificar no Montador" })
  await expect(atalho).toBeDisabled()
  await expect(atalho).toHaveAttribute("title", motivo)
  expect(contasBloqueadas).toEqual([])
  const salvo = await request.get(`/api/v1/documents/${montagemId}`)
  expect(salvo.ok()).toBe(true)
  expect((await salvo.json()).conteudo).toEqual(conteudo)
})
