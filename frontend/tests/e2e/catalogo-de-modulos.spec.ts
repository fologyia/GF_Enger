import { expect, test } from "@playwright/test"

import { abrirModulo, irParaArea, irParaTela } from "./ajudas"

test("navega pelo catálogo, distingue ferramentas planejadas e busca por apelido", async ({ page }) => {
  await page.goto("/#overview")
  await irParaArea(page, "estruturas_metalicas")
  const trilho = page.getByRole("navigation", { name: "Módulos da área" })
  await expect(trilho.getByRole("button")).toHaveCount(5)
  await trilho.getByRole("button", { name: "Estrutura metálica", exact: true }).click()
  const explorador = page.getByRole("navigation", { name: "Ferramentas de Estrutura metálica" })
  await expect(explorador.getByRole("region", { name: "Barras e vigas" })).toContainText("Viga de monovia")
  await expect(explorador.getByRole("region", { name: "Ligações e bases" })).toContainText("Placas de base")

  await page.keyboard.press("Control+k")
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  const entrada = busca.getByRole("searchbox")
  await expect(entrada).toBeFocused()
  await entrada.fill("enrugamento da alma")
  await expect(busca.getByRole("listitem")).toHaveCount(1)
  await expect(busca.getByRole("listitem")).toContainText("Forças localizadas na alma")
  // Não há mais ferramenta planejada no catálogo: a achada pelo apelido já abre.
  await expect(busca.getByRole("listitem")).not.toContainText("Planejado")
  await expect(busca.getByRole("listitem").getByRole("button")).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(busca).not.toBeVisible()

  // A busca acha ferramenta de outra área e troca de área sozinha.
  await page.keyboard.press("Control+k")
  await entrada.fill("montador térmico")
  await entrada.press("Enter")
  await expect(page.getByTestId("trocar-area")).toContainText("Fluidos e térmica")
  await expect(trilho.getByRole("button")).toHaveCount(2)

  await page.keyboard.press("Control+k")
  await entrada.fill("portico plano")
  await entrada.press("Enter")
  await expect(busca).not.toBeVisible()
  await expect(page.getByRole("main", { name: "Estruturas" })).toBeVisible()
  await expect(trilho.getByRole("button", { name: "Estruturas", exact: true })).toHaveAttribute("aria-pressed", "true")

  // Nas bibliotecas o trilho dos módulos some; Desenhar seção abre o estudo de seção em Estruturas.
  await irParaTela(page, "Bibliotecas")
  await expect(trilho).not.toBeVisible()
  await page.getByRole("button", { name: "Desenhar seção", exact: true }).click()
  await expect(page.getByRole("main", { name: "Estudo de seção" })).toBeVisible()
})

test("Fórmulas é um módulo próprio, com as Fórmulas de artigos", async ({ page }) => {
  await page.goto("/#overview")
  await abrirModulo(page, "formulas")
  await page.getByRole("button", { name: /Fórmulas de artigos/ }).first().click()
  await expect(page.getByRole("region", { name: "Folhas do projeto" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Fórmulas de artigos" }).first()).toBeVisible()
})
