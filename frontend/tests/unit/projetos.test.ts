import { describe, expect, it } from "vitest"

import en from "@/idioma/en.json"
import pt from "@/idioma/pt-BR.json"
import { lerEndereco } from "@/layouts/endereco"
import { desenhoDoTipo, ordenar, type ProjetoNaLista } from "@/modules/plataforma/projetos"
import { telaDaFerramenta, telaDaVista } from "@/modules/registro"

const p = (nome: string, atualizadoEm: string, linha = {}) => ({ id: nome, nome, atualizadoEm, linha, trabalhos: [] }) as unknown as ProjetoNaLista
const nomes = (l: ProjetoNaLista[]) => l.map((x) => x.nome).join("")

describe("lista de projetos", () => {
  const lista = [p("b", "2026-01-02", { prazo: "2026-05-01", prioridade: "Baixa" }), p("a", "2026-01-03"), p("c", "2026-01-01", { prazo: "2026-04-01", prioridade: "Alta" })]
  it("ordena, com o que não tem prazo nem prioridade no fim", () => {
    expect(nomes(ordenar(lista, "alterado"))).toBe("abc")
    expect(nomes(ordenar(lista, "nome"))).toBe("abc")
    expect(nomes(ordenar(lista, "prazo"))).toBe("cba")
    expect(nomes(ordenar(lista, "prioridade"))).toBe("cba")
  })
  it("dá o desenho da ferramenta do documento", () => {
    expect(desenhoDoTipo("steel_base_plate")).toBe("base")
    expect(desenhoDoTipo("section")).toBe("secao")
  })
})

it("cada parte do projeto tem endereço, sem tomar o lugar da ferramenta", () => {
  const vista = "ferramenta:plataforma/gestao_projetos/tarefas" as const
  expect(lerEndereco(`#${vista}`)).toEqual({ modulo: vista })
  expect(telaDaVista(vista)?.ferramenta).toBe("gestao_projetos")
  expect(telaDaFerramenta("plataforma", "gestao_projetos")?.vista).toBe("ferramenta:plataforma/gestao_projetos")
})

it("os textos das telas de projeto existem nos dois idiomas", () => {
  const dela = (d: object) => Object.keys(d).filter((k) => /^(projectPage|projectList|projectData|docs|library|libraryPage)\./.test(k)).sort()
  expect(dela(en)).toEqual(dela(pt))
})
