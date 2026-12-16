/** O resultado: cartão de resposta, abas de verificações, parafusos, curvas, fadiga, sensibilidade, capacidade, dimensionamento e memorial. */
import { useMutation } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { ErroProjeto, Numero, TabelaProjeto, Texto } from "@/modules/plataforma/ProjetoUI"
import { Resposta, type AbaDaTela, type Tom } from "@/modules/plataforma/TelaDeCalculo"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { mensagemDoErro } from "@/services/api"

import { CurvasDaJunta, DiagramaDeFadiga } from "./Graficos"
import { numero, percentual, rota, type Junta, type Resultado, type Verificacao } from "./modelo"

const TOM: Record<Resultado["conclusao"], Tom> = { APROVADO: "ok", REPROVADO: "erro", INCOMPLETO: "alerta", BLOQUEADO: "alerta" }
const COR_STATUS: Record<Verificacao["status"], string> = {
  PASS: "text-ok", FAIL: "text-err", NOT_APPLICABLE: "text-muted", NOT_EVALUATED: "text-warn", OUT_OF_DOMAIN: "text-warn",
}

export function CartaoDaJunta({ r, desatualizado }: { r: Resultado; desatualizado: boolean }) {
  const { t } = useTranslation()
  const g = r.governante
  const fsMin = r.verificacoes.filter((v) => v.status === "PASS" || v.status === "FAIL").map((v) => v.fs).filter((v): v is number => v != null)
  return <Resposta rotulo={t("joints.answer")} tom={TOM[r.conclusao]} veredito={t(`joints.conclusion_${r.conclusao}`)}
    desatualizada={desatualizado} aproveitamento={g?.utilizacao ?? undefined} percentual={g?.utilizacao != null ? percentual(g.utilizacao) : undefined}
    governa={g ? t("joints.governs", { titulo: g.titulo, parafuso: g.parafuso || "—", caso: g.caso || "—" }) : r.resumo}
    metricas={[
      { rotulo: t("joints.minFs"), valor: fsMin.length ? numero(Math.min(...fsMin), 2) : "—" },
      { rotulo: "C", valor: numero(r.rigidez?.C, 3) },
      { rotulo: "Fi (kN)", valor: numero((r.pretensao?.Fi_nominal_N ?? NaN) / 1000, 1) },
      { rotulo: t("joints.criticalBolt"), valor: r.parafuso_critico || "—" },
      { rotulo: t("joints.criticalMember"), valor: r.membro_critico || "—" },
      { rotulo: "Psep (kN)", valor: numero((r.curvas?.P_separacao_N ?? NaN) / 1000, 1) },
    ]}>
    {r.conclusao !== "APROVADO" && <p className="text-[11px] text-muted">{r.resumo}</p>}
  </Resposta>
}

export function Avisos({ r }: { r: Resultado }) {
  const { t } = useTranslation()
  const pendencias = [...r.ausentes.map((b) => t("joints.notComputed", { item: b })), ...r.avisos]
  return <div className="space-y-1">
    {r.bloqueios.map((b) => <p key={b} role="alert" className="rounded border border-err/50 bg-err/10 p-2 text-err">{b}</p>)}
    {pendencias.length > 0 && <details open={pendencias.length <= 2} className="rounded border border-warn/50 p-2 text-warn">
      <summary className="cursor-pointer">{t("joints.pendingCount", { count: pendencias.length })}</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{pendencias.map((b) => <li key={b}>{b}</li>)}</ul>
    </details>}
  </div>
}

function TabelaDeVerificacoes({ r, bolt }: { r: Resultado; bolt: string }) {
  const { t } = useTranslation()
  const itens = r.verificacoes.filter((v) => !bolt || !v.parafuso || v.parafuso === bolt)
  return <div className="space-y-2">
    {bolt && <p className="text-muted">{t("joints.filteredBy", { bolt })}</p>}
    <TabelaProjeto colunas={[t("joints.check"), t("joints.boltCase"), t("joints.demand"), t("joints.capacity"), t("joints.utilization"), "FS", t("joints.status"), t("joints.reference")]}
      linhas={itens.map((v) => [
        <span key="t" title={v.equacao}>{v.titulo}{v.aviso ? <em className="block text-[10.5px] text-muted">{v.aviso}</em> : null}</span>,
        [v.parafuso, v.caso].filter(Boolean).join(" · ") || "—",
        <span key="d" className="tabular-nums">{numero(v.demanda)} {v.unidade}</span>,
        <span key="c" className="tabular-nums">{numero(v.capacidade)} {v.unidade}</span>,
        <span key="u" className={cx("tabular-nums", (v.utilizacao ?? 0) > 1 && "text-err")}>{percentual(v.utilizacao)}</span>,
        <span key="f" className="tabular-nums">{numero(v.fs, 2)}{v.fs_requerido != null ? ` / ${numero(v.fs_requerido, 2)}` : ""}</span>,
        <span key="s" className={cx("font-medium", COR_STATUS[v.status])}>{t(`joints.status_${v.status}`)}{v.obrigatoria ? "" : ` (${t("joints.optional")})`}</span>,
        <span key="r" className="text-muted">{v.referencia}</span>,
      ])} />
  </div>
}

function TabelaDeParafusos({ r, bolt, selecionar }: { r: Resultado; bolt: string; selecionar: (id: string) => void }) {
  const { t } = useTranslation()
  return <TabelaProjeto colunas={[t("joints.case"), t("joints.bolt"), "x (mm)", "y (mm)", "V (N)", "θ (°)", "P (N)", "Fb (N)", "Fclamp (N)", t("joints.state"), t("joints.utilization")]}
    linhas={r.por_parafuso.map((l) => {
      const ativa = l.parafuso === bolt
      return [l.caso,
        <button key="b" type="button" className={cx("underline-offset-2 hover:underline", ativa && "font-bold text-accent")} aria-pressed={ativa}
          onClick={() => selecionar(ativa ? "" : l.parafuso)}>{l.parafuso}</button>,
        numero(l.x_mm, 1), numero(l.y_mm, 1), numero(l.V_N, 0), numero(l.angulo_V_deg, 1), numero(l.P_N, 0), numero(l.Fb_N, 0), numero(l.Fclamp_N, 0),
        <span key="e" className={l.estado === "separada" ? "text-err" : undefined}>{t(`joints.state_${l.estado}`)}</span>, percentual(l.utilizacao)]
    })} />
}

function TabelaDoContato({ r }: { r: Resultado }) {
  const { t } = useTranslation()
  if (!r.contato?.length) return null
  return <div className="mt-3 space-y-1">
    <p className="font-medium">{t("joints.contact")}</p>
    <TabelaProjeto colunas={[t("joints.case"), t("joints.preloadCase"), t("joints.contactArea"), "p máx (MPa)", "p0 (MPa)", t("joints.openBolts"), "Fb mín (N)", "Fb máx (N)"]}
      linhas={r.contato.map((c) => [c.caso, c.pre_carga, percentual(c.fracao_em_contato), numero(c.p_max_MPa, 2), numero(c.p0_MPa, 2),
        <span key="a" className={c.parafusos_na_zona_aberta > 0 ? "text-err" : undefined}>{c.parafusos_na_zona_aberta}</span>,
        numero(Math.min(...c.Fb_N), 0), numero(Math.max(...c.Fb_N), 0)])} />
  </div>
}

function Sensibilidade({ junta }: { junta: Junta }) {
  const { t } = useTranslation()
  const [variacao, setVariacao] = useState<number | null>(10)
  const m = useMutation({ mutationFn: () => pedido<Projetos["ResultadoDeSensibilidade"]>(rota + "/sensitivity", "POST", { junta, variacao_pct: variacao ?? 10 }) })
  return <div className="space-y-2">
    <p className="text-muted">{t("joints.sensitivityHelp")}</p>
    <div className="flex max-w-sm items-end gap-2">
      <div className="grow"><Numero nome="joints.variation" valor={variacao} mudar={setVariacao} minimo={0.1} maximo={50} /></div>
      <Botao variante="primario" disabled={m.isPending} onClick={() => m.mutate()}>{t("joints.runSensitivity")}</Botao>
    </div>
    <ErroProjeto erro={m.error} />
    {m.data && <TabelaProjeto colunas={[t("joints.parameter"), t("joints.low"), t("joints.base"), t("joints.high"), t("joints.utilLow"), t("joints.utilBase"), t("joints.utilHigh")]}
      linhas={[...m.data.linhas].sort((a, b) => Math.abs((b.util_alto ?? 0) - (b.util_baixo ?? 0)) - Math.abs((a.util_alto ?? 0) - (a.util_baixo ?? 0)))
        .map((s) => [s.rotulo, numero(s.valor_baixo), numero(s.valor_base), numero(s.valor_alto),
          <span key="l" className={s.status_baixo === "FAIL" ? "text-err" : undefined}>{percentual(s.util_baixo)}</span>, percentual(s.util_base),
          <span key="a" className={s.status_alto === "FAIL" ? "text-err" : undefined}>{percentual(s.util_alto)}</span>])} />}
  </div>
}

function Capacidade({ junta }: { junta: Junta }) {
  const { t } = useTranslation()
  const m = useMutation({ mutationFn: () => pedido<Projetos["ResultadoDeCapacidade"]>(rota + "/capacity", "POST", { junta, caso: 0 }) })
  return <div className="space-y-2">
    <p className="text-muted">{t("joints.capacityHelp")}</p>
    <Botao variante="primario" disabled={m.isPending} onClick={() => m.mutate()}>{t("joints.runCapacity")}</Botao>
    <ErroProjeto erro={m.error} />
    {m.data && <>
      <p>{m.data.primeiro
        ? t("joints.firstLimit", { modo: m.data.primeiro.titulo, fator: m.data.primeiro.lambda_limite == null ? "—" : numero(m.data.primeiro.lambda_limite, 3) })
        : t("joints.noLimit")}</p>
      {m.data.aviso && <p className="text-warn">{m.data.aviso}</p>}
      <TabelaProjeto colunas={[t("joints.check"), t("joints.bolt"), t("joints.loadFactor"), t("joints.status")]}
        linhas={m.data.modos.map((x) => [x.titulo, x.parafuso || "—", x.lambda_limite == null ? "—" : numero(x.lambda_limite, 3), x.situacao])} />
    </>}
  </div>
}

const lista = (texto: string) => texto.split(/[;,]/).map((x) => x.trim()).filter(Boolean)

function Dimensionamento({ junta, aplicar }: { junta: Junta; aplicar: (a: Projetos["Alternativa"]) => void }) {
  const { t } = useTranslation()
  const [classes, setClasses] = useState("")
  const [quantidades, setQuantidades] = useState("")
  const m = useMutation({
    mutationFn: () => pedido<Projetos["ResultadoDoDimensionamento"]>(rota + "/sizing", "POST", {
      junta, classes: lista(classes), quantidades: lista(quantidades).map(Number).filter((q) => Number.isInteger(q) && q > 0),
    }),
  })
  return <div className="space-y-2">
    <p className="text-muted">{t("joints.sizingHelp")}</p>
    <div className="grid max-w-xl grid-cols-[1fr_1fr_auto] items-end gap-2">
      <Texto nome="joints.sizingClasses" valor={classes} mudar={setClasses} />
      <Texto nome="joints.sizingQuantities" valor={quantidades} mudar={setQuantidades} />
      <Botao variante="primario" disabled={m.isPending} onClick={() => m.mutate()}>{t("joints.runSizing")}</Botao>
    </div>
    <ErroProjeto erro={m.error} />
    {m.data && <>
      <p className="text-muted">{t("joints.sizingCount", { count: m.data.avaliadas })} {m.data.aviso}</p>
      <TabelaProjeto colunas={[t("joints.designation"), t("joints.class"), t("joints.count"), "L (mm)", t("joints.proofFractionShort"), t("joints.maxUtil"), t("joints.minFs"), t("joints.mass"), t("joints.governing"), ""]}
        linhas={m.data.alternativas.slice(0, 40).map((a) => [a.designacao, a.classe, a.quantidade, numero(a.comprimento_mm, 0), numero(a.fracao_prova, 2),
          percentual(a.util_max), numero(a.fs_min, 2), numero(a.massa_kg, 3),
          <span key="g" className={a.viavel ? "text-ok" : "text-muted"} title={a.nota}>{a.viavel ? t("joints.viable") : t(`joints.conclusion_${a.conclusao}`)} · {a.governante}</span>,
          <Botao key="u" disabled={!a.viavel} onClick={() => aplicar(a)}>{t("joints.use")}</Botao>])} />
    </>}
  </div>
}

function Memorial({ r, junta }: { r: Resultado; junta: Junta }) {
  const { t } = useTranslation()
  const baixar = useMutation({
    mutationFn: async (formato: "docx" | "csv") => {
      const resposta = await fetch(rota + "/report/" + formato, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ junta }) })
      if (!resposta.ok) throw new Error(mensagemDoErro(await resposta.json()))
      baixarArquivo(await resposta.blob(), "junta_aparafusada." + formato)
    },
  })
  return <div className="space-y-3">
    <div className="flex gap-2">
      <Botao onClick={() => baixar.mutate("docx")} disabled={baixar.isPending}><Download size={14} /> Word</Botao>
      <Botao onClick={() => baixar.mutate("csv")} disabled={baixar.isPending}><Download size={14} /> CSV</Botao>
    </div>
    <ErroProjeto erro={baixar.error} />
    <p className="text-muted">{t("joints.memorialHelp")}</p>
    <section aria-label={t("joints.hypotheses")} className="space-y-1">
      <h3 className="font-semibold">{t("joints.hypotheses")}</h3>
      <ul className="list-disc space-y-0.5 pl-5">{r.hipoteses.map((h) => <li key={h}>{h}</li>)}</ul>
    </section>
    <section aria-label={t("joints.references")} className="space-y-1">
      <h3 className="font-semibold">{t("joints.references")}</h3>
      <ul className="list-disc space-y-0.5 pl-5">{r.referencias.map((h) => <li key={h}>{h}</li>)}</ul>
      <p className="text-muted">{t("joints.engine", { metodo: r.motor.metodo ?? "—", versao: r.motor.versao ?? "—", hash: (r.hash_entrada ?? "").slice(0, 12) })}</p>
    </section>
    <section aria-label={t("joints.limitations")} className="space-y-1">
      <h3 className="font-semibold">{t("joints.limitations")}</h3>
      <ul className="list-disc space-y-0.5 pl-5">{(["limit1", "limit2", "limit3", "limit4"] as const).map((k) => <li key={k}>{t(`joints.${k}`)}</li>)}</ul>
    </section>
    {r.equilibrio.length > 0 && <section aria-label={t("joints.equilibrium")} className="space-y-1">
      <h3 className="font-semibold">{t("joints.equilibrium")}</h3>
      <TabelaProjeto colunas={[t("joints.case"), "ΔFx (N)", "ΔFy (N)", "ΔMz (N·mm)", "ΔFz (N)", t("joints.status")]}
        linhas={r.equilibrio.map((e) => [e.caso, numero(e.residuo_Fx_N, 4), numero(e.residuo_Fy_N, 4), numero(e.residuo_Mz_Nmm, 4), numero(e.residuo_Fz_N, 4),
          <span key="o" className={e.ok ? "text-ok" : "text-err"}>{e.ok ? "OK" : t("joints.outOfTolerance")}</span>])} />
    </section>}
  </div>
}

export function abasDaJunta({ r, junta, bolt, selecionar, aplicar, t }: {
  r: Resultado; junta: Junta; bolt: string; selecionar: (id: string) => void
  aplicar: (a: Projetos["Alternativa"]) => void; t: (k: string) => string
}): AbaDaTela[] {
  return [
    { id: "verificacoes", titulo: t("joints.checks"), contagem: r.verificacoes.length, conteudo: <TabelaDeVerificacoes r={r} bolt={bolt} /> },
    { id: "parafusos", titulo: t("joints.bolts"), contagem: r.grupo?.n, conteudo: <><TabelaDeParafusos r={r} bolt={bolt} selecionar={selecionar} /><TabelaDoContato r={r} /></> },
    { id: "curvas", titulo: t("joints.curves"), conteudo: <CurvasDaJunta r={r} /> },
    { id: "fadiga", titulo: t("joints.fatigue"), conteudo: <DiagramaDeFadiga r={r} /> },
    { id: "sensibilidade", titulo: t("joints.sensitivity"), conteudo: <Sensibilidade junta={junta} /> },
    { id: "capacidade", titulo: t("joints.capacity"), conteudo: <Capacidade junta={junta} /> },
    { id: "dimensionamento", titulo: t("joints.sizing"), conteudo: <Dimensionamento junta={junta} aplicar={aplicar} /> },
    { id: "memorial", titulo: t("joints.memorial"), conteudo: <Memorial r={r} junta={junta} /> },
  ]
}
