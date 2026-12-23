import { expect, test, type Page } from "@playwright/test"

async function abrir(page: Page, nome: string) {
  await page.getByRole("button", { name: "Buscar ferramentas", exact: true }).click()
  const busca = page.getByRole("dialog", { name: "Buscar ferramentas" })
  await busca.getByRole("searchbox").fill(nome)
  await busca.getByRole("button", { name: new RegExp(nome, "i") }).first().click()
}

/** O pórtico de dois andares do original: pilares 1 e 3 embaixo, 4 e 5 em cima, vigas 2 e 6; as
 *  emendas ficam nos nós 2 e 3. */
function porticoDeDoisAndares(): Record<string, string> {
  const nos: Record<number, number[]> = { 1: [0, 0, 0], 2: [0, 0, 3], 3: [4, 0, 3], 4: [4, 0, 0], 5: [0, 0, 6], 6: [4, 0, 6] }
  const barras: Record<number, number[]> = { 1: [1, 2], 2: [2, 3], 3: [4, 3], 4: [2, 5], 5: [3, 6], 6: [5, 6] }
  const pp: Record<number, number[]> = { 1: [60, 4, 6], 2: [3, 12, 9], 3: [55, 3.5, 5], 4: [30, 2.5, 4], 5: [28, 2, 3.5], 6: [2, 10, 8] }
  const num = (x: number) => x.toFixed(2).replace(".", ",")
  const fatores: Record<string, number> = { "1": 1, "2": 2, "3 (C)": 4.25, "4 (C)": 3 }
  const comprimento = (a: number, c: number) => Math.hypot(...nos[a].map((p, i) => p - nos[c][i]))
  const esforcos: string[] = []
  for (const [b, [n, v, m]] of Object.entries(pp)) {
    const [a, c] = barras[Number(b)]
    for (const [ponto, x] of [[String(a), 0], ["2/5", 0.25], ["3/5", 0.5], ["4/5", 0.75], [String(c), 1]] as const) {
      for (const [caso, f] of Object.entries(fatores)) {
        esforcos.push(` ${b}/ ${ponto}/ ${caso};${num(f * n)};0,0;${num(f * v)};0,0;${num(f * m * (1 - 2 * x))};0,0`)
      }
    }
  }
  const reacoes = [[1, 1], [4, 3]].flatMap(([no, b]) => Object.entries(fatores).map(([caso, f]) =>
    ` ${no}/ ${caso};${num(-f * pp[b][1])};0,0;${num(f * pp[b][0])};0,0;${num(-f * pp[b][2])};0,0`))
  return {
    "nos.txt": ["Nó;X (m);Y (m);Z (m);Norma de apoio;Apoio", ...Object.entries(nos).map(([n, [x, y, z]]) =>
      ` ${n};${num(x)};${num(y)};${num(z)}${z === 0 ? ";xxxxxx;QA fixed" : ";;"}`)].join("\n"),
    "barras.txt": ["Barra;Nó 1;Nó 2;Seção;Material;Comprimento (m);Gama (Deg);Tipo;Objeto estrutural",
      ...Object.entries(barras).map(([b, [a, c]]) => ` ${b};${a};${c};IPE 200;ASTM A36;${num(comprimento(a, c))};0,0;Barra simples;Barra`)].join("\n"),
    "casos.txt": ["Caso;Legenda;Nome do caso;Natureza;Tipo de análise", "1;PP;PP;permanente;Estático - Linear",
      "2;SC;SC;variável;Estático - Linear", "3;;ELU normal;variável;Combinação linear", "4;;ELS rara;variável;Combinação linear"].join("\n"),
    "combinacoes.txt": ["Combinações;Nome;Tipo de análise;Tipo de combinação;Natureza do caso;Definição",
      " 3 (C);ELU normal;Combinação linear;ELU;variável;1*1.25+2*1.50", " 4 (C);ELS rara;Combinação linear;ELS;variável;(1+2)*1.00"].join("\n"),
    "esforcos_5p.txt": ["Barra/Ponto/Caso;FX (kN);FY (kN);FZ (kN);MX (kNm);MY (kNm);MZ (kNm)", ...esforcos].join("\n"),
    "reacoes.txt": ["Nó/Caso;FX (kN);FY (kN);FZ (kN);MX (kNm);MY (kNm);MZ (kNm)", ...reacoes].join("\n"),
  }
}

test("emenda padronizada do Robot: talas sugeridas e emenda a emenda", async ({ page, request }) => {
  const nome = "Emendas do pórtico " + Date.now()
  const criou = await request.post("/api/v1/projects", { data: { nome } })
  expect(criou.ok()).toBe(true)
  const { id } = await criou.json()
  const formulario = new FormData()
  formulario.set("versao", "0")
  for (const [arquivo, texto] of Object.entries(porticoDeDoisAndares())) {
    formulario.append("arquivos", new File([texto], arquivo, { type: "text/plain" }))
  }
  const importou = await request.post(`/api/v1/modelo/projects/${id}/import/robot`, { multipart: formulario })
  expect(importou.ok(), await importou.text()).toBe(true)
  const perfis: Record<string, string> = { 1: "W 250 x 44,8", 3: "W 250 x 44,8", 4: "W 250 x 32,7", 5: "W 250 x 32,7" }
  const membros = ["1", "2", "3", "4", "5", "6"].map((barra) => ({ barra, eixo_forte: "Momento 1", perfil: perfis[barra] ?? "W 250 x 32,7" }))
  const vista = await importou.json()
  expect((await request.put(`/api/v1/modelo/projects/${id}`, { data: { versao: vista.documento.versao, membros } })).ok()).toBe(true)

  await page.goto("/#overview")
  await page.getByRole("button", { name: new RegExp(nome) }).first().click()
  await abrir(page, "Emenda de pilar")
  const origem = page.getByRole("combobox", { name: "Trazer do modelo" })
  await expect(origem).toContainText("Nó 2 · barra 1 → 4, cota 3,00 m")
  await origem.selectOption({ label: "Padronizada: W 250 x 32,7 sobre W 250 x 44,8 — 2 emendas" })
  const caixa = page.getByTestId("talas-sugeridas")
  await expect(caixa).toContainText("A mesma tala nas 2 emendas W 250 x 32,7 sobre W 250 x 44,8")
  const [calculo] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/source-preview") && r.method() === "POST"),
    caixa.getByRole("button", { name: "Usar as talas sugeridas e calcular" }).click(),
  ])
  expect(calculo.postDataJSON().repasse).toBe("padronizada:W 250 x 32,7|W 250 x 44,8")
  await expect(caixa).toContainText("A página está com as talas sugeridas.")
  await page.getByRole("tab", { name: /Tabelas/ }).click()
  const quadro = page.getByRole("region", { name: "Emenda a emenda: a mesma tala em cada emenda do modelo" })
  await expect(quadro.getByRole("row")).toHaveCount(3)
  await expect(quadro).toContainText("Nó 3 · barra 3 → 5")

  await page.getByLabel("Nome do documento").fill("Emenda W 250 padronizada")
  await page.getByRole("button", { name: "Salvar verificação" }).click()
  await page.getByRole("button", { name: "Registrar no projeto", exact: true }).click()
  await expect(page.getByText("Cálculo registrado no projeto.")).toBeVisible()
})
