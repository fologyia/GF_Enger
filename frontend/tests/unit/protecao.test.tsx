import { act, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Protecao } from "@/components/Protecao"
import { traduzir } from "@/idioma"

const Quebra = ({ erro }: { erro: string }) => { throw new Error(erro) }

describe("uma tela que falha", () => {
  const lugar = document.createElement("div")
  let raiz: ReturnType<typeof createRoot>
  const mostrar = (tela: string, conteudo: ReactNode) => act(() => raiz.render(<><nav>menus</nav><Protecao tela={tela}>{conteudo}</Protecao></>))

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.spyOn(console, "error").mockImplementation(() => {})
    raiz = createRoot(lugar)
  })
  afterEach(() => { act(() => raiz.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it("diz o que houve, deixa os menus no lugar e se refaz na tela seguinte", () => {
    mostrar("a", <Quebra erro="x is undefined" />)
    expect(lugar.textContent).toContain("menus")
    expect(lugar.querySelector("[role=alert]")!.textContent).toContain(traduzir("crash.title"))
    expect(lugar.textContent).toContain("x is undefined")
    mostrar("b", <p>outra ferramenta</p>)
    expect(lugar.textContent).toBe("menusoutra ferramenta")
  })
  it("reconhece a aba que ficou para trás de uma publicação", () => {
    for (const erro of ["Failed to fetch dynamically imported module: https://x/assets/Cena3D-1.js", "Unable to preload CSS for /assets/a.css",
      "error loading dynamically imported module", "Importing a module script failed."]) {
      mostrar(erro, <Quebra erro={erro} />)
      expect(lugar.textContent).toContain(traduzir("crash.newVersion"))
      expect(lugar.textContent).not.toContain("assets")
    }
  })
})
