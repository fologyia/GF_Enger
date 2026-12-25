import { describe, expect, it } from "vitest"

import { ErroDaApi, mensagemDoErro, tentarDeNovo } from "@/services/api"

const caiu = new TypeError("Failed to fetch")
const daApi = (status: number) => new ErroDaApi({ detail: "x" }, status, "Falha.")

describe("pedido sem resposta do servidor", () => {
  it("repete quando não houve resposta, e para depois de duas", () => {
    expect([0, 1, 2].map((n) => tentarDeNovo(n, caiu))).toEqual([true, true, false])
    expect(tentarDeNovo(0, new TypeError("NetworkError when attempting to fetch resource."))).toBe(true)
  })

  it("não repete o que o servidor recusou nem erro do próprio programa", () => {
    expect([400, 403, 404, 422].some((s) => tentarDeNovo(0, daApi(s)))).toBe(false)
    expect(tentarDeNovo(0, new TypeError("x is undefined"))).toBe(false)
    expect([tentarDeNovo(0, daApi(502)), tentarDeNovo(1, daApi(502))]).toEqual([true, false])
  })

  it("diz o que houve em vez do texto do navegador", () => {
    expect(mensagemDoErro(caiu)).not.toContain("fetch")
    expect(mensagemDoErro(new TypeError("x is undefined"))).toBe("x is undefined")
  })
})
