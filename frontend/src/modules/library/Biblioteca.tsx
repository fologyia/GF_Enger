/** A biblioteca de componentes do Montador, com a documentação de cada bloco e os modelos prontos. */
import { useTranslation } from "react-i18next"
import { useMemo, useState } from "react"

import { cx, Linha, Vazio } from "@/components/ui"
import { descreverPorta } from "@/modules/formula-studio/lib/portas"
import type { Porta } from "@/types/montador"
import { mensagemDoErro } from "@/services/api"
import { useCatalogo } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"

/** O tipo e a grandeza da porta, sem repetir o nome dela, que já está no rótulo da linha. */
const tipoDaPorta = (p: Porta) => descreverPorta({ ...p, rotulo: "" }).replace(/^\s*\((.*?)\)/, "$1")

export function CentroDaBiblioteca() {
  const { t } = useTranslation()
  const motivo = useMotivoDoModulo("calculo")
  const { data: catalogo, isLoading, error } = useCatalogo(!motivo)
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const bloco = useMemo(() => catalogo?.blocos.find((b) => b.chave === escolhido) ?? catalogo?.blocos[0], [catalogo, escolhido])

  if (motivo) return <Vazio titulo={t("shell.blockLibrary")}>{motivo}</Vazio>
  if (isLoading) return <Vazio titulo={t("library.loading")} />
  if (error || !catalogo) return <Vazio titulo={t("library.failed")}>{error && mensagemDoErro(error)}</Vazio>

  return (
    <div className="grid h-full min-h-0 grid-cols-[280px_minmax(0,1fr)]">
      <aside className="min-h-0 overflow-y-auto border-r border-line bg-panel">
        {catalogo.grupos.map((grupo) => (
          <div key={grupo}>
            <div className="px-3 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{grupo}</div>
            {catalogo.blocos
              .filter((b) => b.grupo === grupo)
              .map((b) => (
                <button
                  key={b.chave}
                  type="button"
                  onClick={() => setEscolhido(b.chave)}
                  className={cx("block w-full px-4 py-1 text-left text-[12px] hover:bg-surface", b.chave === bloco?.chave && "bg-accent-soft text-accent")}
                >
                  {b.nome}
                </button>
              ))}
          </div>
        ))}
      </aside>
      <div className="min-h-0 overflow-y-auto p-5 min-[1800px]:grid min-[1800px]:grid-cols-2 min-[1800px]:items-start min-[1800px]:gap-8">
        {bloco && (
          <article className="max-w-3xl">
            <p className="text-[11px] tracking-[0.08em] text-muted uppercase">
              {bloco.grupo}{bloco.categoria && bloco.categoria.toLowerCase() !== bloco.grupo.toLowerCase() ? " · " + bloco.categoria : ""}
            </p>
            <h2 className="mt-0.5 text-[18px] font-semibold">{bloco.nome}</h2>
            <p className="mt-2 text-[13px] leading-relaxed">{bloco.dica}</p>
            {bloco.formula && (
              <p className="mt-2 rounded border border-line bg-panel px-3 py-2 font-mono text-[13px]">{bloco.formula}</p>
            )}
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <section className="rounded border border-line bg-panel p-3">
                <h3 className="mb-1 text-[11px] font-semibold text-muted uppercase">{t("library.inputs")}</h3>
                {bloco.entradas.length === 0 && <p className="text-[12px] text-muted">{t("library.none")}</p>}
                {bloco.entradas.map((p) => (
                  <Linha key={p.chave} rotulo={p.rotulo} valor={tipoDaPorta(p)} mono={false} />
                ))}
              </section>
              <section className="rounded border border-line bg-panel p-3">
                <h3 className="mb-1 text-[11px] font-semibold text-muted uppercase">{t("library.outputs")}</h3>
                {bloco.saidas.length === 0 && <p className="text-[12px] text-muted">{t("library.none")}</p>}
                {bloco.saidas.map((p) => (
                  <Linha key={p.chave} rotulo={p.rotulo} valor={tipoDaPorta(p)} mono={false} />
                ))}
              </section>
            </div>
            {bloco.opcoes && bloco.opcoes.length > 0 && (
              <section className="mt-4 rounded border border-line bg-panel p-3">
                <h3 className="mb-1 text-[11px] font-semibold text-muted uppercase">{t("library.options")}</h3>
                {bloco.opcoes.map((o) => (
                  <div key={o.chave} className="py-1 text-[12px]">
                    <strong>{o.rotulo}</strong> — {o.ajuda} ({t("library.choices", { count: o.escolhas.length, padrao: o.padrao })})
                  </div>
                ))}
              </section>
            )}
            <p className="mt-4 text-[11.5px] text-muted">
              {t("library.provenance")}
            </p>
          </article>
        )}
        <section className="mt-8 max-w-3xl min-[1800px]:mt-0">
          <h3 className="mb-2 text-[13px] font-semibold">{t("library.models", { count: catalogo.modelos.length })}</h3>
          <table className="w-full text-[12px]">
            <tbody>
              {catalogo.modelos.map((m) => (
                <tr key={m.nome} className="border-t border-line">
                  <td className="py-1.5 pr-3 font-medium">{m.nome}</td>
                  <td className="py-1.5 text-muted">{m.dica}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
