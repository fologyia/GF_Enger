/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"

const exemplo = fileURLToPath(new URL("../../../fixtures/exemplos/eixo_estatica_e_fadiga.montagem.json", import.meta.url))

async function abrirMontagem(page: Page) {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Teste E2E ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await page.getByTestId("nova-montagem").click()
  await expect(page.getByTestId("modelo")).toBeVisible()
}

async function escolherEixo(page: Page) {
  await page.getByTestId("modelo").selectOption({ label: "Eixo: estática e fadiga" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("41,48")
  await expect(page.getByTestId("estado-de-salvamento")).toHaveText("Salvo")
}

test("modelo de eixo é calculado e preservado após salvar e recarregar", async ({ page }) => {
  await abrirMontagem(page)
  await escolherEixo(page)
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByText("Montagem salva.")).toBeVisible()
  await page.reload()
  await expect(page.getByTestId("modelo")).toHaveValue("Eixo: estática e fadiga")
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("41,48")
})

test("mover bloco não dispara cálculo", async ({ page }) => {
  await abrirMontagem(page)
  await escolherEixo(page)
  await page.getByRole("button", { name: "Ajustar à tela" }).click()
  const bloco = page.locator(".react-flow__node").first()
  const cabecalho = bloco.locator('[data-testid^="bloco-"] > div').first()
  await cabecalho.hover()
  const posicao = () => bloco.evaluate((no) => no.style.transform)
  const antes = await posicao()
  let contas = 0
  page.on("request", (req) => { if (req.url().includes("/formulas/solve")) contas++ })
  const caixa = await cabecalho.boundingBox()
  if (!caixa) throw new Error("Bloco sem posição visível")
  const x = caixa.x + caixa.width / 2
  const y = caixa.y + caixa.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 70, y + 40, { steps: 10 })
  await page.mouse.up()
  await expect.poll(posicao).not.toBe(antes)
  await expect(page.getByTestId("estado-de-salvamento")).toContainText("Alterações não salvas")
  await expect(page.getByTestId("estado-de-salvamento")).toHaveText("Salvo")
  expect(contas).toBe(0)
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
  const ativar = page.getByRole("checkbox", { name: "Mais de um caso de carga" })
  await ativar.click()
  await expect(ativar).toBeChecked()
  await page.getByLabel("Nome do caso principal").fill("Regime")
  const celula = page.getByRole("textbox", { name: "Linha 1, caso" })
  await celula.evaluate((el) => {
    const dados = new DataTransfer()
    dados.setData("text/plain", "Partida\t1,0\r\nVazio\t\r\n")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole("textbox", { name: "Linha 2, caso" })).toHaveValue("Vazio")
  await expect(page.getByRole("textbox", { name: "Linha 2, M_x" })).toHaveValue("")
  await page.getByRole("button", { name: "Aplicar casos" }).click()
  const resumo = page.getByRole("table", { name: "Resultado por caso de carga" })
  await expect(resumo.getByRole("row", { name: /Partida/ })).toContainText("43,35 mm")
  await expect(resumo.getByRole("row", { name: /Vazio/ })).toContainText("34,41 mm")
  await expect(resumo.getByRole("row", { name: /Partida/ }).getByLabel("Caso determinante")).toBeVisible()

  await ativar.click()
  await expect(ativar).not.toBeChecked()
  await expect(resumo).toHaveCount(0)
  await ativar.click()
  await expect(ativar).toBeChecked()
  await expect(resumo.getByRole("row", { name: /Partida/ })).toContainText("43,35 mm")
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByRole("button", { name: "Montagem salva.", exact: true })).toBeVisible()
  await page.reload()
  await abrirCasos()
  await expect(resumo.getByRole("row", { name: /Vazio/ })).toContainText("34,41 mm")
})

test("explora sensibilidade e desenha curvas com a resposta do servidor", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
  await page.getByRole("tab", { name: "Explorar", exact: true }).click()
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
  await page.getByRole("tab", { name: "Explorar", exact: true }).click()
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
  await page.getByRole("tab", { name: "Explorar", exact: true }).click()
  await page.getByRole("button", { name: "Escolher do catálogo", exact: true }).click()
  await page.getByRole("button", { name: "Testar peças do catálogo" }).click()
  const resultado = page.getByRole("region", { name: "Resultado do catálogo" })
  await expect(resultado).toContainText("A mais leve que passa Barra 150×20")
  await resultado.getByRole("button", { name: "Usar esta peça" }).click()
  await expect(page.getByRole("region", { name: "Resultado do catálogo" })).toHaveCount(0)
  await page.getByRole("tab", { name: "Condições", exact: true }).click()
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("Uso no adotado (%)")
})

test("compara A/B e desfaz a restauração de A", async ({ page }) => {
  await abrirMontagem(page)
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  await expect(page.getByTestId("quadro-de-condicoes")).toContainText("34,41 mm")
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
