import { useMutation } from "@tanstack/react-query"
import { LogOut } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Botao, Linha } from "@/components/ui"
import { mensagemDoErro, sair } from "@/services/api"

import { useContaAtual } from "./contexto"

export function CentroDaConta() {
  const { t } = useTranslation()
  const { conta, local } = useContaAtual()
  const encerrar = useMutation({
    mutationFn: sair,
    onSuccess: () => window.location.reload(),
  })
  return (
    <div className="h-full overflow-y-auto p-5">
      <section className="mx-auto max-w-2xl rounded-md border border-line bg-panel p-4">
        <h1 className="mb-3 text-[13px] font-semibold">{t("accounts.account")}</h1>
        {local && <p className="mb-2 text-[12px] text-muted">{t("accounts.local")}</p>}
        <Linha rotulo={t("accounts.email")} valor={conta.email} />
        <Linha rotulo={t("accounts.role")} valor={t(`accounts.role.${conta.papel}`)} />
        {!local && <Botao className="mt-3" onClick={() => encerrar.mutate()} disabled={encerrar.isPending}>
          <LogOut size={14} /> {t("accounts.signOut")}
        </Botao>}
        {encerrar.error && <p role="alert" className="mt-2 text-[12px] text-err">{mensagemDoErro(encerrar.error)}</p>}
      </section>
    </div>
  )
}
