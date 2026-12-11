/** Barra de status: estado da conta, tempo, unidades, salvamento e procedência do motor. */
import { useTranslation } from "react-i18next"
import { idiomaAtual } from "@/idioma"
import { cx } from "@/components/ui"
import { useCatalogo, useMotor } from "@/services/consultas"
import { precisaGravar, useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"

export function BarraDeStatus({ montadorLiberado }: { montadorLiberado: boolean }) {
  const { t } = useTranslation()
  const { abaAtiva, modulo } = useEstacao()
  const doc = useFormulas((s) => (abaAtiva ? s.docs[abaAtiva] : undefined))
  const { data: motor } = useMotor()
  const { data: catalogo } = useCatalogo(montadorLiberado)
  const situacao = doc?.avaliacao?.resultado.marcas.situacao
  const unidades = doc?.estado?.unidades ?? []
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line bg-panel px-3 text-[11px] text-muted">
      {montadorLiberado && modulo === "formula" && doc ? (
        <>
          <span
            className={cx(
              situacao?.nivel === "ok" && "text-ok",
              situacao?.nivel === "erro" && "text-err",
              situacao?.nivel === "alerta" && "text-warn",
            )}
          >
            {doc.calculando ? t("shell.calculatingDots") : doc.erro ? t("shell.noAnswer", { erro: doc.erro }) : (situacao?.titulo ?? "—")}
          </span>
          {doc.avaliacao && <span>{doc.avaliacao.milissegundos.toLocaleString(idiomaAtual())} ms</span>}
          {catalogo && unidades.length > 0 && (
            <span title={t("shell.displayUnits")}>
              {catalogo.seletores.map((s, i) => `${s.rotulo}: ${unidades[i] ?? s.padrao}`).join(" · ")}
            </span>
          )}
          <span className={cx(precisaGravar(doc) && "text-warn")}>
            {doc.gravando ? t("shell.savingDots") : doc.erroAoGravar ?? (precisaGravar(doc) ? t("shell.unsaved") : t("shell.saved"))}
          </span>
        </>
      ) : (
        <span>{t("shell.ready")}</span>
      )}
      {motor && (
        <span className="ml-auto font-mono" title={t("shell.engineTitle", { repo: motor.repositorio, sha: motor.sha_manifesto.slice(0, 12) })}>
          {t("shell.engineVersion", { repo: motor.repositorio, commit: motor.commit_nucleo.slice(0, 7), versao: motor.versao_app })}
        </span>
      )}
    </footer>
  )
}
