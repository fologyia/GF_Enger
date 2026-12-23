/**
 * Os dados do estudo, uma parte por vez: arquivos, escopo, material, rodadas com as cargas, critérios, medições e
 * identificação. A faixa da esquerda troca de parte e marca onde falta alguma coisa.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ClipboardCheck, Files, IdCard, Layers, Maximize2, Minimize2, PanelBottom, PanelLeftClose, PanelRight, Ruler, SlidersHorizontal, Trash2, Weight, type LucideIcon } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { BotaoIcone, cx, EntradaDeArquivo } from "@/components/ui"
import { campo, ErroProjeto, Escolha, Numero, Texto } from "@/modules/plataforma/ProjetoUI"
import { ABRIR_GRUPO, abrirGrupo, Grupo } from "@/modules/plataforma/TelaDeCalculo"
import { pedido } from "@/modules/plataforma/projeto-consultas"
import { useEstacao } from "@/stores/workspace"

import { mudarEstudo, useEnvio, useEstudoDaTela } from "./aberto"
import { ACEITOS, LinksDaMacro, RespostaDoEnvio } from "./Comeco"
import { FadigaDoEscopo, FadigaDoSolidNoEscopo } from "./Ligacoes"
import { aplicarModelo, modeloDoEstudo, numero, rota, type Arquivo, type ModeloGravado, type Escopo, type Estudo, type ModoDeFalha, type PassoDoRoteiro, type RegiaoDeMalha, type VinculoDeclarado, type Grandeza, type Linha, type ParDeNos, type Peca, type Projeto, type ResultadoDaRodada, type Rodada } from "./modelo"
import { alternarSoPeca, mostrarDados, mostrarSecao, SECOES, secaoDa, useVista, type Secao } from "./vista"

const GRANDEZAS: Grandeza[] = [
  "tensao_vm", "tensao_p1", "tensao_p2", "tensao_p3", "tensao_int", "tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_tyz",
  "tensao_txz", "pressao_contato", "erro_energia", "deformacao_total", "deformacao_plastica", "deformacao_elastica",
  "deformacao_ex", "deformacao_ey", "deformacao_ez", "deformacao_gxy", "deformacao_gxz", "deformacao_gyz", "fos", "ures", "ux", "uy", "uz",
  "fadiga_vida", "fadiga_dano", "fadiga_fator", "fadiga_biaxialidade", "outra",
]

function Envio() {
  const { t } = useTranslation()
  const [vez, renovar] = useState(0)
  const envio = useEnvio()
  return <div className="space-y-2">
    <EntradaDeArquivo key={vez} rotulo={t("fea.files")} chamada={t("fea.addFiles")} multiple accept={ACEITOS} disabled={envio.isPending}
      onChange={(e) => { const arquivos = Array.from(e.currentTarget.files ?? []); if (arquivos.length) envio.mutate({ arquivos }, { onSettled: () => renovar((n) => n + 1) }) }} />
    <p className="text-muted">{t("fea.addFilesHelp")}</p>
    <RespostaDoEnvio envio={envio} />
  </div>
}

/** O que veio em cada rodada. A tela acerta a grandeza e a etapa que o arquivo não disser. */
function ArquivosDaRodada({ r, arquivos, fechado }: { r: Rodada; arquivos: Arquivo[]; fechado: boolean }) {
  const { t } = useTranslation()
  const nome = r.nome || r.modelo || r.chave
  const mudar = (nova: Rodada) => mudarEstudo((e) => ({ ...e, rodadas: e.rodadas.map((x) => x.chave === r.chave ? nova : x) }))
  return <Grupo titulo={nome} fechado={fechado} resumo={t("fea.fileCount", { count: r.arquivos.length + (r.stl ? 1 : 0) })}><ul className="space-y-2">
    {r.arquivos.map((a) => {
      const meta = arquivos.find((m) => m.sha256 === a.sha256)
      const colunas = meta?.colunas ?? []
      const trocar = (novo: Partial<typeof a>) => mudar({ ...r, arquivos: r.arquivos.map((x) => x === a ? { ...a, ...novo } : x) })
      return <li key={a.sha256} className="rounded border border-line p-2">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 break-words" title={a.sha256}>{a.nome}</span>
          <BotaoIcone rotulo={t("fea.removeFile", { nome: a.nome })} className="-mt-1 shrink-0"
            onClick={() => mudar({ ...r, arquivos: r.arquivos.filter((x) => x !== a) })}><Trash2 size={13} /></BotaoIcone>
        </div>
        {meta && <p className="text-muted">
          {[meta.plotagem, meta.tipo !== "estudo" && t(meta.local === "elemento" ? "fea.elementCount" : "fea.nodeCount", { count: meta.n }), meta.data].filter(Boolean).join(" · ")}
        </p>}
        {meta?.avisos?.map((x) => <p key={x} className="text-warn">{x}</p>)}
        {meta?.tipo !== "estudo" && <div className="mt-1 flex items-center gap-2 text-muted">
          {colunas.length === 1 ? <select aria-label={`${t("fea.field")}: ${a.nome}`} className={campo + " min-w-0 flex-1"} value={a.grandeza ?? colunas[0]!.grandeza} onChange={(e) => trocar({ grandeza: e.currentTarget.value as Grandeza })}>
              {GRANDEZAS.map((g) => <option key={g} value={g}>{t(`fea.q.${g}`)}</option>)}
            </select>
            : <span className="min-w-0 flex-1">{t("fea.columns", { count: colunas.length })}</span>}
          <label className="flex shrink-0 items-center gap-1.5">{t("fea.step")}
            <input type="number" min={0} className={campo + " !mt-0 !h-7 !w-16"} placeholder={meta?.etapa != null ? String(meta.etapa) : "—"} value={a.etapa ?? ""}
              onChange={(e) => trocar({ etapa: e.currentTarget.value === "" ? null : e.currentTarget.valueAsNumber })} />
          </label>
        </div>}
      </li>
    })}
    {r.stl && <li className="flex items-center justify-between gap-2 rounded border border-line p-2">
      <span className="min-w-0 truncate">{r.stl_nome || "STL"}</span>
      <span className="flex items-center gap-1">
        <select aria-label={t("fea.stlUnit")} className={campo + " !w-auto"} value={r.stl_unidade}
          onChange={(e) => mudar({ ...r, stl_unidade: e.currentTarget.value as Rodada["stl_unidade"] })}>
          {["mm", "cm", "m", "in"].map((u) => <option key={u}>{u}</option>)}
        </select>
        <BotaoIcone rotulo={t("fea.removeFile", { nome: r.stl_nome || "STL" })} onClick={() => mudar({ ...r, stl: null, stl_nome: "" })}><Trash2 size={13} /></BotaoIcone>
      </span>
    </li>}
  </ul>
  <button type="button" className="text-err underline-offset-2 hover:underline" onClick={() => {
    if (window.confirm(t("fea.confirmRemoveRun", { nome }))) {
      mudarEstudo((e) => ({ ...e, rodadas: e.rodadas.filter((x) => x.chave !== r.chave), principal: e.principal === r.chave ? "" : e.principal }))
    }
  }}>{t("fea.removeRun")}</button></Grupo>
}

/** Uma linha por etapa exportada: a carga que ela representa e a reação medida. */
function Etapas({ r, vistas, reacaoLida, mudar }: { r: Rodada; vistas: (number | null)[]; reacaoLida: (etapa: number | null) => number | null | undefined; mudar: (r: Rodada) => void }) {
  const { t } = useTranslation()
  const todas = [...new Set([...vistas, ...r.etapas.map((e) => e.etapa ?? null)])]
  if (!todas.length) return null
  const trocar = (etapa: number | null, novo: Partial<Rodada["etapas"][number]>) => {
    const antes = r.etapas.find((e) => (e.etapa ?? null) === etapa)
    const nova = { fase: "carga" as const, ...antes, etapa, ...novo }
    mudar({ ...r, etapas: antes ? r.etapas.map((e) => e === antes ? nova : e) : [...r.etapas, nova] })
  }
  const valor = (el: HTMLInputElement) => el.value === "" ? null : el.valueAsNumber
  return <div className="overflow-x-auto"><table className="w-full">
    <thead><tr className="text-left text-muted">
      <th className="pr-2 font-medium">{t("fea.step")}</th><th className="font-medium">{t("fea.load")} ({r.unidade_da_carga})</th>
      <th className="font-medium">{t("fea.reaction")}</th><th className="font-medium">{t("fea.phase")}</th>
    </tr></thead>
    <tbody>{todas.map((etapa) => {
      const e = r.etapas.find((x) => (x.etapa ?? null) === etapa)
      const nome = etapa == null ? t("fea.only") : String(etapa)
      return <tr key={nome}>
        <td className="pr-1 tabular-nums">{nome}</td>
        <td className="p-0.5"><input type="number" step="any" aria-label={t("fea.loadAt", { etapa: nome })} className={campo} value={e?.carga ?? ""}
          onChange={(x) => trocar(etapa, { carga: valor(x.currentTarget) })} /></td>
        <td className="p-0.5"><input type="number" step="any" aria-label={t("fea.reactionAt", { etapa: nome })} className={campo} value={e?.reacao ?? ""}
          placeholder={reacaoLida(etapa) != null ? numero(reacaoLida(etapa), 3) : undefined} title={reacaoLida(etapa) != null ? t("fea.reactionFromFile") : undefined}
          onChange={(x) => trocar(etapa, { reacao: valor(x.currentTarget) })} /></td>
        <td className="min-w-[5.5rem] p-0.5"><select aria-label={t("fea.phaseAt", { etapa: nome })} className={campo} value={e?.fase ?? "carga"}
          onChange={(x) => trocar(etapa, { fase: x.currentTarget.value as "carga" | "alivio" })}>
          <option value="carga">{t("fea.phase.carga")}</option><option value="alivio">{t("fea.phase.alivio")}</option>
        </select></td>
      </tr>
    })}</tbody>
  </table></div>
}

/** O material de cada peça e se ela entra na verificação. A que não entra continua no 3D e nos gráficos. */
function Pecas({ r, mudar }: { r: Rodada; mudar: (r: Rodada) => void }) {
  const { t } = useTranslation()
  if (!r.pecas.length) return null
  const trocar = (p: Peca, novo: Partial<Peca>) => mudar({ ...r, pecas: r.pecas.map((x) => x === p ? { ...p, ...novo } : x) })
  const valor = (el: HTMLInputElement) => el.value === "" ? null : el.valueAsNumber
  return <fieldset className="space-y-1.5">
    <legend className="font-medium">{t("fea.parts")}</legend>
    <p className="text-muted">{t("fea.partsHelp")}</p>
    {r.pecas.map((p) => <div key={p.nome} role="group" aria-label={p.nome} className="space-y-1 rounded border border-line p-2">
      <p className="break-words"><b className="font-medium">{p.nome}</b>{p.material?.nome && <span className="text-muted"> · {p.material.nome}</span>}</p>
      <div className="grid grid-cols-2 gap-2">
        {(["fy_MPa", "fu_MPa"] as const).map((k) => <label key={k} className="text-muted">{t(k === "fy_MPa" ? "fea.partFy" : "fea.partFu")}
          <input type="number" min={0} step="any" className={campo} value={p.material?.[k] ?? ""}
            onChange={(e) => trocar(p, { material: { ...p.material!, [k]: valor(e.currentTarget) } })} /></label>)}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.verificar} onChange={(e) => trocar(p, { verificar: e.currentTarget.checked })} />{t("fea.partCheck")}</label>
        <label className="flex items-center gap-1.5" title={t("fea.partElasticHelp")}><input type="checkbox" checked={p.elastica} onChange={(e) => trocar(p, { elastica: e.currentTarget.checked })} />{t("fea.partElastic")}</label>
      </p>
      {!p.verificar && <label className="grid gap-1 text-muted">{t("fea.partWhy")}
        <textarea rows={2} maxLength={600} className={cx(campo, !p.justificativa?.trim() && "border-warn")} value={p.justificativa ?? ""}
          placeholder={t("fea.partWhyHint")} onChange={(e) => trocar(p, { justificativa: e.currentTarget.value })} /></label>}
    </div>)}
  </fieldset>
}

/** Vínculos que empurram a peça: o engenheiro diz se representam a montagem, a operação ou um erro do modelo. */
function Vinculos({ r, resultado, mudar }: { r: Rodada; resultado: ResultadoDaRodada | undefined; mudar: (r: Rodada) => void }) {
  const { t } = useTranslation()
  const impostos = (resultado?.solver?.vinculos ?? []).filter((v) => v.imposto_mm?.some((x) => !!x))
  if (!impostos.length) return null
  const declarados = r.vinculos_declarados ?? []
  const trocar = (nome: string, novo: Partial<VinculoDeclarado>) => {
    const antes = declarados.find((d) => d.nome === nome) ?? { nome, intencao: "erro" as const, justificativa: "" }
    mudar({ ...r, vinculos_declarados: [...declarados.filter((d) => d.nome !== nome), { ...antes, ...novo }] })
  }
  return <fieldset className="space-y-1.5">
    <legend className="font-medium">{t("fea.imposedTitle")}</legend>
    <p className="text-muted">{t("fea.imposedHelp")}</p>
    {impostos.map((v) => {
      const d = declarados.find((x) => x.nome === v.nome)
      return <div key={v.nome} role="group" aria-label={v.nome} className="space-y-1 rounded border border-line p-2">
        <p className="break-words font-medium">{v.nome}</p>
        <label className="grid gap-1 text-muted">{t("fea.imposedIs")}
          <select className={campo} value={d?.intencao ?? ""} onChange={(e) => trocar(v.nome, { intencao: e.currentTarget.value as VinculoDeclarado["intencao"] })}>
            {!d && <option value="">{t("fea.imposedUndeclared")}</option>}
            {(["montagem", "operacao", "erro"] as const).map((x) => <option key={x} value={x}>{t(`fea.imposedAs.${x}`)}</option>)}
          </select></label>
        {d && d.intencao !== "erro" && <label className="grid gap-1 text-muted">{t("fea.imposedWhy")}
          <textarea rows={2} maxLength={600} className={cx(campo, !d.justificativa.trim() && "border-warn")} value={d.justificativa}
            onChange={(e) => trocar(v.nome, { justificativa: e.currentTarget.value })} /></label>}
      </div>
    })}
  </fieldset>
}

function DadosDaRodada({ r, resultado, arquivos, fechado }: { r: Rodada; resultado: ResultadoDaRodada | undefined; arquivos: Arquivo[]; fechado: boolean }) {
  const { t } = useTranslation()
  const trocar = (nova: Rodada) => mudarEstudo((e) => ({ ...e, rodadas: e.rodadas.map((x) => x.chave === r.chave ? nova : x) }))
  const com = (novo: Partial<Rodada>) => trocar({ ...r, ...novo })
  const vistas = [...new Set(r.arquivos.filter((a) => arquivos.find((m) => m.sha256 === a.sha256)?.tipo !== "estudo").map((a) => a.etapa ?? arquivos.find((m) => m.sha256 === a.sha256)?.etapa ?? null))]
    .sort((a, b) => (a ?? -1) - (b ?? -1))
  return <Grupo ancora={`rodada:${r.chave}`} titulo={t("fea.runData", { nome: r.nome || r.modelo || r.chave })} fechado={fechado} resumo={t(`fea.analysis.${r.analise}`)}>
    {!!(r.pecas.length || resultado?.solver?.cargas?.length) && <p className="text-muted">{t("fea.filled")}</p>}
    <Texto nome="fea.runName" valor={r.nome} mudar={(v) => com({ nome: v })} />
    <Escolha nome="fea.analysis" valor={r.analise} mudar={(v) => com({ analise: v as Rodada["analise"] })}
      opcoes={[["linear", t("fea.analysis.linear")], ["nao_linear", t("fea.analysis.nao_linear")]]} />
    <div data-alvo="carga_nominal"><Numero nome="fea.nominalLoad" valor={r.carga_nominal} mudar={(v) => com({ carga_nominal: v })} minimo={0} /></div>
    <div data-alvo="carga_de_verificacao"><Numero nome="fea.proofLoad" valor={r.carga_de_verificacao} mudar={(v) => com({ carga_de_verificacao: v })} minimo={0} /></div>
    <Texto nome="fea.loadUnit" valor={r.unidade_da_carga} mudar={(v) => com({ unidade_da_carga: v })} />
    <div data-alvo="etapas"><Etapas r={r} vistas={vistas} mudar={trocar}
      reacaoLida={(etapa) => resultado?.evolucao?.find((e) => (e.etapa ?? null) === etapa)?.reacao} /></div>
    <div data-alvo="pecas"><Pecas r={r} mudar={trocar} /></div>
    <div data-alvo="vinculos_declarados"><Vinculos r={r} resultado={resultado} mudar={trocar} /></div>
    <Numero nome="fea.elementSize" valor={r.tamanho_do_elemento_mm} mudar={(v) => com({ tamanho_do_elemento_mm: v })} minimo={0} />
    <Texto longo nome="fea.loadDescription" valor={r.descricao_da_carga} mudar={(v) => com({ descricao_da_carga: v })} />
    <div data-alvo="vinculos"><Texto longo nome="fea.fixtures" valor={r.vinculos} mudar={(v) => com({ vinculos: v })} /></div>
    <Texto longo nome="fea.contact" valor={r.contato} mudar={(v) => com({ contato: v })} />
    <Texto longo nome="fea.mesh" valor={r.malha} mudar={(v) => com({ malha: v })} />
  </Grupo>
}

const MODOS: ModoDeFalha[] = ["elastico", "plastico", "local", "fadiga", "deslocamento"]

const chaveDosModelos = ["modelos-fea"]

/** Escolher um modelo de escopo e aplicar; gravar o escopo atual como modelo; ver o que o estudo mudou do modelo aplicado. */
function ModeloDoEscopo({ estudo, mudancas }: { estudo: Estudo; mudancas: [string, string, string][] }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const cache = useQueryClient()
  const lista = useQuery({ queryKey: chaveDosModelos, queryFn: () => pedido<ModeloGravado[]>(`${rota}/templates`, "GET") })
  const [escolhido, escolher] = useState("")
  const [gravando, gravar] = useState<{ nome: string; revisao: string } | null>(null)
  const modelo = lista.data?.find((m) => m.id === escolhido)
  const aplicado = estudo.modelo
  const salvar = useMutation({
    mutationFn: (novo: { nome: string; revisao: string }) => pedido<ModeloGravado>(`${rota}/projects/${projetoId}/templates`, "POST",
      modeloDoEstudo(estudo, novo.nome.trim(), novo.revisao.trim())),
    onSuccess: (m) => { gravar(null); escolher(m.id); void cache.invalidateQueries({ queryKey: chaveDosModelos }) },
  })
  const apagar = useMutation({
    mutationFn: (m: ModeloGravado) => pedido<void>(`${rota}/projects/${m.projeto_id}/templates/${m.id}?versao=${m.versao}`, "DELETE"),
    onSuccess: () => { escolher(""); void cache.invalidateQueries({ queryKey: chaveDosModelos }) },
  })
  const nome = (m: { nome: string; revisao?: string }) => [m.nome, m.revisao].filter(Boolean).join(" ")
  return <div className="space-y-1.5 rounded border border-line p-2">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-1.5">
      <label className="grid gap-1 text-muted">{t("fea.template.choose")}
        <select className={campo} value={escolhido} onChange={(x) => escolher(x.currentTarget.value)}>
          <option value="">{t("fea.template.none")}</option>
          {lista.data?.map((m) => <option key={m.id} value={m.id}>{nome(m.modelo)}{m.origem === "programa" ? ` · ${t("fea.template.builtIn")}` : ` · ${m.projeto}`}</option>)}
        </select></label>
      <button type="button" disabled={!modelo} className="mb-1 text-accent underline-offset-2 hover:underline disabled:text-muted disabled:no-underline"
        onClick={() => {
          if (!modelo) return
          const definido = !!(estudo.escopo?.peca.trim() || estudo.escopo?.modos?.length)
          if (!definido || window.confirm(t("fea.template.confirm", { nome: nome(modelo.modelo) }))) mudarEstudo((e) => aplicarModelo(e, modelo))
        }}>{t("fea.template.apply")}</button>
    </div>
    {modelo?.modelo.descricao && <p className="text-muted">{modelo.modelo.descricao}</p>}
    {modelo?.origem === "projeto" && <button type="button" className="text-err underline-offset-2 hover:underline" disabled={apagar.isPending}
      onClick={() => { if (window.confirm(t("fea.template.confirmDelete", { nome: nome(modelo.modelo) }))) apagar.mutate(modelo) }}>{t("fea.template.delete")}</button>}
    {aplicado && <p role="status">{t("fea.template.applied", { nome: nome(aplicado) })}{" "}
      <span className={mudancas.length ? "text-warn" : "text-muted"}>{t("fea.template.changes", { count: mudancas.length })}</span></p>}
    {!!mudancas.length && <ul className="list-disc space-y-0.5 pl-5 text-muted">
      {mudancas.map(([item, antes, depois]) => <li key={item}>{t("fea.template.change", { item, antes, depois })}</li>)}</ul>}
    {gravando ? <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-1.5">
      <label className="grid gap-1 text-muted">{t("fea.template.name")}
        <input className={campo} maxLength={120} value={gravando.nome} onChange={(x) => gravar({ ...gravando, nome: x.currentTarget.value })} /></label>
      <label className="grid gap-1 text-muted">{t("fea.revision")}
        <input className={campo} maxLength={40} value={gravando.revisao} onChange={(x) => gravar({ ...gravando, revisao: x.currentTarget.value })} /></label>
      <span className="col-span-2 flex gap-3">
        <button type="button" className="text-accent underline-offset-2 hover:underline disabled:text-muted" disabled={!gravando.nome.trim() || salvar.isPending}
          onClick={() => salvar.mutate(gravando)}>{t("fea.template.save")}</button>
        <button type="button" className="text-muted underline-offset-2 hover:underline" onClick={() => gravar(null)}>{t("fea.cancel")}</button>
      </span>
    </div> : projetoId ? <button type="button" className="text-accent underline-offset-2 hover:underline"
      onClick={() => gravar({ nome: estudo.escopo?.peca ?? "", revisao: "" })}>{t("fea.template.saveAs")}</button>
      : <p className="text-muted">{t("fea.template.needsProject")}</p>}
    <ErroProjeto erro={lista.error ?? salvar.error ?? apagar.error} />
  </div>
}

/** O que o estudo precisa provar: sem isto, nenhum requisito é obrigatório e o parecer fica INCOMPLETO. */
function EscopoDoEstudo({ e, estudo, r, mudancas }: {
  e: Escopo; estudo: Estudo; r: ResultadoDaRodada | undefined; mudancas: [string, string, string][]
}) {
  const { t } = useTranslation()
  const travado = !!useEstudoDaTela().doc?.aceite
  const trocar = (novo: Partial<Escopo>) => mudarEstudo((x) => ({ ...x, escopo: { ...x.escopo!, ...novo } }))
  const definido = !!(e.peca.trim() && e.uso.trim() && e.modos.length)
  return <Grupo fixo ancora="escopo" titulo={t("fea.scope.title")}>
    <p className={definido ? "text-muted" : "text-warn"}>{t("fea.scope.help")}</p>
    <ModeloDoEscopo estudo={estudo} mudancas={mudancas} />
    <div data-alvo="peca"><Texto nome="fea.scope.part" valor={e.peca} mudar={(v) => trocar({ peca: v })} /></div>
    <Texto longo nome="fea.scope.use" valor={e.uso} mudar={(v) => trocar({ uso: v })} />
    <Texto longo nome="fea.scope.combinations" valor={e.combinacoes} mudar={(v) => trocar({ combinacoes: v })} />
    <fieldset className="space-y-1">
      <legend className="text-muted">{t("fea.scope.modes")}</legend>
      {MODOS.map((m) => <label key={m} className="flex items-start gap-1.5">
        <input type="checkbox" className="mt-0.5" checked={e.modos.includes(m)}
          onChange={(x) => trocar({ modos: x.currentTarget.checked ? [...e.modos, m] : e.modos.filter((y) => y !== m) })} />
        <span>{t(`fea.scope.mode.${m}`)}<span className="block text-muted">{t(`fea.scope.modeHelp.${m}`)}</span></span>
      </label>)}
    </fieldset>
    <label className="flex items-start gap-1.5">
      <input type="checkbox" className="mt-0.5" checked={e.convergencia} onChange={(x) => trocar({ convergencia: x.currentTarget.checked })} />
      <span>{t("fea.scope.mesh")}<span className="block text-muted">{t("fea.scope.meshHelp")}</span></span>
    </label>
    <div data-alvo="justificativa_plastica"><Texto longo nome="fea.scope.plasticWhy" valor={e.justificativa_plastica} mudar={(v) => trocar({ justificativa_plastica: v })} /></div>
    {e.modos.includes("fadiga") && <div data-alvo="fadiga" className="space-y-2">
      <FadigaDoSolidNoEscopo e={e} r={r} trocar={trocar} />
      <FadigaDoEscopo e={e} r={r} trocar={trocar} travado={travado} />
      {!e.fadiga_ligada && (!r?.fadigas?.length || e.fadiga !== "pendente") && <>
        <Escolha nome="fea.scope.fatigue" valor={e.fadiga} mudar={(v) => trocar({ fadiga: v as Escopo["fadiga"] })}
          opcoes={(["pendente", "atende", "nao_atende"] as const).map((x) => [x, t(`fea.proj.prototype.${x}`)])} />
        <Texto longo nome="fea.scope.fatigueEvidence" valor={e.evidencia_da_fadiga} mudar={(v) => trocar({ evidencia_da_fadiga: v })} />
      </>}
    </div>}
    <Texto nome="fea.scope.owner" valor={e.responsavel} mudar={(v) => trocar({ responsavel: v })} />
  </Grupo>
}

/** C1 a C7: os limites do memorial da ferramenta e os pares de nós que medem a abertura da boca. */
function CriteriosDoProjeto({ p }: { p: Projeto }) {
  const { t } = useTranslation()
  const trocar = (novo: Partial<Projeto>) => mudarEstudo((e) => ({ ...e, projeto: { ...e.projeto, ...novo } }))
  const pares = p.pares ?? []
  const par = (i: number, novo: Partial<ParDeNos>) => trocar({ pares: pares.map((x, j) => j === i ? { ...x, ...novo } : x) })
  const no = (el: HTMLInputElement) => el.value === "" || el.valueAsNumber < 1 ? null : Math.round(el.valueAsNumber)
  return <Grupo ancora="projeto" titulo={t("fea.proj.title")} fechado={!p.usar} resumo={t(p.usar ? "fea.proj.on" : "fea.proj.off")}>
    <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.usar} onChange={(e) => trocar({ usar: e.currentTarget.checked })} />{t("fea.proj.use")}</label>
    <p className="text-muted">{t("fea.proj.help")}</p>
    <fieldset data-alvo="pares" className="space-y-1.5">
      <legend className="font-medium">{t("fea.proj.pairs")}</legend>
      <p className="text-muted">{t("fea.proj.pairsHelp")}</p>
      {pares.map((x, i) => <div key={i} role="group" aria-label={x.nome || t("fea.proj.pair", { n: i + 1 })} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_auto] items-end gap-1.5">
        <label className="text-muted">{t("fea.col.name")}
          <input className={campo} value={x.nome ?? ""} maxLength={80} placeholder={t("fea.proj.pair", { n: i + 1 })} onChange={(e) => par(i, { nome: e.currentTarget.value })} /></label>
        <label className="text-muted">{t("fea.proj.nodeE")}
          <input type="number" min={1} step={1} className={campo} value={x.e || ""} onChange={(e) => { const v = no(e.currentTarget); if (v) par(i, { e: v }) }} /></label>
        <label className="text-muted">{t("fea.proj.nodeD")}
          <input type="number" min={1} step={1} className={campo} value={x.d || ""} onChange={(e) => { const v = no(e.currentTarget); if (v) par(i, { d: v }) }} /></label>
        <BotaoIcone rotulo={t("fea.proj.removePair", { nome: x.nome || t("fea.proj.pair", { n: i + 1 }) })} className="mb-1"
          onClick={() => trocar({ pares: pares.filter((_, j) => j !== i) })}><Trash2 size={13} /></BotaoIcone>
      </div>)}
      {pares.length < 8 && <button type="button" className="text-accent underline-offset-2 hover:underline"
        onClick={() => trocar({ pares: [...pares, { nome: "", e: 0, d: 0 }] })}>{t("fea.proj.addPair")}</button>}
    </fieldset>
    <Numero nome="fea.proj.c1" valor={p.acomodacao_mm} mudar={(v) => v && trocar({ acomodacao_mm: v })} minimo={0} />
    <Numero nome="fea.proj.c2" valor={p.abertura_residual_mm} mudar={(v) => v && trocar({ abertura_residual_mm: v })} minimo={0} />
    <div data-alvo="sobrecarga"><Numero nome="fea.proj.c3" valor={p.sobrecarga} mudar={(v) => trocar({ sobrecarga: v })} minimo={0} /></div>
    <div data-alvo="pino_diametro_mm"><Numero nome="fea.proj.pinDiameter" valor={p.pino_diametro_mm} mudar={(v) => trocar({ pino_diametro_mm: v })} minimo={0} /></div>
    <Numero nome="fea.proj.pinFy" valor={p.pino_fy_MPa} mudar={(v) => trocar({ pino_fy_MPa: v })} minimo={0} />
    <Numero nome="fea.proj.gammaQ" valor={p.gama_q} mudar={(v) => v && trocar({ gama_q: v })} minimo={0} />
    <Numero nome="fea.proj.gammaA1" valor={p.gama_a1} mudar={(v) => v && trocar({ gama_a1: v })} minimo={0} />
    <div data-alvo="entre_cantos_mm"><Numero nome="fea.proj.corners" valor={p.entre_cantos_mm} mudar={(v) => trocar({ entre_cantos_mm: v })} minimo={0} /></div>
    <Numero nome="fea.proj.jaw" valor={p.boca_inicial_mm} mudar={(v) => trocar({ boca_inicial_mm: v })} minimo={0} />
    <Numero nome="fea.proj.c5" valor={p.engajamento_minimo} mudar={(v) => v && trocar({ engajamento_minimo: v })} minimo={0} />
    <Numero nome="fea.proj.c7" valor={p.equilibrio_pct} mudar={(v) => v && trocar({ equilibrio_pct: v })} minimo={0} />
    <div data-alvo="prototipo"><Escolha nome="fea.proj.c6" valor={p.prototipo} mudar={(v) => trocar({ prototipo: v as Projeto["prototipo"] })}
      opcoes={(["pendente", "atende", "nao_atende"] as const).map((x) => [x, t(`fea.proj.prototype.${x}`)])} /></div>
    <Texto longo nome="fea.proj.evidence" valor={p.evidencia_do_prototipo} mudar={(v) => trocar({ evidencia_do_prototipo: v })} />
  </Grupo>
}

/** Linhas que atravessam a espessura, de um nó a outro, para separar membrana, flexão e pico. */
function Linhas({ linhas }: { linhas: Linha[] }) {
  const { t } = useTranslation()
  const trocar = (novas: Linha[]) => mudarEstudo((e) => ({ ...e, linhas: novas }))
  const linha = (i: number, novo: Partial<Linha>) => trocar(linhas.map((x, j) => j === i ? { ...x, ...novo } : x))
  const inteiro = (el: HTMLInputElement) => el.value === "" || el.valueAsNumber < 0 ? null : Math.round(el.valueAsNumber)
  return <Grupo ancora="linhas" titulo={t("fea.lin.title")} resumo={linhas.length ? t("fea.lin.count", { count: linhas.length }) : undefined}>
    <p className="text-muted">{t("fea.lin.help")}</p>
    {linhas.map((x, i) => <div key={i} role="group" aria-label={x.nome || t("fea.lin.line", { n: i + 1 })} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_3.5rem_auto] items-end gap-1.5">
      <label className="text-muted">{t("fea.col.name")}
        <input className={campo} value={x.nome ?? ""} maxLength={80} placeholder={t("fea.lin.line", { n: i + 1 })} onChange={(e) => linha(i, { nome: e.currentTarget.value })} /></label>
      <label className="text-muted">{t("fea.lin.start")}
        <input type="number" min={1} step={1} className={campo} value={x.inicio || ""} onChange={(e) => linha(i, { inicio: inteiro(e.currentTarget) ?? 0 })} /></label>
      <label className="text-muted">{t("fea.lin.end")}
        <input type="number" min={1} step={1} className={campo} value={x.fim || ""} onChange={(e) => linha(i, { fim: inteiro(e.currentTarget) ?? 0 })} /></label>
      <label className="text-muted" title={t("fea.lin.stepHelp")}>{t("fea.step")}
        <input type="number" min={0} step={1} className={campo} value={x.etapa ?? ""} placeholder="—" onChange={(e) => linha(i, { etapa: inteiro(e.currentTarget) })} /></label>
      <BotaoIcone rotulo={t("fea.lin.remove", { nome: x.nome || t("fea.lin.line", { n: i + 1 }) })} className="mb-1"
        onClick={() => trocar(linhas.filter((_, j) => j !== i))}><Trash2 size={13} /></BotaoIcone>
    </div>)}
    {linhas.length < 6 && <button type="button" className="text-left text-accent underline-offset-2 hover:underline"
      onClick={() => trocar([...linhas, { nome: "", inicio: 0, fim: 0, etapa: null }])}>{t("fea.lin.add")}</button>}
  </Grupo>
}

/** Esferas onde a convergência de malha é medida. Sem nenhuma, vale a esfera em volta do pico. */
function RegioesDeMalha({ regioes, raioDoPico }: { regioes: RegiaoDeMalha[]; raioDoPico: number }) {
  const { t } = useTranslation()
  const trocar = (novas: RegiaoDeMalha[]) => mudarEstudo((e) => ({ ...e, regioes_de_malha: novas }))
  const regiao = (i: number, novo: Partial<RegiaoDeMalha>) => trocar(regioes.map((x, j) => j === i ? { ...x, ...novo } : x))
  const valor = (el: HTMLInputElement) => el.value === "" ? null : el.valueAsNumber
  const coordenada = (x: RegiaoDeMalha, k: 0 | 1 | 2, v: number | null) => {
    const p: [number, number, number] = [...(x.ponto ?? [0, 0, 0])] as [number, number, number]
    p[k] = v ?? 0
    return p
  }
  return <Grupo ancora="regioes" titulo={t("fea.mesh.title")} resumo={regioes.length ? t("fea.mesh.count", { count: regioes.length }) : t("fea.mesh.atPeak")}>
    <p className="text-muted">{t("fea.mesh.help", { raio: numero(raioDoPico, 1) })}</p>
    {regioes.map((x, i) => <div key={i} role="group" aria-label={x.nome || t("fea.mesh.region", { n: i + 1 })} className="space-y-1 rounded border border-line p-2">
      <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-end gap-1.5">
        <label className="text-muted">{t("fea.col.name")}
          <input className={campo} value={x.nome ?? ""} maxLength={80} placeholder={t("fea.mesh.region", { n: i + 1 })} onChange={(e) => regiao(i, { nome: e.currentTarget.value })} /></label>
        <label className="text-muted">{t("fea.mesh.radius")}
          <input type="number" min={0.01} step="any" className={campo} value={x.raio_mm ?? ""} onChange={(e) => { const v = valor(e.currentTarget); if (v && v > 0) regiao(i, { raio_mm: v }) }} /></label>
        <BotaoIcone rotulo={t("fea.mesh.remove", { nome: x.nome || t("fea.mesh.region", { n: i + 1 }) })} className="mb-1"
          onClick={() => trocar(regioes.filter((_, j) => j !== i))}><Trash2 size={13} /></BotaoIcone>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {(["X", "Y", "Z"] as const).map((eixo, k) => <label key={eixo} className="text-muted">{eixo} (mm)
          <input type="number" step="any" className={campo} value={x.ponto ? x.ponto[k] : ""} placeholder={t("fea.mesh.peak")}
            onChange={(e) => regiao(i, { ponto: coordenada(x, k as 0 | 1 | 2, valor(e.currentTarget)) })} /></label>)}
      </div>
    </div>)}
    {regioes.length < 6 && <button type="button" className="text-left text-accent underline-offset-2 hover:underline"
      onClick={() => trocar([...regioes, { nome: "", ponto: null, raio_mm: raioDoPico }])}>{t("fea.mesh.add")}</button>}
  </Grupo>
}

const ICONES: Record<Secao, LucideIcon> = {
  arquivos: Files, escopo: ClipboardCheck, material: Layers, rodadas: Weight, criterios: SlidersHorizontal, medicoes: Ruler, identificacao: IdCard,
}
const MARCA: Record<PassoDoRoteiro["prioridade"], string> = { bloqueia: "bg-err text-white", obrigatoria: "bg-warn text-bg", complementa: "bg-surface-2 text-muted" }

function BotaoDaFaixa({ nome, Icone, ativo, atalho, children, onClick }: {
  nome: string; Icone: LucideIcon; ativo: boolean; atalho?: string; children?: ReactNode; onClick: () => void
}) {
  return <button type="button" aria-label={nome} aria-pressed={ativo} title={atalho ? `${nome} (${atalho})` : nome} onClick={onClick}
    className={cx("relative flex w-full flex-col items-center gap-0.5 border-l-2 py-1.5 text-[11px] leading-tight",
      ativo ? "border-(--cor) bg-surface font-semibold text-text" : "border-transparent text-muted hover:bg-surface hover:text-text")}>
    <Icone size={17} aria-hidden />{children}
  </button>
}

/** A faixa da esquerda: as partes dos dados, com quantas pendências cada uma tem, e o arranjo da tela no pé. */
export function Faixa({ roteiro }: { roteiro: readonly PassoDoRoteiro[] }) {
  const { t } = useTranslation()
  const { secao, dados, resultados, lugar, soPeca } = useVista()
  useEffect(() => {
    const trazer = (e: Event) => {
      const { ancora, alvo } = (e as CustomEvent<{ ancora: string; alvo: string }>).detail, antes = useVista.getState()
      mostrarSecao(secaoDa(ancora))
      // Com o painel recolhido, o grupo ainda não estava lá para ouvir: pede de novo quando ele aparecer.
      if (!antes.dados || antes.soPeca) requestAnimationFrame(() => abrirGrupo(ancora, alvo))
    }
    window.addEventListener(ABRIR_GRUPO, trazer)
    return () => window.removeEventListener(ABRIR_GRUPO, trazer)
  }, [])
  const doLugar = (qual: typeof lugar) => {
    const jaEsta = resultados && !soPeca && lugar === qual
    useVista.setState(jaEsta ? { resultados: false } : { lugar: qual, resultados: true, soPeca: false })
  }
  return <nav aria-label={t("fea.studyData")} className="flex w-[4.25rem] shrink-0 flex-col overflow-y-auto border-r border-line bg-panel py-1.5">
    {SECOES.map((s) => {
      const faltam = roteiro.filter((p) => secaoDa(p.destino) === s)
      const pior = (["bloqueia", "obrigatoria", "complementa"] as const).find((x) => faltam.some((p) => p.prioridade === x))
      const nome = t(`fea.section.${s}`)
      return <BotaoDaFaixa key={s} Icone={ICONES[s]} ativo={dados && !soPeca && secao === s} onClick={() => mostrarSecao(s, true)}
        nome={faltam.length ? t("fea.sectionPending", { nome, count: faltam.length }) : nome}>
        <span>{nome}</span>
        {pior && <span className={cx("absolute top-0.5 right-2 grid h-[15px] min-w-[15px] place-items-center rounded-full px-1 text-[9.5px] font-bold tabular-nums", MARCA[pior])}>{faltam.length}</span>}
      </BotaoDaFaixa>
    })}
    <div role="group" aria-label={t("fea.layout")} className="mt-auto border-t border-line pt-1.5">
      <BotaoDaFaixa nome={t("fea.resultsBeside")} atalho="Ctrl+J" Icone={PanelRight} ativo={resultados && !soPeca && lugar === "lado"} onClick={() => doLugar("lado")} />
      <BotaoDaFaixa nome={t("fea.resultsBelow")} atalho="Ctrl+J" Icone={PanelBottom} ativo={resultados && !soPeca && lugar === "baixo"} onClick={() => doLugar("baixo")} />
      <BotaoDaFaixa nome={t(soPeca ? "fea.showPanels" : "fea.onlyPart")} atalho="Ctrl+Shift+M" Icone={soPeca ? Minimize2 : Maximize2} ativo={soPeca} onClick={alternarSoPeca} />
    </div>
  </nav>
}

/** Uma parte por vez, mas todas montadas: "Resolver" acha o campo em qualquer uma, e o que foi digitado pela metade fica. */
export function PainelDeDados({ estudo, resultados, mudancas = [], arquivos, fyDeduzido }: {
  estudo: Estudo; resultados: ResultadoDaRodada[]; mudancas?: [string, string, string][]; arquivos: Arquivo[]; fyDeduzido: number | null
}) {
  const { t } = useTranslation()
  const secao = useVista((s) => s.secao)
  const { material: m, criterios: c, identificacao: i } = estudo
  if (!m || !c || !i) return null
  const principal = estudo.principal || estudo.rodadas[0]?.chave
  const material = (novo: Partial<typeof m>) => mudarEstudo((e) => {
    const antes = e.material!, depois = { ...antes, ...novo }
    // As peças deste material mudam junto: nenhuma fica com um fy diferente do que está na tela.
    return { ...e, material: depois, rodadas: e.rodadas.map((r) => ({ ...r, pecas: r.pecas.map((p) => p.material?.nome === antes.nome ? { ...p, material: depois } : p) })) }
  })
  const criterio = (novo: Partial<typeof c>) => mudarEstudo((e) => ({ ...e, criterios: { ...e.criterios!, ...novo } }))
  const quem = (nome: keyof typeof i) => ({
    valor: i[nome], mudar: (v: string) => mudarEstudo((e) => ({ ...e, identificacao: { ...e.identificacao!, [nome]: v } })),
  })
  const partes: Record<Secao, ReactNode> = {
    arquivos: <>
      <Grupo fixo ancora="arquivos" titulo={t("fea.files")}><Envio /></Grupo>
      {estudo.rodadas.length > 1 && <Grupo titulo={t("fea.mainRun")}>
        <Escolha nome="fea.mainRun" valor={principal ?? ""} mudar={(v) => mudarEstudo((e) => ({ ...e, principal: v }))}
          opcoes={estudo.rodadas.map((r) => [r.chave, r.nome || r.modelo || r.chave])} />
        <p className="text-muted">{t("fea.mainRunHelp")}</p>
      </Grupo>}
      <div className="border-t border-line">
        {estudo.rodadas.map((r) => <ArquivosDaRodada key={r.chave} r={r} arquivos={arquivos} fechado={r.chave !== principal} />)}
      </div>
      <Grupo titulo={t("fea.macroTitle")}>
        <p className="flex flex-wrap gap-x-4 gap-y-1"><LinksDaMacro /></p>
        <p className="text-muted">{t("fea.macroHelp")}</p>
      </Grupo>
    </>,
    escopo: estudo.escopo && <EscopoDoEstudo e={{ ...estudo.escopo, modos: estudo.escopo.modos ?? [], fadiga_ligada: estudo.escopo.fadiga_ligada ?? null }} estudo={estudo}
      r={resultados.find((x) => x.chave === principal)} mudancas={mudancas} />,
    material:
      <Grupo fixo ancora="material" titulo={t("fea.material")}>
        <Texto nome="fea.materialName" valor={m.nome} mudar={(v) => material({ nome: v })} />
        <div data-alvo="fy_MPa"><Numero nome="fea.fy" valor={m.fy_MPa} mudar={(v) => material({ fy_MPa: v })} minimo={0} /></div>
        {m.fy_MPa == null && fyDeduzido != null && <button type="button" className="text-left text-accent underline-offset-2 hover:underline"
          onClick={() => material({ fy_MPa: Math.round(fyDeduzido * 10) / 10 })}>{t("fea.useFy", { fy: numero(fyDeduzido, 1) })}</button>}
        <Numero nome="fea.fu" valor={m.fu_MPa} mudar={(v) => material({ fu_MPa: v })} minimo={0} />
        <Numero nome="fea.E" valor={m.E_MPa} mudar={(v) => v && material({ E_MPa: v })} minimo={1} />
        <Numero nome="fea.nu" valor={m.nu} mudar={(v) => v != null && material({ nu: v })} minimo={0} maximo={0.49} />
        <Numero nome="fea.Et" valor={m.Et_MPa} mudar={(v) => material({ Et_MPa: v })} minimo={0} />
        <Texto nome="fea.materialSource" valor={m.origem} mudar={(v) => material({ origem: v })} />
      </Grupo>,
    rodadas: estudo.rodadas.map((r) => <DadosDaRodada key={r.chave} r={r} fechado={r.chave !== principal} arquivos={arquivos}
      resultado={resultados.find((x) => x.chave === r.chave)} />),
    criterios: <>
      <Grupo ancora="criterios" titulo={t("fea.criteria")} resumo={`FS ${numero(c.fs_requerido, 2)} · εp ${numero(c.limite_plastico_pct, 1)} %`}>
        <Numero nome="fea.fs" valor={c.fs_requerido} mudar={(v) => v && criterio({ fs_requerido: v })} minimo={0} />
        <Numero nome="fea.plasticLimit" valor={c.limite_plastico_pct} mudar={(v) => v && criterio({ limite_plastico_pct: v })} minimo={0} />
        <div data-alvo="ciclos_exigidos"><Numero nome="fea.requiredCycles" ajuda={t("fea.requiredCyclesHelp")} valor={c.ciclos_exigidos} mudar={(v) => criterio({ ciclos_exigidos: v })} minimo={0} /></div>
        <Numero nome="fea.fat.damageLimit" ajuda={t("fea.fat.damageLimitHelp")} valor={c.limite_de_dano_pct} mudar={(v) => v && criterio({ limite_de_dano_pct: v })} minimo={0} />
        <Numero nome="fea.fat.requiredFactor" ajuda={t("fea.fat.requiredFactorHelp")} valor={c.fator_de_fadiga_requerido} mudar={(v) => criterio({ fator_de_fadiga_requerido: v || null })} minimo={0} />
        <div data-alvo="limite_deslocamento_mm"><Numero nome="fea.displacementLimit" valor={c.limite_deslocamento_mm} mudar={(v) => criterio({ limite_deslocamento_mm: v })} minimo={0} /></div>
        <Numero nome="fea.peakRadius" valor={c.raio_do_pico_mm} mudar={(v) => v && criterio({ raio_do_pico_mm: v })} minimo={0} />
        <Numero nome="fea.tolMaterial" valor={c.tolerancia_material_pct} mudar={(v) => v && criterio({ tolerancia_material_pct: v })} minimo={0} />
        <Numero nome="fea.tolBalance" valor={c.tolerancia_equilibrio_pct} mudar={(v) => v && criterio({ tolerancia_equilibrio_pct: v })} minimo={0} />
        <Numero nome="fea.tolMesh" valor={c.tolerancia_entre_malhas_pct} mudar={(v) => v && criterio({ tolerancia_entre_malhas_pct: v })} minimo={0} />
      </Grupo>
      <CriteriosDoProjeto p={estudo.projeto} />
    </>,
    medicoes: <>
      <Linhas linhas={estudo.linhas} />
      <RegioesDeMalha regioes={estudo.regioes_de_malha ?? []} raioDoPico={c.raio_do_pico_mm} />
    </>,
    identificacao:
      <Grupo fixo ancora="identificacao" titulo={t("fea.identification")}>
        <Texto nome="fea.equipment" {...quem("equipamento")} />
        <Texto nome="fea.component" {...quem("componente")} />
        <Texto nome="fea.drawing" {...quem("desenho")} />
        <Texto nome="fea.revision" {...quem("revisao")} />
        <Texto nome="fea.author" {...quem("elaborado_por")} />
        <Texto nome="fea.reviewer" {...quem("verificado_por")} />
        <Texto longo nome="fea.notes" {...quem("observacoes")} />
      </Grupo>,
  }
  return <div className="flex h-full min-h-0 flex-col bg-panel text-[12px]">
    <header className="flex h-9 shrink-0 items-center justify-between border-b border-line pr-1.5 pl-3">
      <h2 className="text-[13px] font-semibold">{t(`fea.sectionTitle.${secao}`)}</h2>
      <BotaoIcone rotulo={t("fea.hideData")} atalho="Ctrl+B" aria-pressed={undefined} onClick={() => mostrarDados(false)}><PanelLeftClose size={15} /></BotaoIcone>
    </header>
    {SECOES.map((s) => <div key={s} hidden={s !== secao} data-secao={s} className="min-h-0 flex-1 overflow-y-auto pb-6">{partes[s]}</div>)}
  </div>
}
