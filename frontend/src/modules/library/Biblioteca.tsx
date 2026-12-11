/** A biblioteca de componentes do Montador, com a documentação de cada bloco e os modelos prontos. */
import { useMemo, useState } from "react"

import { cx, Linha, Vazio } from "@/components/ui"
import { descreverPorta } from "@/modules/formula-studio/lib/portas"
import { useCatalogo } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"

export function CentroDaBiblioteca() {
  const motivo = useMotivoDoModulo("calculo")
  const { data: catalogo, isLoading, error } = useCatalogo(!motivo)
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const bloco = useMemo(() => catalogo?.blocos.find((b) => b.chave === escolhido) ?? catalogo?.blocos[0], [catalogo, escolhido])

  if (motivo) return <Vazio titulo="Biblioteca de blocos">{motivo}</Vazio>
  if (isLoading) return <Vazio titulo="Carregando a biblioteca…" />
  if (error || !catalogo) return <Vazio titulo="A biblioteca não carregou">{error?.message}</Vazio>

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
      <div className="min-h-0 overflow-y-auto p-5">
        {bloco && (
          <article className="max-w-3xl">
            <p className="text-[11px] tracking-[0.08em] text-muted uppercase">
              {bloco.grupo} · {bloco.categoria}
            </p>
            <h2 className="mt-0.5 text-[18px] font-semibold">{bloco.nome}</h2>
            <p className="mt-2 text-[13px] leading-relaxed">{bloco.dica}</p>
            {bloco.formula && (
              <p className="mt-2 rounded border border-line bg-panel px-3 py-2 font-mono text-[13px]">{bloco.formula}</p>
            )}
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <section className="rounded border border-line bg-panel p-3">
                <h3 className="mb-1 text-[11px] font-semibold text-muted uppercase">Entradas</h3>
                {bloco.entradas.length === 0 && <p className="text-[12px] text-muted">Nenhuma.</p>}
                {bloco.entradas.map((p) => (
                  <Linha key={p.chave} rotulo={p.chave} valor={descreverPorta(p)} mono={false} />
                ))}
              </section>
              <section className="rounded border border-line bg-panel p-3">
                <h3 className="mb-1 text-[11px] font-semibold text-muted uppercase">Saídas</h3>
                {bloco.saidas.length === 0 && <p className="text-[12px] text-muted">Nenhuma.</p>}
                {bloco.saidas.map((p) => (
                  <Linha key={p.chave} rotulo={p.chave} valor={descreverPorta(p)} mono={false} />
                ))}
              </section>
            </div>
            {bloco.opcoes && bloco.opcoes.length > 0 && (
              <section className="mt-4 rounded border border-line bg-panel p-3">
                <h3 className="mb-1 text-[11px] font-semibold text-muted uppercase">Opções</h3>
                {bloco.opcoes.map((o) => (
                  <div key={o.chave} className="py-1 text-[12px]">
                    <strong>{o.rotulo}</strong> — {o.ajuda} ({o.escolhas.length} escolhas; padrão: {o.padrao})
                  </div>
                ))}
              </section>
            )}
            <p className="mt-4 text-[11.5px] text-muted">
              Equações, hipóteses e limites de validade de cada bloco vêm do núcleo do GBEnger e aparecem no passo a passo e
              nas hipóteses da conta. A documentação completa por bloco (referências, versão, exemplos) está pendente na
              matriz de equivalência.
            </p>
          </article>
        )}
        <section className="mt-8 max-w-3xl">
          <h3 className="mb-2 text-[13px] font-semibold">Modelos prontos ({catalogo.modelos.length})</h3>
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
