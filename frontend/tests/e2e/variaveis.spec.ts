import { expect, test } from "@playwright/test"

/**
 * O pedido: uma ação de 10 kN no braço, o pino recebe 25 % dela e o braço o resto. A força do conjunto
 * e o momento da montagem vêm das variáveis; F muda, os dois avisam, atualizam com um clique e o
 * memorial consolidado só sai com tudo em dia.
 */
test("variáveis do projeto: conjunto e montagem recebem a variável, avisam quando ela muda e atualizam", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Variáveis ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")  // projeto criado e aberto
  await page.getByRole("region", { name: "Workspace" }).getByRole("button", { name: "Variáveis do projeto", exact: true }).click()
  await page.getByTestId("criar-variaveis-exemplo").click()
  await expect(page.getByTestId("variavel-1-valor")).toHaveText("2,5 kN")
  await expect(page.getByTestId("variavel-3-valor")).toHaveText("2,25 kN·m")

  // A conta é conferida: força + número é erro, e quem usa a linha com erro também mostra.
  const conta = page.getByTestId("variavel-2-conta")
  await conta.fill("F + 2")
  await conta.press("Enter")
  await expect(page.getByTestId("variavel-2-valor")).toContainText("escreva a unidade no número")
  await expect(page.getByTestId("variavel-3-valor")).toHaveText("Usa F_braco, que tem erro.")
  await page.getByTestId("variavel-2-conta").fill("F - F_pino")
  await page.getByTestId("variavel-2-conta").press("Enter")
  await expect(page.getByTestId("variavel-3-valor")).toHaveText("2,25 kN·m")
  await expect(page.getByTestId("estado-das-variaveis")).toHaveText("Gravado")

  // Conjunto: viga biapoiada e uma força que recebe =F_pino (a lista aparece ao digitar "=").
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByTestId("novo-conjunto").click()
  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * 0.5 })
  const [a, b, f] = [ponto(0.25), ponto(0.75), ponto(0.4)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-apoio:pino").click()
  await page.mouse.click(a.x, a.y)
  await page.getByTestId("ferramenta-apoio:rolete").click()
  await page.mouse.click(b.x, b.y)
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(f.x, f.y)
  await page.mouse.click(f.x, f.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  const forca = page.getByTestId("forca-intensidade")
  await expect(forca).toHaveValue("10")
  await forca.fill("=F_p")
  await expect(page.getByTestId("sugestoes-de-variaveis")).toContainText("F_pino")
  await forca.press("Tab")
  await expect(forca).toHaveValue("=F_pino")
  await forca.press("Enter")
  await expect(forca).toHaveValue("2,5")
  await expect(page.getByTestId("selo-da-variavel")).toHaveText("=F_pino")
  // Grandeza errada não entra.
  await forca.fill("=M_braco")
  await forca.press("Enter")
  await expect(page.getByText(/Dá momento .* e o campo pede força/)).toBeVisible()
  await forca.press("Escape")
  await forca.fill("=F_pino")
  await forca.press("Enter")
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()

  // Montagem: o momento vem de =M_braco.
  await page.getByRole("button", { name: "Nova montagem", exact: true }).first().click()
  await page.getByRole("dialog", { name: "Nova montagem" }).getByRole("button", { name: /^Mecânica/ }).click()
  await page.getByTestId("modelo").selectOption({ label: "Fórmula própria" })
  const momento = page.getByTestId("valor-M_x")
  await momento.fill("=M_braco")
  await momento.press("Enter")
  await expect(momento).toHaveValue("2,25")
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByRole("button", { name: "Montagem salva.", exact: true })).toBeVisible()

  // F passa a 12 kN: "Usada em" mostra os dois campos a atualizar.
  await page.getByRole("tab", { name: /^Variáveis do projeto/ }).click()
  await page.getByTestId("variavel-0-conta").fill("12")
  await page.getByTestId("variavel-0-conta").press("Enter")
  await expect(page.getByTestId("variavel-1-valor")).toHaveText("3 kN")
  await expect(page.getByTestId("variavel-1-usos")).toContainText("1 campo · 1 a atualizar")
  await page.getByTestId("variavel-1-usos").click()
  await expect(page.getByTestId("usos-de-F_pino")).toContainText("Força")

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByTestId("memorial-bloqueado-por-variavel")).toBeVisible()
  await expect(page.getByTestId("emitir-memorial")).toBeDisabled()

  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("tab", { name: /^Estrutura/ }).click()
  await expect(page.getByTestId("aviso-de-variaveis")).toContainText("2,5 → 3 kN")
  await page.getByTestId("atualizar-variaveis").click()
  await expect(page.getByTestId("aviso-de-variaveis")).toHaveCount(0)
  // A força do conjunto passou a 3 kN: as reações somam 3 kN.
  await page.getByTestId("modo-Forças").click()
  const ry = async (linha: string) => Number((await page.getByTestId(linha).locator("td").nth(2).innerText()).replace(",", "."))
  await expect(async () => {
    expect((await ry("linha-reacao-A1")) + (await ry("linha-reacao-A2"))).toBeCloseTo(3, 2)
  }).toPass()
  await page.getByTestId("modo-Montar").click()
  await page.getByTestId("salvar-conjunto").click()
  await expect(page.getByText("Estrutura salva no projeto.").first()).toBeVisible()

  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await expect(page.getByTestId("aviso-de-variaveis")).toContainText("2,25 → 2,7 kN·m")
  await page.getByTestId("atualizar-variaveis").click()
  await expect(momento).toHaveValue("2,7")
  await page.getByRole("button", { name: "Salvar", exact: true }).click()
  await expect(page.getByRole("button", { name: "Montagem salva.", exact: true }).first()).toBeVisible()

  await page.getByRole("button", { name: "Documentação", exact: true }).click()
  await expect(page.getByTestId("memorial-bloqueado-por-variavel")).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Variáveis do projeto" })).toBeVisible()

  // Reabrir: o selo e o vínculo voltam do documento salvo.
  await page.reload()
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByRole("tab", { name: /^Montagem/ }).click()
  await expect(momento).toHaveValue("2,7")
  await expect(page.getByTestId("selo-da-variavel").first()).toHaveText("=M_braco")
})

test("cria a variável na hora: no campo (nome = valor) e pelo botão Variável, na unidade de trabalho", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("nome-do-projeto").fill(`Na hora ${Date.now()}`)
  await page.getByTestId("criar-projeto").click()
  await expect(page.getByTestId("nome-do-projeto")).toHaveValue("")
  await page.getByRole("button", { name: "Engenharia", exact: true }).click()
  await page.getByTestId("modulo-estruturas").click()
  await page.getByTestId("novo-conjunto").click()

  // Pelo botão, sem tabela de variáveis ainda: "22" fica em mm.
  await page.getByTestId("nova-variavel-na-hora").click()
  await page.getByTestId("texto-da-nova-variavel").fill("aba_longa = 22")
  await expect(page.getByTestId("unidade-da-nova-variavel")).toHaveValue("mm")
  await page.getByTestId("texto-da-nova-variavel").press("Enter")
  await expect(page.getByTestId("lista-das-variaveis-na-hora")).toContainText("aba_longa22 mm")
  await page.keyboard.press("Escape")

  // No campo da força: "carga = 3" cria a variável em kN e o campo já fica ligado a ela.
  const caixa = (await page.getByTestId("prancheta-do-conjunto").boundingBox())!
  const ponto = (fx: number) => ({ x: caixa.x + caixa.width * fx, y: caixa.y + caixa.height * 0.5 })
  const [a, b, f] = [ponto(0.25), ponto(0.75), ponto(0.4)]
  await page.getByTestId("ferramenta-peca").click()
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
  await page.keyboard.press("Escape")
  await page.getByTestId("ferramenta-forca").click()
  await page.mouse.click(f.x, f.y)
  await page.mouse.click(f.x, f.y + 80)
  await page.getByTestId("valor-da-carga-campo").press("Enter")
  const forca = page.getByTestId("forca-intensidade")
  await forca.fill("carga = 3")
  await expect(page.getByTestId("aviso-de-nova-variavel")).toContainText("carga")
  await forca.press("Enter")
  await expect(forca).toHaveValue("3")
  await expect(page.getByTestId("selo-da-variavel")).toHaveText("=carga")

  // As duas estão na tabela do projeto.
  const menu = page.getByRole("region", { name: "Workspace", exact: true })
  await page.getByRole("button", { name: "Projetos", exact: true }).click()
  await menu.getByRole("button", { name: "Variáveis do projeto", exact: true }).click()
  await expect(page.getByTestId("variavel-0-nome")).toHaveValue("aba_longa")
  await expect(page.getByTestId("variavel-0-valor")).toHaveText("22 mm")
  await expect(page.getByTestId("variavel-1-nome")).toHaveValue("carga")
  await expect(page.getByTestId("variavel-1-valor")).toHaveText("3 kN")
})
