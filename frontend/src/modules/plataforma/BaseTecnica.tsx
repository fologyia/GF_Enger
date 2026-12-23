import { lazy, Suspense, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { useEstacao } from "@/stores/workspace"
import { baixarEmissao } from "@/services/api"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { useMutation } from "@tanstack/react-query"

import { MolduraDoProjeto } from "./MolduraDoProjeto"
import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, linhas, Numero, objeto, PaineisProjeto, TabelaProjeto, Texto, texto } from "./ProjetoUI"
import { rota, useDadosTecnicos, useEdicaoProjeto, type Projetos } from "./projeto-consultas"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))
const clientes = ["nenhum", "anglo"] as const

export function CentroDaBaseTecnica() {
  const id = useEstacao((s) => s.projetoId)
  const { base: consulta } = useDadosTecnicos(id)
  return <MolduraDoProjeto titulo="project.basis" ajuda="projectPage.basisHelp">{() => <>
    {id && consulta.data ? <PaineisProjeto key={id} paineis={[
      ["project.basis", <FormularioDaBase key={consulta.data.documento?.versao ?? 0} id={id} dados={consulta.data} />],
      ["project.anglo", <ConsultaAnglo id={id} dados={consulta.data.anglo} />],
    ]} /> : <EsperaProjeto id={id} erro={consulta.error} />}
  </>}</MolduraDoProjeto>
}

function FormularioDaBase({ id, dados }: { id: string; dados: Projetos["VisaoDaBase"] }) {
  const { t } = useTranslation()
  const [base, setBase] = useState(dados.base ?? dados.padroes.nenhum!)
  const edicao = useEdicaoProjeto(id, "base-tecnica")
  const versao = dados.documento?.versao ?? 0
  const baixarWord = useMutation({
    mutationFn: () => baixarEmissao(rota(id, "design-basis/report/docx")),
    onSuccess: (arquivo) => baixarArquivo(arquivo, "base-tecnica.docx"),
  })
  const vento = (campos: Partial<Projetos["VentoDoProjeto"]>) => setBase({ ...base, vento: { ...base.vento, ...campos } })
  const opcoes = (grupo: string): [string, string][] => (dados.opcoes[grupo] ?? []).map((x) => [x, x])
  return <div className="space-y-4">
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      edicao.mutate({ subrota: "design-basis", metodo: "PUT", corpo: { versao, base } })
    }}>
      <div className={grade}>
        <Escolha nome="project.clientCriterion" valor={base.cliente}
          opcoes={clientes.map((x) => [x, t(`project.client.${x}`)])}
          mudar={(cliente) => setBase(dados.padroes[cliente] ?? base)} />
        <Texto nome="project.location" valor={base.local} mudar={(local) => setBase({ ...base, local })} />
        <Escolha nome="project.structure" opcoes={opcoes("estruturas")} valor={base.tipo_de_estrutura}
          mudar={(tipo_de_estrutura) => setBase({ ...base, tipo_de_estrutura })} />
        <Numero nome="project.v0" valor={base.vento.v0_m_s} mudar={(v0_m_s) => vento({ v0_m_s: v0_m_s ?? undefined })}
          minimo={10} maximo={70} necessario />
        <Numero nome="project.s1" valor={base.vento.s1} mudar={(s1) => vento({ s1: s1 ?? undefined })}
          minimo={0.5} maximo={2} necessario />
        <Escolha nome="project.terrain" opcoes={opcoes("terreno")} valor={base.vento.categoria}
          mudar={(categoria) => vento({ categoria })} />
        <Escolha nome="project.s3Group" opcoes={opcoes("grupos")} valor={base.vento.grupo_s3}
          mudar={(grupo_s3) => vento({ grupo_s3 })} />
        {base.vento.grupo_s3 === "cliente" && <Numero nome="project.s3Client" valor={base.vento.s3_cliente}
          mudar={(s3_cliente) => vento({ s3_cliente })} minimo={0.5} maximo={1.5} necessario />}
        <Escolha nome="project.liveLoadLocation" opcoes={opcoes("sobrecargas")} valor={base.sobrecarga_local}
          mudar={(sobrecarga_local) => {
            const tabela = linhas(dados.anglo.sobrecargas).find((x) => x.local === sobrecarga_local)
            setBase({ ...base, sobrecarga_local, sobrecarga_kN_m2: Number(tabela?.valor_kN_m2 ?? base.sobrecarga_kN_m2) })
          }} />
        <Numero nome="project.liveLoad" valor={base.sobrecarga_kN_m2} minimo={0} necessario
          mudar={(sobrecarga_kN_m2) => setBase({ ...base, sobrecarga_kN_m2: sobrecarga_kN_m2 ?? 0 })} />
        <Escolha nome="project.exposure" opcoes={opcoes("agressividade")} valor={base.classe_de_agressividade}
          mudar={(classe_de_agressividade) => setBase({ ...base, classe_de_agressividade })} />
        <Numero nome="project.vida_util_anos" valor={base.vida_util_anos} minimo={1} maximo={500}
          mudar={(vida_util_anos) => setBase({ ...base, vida_util_anos })} />
        <Texto nome="project.observacoes" longo valor={base.observacoes} mudar={(observacoes) => setBase({ ...base, observacoes })} />
      </div>
      <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t("project.saveBasis")}</Botao>
      <ErroProjeto erro={edicao.error} />
    </form>
    {dados.resumo && <Caixa nome="project.basisSummary">
      <Botao disabled={baixarWord.isPending} onClick={() => baixarWord.mutate()}>{t("docs.separate")}</Botao>
      <ErroProjeto erro={baixarWord.error} />
      <p>{texto(dados.resumo.vento)}</p>
      <p>q₁₀ = {Number(dados.resumo.q_kN_m2).toFixed(3)} kN/m² · δ ≤ H/{texto(dados.resumo.divisor)} · {texto(dados.resumo.referencia)}</p>
      {Array.isArray(dados.resumo.avisos) && dados.resumo.avisos.map((x) => <p key={texto(x)} className="text-warn">{texto(x)}</p>)}
      <div className="grid gap-3 lg:grid-cols-2">
        {dados.cena && <div className="h-[320px] min-w-0">
          <Suspense fallback={<p role="status" className="text-muted">{t("scene.exampleLoading")}</p>}>
            <Cena3D dados={dados.cena as Parameters<typeof Cena3D>[0]["dados"]} />
          </Suspense>
        </div>}
        {dados.curvas?.length && <Curvas curvas={dados.curvas} />}
      </div>
    </Caixa>}
  </div>
}

function Curvas({ curvas }: { curvas: Projetos["CurvaDeVento"][] }) {
  const { t } = useTranslation()
  const pico = Math.max(...curvas.flatMap((c) => c.valores_kN_m2), 1e-6) * 1.05
  const cores = ["#4691d3", "#bb6c28", "#3c9b7c"]
  return <figure className="min-w-0">
    <figcaption className="font-medium">{t("project.windCurve")}</figcaption>
    <svg viewBox="0 0 360 240" role="img" aria-label={t("project.windCurve")} className="w-full max-w-md">
      {[0, 10, 20, 30, 40].map((n) => <g key={n}>
        <text x={32} y={216 - n * 4.65} textAnchor="end" fill="currentColor" fontSize="10">{n}</text>
        <line x1={40} x2={338} y1={213 - n * 4.65} y2={213 - n * 4.65} stroke="currentColor" opacity=".15" />
      </g>)}
      <text x={5} y={17} fill="currentColor" fontSize="11">z (m)</text>
      <text x={285} y={234} fill="currentColor" fontSize="11">q (kN/m²)</text>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} x={40 + 280 * f} y={226}
        textAnchor="middle" fill="currentColor" fontSize="10">{(f * pico).toFixed(2)}</text>)}
      {curvas.map((c, i) => <polyline key={c.classe} fill="none" stroke={cores[i]} strokeWidth={2}
        points={c.valores_kN_m2.map((q, z) => `${40 + 280 * q / pico},${213 - z * 4.65}`).join(" ")} />)}
    </svg>
    <p>{curvas.map((c, i) => <span key={c.classe} className="mr-3" style={{ color: cores[i] }}>● {c.classe}</span>)}</p>
  </figure>
}

function ConsultaAnglo({ id, dados }: { id: string; dados: Record<string, unknown> }) {
  const { t } = useTranslation()
  const [estrutura, setEstrutura] = useState<number | null>(13)
  const [equipamento, setEquipamento] = useState<number | null>(10)
  const [rpm, setRpm] = useState<number | null>(null)
  const edicao = useEdicaoProjeto(id, "vibracao-anglo")
  return <div className="space-y-3">
    <p className="font-medium">{texto(dados.referencia)}</p>
    <Caixa nome="project.liveLoad">
      <TabelaProjeto colunas={["project.location", "project.value", "project.details"]}
        linhas={linhas(dados.sobrecargas).map((x) => [texto(x.local), texto(x.valor_kN_m2), texto(x.nota)])} />
    </Caixa>
    <Caixa nome="project.displacement">
      <TabelaProjeto colunas={["project.category", "project.name", "project.limit"]}
        linhas={linhas(dados.deslocamentos).map((x) => [texto(x.tabela), texto(x.elemento), texto(x.limite)])} />
    </Caixa>
    {["espessuras_minimas_mm", "diametros_minimos", "chumbadores", "ligacoes", "escadas", "materiais", "impactos",
      "combinacoes", "conflitos"].map((chave) => {
      const grupo = dados[chave]
      const pares = Array.isArray(grupo) ? grupo.map((x, i) => Array.isArray(x) ? x : [i + 1, x]) : Object.entries(objeto(grupo))
      return <details key={chave} className="rounded border border-line bg-panel p-2">
        <summary className="cursor-pointer font-medium">{t(`project.anglo.${chave}`)}</summary>
        <TabelaProjeto colunas={["project.name", "project.value"]} linhas={pares.map(([nome, valor]) => [
          t(`project.anglo.${texto(nome)}`, { defaultValue: texto(nome) }),
          Array.isArray(valor) ? valor.map(texto).join(" · ") : texto(valor),
        ])} />
      </details>
    })}
    <Caixa nome="project.vibration">
      <form className="space-y-2" onSubmit={(e) => {
        e.preventDefault()
        edicao.mutate({ subrota: "design-basis/vibration", metodo: "POST",
          corpo: { ne_hz: estrutura, nm_hz: equipamento, rotacao_rpm: rpm } })
      }}>
        <div className={grade}>
          <Numero nome="project.structureHz" valor={estrutura} mudar={setEstrutura} minimo={0.001} necessario />
          <Numero nome="project.equipmentHz" valor={equipamento} mudar={setEquipamento} minimo={0.001} necessario />
          <Numero nome="project.rpm" valor={rpm} mudar={setRpm} minimo={0.001} />
        </div>
        <Botao type="submit" disabled={edicao.isPending}>{t("project.run")}</Botao>
      </form>
      {edicao.data != null && <TabelaProjeto colunas={["project.name", "project.value"]}
        linhas={Object.entries(objeto(edicao.data)).map(([chave, valor]) => [
          t(`project.anglo.${chave}`), typeof valor === "boolean" ? t(valor ? "project.yes" : "project.no") : texto(valor) || "∞",
        ])} />}
      <ErroProjeto erro={edicao.error} />
    </Caixa>
  </div>
}
