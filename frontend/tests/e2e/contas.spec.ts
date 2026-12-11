import { expect, test } from "@playwright/test"

test("abre como administrador local e grava as liberações de uma nova conta", async ({ page, request }) => {
  const sessao = await request.get("/api/v1/auth/session")
  expect(await sessao.json()).toMatchObject({ local: true, conta: { papel: "admin" } })
  await page.goto("/")
  await page.getByRole("navigation", { name: "Navegação global" }).getByRole("button", { name: "Conta", exact: true }).click()
  await expect(page.getByText("O Studio neste computador abre na sua conta local de administrador.")).toBeVisible()
  await page.getByRole("button", { name: "Administração", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Administração" })).toBeVisible()
  await expect(page.getByRole("combobox", { name: "Política de liberação" })).toHaveValue("todos")

  const email = `conta-${Date.now()}@example.invalid`
  const cadastro = page.locator("form")
  await cadastro.getByLabel("E-mail", { exact: true }).fill(email)
  await cadastro.getByLabel("Senha", { exact: true }).fill("Credencial sintética de teste")
  await cadastro.getByRole("button", { name: "Criar conta", exact: true }).click()
  const quadro = page.getByRole("table", { name: "Liberação de módulos por conta" })
  const marcar = quadro.getByRole("checkbox", { name: `${email} · Estruturas`, exact: true })
  await marcar.check()
  const salvo = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith("/modules"))
  await quadro.getByRole("button", { name: `Salvar liberações de ${email}` }).click()
  expect((await salvo).ok()).toBe(true)
  await page.reload()
  await expect(marcar).toBeChecked()
})

test("mostra o login sem sessão e apresenta a recusa da API", async ({ page }) => {
  await page.route("**/api/v1/auth/session", (r) => r.fulfill({
    status: 401,
    json: { codigo: "autenticacao_necessaria", mensagem: "Entre na sua conta para continuar." },
  }))
  await page.route("**/api/v1/auth/login", (r) => r.fulfill({
    status: 401,
    json: { codigo: "credenciais_invalidas", mensagem: "E-mail ou senha inválidos." },
  }))
  await page.goto("/")
  await page.getByLabel("E-mail").fill("teste@example.invalid")
  await page.getByLabel("Senha").fill("Credencial sintética de teste")
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page.getByRole("alert")).toHaveText("E-mail ou senha inválidos.")
  await expect(page.getByRole("navigation", { name: "Navegação global" })).toHaveCount(0)
})
