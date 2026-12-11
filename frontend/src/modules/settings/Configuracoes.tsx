/** Configurações da estação e procedência do motor de cálculo. */
import { useTranslation } from "react-i18next"
import { useState } from "react"

import { escolherIdioma, preferenciaDeIdioma, type PreferenciaDeIdioma } from "@/idioma"
import { Botao, Linha } from "@/components/ui"
import { usePrancheta } from "@/modules/formula-studio/contexto"
import { useMotor } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

export function CentroDeConfiguracoes() {
  const { t } = useTranslation()
  const [preferencia, definirPreferencia] = useState(preferenciaDeIdioma)
  const { tema, definirTema, alternarPainel } = useEstacao()
  const { densidade, definirDensidade } = usePrancheta()
  const { data: motor } = useMotor()
  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-2xl space-y-5">
        <section className="rounded-md border border-line bg-panel p-4">
          <label className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
            <span className="w-40">{t("settings.language")}</span>
            <select className="h-7 rounded border border-line bg-surface px-2 text-[12px] font-normal"
              value={preferencia} onChange={(e) => {
                const selecionada = e.target.value as PreferenciaDeIdioma
                definirPreferencia(selecionada)
                escolherIdioma(selecionada)
              }}>
              <option value="navegador">{t("settings.browser")}</option>
              <option value="pt-BR" lang="pt-BR">Português (Brasil)</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
        </section>
        <section className="rounded-md border border-line bg-panel p-4">
          <h2 className="mb-3 text-[13px] font-semibold">{t("settings.appearance")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-40 text-[12px] text-muted">{t("settings.theme")}</span>
            <Botao variante={tema === "dark" ? "primario" : "normal"} onClick={() => definirTema("dark")}>
              {t("settings.dark")}
            </Botao>
            <Botao variante={tema === "light" ? "primario" : "normal"} onClick={() => definirTema("light")}>
              {t("settings.light")}
            </Botao>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="w-40 text-[12px] text-muted">{t("settings.blockDetail")}</span>
            {(["compacto", "normal", "expandido"] as const).map((d) => (
              <Botao key={d} variante={densidade === d ? "primario" : "normal"} onClick={() => definirDensidade(d)}>
                {t(`settings.density.${d}`)}
              </Botao>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="w-40 text-[12px] text-muted">{t("settings.panels")}</span>
            <Botao
              onClick={() => {
                alternarPainel("explorador", true)
                alternarPainel("inspetor", true)
                alternarPainel("inferior", true)
              }}
            >
              {t("settings.showAll")}
            </Botao>
          </div>
        </section>
        <section className="rounded-md border border-line bg-panel p-4">
          <h2 className="mb-2 text-[13px] font-semibold">{t("settings.engine")}</h2>
          <p className="mb-2 text-[12px] leading-relaxed text-muted">
            {t("settings.engineDescription")}
          </p>
          {motor ? (
            <>
              <Linha rotulo={t("settings.source")} valor={motor.repositorio} />
              <Linha rotulo={t("settings.engineCommit")} valor={motor.commit_nucleo} />
              <Linha rotulo={t("settings.manifest")} valor={`${motor.sha_manifesto.slice(0, 24)}…`} />
              <Linha rotulo={t("settings.version")} valor={motor.versao_app} />
            </>
          ) : (
            <p className="text-[12px] text-muted">{t("settings.apiUnavailable")}</p>
          )}
        </section>
      </div>
    </div>
  )
}
