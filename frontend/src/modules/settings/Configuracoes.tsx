/** Configurações: idioma e aparência, a cópia dos projetos, a conta, os favoritos e, fechados, os dados técnicos do programa. */
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ChevronRight, UserRound, UsersRound } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { escolherIdioma, preferenciaDeIdioma, type PreferenciaDeIdioma } from "@/idioma"
import { Botao, cx, Linha } from "@/components/ui"
import { usePrancheta } from "@/modules/formula-studio/contexto"
import { CHAVE_DA_SESSAO, useContaAtual } from "@/modules/contas/contexto"
import { Quadro, TituloDaParte } from "@/modules/plataforma/MolduraDoProjeto"
import { usePreferenciasDaBiblioteca } from "@/modules/plataforma/bibliotecas/preferencias"
import { definirIdiomaDaConta, mensagemDoErro, type SessaoPublica } from "@/services/api"
import { useMotor } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { CopiaDosProjetos } from "./CopiaDosProjetos"
import { Favoritos } from "./Favoritos"

export function CentroDeConfiguracoes() {
  const { t } = useTranslation()
  const { data: motor } = useMotor()
  return <div className="h-full overflow-y-auto">
    <div className="mx-auto flex max-w-[1700px] flex-col gap-4 px-6 py-5 text-[13px]">
      <TituloDaParte titulo={t("shell.settings")} ajuda={t("settings.about")} />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Aparencia />
          <CopiaDosProjetos />
          <Conta />
          <Quadro titulo={t("settings.program")}>
            <p>GBEnger Studio{motor && <span className="text-muted"> · {t("settings.versionOf", { versao: motor.versao_app })}</span>}</p>
            {motor ? <details className="group mt-2"><summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] text-muted hover:text-text [&::-webkit-details-marker]:hidden">
              <ChevronRight size={13} aria-hidden className="group-open:rotate-90" />{t("settings.technical")}</summary>
              <div className="mt-2"><p className="mb-2 text-[12px] leading-relaxed text-muted">{t("settings.engineDescription")}</p>
                <Linha rotulo={t("settings.source")} valor={motor.repositorio} />
                <Linha rotulo={t("settings.engineCommit")} valor={motor.commit_nucleo.slice(0, 12)} />
                <Linha rotulo={t("settings.manifest")} valor={`${motor.sha_manifesto.slice(0, 24)}…`} /></div></details>
              : <p className="mt-1 text-[12px] text-muted">{t("settings.apiUnavailable")}</p>}
          </Quadro>
        </div>
        <Favoritos />
      </div>
    </div>
  </div>
}

/** Uma escolha: o nome e a explicação à esquerda, o controle à direita. */
function Opcao({ nome, ajuda, para, children }: { nome: string; ajuda?: string; para?: string; children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
    <div className="min-w-0 flex-1 basis-52">{para ? <label htmlFor={para} className="font-medium">{nome}</label> : <span className="font-medium">{nome}</span>}
      {ajuda && <p className="text-[12px] text-muted">{ajuda}</p>}</div>
    {children}
  </div>
}

function Escolhas<T extends string>({ nome, valor, opcoes, mudar }: { nome: string; valor: T; opcoes: [T, string][]; mudar: (v: T) => void }) {
  return <div role="group" aria-label={nome} className="inline-flex overflow-hidden rounded-md border border-line">{opcoes.map(([id, rotulo]) =>
    <button key={id} type="button" aria-pressed={valor === id} onClick={() => mudar(id)}
      className={cx("h-8 border-l border-line px-3.5 first:border-l-0", valor === id ? "bg-accent font-semibold text-white" : "bg-surface hover:bg-surface-2")}>{rotulo}</button>)}</div>
}

function Aparencia() {
  const { t } = useTranslation()
  const { conta, local } = useContaAtual()
  const consultas = useQueryClient()
  const id = useId()
  const [preferenciaLocal, definirPreferenciaLocal] = useState(preferenciaDeIdioma)
  const preferencia = local ? preferenciaLocal : (conta.idioma ?? "navegador")
  const alterarIdioma = useMutation({
    mutationFn: definirIdiomaDaConta,
    onSuccess: (atualizada) => consultas.setQueryData<SessaoPublica>(CHAVE_DA_SESSAO, (sessao) =>
      sessao && { ...sessao, conta: atualizada }),
  })
  const { tema, definirTema, paineis, alternarPainel } = useEstacao()
  const { densidade, definirDensidade } = usePrancheta()
  const { nome, atualizarNome } = usePreferenciasDaBiblioteca()
  return <Quadro titulo={t("settings.appearance")}>
    <Opcao nome={t("settings.language")} para={id}>
      <select id={id} className="h-8 rounded-md border border-line bg-surface px-2.5" disabled={alterarIdioma.isPending} value={preferencia} onChange={(e) => {
        const selecionada = e.target.value as PreferenciaDeIdioma
        if (local) {
          definirPreferenciaLocal(selecionada)
          escolherIdioma(selecionada)
        } else alterarIdioma.mutate(selecionada === "navegador" ? null : selecionada)
      }}>
        <option value="navegador">{t("settings.browser")}</option>
        <option value="pt-BR" lang="pt-BR">Português (Brasil)</option>
        <option value="en" lang="en">English</option>
      </select>
      {alterarIdioma.error && <p role="alert" className="basis-full text-[12px] text-err">{mensagemDoErro(alterarIdioma.error)}</p>}
    </Opcao>
    <Opcao nome={t("settings.theme")}>
      <Escolhas nome={t("settings.theme")} valor={tema} mudar={definirTema} opcoes={[["dark", t("settings.dark")], ["light", t("settings.light")]]} />
    </Opcao>
    <Opcao nome={t("settings.blockDetail")} ajuda={t("settings.blockDetailHelp")}>
      <Escolhas nome={t("settings.blockDetail")} valor={densidade} mudar={definirDensidade}
        opcoes={(["compacto", "normal", "expandido"] as const).map((d) => [d, t(`settings.density.${d}`)])} />
    </Opcao>
    <Opcao nome={t("settings.panels")} ajuda={t("settings.panelsHelp")}>
      <Botao className="h-8" disabled={paineis.explorador && paineis.inspetor && paineis.inferior} onClick={() => {
        alternarPainel("explorador", true)
        alternarPainel("inspetor", true)
        alternarPainel("inferior", true)
      }}>{t("settings.showAll")}</Botao>
    </Opcao>
    <Opcao nome={t("library.teamName")} ajuda={t("settings.nameHelp")} para={`${id}-nome`}>
      <input id={`${id}-nome`} key={nome} defaultValue={nome} maxLength={120} onBlur={(e) => atualizarNome(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }} className="h-8 w-64 rounded-md border border-line bg-surface px-2.5 outline-none focus:border-accent" />
    </Opcao>
  </Quadro>
}

function Conta() {
  const { t } = useTranslation()
  const { local, conta } = useContaAtual()
  const irPara = useEstacao((s) => s.irPara)
  return <Quadro titulo={t("library.access")}>
    <div className="flex flex-wrap items-center gap-2"><p className="min-w-0 flex-1 basis-52 text-muted">{t(local ? "library.localAccess" : "library.onlineAccess")}</p>
      <Botao className="h-8" onClick={() => irPara("ferramenta:plataforma/conta")}><UserRound size={14} aria-hidden />{t("library.account")}</Botao>
      {conta.papel === "admin" && <Botao className="h-8" onClick={() => irPara("ferramenta:plataforma/administracao")}><UsersRound size={14} aria-hidden />{t("accounts.admin")}</Botao>}</div>
  </Quadro>
}
