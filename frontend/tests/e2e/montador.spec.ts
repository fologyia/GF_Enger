/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"

const exemplo = fileURLToPath(new URL("../../../fixtures/exemplos/eixo_estatica_e_fadiga.montagem.json", import.meta.url))

async function abrirMontagem(page: Page) {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Teste E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByTestId("nova-montagem").click()
  await page.getByTestId("nova-montagem-solidos").click()
  await expect(page.getByTestId("modelo")).toBeVisible()
}

async function escolherEixo(page: Page) {
  const calculo = page.waitForResponse((r) => r.url().endsWith("/formulas/solve") &&
    r.request().postDataJSON()?.acoes?.some((a: { acao: string; nome?: string }) =>
      a.acao === "modelo" && a.nome === "Eixo: estática e fadiga"))
  await page.getByTestId("modelo").selectOption({ label: "Eixo: estática e fadiga" })
  expect((await calculo).ok()).toBe(true)
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("41,48")
  await expect(page.getByTestId("estado-de-salvamento")).toHaveText("Salvo")
}

test("alterna ferramentas e recupera o modo, a seleção e a vista da montagem", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await page.getByTestId("bloco-n2").locator("div.truncate").first().dispatchEvent("click")
  const formula = page.getByRole("textbox", { name: "Fórmula", exact: true })
  await expect(formula).toBeVisible()
  await page.getByRole("button", { name: "Exploração", exact: true }).click()
  await page.getByRole("tab", { name: "Comparar A/B", exact: true }).click()
  const viewport = page.locator(".react-flow__viewport")
  const antes = await viewport.evaluate((el) => el.style.transform)
  await page.getByRole("button", { name: "Zoom Out" }).click()
  await expect.poll(() => viewport.evaluate((el) => el.style.transform)).not.toBe(antes)
  // Registra o fim da animação do zoom antes da troca de documento.
  await page.waitForTimeout(400)
  const zoom = await viewport.evaluate((el) => el.style.transform)

  await page.getByRole("button", { name: "Análise sobre desenho", exact: true }).click()
  await page.getByRole("button", { name: "Nova análise sobre desenho" }).click()
  await expect(page.getByTestId("prancheta-da-analise")).toBeVisible()
  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await expect(page.getByRole("button", { name: "Exploração", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("tab", { name: "Comparar A/B", exact: true })).toHaveAttribute("aria-selected", "true")
  await expect(formula).toBeVisible()
  await expect.poll(() => viewport.evaluate((el) => el.style.transform)).toBe(zoom)

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await page.getByRole("button", { name: "Abrir Montagem", exact: true }).click()
  await expect(page.getByRole("region", { name: "Memorial da montagem" }).getByRole("button", { name: "Baixar em Word" })).toBeEnabled()
})

test("agrupa blocos, edita o subfluxo e insere uma versão anterior da biblioteca", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  const buscar = page.getByRole("textbox", { name: "Buscar na biblioteca" })
  await buscar.fill("material")
  await page.getByTestId("biblioteca-material").click()
  await expect(page.getByTestId("bloco-n3")).toBeVisible()
  const no = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
  const posicaoDoMaterial = () => no("n3").evaluate((el) => el.style.transform)
  const posicaoInicial = await posicaoDoMaterial()
  await page.getByRole("button", { name: "Organizar automaticamente" }).click()
  await expect.poll(posicaoDoMaterial).not.toBe(posicaoInicial)
  // A câmera se ajusta depois que as novas posições chegam ao React Flow.
  await page.waitForTimeout(350)
  const titulo = (id: string) => page.getByTestId(`bloco-${id}`).locator("div.truncate").first()
  const agrupar = page.getByRole("button", { name: "Agrupar blocos selecionados" })
  await titulo("n2").click()
  await expect(no("n2")).toHaveClass(/(?:^| )selected(?: |$)/)
  await titulo("n3").click({ modifiers: ["Control"] })
  await expect(no("n3")).toHaveClass(/(?:^| )selected(?: |$)/)
  await expect(agrupar).toBeEnabled()
  await agrupar.click()
  await expect(page.getByTestId("bloco-c1")).toBeVisible()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")

  await titulo("c1").click()
  const nome = "Conjunto de verificação"
  await page.getByRole("textbox", { name: "Nome do conjunto" }).fill(nome)
  await page.getByRole("button", { name: "Renomear" }).click()
  await expect(titulo("c1")).toHaveText(nome)
  const salvar = page.getByRole("button", { name: "Salvar versão na biblioteca" })
  await salvar.click()
  await expect(page.getByText("Versão 1 salva na biblioteca.")).toBeVisible()

  await page.getByRole("button", { name: "Abrir conjunto" }).click()
  const caminho = page.getByRole("navigation", { name: "Caminho do subfluxo" })
  await expect(caminho).toContainText(nome)
  await expect(page.getByTestId("bloco-n1")).toHaveCount(0)
  await titulo("n2").click()
  const formula = page.getByRole("textbox", { name: "Fórmula", exact: true })
  await formula.fill("64*M_x/(pi*d^3) <= S_y/n")
  await page.getByRole("button", { name: "Aplicar fórmula" }).click()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("43,35 mm")
  await caminho.getByRole("button", { name: "Montagem" }).click()
  await titulo("c1").click()
  await salvar.click()
  await expect(page.getByText("Versão 2 salva na biblioteca.")).toBeVisible()

  await buscar.fill(nome)
  const primeira = page.getByTestId(`biblioteca-conjunto-studio:${nome}:1`)
  await expect(page.getByTestId(`biblioteca-conjunto-studio:${nome}:2`)).toBeVisible()
  await primeira.click()
  await expect(page.getByTestId("bloco-c2")).toBeVisible()
  const novo = page.locator('.react-flow__node[data-id="c2"]')
  const posicao = () => novo.evaluate((no) => no.style.transform)
  const antes = await posicao()
  await page.getByRole("button", { name: "Organizar automaticamente" }).click()
  await expect.poll(posicao).not.toBe(antes)
  await titulo("c2").click()
  await page.getByRole("button", { name: "Abrir conjunto" }).click()
  await expect(caminho).toContainText(nome)
  await titulo("n2").click()
  await expect(formula).toHaveValue("32*M_x/(pi*d^3) <= S_y/n")
})

test("modelo de eixo é calculado e preservado após salvar e recarregar", async ({ page }) => {
  await abrirMontagem(page)
  await escolherEixo(page)
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByText("Montagem salva.")).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("modelo")).toHaveValue("Eixo: estática e fadiga")
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("41,48")
})

test("baixa a montagem calculada em Word e Excel pelo menu Projeto", async ({ page }) => {
  await abrirMontagem(page)
  await escolherEixo(page)
  for (const [programa, formato] of [["Word", "docx"], ["Excel", "xlsx"]]) {
    await page.getByRole("button", { name: "Projeto", exact: true }).click()
    const download = page.waitForEvent("download")
    await page.getByRole("menuitem", { name: `Baixar em ${programa} (.${formato})` }).click()
    const recebido = await download
    expect(recebido.suggestedFilename()).toBe(`montagem.${formato}`)
    expect(await recebido.failure()).toBeNull()
  }
  await page.getByRole("button", { name: "Limpar a prancheta" }).click()
  await expect(page.getByTestId("situacao")).toContainText("Prancheta vazia")
  await page.getByRole("button", { name: "Projeto", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: "Baixar em Word (.docx)" })).toBeDisabled()
})

test("encaixa automaticamente o esforço entre a seção e o critério e descreve o desfazer", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByRole("button", { name: "Limpar a prancheta" }).click()
  await expect(page.getByTestId("situacao")).toContainText("Prancheta vazia")
  const busca = page.getByRole("textbox", { name: "Buscar na biblioteca" })
  await busca.fill("circular")
  await page.getByTestId("biblioteca-circular").click()
  await expect(page.getByTestId("bloco-n1")).toBeVisible()
  await busca.fill("von Mises")
  await page.getByTestId("biblioteca-von_mises").click()
  await expect(page.getByRole("group", { name: "Edge from n1 to n2" })).toHaveCount(1)
  await busca.fill("flexão")
  await page.getByTestId("biblioteca-flexao").click()
  await expect(page.getByRole("group", { name: "Edge from n1 to n2" })).toHaveCount(0)
  await expect(page.getByRole("group", { name: "Edge from n1 to n3" })).toHaveCount(1)
  await expect(page.getByRole("group", { name: "Edge from n3 to n2" })).toHaveCount(1)

  await page.getByRole("button", { name: "Desfazer", exact: true }).click()
  await expect(page.getByText(/^Desfeito: o bloco .* saiu\.$/)).toBeVisible()
  await expect(page.getByRole("group", { name: "Edge from n1 to n2" })).toHaveCount(1)
  await page.getByRole("button", { name: "Refazer", exact: true }).click()
  await expect(page.getByText(/^Refeito: o bloco .* voltou\.$/)).toBeVisible()
  await expect(page.getByRole("group", { name: "Edge from n3 to n2" })).toHaveCount(1)
})

test("mover bloco não dispara cálculo", async ({ page }) => {
  await abrirMontagem(page)
  await escolherEixo(page)
  // O menu indica "Salvo" assim que o PUT responde, antes da conferência da assinatura no motor.
  await expect(page.getByTestId("situacao")).toContainText(" · salvo · ")
  const bloco = page.locator('.react-flow__node[data-id="n5"]')
  const cabecalho = page.getByTestId("bloco-n5").locator("div.truncate").first()
  await expect(cabecalho).toBeInViewport({ ratio: 0.9 })
  await cabecalho.hover()
  const posicao = () => bloco.evaluate((no) => no.style.transform)
  const antes = await posicao()
  const caixa = await cabecalho.boundingBox()
  if (!caixa) throw new Error("Cabeçalho do bloco fora da área visível")
  const x = caixa.x + caixa.width / 2
  const y = caixa.y + caixa.height / 2
  await page.mouse.move(x, y)
  const contas: unknown[] = []
  page.on("request", (req) => { if (req.url().endsWith("/formulas/solve")) contas.push(req.postDataJSON()) })
  await page.mouse.down()
  await page.mouse.move(x + 70, y + 40, { steps: 10 })
  await page.mouse.up()
  await expect.poll(posicao).not.toBe(antes)
  await expect(page.getByTestId("estado-de-salvamento")).toContainText("Alterações não salvas")
  await expect(page.getByTestId("estado-de-salvamento")).toHaveText("Salvo")
  expect(contas).toEqual([])
})

test("recusa fio entre portas incompatíveis", async ({ page }) => {
  await abrirMontagem(page)
  await escolherEixo(page)
  await page.getByRole("button", { name: "Ajustar à tela" }).click()
  await page.waitForTimeout(400) // animação do ajuste do React Flow
  const pares = await page.locator(".react-flow__handle").evaluateAll((handles) => {
    const itens = handles.map((h) => {
      const r = h.getBoundingClientRect()
      return {
        x: r.x + r.width / 2, y: r.y + r.height / 2,
        cor: getComputedStyle(h).backgroundColor,
        no: h.closest(".react-flow__node")?.getAttribute("data-id"),
        saida: h.classList.contains("source"),
        acessivel: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === h,
      }
    }).filter((i) => i.acessivel)
    for (const s of itens.filter((i) => i.saida)) {
      const e = itens.find((i) => !i.saida && i.no !== s.no && i.cor !== s.cor)
      if (e) return [s, e]
    }
    return []
  })
  expect(pares).toHaveLength(2)
  const [saida, entrada] = pares
  if (!saida || !entrada) throw new Error("Portas incompatíveis não encontradas")
  const fios = page.locator(".react-flow__edge")
  const quantidade = await fios.count()
  let contas = 0
  page.on("request", (req) => { if (req.url().includes("/formulas/solve")) contas++ })
  await page.mouse.move(saida.x, saida.y)
  await page.mouse.down()
  await page.mouse.move(entrada.x, entrada.y, { steps: 15 })
  await expect(page.locator(".react-flow__connection")).toBeVisible()
  await page.mouse.up()
  await expect(fios).toHaveCount(quantidade)
  expect(contas).toBe(0)
})

test("abre montagem do programa original", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByRole("button", { name: "Projeto", exact: true }).click()
  const arquivo = page.waitForEvent("filechooser")
  await page.getByRole("menuitem", { name: "Abrir montagem (.json)…" }).click()
  await (await arquivo).setFiles(exemplo)
  await expect(page.getByText("Montagem aberta de eixo_estatica_e_fadiga.montagem.json.")).toBeVisible()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("41,48")
})

test("edita fórmula própria, recalcula e atualiza portas e fios", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  const bloco = page.getByTestId("bloco-n2")
  const campo = page.getByRole("textbox", { name: "Fórmula", exact: true })
  const ajustar = page.getByRole("button", { name: "Ajustar à tela" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await ajustar.click()
  await bloco.getByText("Fórmula própria", { exact: true }).click()
  await expect(campo).toHaveValue("32*M_x/(pi*d^3) <= S_y/n")
  const aplicar = page.getByRole("button", { name: "Aplicar fórmula" })
  await campo.fill("64*M_x/(pi*d^3) <= S_y/n")
  await aplicar.click()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("43,35 mm")
  await expect(bloco.getByLabel("Saída: Condição", { exact: false })).toBeVisible()

  await campo.fill("32*M_x/")
  await aplicar.click()
  await expect(page.getByRole("alert")).toHaveText("A fórmula terminou antes da hora.")
  await expect(bloco.getByLabel("Saída: Condição", { exact: false })).toHaveCount(0)
  await expect(page.locator(".react-flow__edge")).toHaveCount(0)

  await page.getByRole("button", { name: "Desfazer", exact: true }).click()
  await expect(campo).toHaveValue("64*M_x/(pi*d^3) <= S_y/n")
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("43,35 mm")

  await campo.fill("z_teste = fator_teste*tamanho_teste")
  await aplicar.click()
  await page.getByLabel("O que é tamanho_teste").selectOption("medida")
  const saida = page.getByLabel("O resultado é")
  await saida.selectOption("comprimento")
  await expect(bloco.getByLabel("Saída: z_teste (valor · comprimento)")).toBeVisible()
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByRole("button", { name: "Montagem salva.", exact: true })).toBeVisible()
  await page.reload()
  await expect(bloco.getByLabel("Saída: z_teste (valor · comprimento)")).toBeVisible()
  await ajustar.click()
  await bloco.getByText("Fórmula própria", { exact: true }).click()
  await expect(campo).toHaveValue("z_teste = fator_teste*tamanho_teste")
  await expect(saida).toHaveValue("comprimento")
})

test("edita o arranjo do eixo, recalcula e guarda as tabelas", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Eixo com trechos" })
  const condicoes = page.getByTestId("quadro-de-condicoes")
  await expect(condicoes).toContainText("25,71 mm")
  const abrirEixos = () => page.getByRole("tab", { name: "Eixos" }).click()
  const abrirCondicoes = () => page.getByRole("tab", { name: "Condições", exact: true }).click()
  await abrirEixos()
  const eixo = page.getByRole("region", { name: "Eixo com trechos · n1" })
  const desenho = eixo.getByRole("img", { name: "Desenho do eixo com trechos" })
  await expect.poll(() => desenho.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(eixo.getByRole("heading", { name: "Seções conferidas" })).toBeVisible()

  await eixo.getByRole("button", { name: "Adicionar trecho" }).click()
  await expect(eixo.getByLabel("Trecho 7, Comprimento (m)")).toHaveValue("0")
  await eixo.getByRole("button", { name: "Remover trecho 7" }).click()
  await expect(eixo.getByLabel("Trecho 7, Comprimento (m)")).toHaveCount(0)
  const horizontal = eixo.getByLabel("Elemento 2, Força horizontal")
  await horizontal.selectOption("—")
  await abrirCondicoes()
  await abrirEixos()
  await expect(horizontal).toHaveValue("—")
  await eixo.getByRole("button", { name: "Aplicar alterações do eixo" }).click()
  await abrirCondicoes()
  await expect(condicoes).toContainText("21,87 mm")
  await expect(page.getByTestId("bloco-n1").getByLabel(/Entrada: F_h1/)).toHaveCount(0)
  await expect(page.locator(".react-flow__edge")).toHaveCount(4)

  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByRole("button", { name: "Montagem salva.", exact: true })).toBeVisible()
  await page.reload()
  await expect(condicoes).toContainText("21,87 mm")
  await abrirEixos()
  await expect(horizontal).toHaveValue("—")
})

test("cola casos de carga, herda células vazias e identifica o caso determinante", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  const abrirCasos = () => page.getByRole("tab", { name: "Casos de carga" }).click()
  await abrirCasos()
  await page.getByRole("button", { name: "Usar mais de um caso" }).click()
  await page.getByLabel("Nome do caso principal").fill("Regime")
  const celula = page.getByRole("textbox", { name: "Linha 1, caso" })
  await celula.evaluate((el) => {
    const dados = new DataTransfer()
    dados.setData("text/plain", "Partida\t1,0\r\nVazio\t\r\n")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole("textbox", { name: "Linha 2, caso" })).toHaveValue("Vazio")
  await expect(page.getByRole("textbox", { name: "Linha 2, M_x" })).toHaveValue("")
  // Sair da planilha grava sozinho; o resultado de cada caso fica na própria linha.
  await page.getByRole("tab", { name: "Casos de carga" }).focus()
  await expect(page.getByTestId("pede-1")).toContainText("43,35 mm")
  await expect(page.getByTestId("pede-2")).toContainText("34,41 mm")
  await expect(page.getByTestId("linha-do-caso-1").getByLabel("Caso determinante")).toBeVisible()
  await expect(page.getByLabel("Nome do caso principal")).toHaveValue("Regime")

  // Duplicar e tirar uma linha não grava até sair da planilha (ou Aplicar).
  await page.getByRole("button", { name: "Duplicar o caso da linha 1" }).click()
  await expect(page.getByRole("textbox", { name: "Linha 2, caso" })).toHaveValue("Partida (cópia)")
  await page.getByRole("button", { name: "Descartar edição" }).click()
  await expect(page.getByRole("textbox", { name: "Linha 2, caso" })).toHaveValue("Vazio")

  await page.getByRole("button", { name: "Voltar a um caso só" }).click()
  await expect(page.getByRole("button", { name: "Usar mais de um caso" })).toBeVisible()
  await page.getByRole("button", { name: "Usar mais de um caso" }).click()
  await expect(page.getByTestId("pede-1")).toContainText("43,35 mm")
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByRole("button", { name: "Montagem salva.", exact: true })).toBeVisible()
  await page.reload()
  await abrirCasos()
  await expect(page.getByTestId("pede-2")).toContainText("34,41 mm")
})

test("explora sensibilidade e desenha curvas com a resposta do servidor", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await page.getByRole("button", { name: "Exploração", exact: true }).click()
  const tabela = page.getByRole("table", { name: "Sensibilidade da resposta" })
  await expect(tabela.getByRole("row", { name: /M_x/ })).toContainText("+3,2 %")
  const uso = page.getByRole("figure", { name: "Curvas de uso por condição" })
  await expect(uso.locator(".scatterlayer .js-line")).toHaveCount(1)
  await page.getByLabel("Ver como a resposta muda com").selectOption("M_x")
  const varredura = page.getByRole("figure", { name: "Gráfico da varredura" })
  await expect(varredura.locator(".scatterlayer .js-line")).toHaveCount(1)
  await expect(varredura.getByText("M_x (kN·m)", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Tema claro", exact: true }).click()
  await expect(uso.locator(".bglayer rect.bg").first()).toHaveCSS("fill", "rgb(255, 255, 255)")
})

test("cancela a busca em faixas e consulta uma nova grade", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await page.getByRole("button", { name: "Exploração", exact: true }).click()
  await page.getByRole("button", { name: "Procurar em faixas", exact: true }).click()
  await page.getByLabel("d · De (mm)", { exact: true }).fill("20")
  await page.getByLabel("d · Até (mm)", { exact: true }).fill("60")
  await page.getByLabel("d · Passo (mm)", { exact: true }).fill("5")
  const iniciar = page.getByRole("button", { name: "Iniciar busca em faixas" })
  await iniciar.click()
  await page.getByRole("button", { name: "Cancelar busca" }).click()
  await expect(page.getByText("Busca cancelada", { exact: true })).toBeVisible()
  await iniciar.click()
  const resultado = page.getByRole("region", { name: "Resultado da busca em faixas" })
  await expect(resultado).toContainText("Testou 9 combinações. Passaram 6.")
  await expect(resultado).toContainText("Ponto de convergência")
  await expect(resultado.getByRole("table", { name: "Melhores da grade" })).toBeVisible()
  await expect(resultado.getByRole("figure", { name: "Mapa de uso da busca" }).locator(".js-line")).toHaveCount(1)
})

test("testa o catálogo e aplica uma peça aprovada à montagem", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Viga: resistência e flecha" })
  await expect(page.getByTestId("modelo")).toHaveValue("Viga: resistência e flecha")
  await page.getByRole("button", { name: "Exploração", exact: true }).click()
  await page.getByRole("button", { name: "Escolher do catálogo", exact: true }).click()
  await page.getByRole("button", { name: "Testar peças do catálogo" }).click()
  const resultado = page.getByRole("region", { name: "Resultado do catálogo" })
  await expect(resultado).toContainText("A mais leve que passa Barra 150×20")
  await resultado.getByRole("button", { name: "Usar esta peça" }).click()
  await expect(page.getByRole("region", { name: "Resultado do catálogo" })).toHaveCount(0)
  await page.getByRole("button", { name: "Resultados", exact: true }).click()
  await page.getByRole("tab", { name: "Condições", exact: true }).click()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("Uso no adotado (%)")
})

test("compara A/B e desfaz a restauração de A", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await page.getByRole("button", { name: "Exploração", exact: true }).click()
  const aba = page.getByRole("tab", { name: "Comparar A/B", exact: true })
  await aba.click()
  await page.getByRole("button", { name: "Guardar como A" }).click()
  const tabela = page.getByRole("table", { name: "Comparação A/B" })
  const resposta = tabela.getByRole("row", { name: /^Resposta / })
  await expect(resposta.getByRole("cell", { name: "d ≥ 34,41 mm", exact: true })).toHaveCount(2)

  const momento = page.getByTestId("valor-M_x")
  await momento.fill("1")
  await momento.press("Enter")
  await expect(resposta).toContainText("43,35 mm")
  await expect(resposta).toContainText("+25,99 %")
  const entrada = tabela.getByRole("row", { name: /^M_x / })
  await expect(entrada).toContainText("0,5 kN·m")
  await expect(entrada).toContainText("1 kN·m")

  await page.getByRole("button", { name: "Voltar para A" }).click()
  await expect(resposta.getByRole("cell", { name: "d ≥ 34,41 mm", exact: true })).toHaveCount(2)
  await page.getByRole("button", { name: "Desfazer", exact: true }).click()
  await expect(resposta).toContainText("43,35 mm")
  await page.getByRole("button", { name: "Trocar A pela de agora" }).click()
  await expect(resposta.getByRole("cell", { name: "d ≥ 43,35 mm", exact: true })).toHaveCount(2)
  await page.getByRole("button", { name: "Esquecer A" }).click()
  await expect(page.getByRole("button", { name: "Guardar como A" })).toBeVisible()
})

test("edita valor e posição, salva, recarrega e reabre igual", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")

  const momento = page.getByTestId("valor-M_x")
  await momento.fill("1")
  await momento.press("Enter")
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("43,35 mm")

  const bloco = page.locator(".react-flow__node").first()
  const id = await bloco.getAttribute("data-id")
  const cabecalho = page.getByTestId(`bloco-${id}`).locator("div.truncate").first()
  const caixa = await cabecalho.boundingBox()
  if (!caixa) throw new Error("Cabeçalho do bloco fora da área visível")
  const posicao = () => page.locator(`.react-flow__node[data-id="${id}"]`).evaluate((no) => no.style.transform)
  const antes = await posicao()
  await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2)
  await page.mouse.down()
  await page.mouse.move(caixa.x + caixa.width / 2 + 80, caixa.y + caixa.height / 2 + 50, { steps: 10 })
  await page.mouse.up()
  await expect.poll(posicao).not.toBe(antes)
  const movido = await posicao()

  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByText("Montagem salva.")).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("modelo")).toHaveValue("Fórmula própria")
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("43,35 mm")
  await expect(page.getByTestId("valor-M_x")).toHaveValue("1")
  await expect.poll(posicao).toBe(movido)
})

test("desenha uma seção nova pelo bloco e ela volta escolhida no bloco", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByRole("button", { name: "Limpar a prancheta" }).click()
  await expect(page.getByTestId("situacao")).toContainText("Prancheta vazia")
  await page.getByRole("textbox", { name: "Buscar na biblioteca" }).fill("desenhada")
  await page.getByTestId("biblioteca-desenhada").click()
  await page.getByTestId("bloco-n1").locator("div.truncate").first().click()
  await page.getByTestId("desenhar-secao-n1").click()

  await expect(page.getByTestId("aviso-de-volta")).toContainText("Salvar e voltar")
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")
  const nome = `I do bloco ${Date.now()}`
  await page.getByTestId("nome-no-catalogo").fill(nome)
  await page.getByTestId("salvar-e-voltar").click()

  await expect(page.getByText(`A seção ${nome}, que você acabou de desenhar, já está no bloco.`)).toBeVisible()
  await expect(page.getByTestId("opcao-n1-desenho")).toHaveValue(nome)
  await expect(page.getByTestId("aviso-de-volta")).toHaveCount(0)
})

test("vínculo com a seção: avisa quando a seção muda e atualiza a conta", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByRole("button", { name: "Limpar a prancheta" }).click()
  await expect(page.getByTestId("situacao")).toContainText("Prancheta vazia")
  await page.getByRole("textbox", { name: "Buscar na biblioteca" }).fill("desenhada")
  await page.getByTestId("biblioteca-desenhada").click()
  const titulo = page.getByTestId("bloco-n1").locator("div.truncate").first()
  await titulo.click()
  await page.getByTestId("desenhar-secao-n1").click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("58,08")
  const nome = `I vinculado ${Date.now()}`
  await page.getByTestId("nome-no-catalogo").fill(nome)
  await page.getByTestId("salvar-e-voltar").click()
  await expect(page.getByTestId("opcao-n1-desenho")).toHaveValue(nome)
  await expect(page.getByTestId("vinculo-n1")).toContainText("Vinculada ao documento de seção")

  // A seção muda e é salva no projeto (não no catálogo): a montagem fica desatualizada.
  await page.getByRole("tab", { name: /^Seção/ }).click()
  await page.getByTestId("modelo-de-secao").selectOption("u")
  await page.getByTestId("aplicar-modelo").click()
  await page.getByTestId("salvar-secao").click()
  await expect(page.getByText("Seção salva no projeto.").first()).toBeVisible()
  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await titulo.click()
  await expect(page.getByTestId("vinculo-n1")).toContainText(`A seção ${nome} mudou depois de escolhida`)
  await expect(page.getByTestId("estado-de-salvamento")).toHaveText("Salvo")

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByText("Usa uma seção que mudou ou sumiu do projeto")).toBeVisible()
  await expect(page.getByTestId("emitir-memorial")).toBeDisabled()
  await expect(page.getByTestId("memorial-bloqueado")).toBeVisible()
  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await titulo.click()
  await page.getByTestId("vinculo-n1").getByRole("button", { name: "Atualizar" }).click()
  await expect(page.getByText(`A seção ${nome} foi atualizada e a conta refeita.`)).toBeVisible()
  await expect(page.getByTestId("vinculo-n1")).toContainText("Vinculada ao documento de seção")
  await expect(page.getByTestId("estado-de-salvamento")).toHaveText("Salvo")

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByTestId("memorial-bloqueado")).toHaveCount(0)
  const [zip] = await Promise.all([page.waitForEvent("download"), page.getByTestId("emitir-memorial").click()])
  expect(zip.suggestedFilename()).toBe("memorial-consolidado.zip")
})

test("cota com nome da seção vira variável no Montador, vinculada ao documento de seção", async ({ page, request }) => {
  const { readFileSync } = await import("node:fs")
  const esboco = JSON.parse(readFileSync("../fixtures/exemplos/chapa_com_medidas.esboco.json", "utf-8"))
  const nome = `Chapa e ${Date.now()}`
  expect((await request.post("/api/v1/sections/catalog", { data: { nome, esboco } })).ok()).toBeTruthy()

  await abrirMontagem(page)
  // A seção vira documento do projeto e é gravada no catálogo com o mesmo nome.
  await page.getByRole("button", { name: "Bibliotecas", exact: true }).click()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await page.getByTestId("nova-secao").click()
  await page.getByTestId("abrir-salva").selectOption(nome)
  await expect(page.getByTestId("cartoes-da-secao")).toContainText("Área")
  await page.getByTestId("nome-no-catalogo").fill(nome)
  const secaoGravada = page.waitForResponse((r) =>
    r.url().includes("/api/v1/documents/") && r.request().method() === "PUT" &&
    r.request().postDataJSON().conteudo.catalogo === nome,
  )
  await page.getByTestId("salvar-no-catalogo").click()
  const urlDaSecao = (await secaoGravada).url()
  await expect(page.getByText("Seção salva no projeto.").first()).toBeVisible()

  // A seção já existe no catálogo, mas o Montador ainda precisa buscar o documento do vínculo.
  let liberarSecao!: () => void
  const consultaPendente = new Promise<void>((resolver) => { liberarSecao = resolver })
  await page.route(urlDaSecao, async (route) => {
    await consultaPendente
    await route.continue()
  }, { times: 1 })

  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await page.getByRole("button", { name: "Limpar a prancheta" }).click()
  await expect(page.getByTestId("situacao")).toContainText("Prancheta vazia")
  // Como no original: a seção desenhada primeiro (o bloco Medida sozinho cai no defeito 9).
  const busca = page.getByRole("textbox", { name: "Buscar na biblioteca" })
  await busca.fill("desenhada")
  await page.getByTestId("biblioteca-desenhada").click()
  await page.getByTestId("bloco-n1").locator("div.truncate").first().click()
  const secaoDoBloco = page.getByTestId("opcao-n1-desenho")
  try {
    await expect(secaoDoBloco).toBeDisabled({ timeout: 5_000 })
  } finally {
    liberarSecao()
  }
  await secaoDoBloco.selectOption(nome)
  await expect(page.getByTestId("vinculo-n1")).toContainText("Vinculada ao documento de seção")
  await busca.fill("medida do desenho")
  await page.getByTestId("biblioteca-medida_do_desenho").click()
  await page.getByTestId("bloco-n2").locator("div.truncate").first().dispatchEvent("click")
  await page.getByTestId("opcao-n2-medida").selectOption(`e (${nome})`)
  await expect(page.getByTestId("vinculo-n2")).toContainText("Vinculada ao documento de seção")

  await page.getByRole("tab", { name: /^Seção/ }).click()
  await page.getByTestId("modelo-de-secao").selectOption("i")
  await page.getByTestId("aplicar-modelo").click()
  await page.getByTestId("salvar-secao").click()
  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await page.getByTestId("bloco-n2").locator("div.truncate").first().dispatchEvent("click")
  await expect(page.getByTestId("vinculo-n2")).toContainText(`A seção ${nome} mudou depois de escolhida`)
  await page.getByTestId("vinculo-n2").getByRole("button", { name: "Manter fixada" }).click()
  await expect(page.getByTestId("vinculo-n2")).toContainText("Vinculada ao documento de seção")
})
