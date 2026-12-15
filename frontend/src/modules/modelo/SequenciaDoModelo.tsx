import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { useFormato } from "@/modules/metalica/comum"
import { pesDoRepasse } from "@/modules/metalica/PlacaDeBase"
import { Caixa, objeto, texto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { listarRegistros } from "@/services/api"
import { useEstacao, type Modulo } from "@/stores/workspace"

type Vista = Required<Projetos["VistaModelo"]>
type Estado = "ok" | "atencao" | "erro" | "pendente"
type Passo = { id: string; estado: Estado; detalhe: string[]; destino?: Modulo; atual?: boolean }

/** Os cálculos do modelo que vão ao memorial, com a página onde cada um é gravado. */
const CALCULOS = [
  ["model_forces", "esforcos_modelo"],
  ["model_reactions", "reacoes_nas_bases"],
  ["model_columns", "colunas_do_modelo"],
  ["model_sensors", "sensores_do_modelo"],
  ["model_bom", "lista_de_material"],
  ["model_view", "modelo_3d"],
] as const
/** Sempre à vista; os demais só aparecem quando gravados (os pilares são do SolidWorks). */
const PRINCIPAIS = { Robot: ["model_forces", "model_reactions"], SolidWorks: ["model_forces", "model_reactions", "model_columns"] }

const SINAL: Record<Estado, string> = { ok: "✓", atencao: "!", erro: "✕", pendente: "○" }
const COR: Record<Estado, string> = { ok: "text-ok", atencao: "text-warn", erro: "text-err", pendente: "text-muted" }

const pagina = (nome: string): Modulo => `ferramenta:modelo/${nome}`
const PLACAS = "/api/v1/steel/checks/placa_de_base/projects/"

/** A sequência de trabalho do modelo ao memorial, com o estado de cada passo e o caminho até ele.
 *  ``verificacao`` e ``diagnostico`` chegam quando a página de esforços está aberta. */
export function SequenciaDoModelo({ projetoId, vista, ferramenta, verificacao, diagnostico }: {
  projetoId: string; vista: Vista; ferramenta: string
  verificacao?: Record<string, unknown>; diagnostico?: Record<string, unknown>
}) {
  const { t } = useTranslation()
  const formato = useFormato()
  const irPara = useEstacao((s) => s.irPara)
  const registros = useQuery({ queryKey: ["registros", projetoId], queryFn: () => listarRegistros(projetoId) })
  // As mesmas consultas da página da placa de base: a tela dela atualiza este passo ao gravar.
  const rotaPlacas = PLACAS + projetoId
  const pes = useQuery({
    queryKey: ["steel-sources", rotaPlacas, vista.documento?.versao],
    queryFn: () => pedido<Projetos["FontesDaVerificacaoMetalica"]>(rotaPlacas + "/sources", "GET"),
  })
  const placas = useQuery({
    queryKey: ["steel-docs", rotaPlacas, vista.documento?.versao],
    queryFn: () => pedido<Projetos["VerificacaoMetalicaGravada"][]>(rotaPlacas, "GET"),
  })
  const robot = vista.origem === "Robot"
  const recebido = !!vista.documento && (robot ? !!vista.robot : vista.barras_solidworks > 0)
  const naPagina = ferramenta === "esforcos_modelo"

  const conferir: Passo = (() => {
    const passo = { id: "check", destino: pagina("esforcos_modelo"), atual: naPagina }
    if (!recebido) return { ...passo, estado: "pendente", detalhe: [t("model.flow.afterReceiving")] }
    if (!verificacao) return { ...passo, estado: "pendente", detalhe: [t("model.flow.openToCheck")] }
    const erros = Number(diagnostico?.erros ?? 0)
    const atencoes = Number(diagnostico?.atencoes ?? 0)
    const pendentes = Number(verificacao.pendentes ?? 0)
    const detalhe = [
      ...(diagnostico ? [t("model.flow.diagnosis", { erros, atencoes })] : []),
      pendentes ? t("model.flow.membersWithoutData", { count: pendentes }) : t("model.flow.membersComplete"),
    ]
    return { ...passo, estado: erros ? "erro" : atencoes || pendentes ? "atencao" : "ok", detalhe }
  })()

  const verificar: Passo = (() => {
    const passo = { id: "verify", destino: pagina("esforcos_modelo"), atual: naPagina }
    if (!recebido || !verificacao) return { ...passo, estado: "pendente", detalhe: [t("model.flow.openToCheck")] }
    const falham = Number(verificacao.nao_atendem ?? 0)
    const atendem = Number(verificacao.atendem ?? 0)
    const maior = typeof verificacao.maior === "number" ? `${formato(100 * verificacao.maior, 0)} %` : "—"
    return {
      ...passo, estado: falham ? "erro" : Number(verificacao.pendentes ?? 0) ? "atencao" : atendem ? "ok" : "pendente",
      detalhe: [t("model.flow.checked", { atendem, falham }),
        verificacao.pior ? t("model.flow.highest", { valor: maior, barra: texto(verificacao.pior) }) : ""].filter(Boolean),
    }
  })()

  const calculos = CALCULOS.filter(([tipo]) => PRINCIPAIS[vista.origem].includes(tipo) || vista.resultados[tipo])
  const gravados = calculos.filter(([tipo]) => vista.resultados[tipo])
  const antigos = gravados.filter(([tipo]) => vista.desatualizados.includes(tipo))
  const gravar: Passo = {
    id: "save", destino: pagina(antigos[0]?.[1] ?? calculos.find(([tipo]) => !vista.resultados[tipo])?.[1] ?? "esforcos_modelo"),
    estado: !recebido || !vista.resultados.model_forces ? "pendente" : antigos.length ? "atencao" : "ok",
    detalhe: calculos.map(([tipo]) => `${t(`model.flow.calc.${tipo}`)}: ${
      !vista.resultados[tipo] ? t("model.flow.notSaved")
        : vista.desatualizados.includes(tipo) ? t("model.outdated") : t("model.flow.saved")}`),
  }

  const atuais = (registros.data ?? []).filter((r) => r.situacao === "atual")
  const registrado = (tipo: string) => {
    const doc = vista.resultados[tipo]
    return !!doc && atuais.some((r) => r.documento_id === doc.id && r.versao_documento === doc.versao)
  }
  const semRegistro = gravados.filter(([tipo]) => !registrado(tipo))
  const registrar: Passo = {
    id: "record", destino: pagina(semRegistro[0]?.[1] ?? "esforcos_modelo"),
    estado: !gravados.length ? "pendente" : semRegistro.length ? "atencao" : "ok",
    detalhe: gravados.length
      ? gravados.map(([tipo]) => `${t(`model.flow.calc.${tipo}`)}: ${registrado(tipo) ? t("model.flow.recorded") : t("model.flow.notRecorded")}`)
      : [t("model.flow.saveFirst")],
  }
  // As placas de base dos pés do modelo: cada pé coberto por uma placa gravada e atual (a do pé
  // ou a padronizada que o inclui), registrada na versão gravada.
  const bases: Passo = (() => {
    const passo = { id: "bases", destino: "ferramenta:metalica/placa_de_base" as Modulo }
    const repasses = pes.data?.repasses ?? []
    const doNormal = repasses.filter((r) => objeto(r.detalhes).tipo === "pe" && objeto(r.detalhes).estado === "ELU normal")
    const comDados = doNormal.filter((r) => !r.motivo)
    const semDados = doNormal.length - comDados.length
    if (!recebido || !comDados.length) {
      return { ...passo, estado: "pendente", detalhe: [t("model.flow.basesNoFeet"),
        ...(semDados ? [t("model.flow.basesWithoutData", { count: semDados })] : [])] }
    }
    const pesDaPlaca = (chave: string) => {
      const r = repasses.find((x) => x.chave === chave)
      return r ? pesDoRepasse(r).map((p) => p.pe) : []
    }
    const gravadas = placas.data ?? []
    const cobre = (pe: string) => gravadas.filter((d) => d.repasse && pesDaPlaca(d.repasse).includes(pe))
    const feitos = comDados.filter((r) => cobre(texto(objeto(r.detalhes).pe)).some((d) => d.atual))
    const usadas = gravadas.filter((d) => comDados.some((r) => pesDaPlaca(d.repasse).includes(texto(objeto(r.detalhes).pe))))
    const antigas = usadas.filter((d) => !d.atual)
    const semRegistro = usadas.filter((d) => d.atual && !atuais.some((r) =>
      r.documento_id === d.documento.id && r.versao_documento === d.documento.versao))
    const detalhe = [t("model.flow.basesCovered", { feitos: feitos.length, total: comDados.length }),
      ...(antigas.length ? [t("model.flow.basesOutdated", { count: antigas.length })] : []),
      ...(semRegistro.length ? [t("model.flow.basesNotRecorded", { count: semRegistro.length })] : []),
      ...(semDados ? [t("model.flow.basesWithoutData", { count: semDados })] : [])]
    const completo = feitos.length === comDados.length && !antigas.length && !semRegistro.length
    return { ...passo, detalhe, estado: completo ? "ok" : feitos.length || usadas.length ? "atencao" : "pendente" }
  })()
  // Emitir é a ação final: o painel não sabe se o memorial já saiu, então nunca o dá por concluído.
  const emitir: Passo = {
    id: "report", destino: "documentation", estado: "pendente",
    detalhe: atuais.length
      ? [t("model.flow.readyToIssue"), t("model.flow.currentRecords", { count: atuais.length })]
      : [t("model.flow.recordFirst")],
  }
  const receber: Passo = {
    id: "receive", destino: pagina(robot ? "enviar_do_robot" : "origem_do_modelo"),
    atual: ferramenta === "origem_do_modelo" || ferramenta === "enviar_do_robot",
    estado: recebido ? "ok" : "pendente",
    detalhe: recebido
      ? [robot ? `Robot · ${vista.robot}` : "SolidWorks", robot
        ? t("model.sourceCounts", { bars: vista.barras_robot, cases: vista.casos_robot })
        : t("model.sourceCounts", { bars: vista.barras_solidworks, cases: vista.casos_solidworks.length })]
      : [t("model.flow.receiveHint")],
  }
  const passos = [receber, conferir, verificar, gravar, registrar, bases, emitir]
  const proximo = passos.find((p) => p.estado !== "ok")

  return <Caixa nome="model.flow.title">
    <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7" data-testid="sequencia-do-modelo">
      {passos.map((passo, i) => <li key={passo.id}
        className={cx("flex min-w-0 flex-col gap-1 rounded border px-2.5 py-2 text-[12px]",
          passo === proximo ? "border-accent" : "border-line", passo.atual && "bg-surface-2")}>
        <div className="flex items-center gap-1.5">
          <span aria-hidden className={cx("w-4 text-center font-semibold", COR[passo.estado])}>{SINAL[passo.estado]}</span>
          <span className="font-medium">{i + 1}. {t(`model.flow.step.${passo.id}`)}</span>
          <span className="sr-only">{t(`model.flow.state.${passo.estado}`)}</span>
        </div>
        <ul className="grow space-y-0.5 text-muted">
          {passo.detalhe.map((linha, j) => <li key={j} className="break-words">{linha}</li>)}
        </ul>
        {passo.destino && !passo.atual && <Botao variante={passo === proximo ? "primario" : "fantasma"}
          className="self-start" onClick={() => irPara(passo.destino!)}>
          {t(passo === proximo ? "model.flow.goNext" : "model.flow.open")}
        </Botao>}
      </li>)}
    </ol>
    {objeto(diagnostico).tudo_certo === false && naPagina &&
      <p className="mt-1 text-[12px] text-muted">{t("model.flow.fixBelow")}</p>}
  </Caixa>
}
