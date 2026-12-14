import { useId } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { useBiblioteca } from "@/modules/plataforma/bibliotecas/consultas"
import { Grupo } from "@/modules/plataforma/TelaDeCalculo"
import { campo, Escolha, Numero, Texto, objeto, TabelaProjeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useQuery } from "@tanstack/react-query"
import { useEstacao } from "@/stores/workspace"

import type { Entrada, FerramentaAnalise } from "./repasse"

export type Mudanca = (chave: string, valor: unknown) => void
export const num = (v: unknown): number | null => typeof v === "number" ? v : null
export const txt = (v: unknown): string => typeof v === "string" ? v : ""
const grade = "grid gap-2"
const lista = (values: string[]): [string, string][] => values.map((v) => [v, v])

export const padroes: Record<FerramentaAnalise, Entrada> = {
  analise_estatica: { sigma_x_MPa: 80, sigma_y_MPa: 20, tau_xy_MPa: 30, Sy_MPa: 250, Sut_MPa: 400 },
  circulo_mohr: { estado: "plano", sigma_x_MPa: 80, sigma_y_MPa: 20, tau_xy_MPa: 30,
    sigma_z_MPa: 0, tau_xz_MPa: 0, tau_yz_MPa: 0, theta: 0, normal: [1, 0, 0] },
  analise_fadiga: { modelo: "norton", material: "aco", Sut_MPa: 550, Sy_MPa: 350, carga: "flexao",
    geometria: "diametro", diametro_mm: 25, altura_mm: 50, largura_mm: 25, aba_mm: 8, x_mm: 12, area_mm2: 100, eixo: "x",
    acabamento: "usinado_ou_estirado_a_frio", temperatura: 20, unidade_temperatura: "c", confiabilidade: 99,
    entalhe: "sem", Kt: 1.5, q: .8, a_neuber_in: .01, raio_in: .04,
    sigma_a_nominal_MPa: 100, sigma_m_MPa: 50, fator_minimo: 1.5, vida_requerida: 0 },
  analise_sensibilidade: { modelo_id: "seguranca_vm", variacao: 10, amostras: 3000, semente: 42 },
}

function Material({ entrada, mudar, fadiga = false }: { entrada: Entrada; mudar: Mudanca; fadiga?: boolean }) {
  const { t } = useTranslation()
  const biblioteca = useBiblioteca<Projetos["CatalogoPublico"]>("catalogs/materials")
  const projeto = useEstacao((s) => s.projetoId)
  const materiais = useQuery({
    queryKey: ["materiais-do-projeto", projeto], enabled: !!projeto,
    queryFn: () => pedido<Projetos["MateriaisDoProjeto"]>("/api/v1/projects/" + projeto + "/project-materials", "GET"),
  })
  return <Grupo titulo={t("analysis.material")}>
    <div className={grade}>
      {biblioteca.data && <Escolha nome="analysis.materialCatalog" valor={txt(entrada[fadiga ? "nome_material" : "material"])}
        opcoes={[["", t("analysis.manual")], ...lista(biblioteca.data.itens.map((v) => v.nome))]} mudar={(nome) => {
          const m = biblioteca.data.itens.find((v) => v.nome === nome)
          mudar(fadiga ? "nome_material" : "material", nome)
          if (m) for (const k of ["Sy_MPa", "Sut_MPa"]) {
            const v = Number(m.dados[k])
            if (Number.isFinite(v) && v > 0) mudar(k, v)
          }
        }} />}
      {!!materiais.data?.materiais.length && <Escolha nome="library.materialRecords" valor=""
        opcoes={[["", t("machines.select")], ...materiais.data.materiais.map((m): [string, string] => [m.id, m.nome])]}
        mudar={(id) => {
          const m = materiais.data.materiais.find((x) => x.id === id)
          if (!m) return
          mudar(fadiga ? "nome_material" : "material", m.nome)
          const p = objeto(m.propriedades)
          for (const k of ["Sy_MPa", "Sut_MPa"]) {
            const v = Number(p[k])
            if (Number.isFinite(v) && v > 0) mudar(k, v)
          }
        }} />}
      {fadiga && <Escolha nome="analysis.materialFamily" valor={txt(entrada.material)} mudar={(v) => mudar("material", v)}
        opcoes={[["aco", "analysis.steel"], ["ferro", "analysis.iron"], ["aluminio", "analysis.aluminium"], ["cobre", "analysis.copper"]]
          .map(([k, n]) => [k!, t(n!)])} />}
      <Numero nome="Sy (MPa)" valor={num(entrada.Sy_MPa)} mudar={(v) => mudar("Sy_MPa", v)} minimo={.001} />
      <Numero nome="Sut (MPa)" valor={num(entrada.Sut_MPa)} mudar={(v) => mudar("Sut_MPa", v)} minimo={.001} />
    </div>
  </Grupo>
}

const estados: [string, string][] = [["plano", "analysis.plane"], ["espacial", "analysis.spatial"]]
export function Tensoes({ entrada, mudar, mohr }: { entrada: Entrada; mudar: Mudanca; mohr: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const espacial = entrada.estado === "espacial"
  const campos = [["sigma_x_MPa", "σx"], ["sigma_y_MPa", "σy"], ["tau_xy_MPa", "τxy"],
    ...(espacial ? [["sigma_z_MPa", "σz"], ["tau_xz_MPa", "τxz"], ["tau_yz_MPa", "τyz"]] : [])]
  const normal = Array.isArray(entrada.normal) ? entrada.normal : [1, 0, 0]
  return <>
    {mohr && <div className="border-b border-line px-3 py-2"><Escolha nome="analysis.stressState" valor={txt(entrada.estado)}
      mudar={(v) => mudar("estado", v)} opcoes={estados.map(([k, n]) => [k, t(n)])} /></div>}
    <Grupo titulo={t("analysis.stresses")}>
      <div className={grade}>
        {campos.map(([k, nome]) => <Numero key={k} nome={nome + " (MPa)"} valor={num(entrada[k!])} mudar={(v) => mudar(k!, v)} />)}
      </div>
      {mohr && !espacial && <div className="mt-3 space-y-2">
        <Numero nome="analysis.angle" valor={num(entrada.theta)} mudar={(x) => mudar("theta", x)} minimo={-180} maximo={180} />
        <input aria-label={t("analysis.rotate")} className="w-full" id={id} type="range" min={-180} max={180}
          value={num(entrada.theta) ?? 0} onChange={(e) => mudar("theta", e.currentTarget.valueAsNumber)} />
      </div>}
    </Grupo>
    {!mohr && <Material entrada={entrada} mudar={mudar} />}
    {mohr && espacial && <Grupo titulo={t("analysis.planeNormal")}>
      <div className={grade}>
        {["nx", "ny", "nz"].map((n, i) => <Numero key={n} nome={n} valor={num(normal[i])}
          mudar={(v) => mudar("normal", normal.map((x, j) => j === i ? v : x))} />)}
      </div>
    </Grupo>}
    {mohr && <Grupo titulo={t("analysis.optionalCriteria")}>
      <div className={grade}>{["Sy_MPa", "Sut_MPa", "Suc_MPa"].map((c) => <Numero key={c} nome={c.split("_")[0] + " (MPa)"}
        valor={num(entrada[c])} mudar={(v) => mudar(c, v)} minimo={.001} />)}</div>
    </Grupo>}
  </>
}

const geometrias: [string, string, string[]][] = [
  ["diametro", "equivalentDiameter", ["diametro_mm"]], ["rotativo", "rotating", ["diametro_mm"]],
  ["nao_rotativo", "nonRotating", ["diametro_mm"]], ["retangulo", "rectangle", ["altura_mm", "largura_mm"]],
  ["perfil_i", "iSection", ["altura_mm", "largura_mm", "aba_mm"]],
  ["canal", "channel", ["altura_mm", "largura_mm", "aba_mm", "x_mm"]], ["area", "area95", ["area_mm2"]],
]
export function Fadiga({ entrada, mudar }: { entrada: Entrada; mudar: Mudanca }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const bloqueio = useMotivoDoModulo("metalica")
  const escolha = (k: string, ids: string[]) => <Escolha key={k} nome={"analysis." + k} valor={txt(entrada[k])}
    opcoes={ids.map((id) => [id, t("analysis." + id)])} mudar={(v) => mudar(k, v)} />
  const campoNumero = (k: string, minimo?: number) => <Numero key={k} nome={"analysis." + k} valor={num(entrada[k])}
    mudar={(v) => mudar(k, v)} minimo={minimo} />
  const geometria = geometrias.find(([k]) => k === entrada.geometria)
  return <>
    <div className="border-b border-line px-3 py-2">
      <Botao disabled={!!bloqueio} title={bloqueio ?? undefined} onClick={() => irPara("ferramenta:metalica/fadiga_estrutural")}>{t("analysis.structuralFatigue")}</Botao>
    </div>
    <Material entrada={entrada} mudar={mudar} fadiga />
    <Grupo titulo={t("analysis.marin")}>
      <div className={grade}>
        {escolha("modelo", ["norton", "shigley"])}
        {escolha("carga", ["flexao", "axial", "torcao", "torcao_von_mises"])}
        {entrada.carga !== "axial" && <>
          <Escolha nome="analysis.geometry" valor={txt(entrada.geometria)} mudar={(v) => mudar("geometria", v)}
            opcoes={geometrias.map(([k, label]) => [k, t("analysis." + label)])} />
          {geometria?.[2].map((k) => campoNumero(k, .001))}
          {(entrada.geometria === "perfil_i" || entrada.geometria === "canal") && <Escolha nome="analysis.axis"
            valor={txt(entrada.eixo)} mudar={(v) => mudar("eixo", v)} opcoes={lista(["x", "y"])} />}
        </>}
        {escolha("acabamento", ["retificado", "usinado_ou_estirado_a_frio", "laminado_a_quente", "forjado"])}
        {campoNumero("superficie_informada", .001)}
        {campoNumero("temperatura")}
        <Escolha nome="analysis.temperatureUnit" valor={txt(entrada.unidade_temperatura)}
          mudar={(v) => mudar("unidade_temperatura", v)} opcoes={[["c", "°C"], ["f", "°F"]]} />
        <Escolha nome="analysis.reliability" valor={String(entrada.confiabilidade)} mudar={(v) => mudar("confiabilidade", Number(v))}
          opcoes={lista(["50", "90", "95", "99", "99.9", "99.99", "99.999", "99.9999"])} />
      </div>
    </Grupo>
    <Grupo titulo={t("analysis.notchAndLoading")}>
      <div className={grade}>
        {escolha("entalhe", ["sem", "manual", "neuber"])}
        {entrada.entalhe !== "sem" && campoNumero("Kt", 1)}
        {entrada.entalhe === "manual" && campoNumero("q", 0)}
        {entrada.entalhe === "neuber" && ["a_neuber_in", "raio_in"].map((k) => campoNumero(k, 0))}
        {campoNumero("sigma_a_nominal_MPa", 0)}{campoNumero("sigma_m_MPa")}
        {campoNumero("fator_minimo", .01)}{campoNumero("vida_requerida", 0)}
        <Texto nome="analysis.reportProject" valor={txt(entrada.projeto)} mudar={(v) => mudar("projeto", v)} />
        <Texto nome="analysis.reportAuthor" valor={txt(entrada.responsavel)} mudar={(v) => mudar("responsavel", v)} />
      </div>
    </Grupo>
  </>
}

export function Sensibilidade({ entrada, mudar, modelos, origens, origem, selecionar, trocarModelo }: {
  entrada: Entrada; mudar: Mudanca; modelos: Projetos["ModeloSensibilidade"][]; origens: Projetos["OrigemSensibilidade"][];
  origem?: string; selecionar: (v: string) => void; trocarModelo: (v: string) => void
}) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const bloqueio = useMotivoDoModulo("calculo")
  const modelo = modelos.find((m) => m.id === entrada.modelo_id)
  const maior = modelo?.melhor_quando === "maior"
  const criterio = { ativo: true, operador: maior ? ">=" : "<=", limite: maior ? 1.5 : 1, ...objeto(entrada.criterio) }
  const mudarCriterio = (k: string, v: unknown) => mudar("criterio", { ...criterio, [k]: v })
  return <>
    <div className="border-b border-line px-3 py-2">
      <Botao disabled={!!bloqueio} title={bloqueio ?? undefined} onClick={() => { irPara("formula"); const e = useEstacao.getState(); if (e.abaAtiva) e.definirModo(e.abaAtiva, "Exploração") }}>
        {t("analysis.exploreFormula")}
      </Botao>
    </div>
    <Grupo titulo={t("analysis.responseModel")}>
      <div className={grade}>
        <Escolha nome="analysis.responseModel" valor={txt(entrada.modelo_id)} mudar={trocarModelo}
          opcoes={modelos.map((m) => [m.id, m.titulo])} />
        {!!origens.length && <Escolha nome="analysis.startRecord" valor={origem ?? ""} mudar={selecionar}
          opcoes={[["", t("analysis.manual")], ...origens.map((r): [string, string] => [r.id, r.titulo])]} />}
      </div>
      {modelo && <p className="mt-2 text-muted">{modelo.descricao} · {modelo.equacao}</p>}
    </Grupo>
    {modelo && <Grupo titulo={t("analysis.sampling")}>
      <div className={grade}>
        {["variacao", "amostras", "semente"].map((k) => <Numero key={k} nome={"analysis." + k} valor={num(entrada[k])}
          mudar={(v) => mudar(k, v)} passo={k === "variacao" ? "any" : 1} />)}
      </div>
    </Grupo>}
    <Grupo titulo={t("analysis.acceptance")}>
      <label className="mb-2 flex gap-2"><input type="checkbox" checked={criterio.ativo === true}
        onChange={(e) => mudarCriterio("ativo", e.currentTarget.checked)} />{t("analysis.assessFailure")}</label>
      {criterio.ativo === true && <div className={grade}>
        <Escolha nome="analysis.operator" valor={txt(criterio.operador)} mudar={(v) => mudarCriterio("operador", v)}
          opcoes={[["<=", "≤"], [">=", "≥"]]} />
        <Numero nome="analysis.limit" valor={num(criterio.limite)} mudar={(v) => mudarCriterio("limite", v)} />
      </div>}
    </Grupo>
  </>
}

/** As variáveis do modelo com o valor nominal e a incerteza: larga demais para o painel, vai embaixo. */
export function Incertezas({ entrada, mudar, modelo }: { entrada: Entrada; mudar: Mudanca; modelo: Projetos["ModeloSensibilidade"] }) {
  const { t } = useTranslation()
  const nominais = objeto(entrada.nominais), incertezas = objeto(entrada.incertezas)
  return <TabelaProjeto colunas={["analysis.variable", "analysis.nominal", "analysis.unit", "analysis.uncertainty", "analysis.distribution"]}
        linhas={modelo.entradas.map((v) => {
          const config = { incerteza_percentual: 10, distribuicao: "Uniforme", ...objeto(incertezas[v.chave]) }
          const set = (c: string, valor: unknown) => mudar("incertezas", { ...incertezas, [v.chave]: { ...config, [c]: valor } })
          return [
            v.rotulo,
            <input key="nominal" className={campo + " min-w-20"} type="number" aria-label={v.rotulo}
              min={v.minimo ?? undefined} max={v.maximo ?? undefined} step="any"
              value={(Object.hasOwn(nominais, v.chave) ? num(nominais[v.chave]) : v.padrao) ?? ""}
              onChange={(e) => mudar("nominais", { ...nominais, [v.chave]: Number.isFinite(e.currentTarget.valueAsNumber)
                ? e.currentTarget.valueAsNumber : null })} />,
            v.unidade,
            <input key="uncertainty" className={campo + " min-w-20"} type="number" min="0" max="90" step=".5"
              aria-label={t("analysis.uncertainty") + " · " + v.rotulo} value={num(config.incerteza_percentual) ?? ""}
              onChange={(e) => set("incerteza_percentual", Number.isFinite(e.currentTarget.valueAsNumber) ? e.currentTarget.valueAsNumber : null)} />,
            <select key="distribution" className={campo} aria-label={t("analysis.distribution") + " · " + v.rotulo}
              value={txt(config.distribuicao)} onChange={(e) => set("distribuicao", e.currentTarget.value)}>
              {["Uniforme", "Normal", "Triangular"].map((o) => <option key={o} value={o}>{t("analysis." + o)}</option>)}
            </select>,
          ]
        })} />
}
