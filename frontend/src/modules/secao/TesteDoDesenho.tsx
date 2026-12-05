/**
 * "Testar o desenho" (`_teste_do_desenho` do original): até onde cada letra pode ir, a varredura de
 * uma medida, as regras de projeto e a tabela de configurações. A faixa, as regras e as
 * configurações vão junto com a seção salva, e a busca em faixas do Montador começa por elas.
 */
import { useMutation, useQuery } from "@tanstack/react-query"
import { lazy, Suspense, useEffect, useState } from "react"

import { TextoMarcado } from "@/components/Tex"
import { Botao, cx } from "@/components/ui"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"
import { faixaDaLetra, regrasDaSecao, testarSecao, varrerSecao } from "@/services/api"
import { useMensagens } from "@/stores/mensagens"

const Grafico = lazy(() => import("@/modules/formula-studio/GraficoDeExploracao"))
const MEDIDAS: Record<string, string> = {
  "Área (mm²)": "area", "Ix (mm⁴)": "ix", "Iy (mm⁴)": "iy", "W em x (mm³)": "wx", "Parede mais fina (mm)": "parede",
}
type Esboco = Record<string, unknown>
type Linha = Record<string, unknown>

export function TesteDoDesenho({ esboco, configuracoes, aoMudarEsboco, aoMudarConfiguracoes }: {
  esboco: Esboco
  configuracoes: Linha[]
  aoMudarEsboco: (esboco: Esboco) => void
  aoMudarConfiguracoes: (linhas: Linha[]) => void
}) {
  const avisar = useMensagens((s) => s.avisar)
  const teste = useQuery({
    queryKey: ["teste-do-desenho", esboco, configuracoes],
    queryFn: ({ signal }) => testarSecao(esboco, configuracoes, signal),
    placeholderData: (anterior) => anterior,
  })
  const t = teste.data
  const letras: string[] = t?.letras ?? []
  const [letra, escolherLetra] = useState("")
  const [medida, escolherMedida] = useState("Área (mm²)")
  const letraAtual = letras.includes(letra) ? letra : letras[0]
  const varredura = useQuery({
    queryKey: ["varredura-da-secao", esboco, letraAtual],
    queryFn: ({ signal }) => varrerSecao(esboco, letraAtual!, signal),
    enabled: !!letraAtual,
  })
  const [regras, definirRegras] = useState<string>("")
  useEffect(() => definirRegras((t?.regras ?? []).join("\n")), [t?.regras?.join("\n")]) // eslint-disable-line react-hooks/exhaustive-deps
  const erro = { onError: (e: Error) => avisar("alerta", e.message) }
  const faixa = useMutation({
    mutationFn: (f: { letra: string; de: number; ate: number; passo: number }) => faixaDaLetra(esboco, f.letra, f.de, f.ate, f.passo),
    onSuccess: (r) => aoMudarEsboco(r.esboco), ...erro,
  })
  const aplicarRegras = useMutation({
    mutationFn: () => regrasDaSecao(esboco, regras), onSuccess: (r) => aoMudarEsboco(r.esboco), ...erro,
  })
  if (!t?.disponivel) return null
  if (t.erro) return <p className="text-[12px] text-warn">{t.erro}</p>
  const config = t.configuracoes as { linhas: Linha[]; resultado: Linha[] } | null

  return (
    <section className="rounded-md border border-line bg-panel p-3" data-testid="teste-do-desenho">
      <h3 className="mb-1 text-[12px] font-semibold">Testar o desenho</h3>
      {(t.situacao as { tipo: string; texto: string }[]).map((s) => (
        <p key={s.texto} className={cx("text-[12px]", s.tipo === "erro" ? "text-err" : "text-muted")}><TextoMarcado texto={s.texto} /></p>
      ))}
      {!letras.length ? <p className="mt-1 text-[12px] text-muted">{t.sem_letras}</p> : (
        <div className="mt-2 grid gap-4 lg:grid-cols-2">
          <div>
            <h4 className="text-[11px] font-semibold text-muted uppercase">Até onde vai</h4>
            {t.fora && <p className="text-[12px] text-muted">{t.fora}</p>}
            {(t.faixas as { letra: string; texto: string; de: number; ate: number; passo: number }[]).map((f) => (
              <div key={f.letra} className="mt-1.5">
                <p className="text-[12px]"><TextoMarcado texto={f.texto} /></p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["de", "ate", "passo"] as const).map((campo) => (
                    <CampoDeValor key={campo} rotulo={`${f.letra}: ${campo === "ate" ? "até" : campo}`} unidade="mm" valor={f[campo]}
                      testId={`faixa-${f.letra}-${campo}`}
                      aoConfirmar={(v) => v != null && faixa.mutate({ ...f, [campo]: v })} />
                  ))}
                </div>
              </div>
            ))}
            <p className="mt-1 text-[11px] text-muted">A faixa vai junto com a seção salva: a busca em faixas do Montador começa por ela.</p>
            <h4 className="mt-3 text-[11px] font-semibold text-muted uppercase">Regras de projeto</h4>
            <textarea value={regras} onChange={(e) => definirRegras(e.target.value)} rows={3} aria-label="Regras de projeto"
              placeholder={"parede >= 1,5*d\nd <= 0,6*h"} data-testid="regras-de-projeto"
              className="mt-1 w-full rounded border border-line bg-surface p-1.5 font-mono text-[12px]" />
            <p className="text-[11px] text-muted">Uma por linha. Medidas: {Object.entries(t.medidas_da_regra as Record<string, string>).map(([n, x]) => `${n} (${x})`).join("; ")}.</p>
            <Botao className="mt-1" disabled={aplicarRegras.isPending} onClick={() => aplicarRegras.mutate()} data-testid="aplicar-regras">Aplicar as regras</Botao>
            {(t.avaliacao_das_regras as { texto: string }[]).map((r) => (
              <p key={r.texto} className="text-[12px]"><TextoMarcado texto={r.texto.replace(/^- /, "• ").replace(/`/g, "")} /></p>
            ))}
          </div>
          <div>
            <h4 className="text-[11px] font-semibold text-muted uppercase">Varredura</h4>
            <div className="mb-1 flex gap-1.5">
              <select aria-label="Letra da varredura" className="h-7 rounded border border-line bg-surface px-1 text-[12px]" value={letraAtual} onChange={(e) => escolherLetra(e.target.value)}>
                {letras.map((l) => <option key={l}>{l}</option>)}
              </select>
              <select aria-label="Medida da varredura" className="h-7 rounded border border-line bg-surface px-1 text-[12px]" value={medida} onChange={(e) => escolherMedida(e.target.value)}>
                {Object.keys(MEDIDAS).map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
            {varredura.data && (
              <Suspense fallback={<p className="text-muted">Carregando o gráfico…</p>}>
                <Grafico titulo={`Varredura de ${medida}`} dados={{
                  x: `${varredura.data.letra} (mm)`, y: medida,
                  series: [
                    { nome: medida, pontos: varredura.data.pontos.valor!.map((x, i) => [x, varredura.data!.pontos[MEDIDAS[medida]!]![i] ?? null]) },
                    { nome: `${varredura.data.letra} de agora`, pontos: [[varredura.data.agora, varredura.data.pontos[MEDIDAS[medida]!]![30] ?? null]] },
                  ],
                } as never} />
              </Suspense>
            )}
            <p className="text-[11px] text-muted">As outras letras ficam como estão. Onde a curva some, a forma deixa de existir.</p>
          </div>
          {config && (
            <div className="lg:col-span-2">
              <h4 className="text-[11px] font-semibold text-muted uppercase">Configurações</h4>
              <p className="text-[11px] text-muted">Como a tabela de projeto de um CAD: cada linha é um jeito de pôr as letras. Vai junto com a seção salva.</p>
              <table className="mt-1 w-full text-[12px]" data-testid="configuracoes">
                <thead><tr className="text-left text-[11px] text-muted">{Object.keys(config.resultado[0] ?? config.linhas[0] ?? {}).map((c) => <th key={c} className="font-medium">{c}</th>)}<th /></tr></thead>
                <tbody>
                  {config.linhas.map((linha, i) => {
                    const r = config.resultado.find((x) => x.Nome === (linha.Nome || `${i + 1}`))
                    return (
                      <tr key={i} className="border-t border-line">
                        <td><input aria-label={`Nome da configuração ${i + 1}`} className="w-24 bg-transparent" value={String(linha.Nome ?? "")}
                          onChange={(e) => aoMudarConfiguracoes(config.linhas.map((l, j) => (j === i ? { ...l, Nome: e.target.value } : l)))} /></td>
                        {letras.map((l) => (
                          <td key={l}><input aria-label={`${l} da configuração ${i + 1}`} className="w-16 bg-transparent font-mono" defaultValue={linha[l] == null ? "" : String(linha[l])}
                            onBlur={(e) => {
                              const v = e.target.value.trim() === "" ? null : Number(e.target.value.replace(",", "."))
                              aoMudarConfiguracoes(config.linhas.map((x, j) => (j === i ? { ...x, [l]: Number.isFinite(v) ? v : null } : x)))
                            }} /></td>
                        ))}
                        {["Área (cm²)", "Ix (cm⁴)", "Iy (cm⁴)", "W em x (cm³)", "Parede (mm)", "Existe"].map((c) => <td key={c} className="font-mono">{String(r?.[c] ?? "—")}</td>)}
                        <td><button type="button" aria-label={`Tirar a configuração ${i + 1}`} className="text-muted hover:text-err"
                          onClick={() => aoMudarConfiguracoes(config.linhas.filter((_, j) => j !== i))}>×</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <Botao className="mt-1" onClick={() => aoMudarConfiguracoes([...config.linhas, { Nome: `${config.linhas.length + 1}`, ...Object.fromEntries(letras.map((l) => [l, config.linhas[0]?.[l] ?? null])) }])}
                data-testid="nova-configuracao">Nova configuração</Botao>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
