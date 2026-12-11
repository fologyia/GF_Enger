import { LogIn } from "lucide-react"
import { useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { entrar, mensagemDoErro } from "@/services/api"

const CAMPO = "h-9 rounded border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent"

export function Entrar() {
  const { t } = useTranslation()
  const [enviando, definirEnviando] = useState(false)
  const [erro, definirErro] = useState<unknown>()

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const dados = new FormData(evento.currentTarget)
    definirEnviando(true)
    definirErro(undefined)
    try {
      await entrar({ email: String(dados.get("email") ?? ""), senha: String(dados.get("senha") ?? "") })
      window.location.reload()
    } catch (falha) {
      definirErro(falha)
      definirEnviando(false)
    }
  }

  return (
    <main className="grid h-full place-items-center overflow-y-auto bg-bg p-4">
      <section className="w-full max-w-sm rounded-md border border-line bg-panel p-6">
        <h1 className="text-lg font-semibold">GBEnger Studio</h1>
        <form className="mt-5 space-y-3" onSubmit={(evento) => void enviar(evento)}>
          <label className="flex flex-col gap-1 text-[12px]">
            {t("accounts.email")}
            <input className={CAMPO} name="email" type="email" autoComplete="username" maxLength={254} required autoFocus />
          </label>
          <label className="flex flex-col gap-1 text-[12px]">
            {t("accounts.password")}
            <input className={CAMPO} name="senha" type="password" autoComplete="current-password" maxLength={256} required />
          </label>
          {erro != null && <p role="alert" className="text-[12px] text-err">{mensagemDoErro(erro)}</p>}
          <Botao className="mt-2" type="submit" variante="primario" disabled={enviando}>
            <LogIn size={14} /> {enviando ? t("accounts.signingIn") : t("accounts.signIn")}
          </Botao>
        </form>
      </section>
    </main>
  )
}
