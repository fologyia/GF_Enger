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
  const bloco = page.locator(".react-flow__node").first()
  const antes = await bloco.getAttribute("style")
  let contas = 0
  page.on("request", (req) => { if (req.url().includes("/formulas/solve")) contas++ })
  const caixa = await bloco.boundingBox()
  if (!caixa) throw new Error("Bloco sem posição visível")
  await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + 12)
  await page.mouse.down()
  await page.mouse.move(caixa.x + caixa.width / 2 + 70, caixa.y + 52, { steps: 10 })
  await page.mouse.up()
  await expect(bloco).not.toHaveAttribute("style", antes ?? "")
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
