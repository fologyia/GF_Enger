import { Component, type ReactNode } from "react"

import { traduzir } from "@/idioma"

import { Botao, Vazio } from "./ui"

/** Publicada uma versão nova, a aba que já estava aberta pede partes do programa que não existem mais no servidor. */
const PARTE_QUE_NAO_VEIO = /dynamically imported|importing a module|preload/i

/** Uma falha numa tela diz o que houve e como sair dela, em vez de apagar o programa inteiro. Ela se refaz quando `tela` muda. */
export class Protecao extends Component<{ tela?: string; children: ReactNode }, { erro: Error | null }> {
  override state: { erro: Error | null } = { erro: null }

  static getDerivedStateFromError(erro: Error) {
    return { erro }
  }

  override componentDidUpdate(antes: { tela?: string }) {
    if (this.state.erro && antes.tela !== this.props.tela) this.setState({ erro: null })
  }

  override render() {
    const { erro } = this.state
    if (!erro) return this.props.children
    const versaoNova = PARTE_QUE_NAO_VEIO.test(erro.message)
    return <div role="alert" className="min-h-0 flex-1">
      <Vazio titulo={traduzir(versaoNova ? "crash.newVersion" : "crash.title")}>
        <p>{traduzir(versaoNova ? "crash.newVersionHelp" : "crash.help")}</p>
        {!versaoNova && <p className="mt-2 font-mono text-[11px] break-words">{erro.message}</p>}
        <Botao variante="primario" className="mt-3" onClick={() => window.location.reload()}>{traduzir("crash.reload")}</Botao>
      </Vazio>
    </div>
  }
}
