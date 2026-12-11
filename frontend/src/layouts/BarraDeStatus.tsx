/** Barra de status: estado da conta, tempo, unidades, salvamento e procedência do motor. */
import { cx } from "@/components/ui"
import { useCatalogo, useMotor } from "@/services/consultas"
import { precisaGravar, useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"

export function BarraDeStatus({ montadorLiberado }: { montadorLiberado: boolean }) {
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
            {doc.calculando ? "Calculando…" : doc.erro ? `Sem resposta: ${doc.erro}` : (situacao?.titulo ?? "—")}
          </span>
          {doc.avaliacao && <span>{doc.avaliacao.milissegundos.toLocaleString("pt-BR")} ms</span>}
          {catalogo && unidades.length > 0 && (
            <span title="Unidades da tela">
              {catalogo.seletores.map((s, i) => `${s.rotulo}: ${unidades[i] ?? s.padrao}`).join(" · ")}
            </span>
          )}
          <span className={cx(precisaGravar(doc) && "text-warn")}>
            {doc.gravando ? "Gravando…" : doc.erroAoGravar ?? (precisaGravar(doc) ? "Alterações não salvas" : "Salvo")}
          </span>
        </>
      ) : (
        <span>Pronto</span>
      )}
      {motor && (
        <span className="ml-auto font-mono" title={`Núcleo copiado de ${motor.repositorio} (manifesto ${motor.sha_manifesto.slice(0, 12)})`}>
          núcleo {motor.repositorio}@{motor.commit_nucleo.slice(0, 7)} · studio {motor.versao_app}
        </span>
      )}
    </footer>
  )
}
