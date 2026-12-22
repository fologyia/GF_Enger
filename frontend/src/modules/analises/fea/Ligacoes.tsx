/** Ligação com a Análise de fadiga e as Juntas aparafusadas: o estudo manda o ponto crítico e os parafusos, e o resultado da fadiga volta ao parecer. */
import { useMutation, useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { create } from "zustand"

import { Botao } from "@/components/ui"
import { abrirAnalise } from "@/modules/analises/repasse"
import { abrirJunta } from "@/modules/maquinas/juntas/repasse"
import { ErroProjeto, TabelaProjeto, Texto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { numero, rota, type Escopo, type Estudo, type FadigaDoSolid, type Gravado, type ResultadoDaRodada } from "./modelo"

type PontoParaFadiga = Projetos["PontoParaFadiga"]
type Ligacoes = Projetos["LigacoesDoEstudo"]
type FadigaDoEstudo = Projetos["FadigaDoEstudo"]

/** O estudo da tela e o documento gravado dele, publicados pela barra do documento. Ficam aqui para a tela voltar
 * como estava depois de ir à Análise de fadiga ou às Juntas. */
export const useEstudoAberto = create<{ projeto: string | null; doc: Gravado | null; alterado: boolean; como: string; estudo: Estudo | null }>(
  () => ({ projeto: null, doc: null, alterado: false, como: "", estudo: null }))

const MODULO = "Resultados do SolidWorks"
// A mesma tolerância do servidor: 1 % ou 0,5 MPa.
const perto = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01 * Math.max(Math.abs(a), Math.abs(b)), 0.5)
const mesmoPonto = (f: { sigma_a_MPa: number; sigma_m_MPa: number }, p: PontoParaFadiga) => perto(f.sigma_a_MPa, p.sigma_a_MPa) && perto(f.sigma_m_MPa, p.sigma_m_MPa)
const arredondar = (v: number) => Math.round(v * 10) / 10

function useLigacoes() {
  const projeto = useEstacao((s) => s.projetoId)
  const doc = useEstudoAberto((s) => s.doc)
  return useQuery({
    queryKey: ["ligacoes-fea", projeto, doc?.documento.id], enabled: !!projeto && !!doc, refetchOnWindowFocus: true,
    queryFn: () => pedido<Ligacoes>(`${rota}/projects/${projeto}/${doc!.documento.id}/links`, "GET"),
  })
}

/** O registro da versão gravada: a análise que partir daqui cita ele, e o resultado volta para o estudo. */
async function registroDoEstudo(doc: Gravado | null, alterado: boolean): Promise<string | undefined> {
  if (!doc || alterado) return undefined
  return (await registrarDocumento(doc.documento.id, doc.documento.versao))[0]?.id
}

function Ponto({ p }: { p: PontoParaFadiga }) {
  const { t } = useTranslation()
  return <span className="min-w-0">
    <b className="font-medium">{p.peca || t("fea.links.study")}</b> · {t("fea.links.node", { no: p.no })} · {p.metodo === "ciclo" ? `${p.pico} → ${p.alivio}`
      : p.metodo === "evento" ? p.evento : t("fea.links.pulsating")}
    <span className="block tabular-nums">σa {numero(p.sigma_a_MPa, 1)} · σm {numero(p.sigma_m_MPa, 1)} · σmáx {numero(p.sigma_max_MPa, 1)} MPa</span>
    {p.escoa && <span className="block text-warn">{t("fea.links.yields")}</span>}
    {!p.Sut_MPa && <span className="block text-warn">{t("fea.links.noSut")}</span>}
  </span>
}

/** No grupo do escopo: o ponto de cada peça, o envio à Análise de fadiga e as análises que voltaram. */
export function FadigaDoEscopo({ e, r, trocar, travado }: {
  e: Escopo; r: ResultadoDaRodada | undefined; trocar: (novo: Partial<Escopo>) => void; travado: boolean
}) {
  const { t } = useTranslation()
  const { doc, alterado } = useEstudoAberto()
  const ligacoes = useLigacoes()
  const pontos = r?.para_fadiga ?? []
  const enviar = useMutation({
    mutationFn: async (p: PontoParaFadiga) => {
      const origem = await registroDoEstudo(doc, alterado)
      abrirAnalise("analise_fadiga", {
        sigma_a_nominal_MPa: arredondar(p.sigma_a_MPa), sigma_m_MPa: arredondar(p.sigma_m_MPa), entalhe: "sem",
        ...(p.Sut_MPa ? { Sut_MPa: p.Sut_MPa } : {}), ...(p.Sy_MPa ? { Sy_MPa: p.Sy_MPa } : {}),
        nome_material: p.material, projeto: [e.peca, p.peca].filter(Boolean).join(" · "),
      }, origem)
    },
  })
  const lig = e.fadiga_ligada
  const usar = (f: FadigaDoEstudo, p: PontoParaFadiga) => trocar({
    fadiga_ligada: { documento_id: f.documento_id, versao: f.versao, nome: f.nome, rodada: r?.chave ?? "", peca: p.peca, status: f.status,
      sigma_a_MPa: f.sigma_a_MPa, sigma_m_MPa: f.sigma_m_MPa, fator: f.fator ?? null, vida: f.vida },
  })
  const atual = lig && pontos.find((p) => p.peca === lig.peca)
  return <section className="space-y-2 rounded border border-line p-2" aria-label={t("fea.links.fatigue")}>
    <h4 className="font-medium">{t("fea.links.fatigue")}</h4>
    <p className="text-muted">{t("fea.links.fatigueHelp")}</p>
    {lig && <div className="space-y-1">
      <p><b className="font-medium">{t("fea.links.inUse")}</b> “{lig.nome}” ({t("fea.links.version", { v: lig.versao })}){lig.peca && ` · ${lig.peca}`}: {lig.status}
        {lig.fator != null && `, n = ${numero(lig.fator, 2)}`}</p>
      {(!atual || !mesmoPonto(lig, atual)) && <p className="text-warn">{t("fea.links.changed")}</p>}
      <Botao disabled={travado} onClick={() => trocar({ fadiga_ligada: null })}>{t("fea.links.unlink")}</Botao>
    </div>}
    {!pontos.length && <p className="text-muted">{t("fea.links.noPoint")}</p>}
    <ul className="space-y-1.5">{pontos.map((p) => <li key={p.peca} className="flex items-start justify-between gap-2">
      <Ponto p={p} />
      <Botao disabled={enviar.isPending} onClick={() => enviar.mutate(p)}>{t("fea.links.sendFatigue")}</Botao>
    </li>)}</ul>
    {(!doc || alterado) && pontos.length > 0 && <p className="text-muted">{t("fea.links.saveFirst")}</p>}
    <ErroProjeto erro={enviar.error ?? ligacoes.error} />
    {!!ligacoes.data?.fadiga.length && <div className="space-y-1">
      <h5 className="text-muted">{t("fea.links.returned")}</h5>
      <ul className="space-y-1.5">{ligacoes.data.fadiga.map((f) => {
        const p = pontos.find((x) => mesmoPonto(f, x))
        const emUso = lig?.documento_id === f.documento_id && lig.versao === f.versao
        return <li key={f.documento_id} className="flex items-start justify-between gap-2">
          <span className="min-w-0"><b className="font-medium">{f.nome}</b> · {f.status}{f.fator != null && `, n = ${numero(f.fator, 2)}`}
            <span className="block text-muted">{f.vida} · {t("fea.links.fromVersion", { v: f.versao_do_estudo })}</span>
            {!p && <span className="block text-warn">{t("fea.links.otherPoint")}</span>}</span>
          {emUso ? <span className="whitespace-nowrap text-ok">{t("fea.links.used")}</span>
            : <Botao disabled={!p || travado} onClick={() => p && usar(f, p)}>{t("fea.links.use")}</Botao>}
        </li>
      })}</ul>
    </div>}
  </section>
}

/** A comparação com a vida exigida. Com ressalva sem justificativa, ela ainda não aprova. */
export function EstadoDaFadiga({ f, justificada }: { f: FadigaDoSolid; justificada: boolean }) {
  const { t } = useTranslation()
  if (f.status === "PASS" && f.ressalvas?.length && !justificada) return <span className="text-warn">{t("fea.fat.passWithCaveats")}</span>
  return <span className={f.status === "PASS" ? "text-ok" : f.status === "FAIL" ? "text-err" : "text-warn"}>{t(`fea.status.${f.status}`)}</span>
}

/** O que o estudo de fadiga do SolidWorks deu e as ressalvas dele, com o campo para justificá-las. */
export function FadigaDoSolidNoEscopo({ e, r, trocar }: { e: Escopo; r: ResultadoDaRodada | undefined; trocar: (novo: Partial<Escopo>) => void }) {
  const { t } = useTranslation()
  const lidas = r?.fadigas ?? []
  if (!lidas.length) return <p className="text-muted">{t("fea.fat.none")}</p>
  const ressalvas = [...new Set(lidas.flatMap((f) => f.ressalvas ?? []).map((x) => x.texto))]
  return <section className="space-y-2 rounded border border-line p-2" aria-label={t("fea.fat.title")}>
    <h4 className="font-medium">{t("fea.fat.title")}</h4>
    {lidas.map((f) => <p key={f.estudo}><b className="font-medium">{f.estudo}</b> · <EstadoDaFadiga f={f} justificada={!!e.justificativa_da_fadiga?.trim()} /><span className="block text-muted">{f.substituicao}</span></p>)}
    {ressalvas.length > 0 && <ul className="list-disc space-y-1 pl-4">{ressalvas.map((x) => <li key={x} className="text-warn">{x}</li>)}</ul>}
    {(ressalvas.length > 0 || e.justificativa_da_fadiga) && <div data-alvo="justificativa_da_fadiga">
      <Texto longo nome="fea.fat.why" valor={e.justificativa_da_fadiga} mudar={(v) => trocar({ justificativa_da_fadiga: v })} /></div>}
  </section>
}

/** Na aba das forças: cada parafuso do estudo vai às Juntas aparafusadas com um caso de carga por etapa. */
export function ParafusosParaJuntas({ r }: { r: ResultadoDaRodada }) {
  const { t } = useTranslation()
  const { doc, alterado } = useEstudoAberto()
  const ligacoes = useLigacoes()
  const parafusos = r.para_juntas ?? []
  if (!parafusos.length) return null
  const kN = (v: number) => numero(v / 1000, 2)
  const enviar = (c: (typeof parafusos)[number]) => abrirJunta({
    nome: `${c.nome} · ${doc?.documento.nome || t("fea.defaultName")}`, parafuso: c.nome, diametro_mm: c.diametro_mm ?? null,
    cargas: c.casos.map((x) => ({
      nome: x.etapa != null ? `${t("fea.step")} ${x.etapa}` : t("fea.links.study"),
      Fx_N: x.cortante_N, Fy_N: 0, Fz_N: x.axial_N, Mx_Nmm: 0, My_Nmm: 0, Mz_Nmm: 0, ponto_x_mm: 0, ponto_y_mm: 0, ponto_z_mm: 0,
      origem: {
        modulo: MODULO, documento_id: doc && !alterado ? doc.documento.id : "", versao: doc && !alterado ? doc.documento.versao : null,
        elemento: c.nome, combinacao: x.etapa != null ? `${t("fea.step")} ${x.etapa}` : "",
        sistema_de_eixos: t("fea.links.boltAxes"), sinal: t("fea.links.boltSign"), ponto_de_referencia: t("fea.links.boltPoint"),
      },
    })),
  })
  const versao = doc?.documento.versao
  return <section className="space-y-2" aria-label={t("fea.links.joints")}>
    <h3 className="font-medium">{t("fea.links.joints")}</h3>
    <p className="text-muted">{t("fea.links.jointsHelp")}</p>
    <TabelaProjeto colunas={["fea.col.connector", "Ø (mm)", "fea.links.cases", "fea.links.maxAxial", "fea.links.maxShear", "fea.links.maxBending", ""]}
      linhas={parafusos.map((c) => [c.nome, numero(c.diametro_mm, 0), c.casos.length, kN(Math.max(...c.casos.map((x) => Math.abs(x.axial_N)))),
        kN(Math.max(...c.casos.map((x) => Math.abs(x.cortante_N)))), numero(Math.max(...c.casos.map((x) => Math.abs(x.fletor_Nm))), 1),
        <Botao key="b" onClick={() => enviar(c)}>{t("fea.links.sendJoint")}</Botao>])} />
    {(!doc || alterado) && <p className="text-muted">{t("fea.links.saveFirstJoint")}</p>}
    <ErroProjeto erro={ligacoes.error} />
    {!!ligacoes.data?.juntas.length && <TabelaProjeto colunas={["fea.links.joint", "fea.col.connector", "fea.links.conclusion", "fea.links.studyVersion"]}
      linhas={ligacoes.data.juntas.map((j) => [j.nome, j.conectores.join(", "), j.conclusao || "—",
        <span key="v" className={j.versao_do_estudo !== versao ? "text-warn" : undefined}>
          {j.versao_do_estudo ?? "—"}{j.versao_do_estudo !== versao && ` · ${t("fea.links.oldVersion")}`}</span>])} />}
  </section>
}
