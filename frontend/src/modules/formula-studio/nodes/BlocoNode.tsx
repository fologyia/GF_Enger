import { Handle, Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react"
import { memo, useEffect } from "react"

import { cx } from "@/components/ui"
import type { Porta } from "@/types/montador"

import type { NoDoBloco } from "../lib/grafo"
import { corDaPorta, descreverPorta } from "../lib/portas"

/** Cor da faixa de cada grupo do catálogo (as classes `g-*` do original). */
const COR_DO_GRUPO: Record<string, string> = {
  "g-secao": "var(--accent)",
  "g-esforco": "#4f9bf0",
  "g-origem": "#4f9bf0",
  "g-material": "var(--yellow)",
  "g-criterio": "var(--purple)",
  "g-resultado": "var(--ok)",
  "g-conjunto": "var(--teal)",
}

const LUZ = {
  ok: { cor: "var(--ok)", texto: "Pronto" },
  falta: { cor: "var(--accent)", texto: "Aguardando valores" },
  erro: { cor: "var(--err)", texto: "Não atende ou com erro" },
  alerta: { cor: "var(--warn)", texto: "Aviso" },
} as const

export type Densidade = "compacto" | "normal" | "expandido"

function LinhaDePorta({ porta, lado }: { porta: Porta; lado: "entrada" | "saida" }) {
  const cor = corDaPorta(porta)
  return (
    <div
      className={cx("relative flex h-5 items-center text-[10.5px] text-muted", lado === "saida" && "justify-end")}
      title={descreverPorta(porta)}
    >
      <Handle
        id={porta.chave}
        type={lado === "entrada" ? "target" : "source"}
        position={lado === "entrada" ? Position.Left : Position.Right}
        style={{ background: cor, top: "50%" }}
        aria-label={`${lado === "entrada" ? "Entrada" : "Saída"}: ${descreverPorta(porta)}`}
      />
      <span className={cx("truncate px-2.5", lado === "saida" && "text-right")}>{porta.rotulo}</span>
    </div>
  )
}

export const BlocoNode = memo(function BlocoNode({ id, data, selected }: NodeProps<NoDoBloco>) {
  const atualizarPortas = useUpdateNodeInternals()
  useEffect(() => atualizarPortas(id), [atualizarPortas, id, data.no.portas])
  const densidade: Densidade = data.densidade
  const luz = data.luz ? LUZ[data.luz] : null
  // Fórmula de artigo: o que ela verifica é o título, e o que atende vem embaixo.
  const artigo = data.no.opcoes?.artigo ? String(data.no.opcoes.assunto) : null
  const faixa = COR_DO_GRUPO[data.classe] ?? "var(--line)"
  return (
    <div
      className={cx(
        "w-[220px] rounded-md border bg-panel shadow-sm transition-shadow",
        selected ? "border-accent shadow-[0_0_0_1px_var(--accent)]" : "border-line",
        data.destaque && "shadow-[0_0_0_2px_var(--ok)]",
      )}
      data-testid={`bloco-${data.no.id}`}
    >
      <div className="flex items-center gap-2 rounded-t-md border-b border-line px-2 py-1.5" style={{ borderTop: `3px solid ${faixa}` }}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] leading-tight font-semibold" title={artigo ? `${artigo}: ${data.nome}` : undefined}>{artigo ?? data.nome}</div>
          {artigo && <div className="text-[11px] leading-tight">{data.nome}</div>}
          <div className="truncate text-[9.5px] tracking-[0.06em] text-muted uppercase">
            {data.grupo} · {data.no.id}
          </div>
        </div>
        {luz && (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: luz.cor }}
            title={luz.texto}
            aria-label={luz.texto}
          />
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-1 py-1">
        <div>
          {data.portas.entradas.map((p) => (
            <LinhaDePorta key={p.chave} porta={p} lado="entrada" />
          ))}
        </div>
        <div>
          {data.portas.saidas.map((p) => (
            <LinhaDePorta key={p.chave} porta={p} lado="saida" />
          ))}
        </div>
      </div>
      {densidade !== "compacto" && (data.face?.a || data.face?.b || data.erro) && (
        <div className="border-t border-line px-2 py-1.5 text-[11px] leading-snug">
          {data.erro ? (
            <div className="text-err">{data.erro}</div>
          ) : (
            <>
              {data.face?.b && <div className="font-mono text-[11.5px] font-semibold text-text">{data.face.b}</div>}
              {data.face?.a && (
                <div className={cx("text-muted", densidade === "normal" && "line-clamp-2")}>
                  {densidade === "expandido" && data.face.p?.length
                    ? data.face.p.map(([texto], i) => <div key={i}>{texto}</div>)
                    : data.face.a}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
})
