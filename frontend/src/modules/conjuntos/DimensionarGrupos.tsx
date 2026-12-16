import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { criarDocumento, dimensionarGrupos, esqueletoParaPortico, mensagemDoErro, opcoesDaViga } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import { conjuntoVazio, FORMATO } from "./lib/conjunto"
import type { Portico } from "./lib/portico"

const campo = "rounded border border-line bg-surface px-2 py-1"
type Alternativa = components["schemas"]["AlternativaDePerfis"]

function Dialogo({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const { t } = useTranslation()
  const dialogo = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const caixa = dialogo.current
    if (caixa && !caixa.open) caixa.showModal?.()
  }, [])
  return <dialog ref={dialogo} onClose={fechar} aria-labelledby={id}
    className="m-auto max-h-[85vh] w-[min(58rem,calc(100vw-2rem))] rounded-lg border border-line bg-panel p-4 text-text shadow-2xl backdrop:bg-black/50">
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id={id} className="font-semibold">{titulo}</h2>
      <Botao onClick={fechar}>{t("structure.groups.close")}</Botao>
    </div>
    {children}
  </dialog>
}

export function ImportarEsqueleto({ projeto, fechar, criado }: {
  projeto: string; fechar: () => void; criado: (doc: Awaited<ReturnType<typeof criarDocumento>>) => void
}) {
  const { t, i18n } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const origem = useQuery({ queryKey: ["planos-do-esqueleto", projeto], queryFn: () => esqueletoParaPortico(projeto), gcTime: 0 })
  const [indice, definirIndice] = useState(0)
  const escolha = origem.data?.planos[indice]
  const importar = useMutation({
    mutationFn: async ({ plano, cota_mm, versao }: components["schemas"]["PlanoDoEsqueleto"] & { versao: number }) => {
      const dados = await esqueletoParaPortico(projeto, { plano, cota_mm, versao })
      if (!dados.portico) throw new Error(t("structure.skeleton.empty"))
      const nome = `${dados.remessa || dados.programa} · ${plano} ${cota_mm.toLocaleString(i18n.language)} mm`
      return criarDocumento(projeto, "assembly", nome, { formato: FORMATO, conjunto: conjuntoVazio(), portico: dados.portico })
    },
    onSuccess: (doc) => { criado(doc); fechar() },
  })
  return <Dialogo titulo={t("structure.skeleton.title")} fechar={fechar}>
    <div className="space-y-3">
      <p className="text-muted">{t("structure.skeleton.help")}</p>
      {origem.isPending && <p role="status">{t("structure.opening")}</p>}
      {origem.isError && <p role="alert" className="text-danger">{mensagemDoErro(origem.error)}</p>}
      {origem.data && <>
        <p>{origem.data.remessa || origem.data.programa} · {t("structure.skeleton.bars", { count: origem.data.total_barras })}</p>
        {escolha ? <label className="flex flex-wrap items-center gap-2">
          {t("structure.skeleton.plane")}
          <select className={campo} value={indice} disabled={importar.isPending} onChange={(e) => definirIndice(Number(e.target.value))}>
            {origem.data.planos.map(({ plano, cota_mm, barras }, i) => <option key={`${plano}:${cota_mm}`} value={i}>
              {plano} · {plano === "XZ" ? "Y" : "X"} = {cota_mm.toLocaleString(i18n.language)} mm · {t("structure.skeleton.bars", { count: barras })}
            </option>)}
          </select>
        </label> : <p>{t("structure.skeleton.empty")}</p>}
      </>}
      {importar.isError && <p role="alert" className="text-danger">{mensagemDoErro(importar.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Botao variante="primario" disabled={!escolha || !origem.data || importar.isPending || origem.isFetching}
          onClick={() => escolha && origem.data && importar.mutate({ ...escolha, versao: origem.data.versao })}>
          {t("structure.skeleton.create")}
        </Botao>
        <Botao disabled={importar.isPending} onClick={() => { fechar(); irPara("ferramenta:modelo/origem_do_modelo") }}>
          {t("structure.skeleton.source")}
        </Botao>
      </div>
    </div>
  </Dialogo>
}

export function DimensionarGrupos({ portico, aplicar, fechar }: { portico: Portico; aplicar: (p: Portico) => void; fechar: () => void }) {
  const { t, i18n } = useTranslation()
  const [grupos, definirGrupos] = useState<string[][]>([[], []])
  const [atribuicoes, atribuir] = useState<Record<string, number>>({})
  const catalogo = useQuery({ queryKey: ["opcoes-da-viga"], queryFn: opcoesDaViga, staleTime: Infinity })
  const busca = useMutation({ mutationFn: dimensionarGrupos })
  const efetivos = grupos.map((perfis, i) => ({
    nome: String(i + 1), perfis, pecas: portico.pecas.filter((p) => atribuicoes[p.id] === i).map((p) => p.id),
  })).filter((grupo) => grupo.pecas.length > 0)
  const total = efetivos.length ? efetivos.reduce((n, grupo) => n * grupo.perfis.length, 1) : 0
  const numero = (valor: number) => valor.toLocaleString(i18n.language, { maximumFractionDigits: 2 })
  const nomeDaPeca = (id: string) => portico.pecas.find((p) => p.id === id)?.nome || id
  const alterarPerfis = (indice: number, perfis: string[]) => {
    definirGrupos(grupos.map((outros, i) => i === indice ? perfis : outros))
    busca.reset()
  }
  function adotar(alternativa: Alternativa) {
    aplicar({ ...portico, pecas: portico.pecas.map((p) => {
      const perfil = alternativa.perfis[p.id]
      return perfil ? { ...p, forma: { tipo: "perfil", perfil, eixo: p.forma?.eixo ?? "x", linha: "" } } : p
    }) })
    fechar()
  }
  return <Dialogo titulo={t("structure.groups.title")} fechar={fechar}>
    <p className="mb-3 text-muted">{t("structure.groups.help")}</p>
    <form onSubmit={(e) => { e.preventDefault(); busca.mutate({ portico, grupos: efetivos }) }}>
      <fieldset disabled={busca.isPending} className="grid gap-3 sm:grid-cols-2">
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {portico.pecas.map((p) => <label key={p.id} className="flex items-center justify-between gap-2">
            <span>{nomeDaPeca(p.id)}</span>
            <select className={campo} value={atribuicoes[p.id] ?? -1} onChange={(e) => {
              atribuir({ ...atribuicoes, [p.id]: Number(e.target.value) }); busca.reset()
            }}>
              <option value={-1}>{t("structure.groups.fixed")}</option>
              {grupos.map((_, i) => <option key={i} value={i}>{t("structure.groups.group", { numero: i + 1 })}</option>)}
            </select>
          </label>)}
        </div>
        <div className="space-y-2">
          {grupos.map((perfis, i) => <div className="space-y-1" key={i}>
            <label className="flex flex-wrap items-center gap-2">
              {t("structure.groups.group", { numero: i + 1 })}
              <select className={campo} value="" disabled={perfis.length >= 12} onChange={(e) => alterarPerfis(i, [...perfis, e.target.value])}>
                <option value="" disabled>{t("structure.groups.addProfile")}</option>
                {(catalogo.data?.perfis ?? []).filter((p) => !perfis.includes(p)).map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-1">
              {perfis.map((p) => <Botao key={p} type="button" aria-label={t("structure.groups.removeProfile", { perfil: p })}
                onClick={() => alterarPerfis(i, perfis.filter((nome) => nome !== p))}>{p} ×</Botao>)}
            </div>
          </div>)}
          {grupos.length < 4 && <Botao type="button" onClick={() => definirGrupos([...grupos, []])}>{t("structure.groups.addGroup")}</Botao>}
          {catalogo.isError && <p role="alert">{mensagemDoErro(catalogo.error)}</p>}
        </div>
      </fieldset>
      <div className="my-3 flex flex-wrap items-center gap-2">
        <Botao type="submit" variante="primario" disabled={!total || total > 64 || busca.isPending}>{t("structure.groups.run")}</Botao>
        <span className="text-muted">{t("structure.groups.count", { total })}</span>
        {busca.isPending && <span role="status">{t("structure.groups.running")}</span>}
      </div>
    </form>
    {busca.isError && <p role="alert" className="text-danger">{mensagemDoErro(busca.error)}</p>}
    {busca.data && <div className="space-y-2 overflow-x-auto">
      <p>{t("structure.groups.tested", { total: busca.data.total_testadas, invalidas: busca.data.sem_solucao })}</p>
      {!busca.data.alternativas.some((a) => a.atende) && <p className="text-warn">{t("structure.groups.none")}</p>}
      <table className="w-full text-left text-[12px]">
        <thead><tr>{["profiles", "mass", "utilization", "drift", "governing"].map((coluna) =>
          <th key={coluna} className="px-2 py-1">{t(`structure.groups.${coluna}`)}</th>)}<th /></tr></thead>
        <tbody>{[busca.data.atual, ...busca.data.alternativas].map((a, i) => <tr key={i} className="border-t border-line">
          <td className="px-2 py-1">{i === 0 ? t("structure.groups.current") : efetivos.map((g) =>
            `${t("structure.groups.group", { numero: Number(g.nome) })}: ${a.perfis[g.pecas[0]!]}`).join(" · ")}</td>
          <td className="px-2 py-1">{numero(a.massa_kg)}{i > 0 && ` (${numero(a.massa_kg - busca.data!.atual.massa_kg)} kg)`}</td>
          <td className={a.atende ? "px-2 py-1" : "px-2 py-1 text-warn"}>{numero(a.utilizacao * 100)}%</td>
          <td className="px-2 py-1">{numero(a.deslocamento_horizontal_mm)}</td>
          <td className="px-2 py-1">{nomeDaPeca(a.alvo)} · {a.caso} · {t(`structure.groups.criterion.${a.criterio}`)}</td>
          <td className="px-2 py-1">{i > 0 && a.atende && <Botao type="button" onClick={() => adotar(a)}>{t("structure.groups.apply")}</Botao>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </Dialogo>
}
