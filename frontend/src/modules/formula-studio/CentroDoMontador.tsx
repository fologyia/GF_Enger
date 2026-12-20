/** A área central do Montador: a barra da montagem e a prancheta. */
import { ReactFlowProvider } from "@xyflow/react"
import { ChevronRight, FolderOpen, Group, LayoutGrid, Maximize, Redo2, Plus, RotateCcw, Undo2, Workflow, X } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, BotaoIcone, cx, Vazio } from "@/components/ui"
import { useProjeto } from "@/services/consultas"
import { useComandos } from "@/stores/comandos"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { useNovaMontagem } from "@/stores/novaMontagem"
import { useEstacao } from "@/stores/workspace"
import { NovaVariavelNaHora } from "@/modules/variaveis/contexto"
import type { Grafo } from "@/types/montador"

/** Um número sem unidade na variável criada na hora fica nesta (a primeira é a de trabalho). */
const UNIDADES_DA_VARIAVEL = ["mm", "kN", "N", "kN·m", "N·mm", "MPa", "°", "%", ""] as const

import { CentroDaFolha } from "@/modules/formulas/formulas-de-artigos/Centro"
import { conferirLetras, formulaNova, type LetrasRepetidas, PerguntaDeLetras } from "./LetrasRepetidas"
import { Prancheta } from "./Canvas"
import { useCatalogoDaParte, useDocumentoAtivo, usePorChave, usePrancheta } from "./contexto"
import { comSubfluxo, nomeDoNo, subfluxo } from "./lib/grafo"

export function CentroDoMontador() {
  const { t } = useTranslation()
  const { aba, doc } = useDocumentoAtivo()
  const { data: catalogo } = useCatalogoDaParte()
  const porChave = usePorChave()
  const { carregar, executar, moverBlocos, desfazer, refazer, selecionar, destacar, navegar } = useFormulas()
  const { api, definirApi, densidade, definirDensidade } = usePrancheta()
  const registrar = useComandos((s) => s.registrar)
  const avisar = useMensagens((s) => s.avisar)
  const id = aba?.documentoId
  const [repetidas, perguntar] = useState<LetrasRepetidas | null>(null)

  useEffect(() => {
    if (id) void carregar(id)
  }, [id, carregar])

  useEffect(() => {
    if (!id) return
    return registrar({
      desfazer: () => void desfazer(id),
      refazer: () => void refazer(id),
      excluir: () => api?.excluirSelecao(),
      copiar: () => api?.copiar(),
      colar: () => api?.colar(),
      selecionarTudo: () => api?.selecionarTudo(),
      ajustar: () => api?.ajustar(),
      organizar: () => void api?.organizar(),
      rastrear: () => {
        const rastro = useFormulas.getState().docs[id]?.avaliacao?.resultado.marcas.rastro
        if (rastro?.length) destacar(id, rastro)
      },
      limpar: () => void executar(id, [{ acao: "limpar" }]),
    })
  }, [id, api, registrar, desfazer, refazer, executar, destacar])

  if (!aba) return <SemMontagem />
  if (!doc?.estado || !catalogo) {
    return <Vazio titulo={t(doc?.erro ? "builder.openFailed" : "builder.opening")}>{doc?.erro}</Vazio>
  }

  if (doc.avaliacao?.resultado.folha) return <CentroDaFolha key={aba.documentoId} />

  const estado = doc.estado
  const { grafo, conjuntos } = subfluxo(estado.grafo, doc.caminho)
  const caminho = conjuntos.map((n) => n.id)
  const prefixo = caminho.length ? `${caminho.join("/")}/` : ""
  const selecionados = grafo.nos.filter((n) => doc.selecao.includes(`${prefixo}${n.id}`))
  const mudarGrafo = (atual: Grafo, extra?: { colados?: Record<string, Record<string, string>> }) => {
    const colados = extra?.colados && Object.fromEntries(Object.entries(extra.colados).map(([senha, pares]) => [
      senha, Object.fromEntries(Object.entries(pares).map(([novo, original]) => [`${prefixo}${novo}`, `${prefixo}${original}`])),
    ]))
    // Uma fórmula de artigo pode trazer letras que a montagem já usa: antes de misturar, pergunta.
    const nova = caminho.length ? null : formulaNova(grafo, atual)
    void executar(aba.documentoId, [{ acao: "grafo", grafo: comSubfluxo(estado.grafo, caminho, atual), colados }])
      .then(async (feita) => {
        if (feita && nova) perguntar(await conferirLetras(aba.documentoId, doc.parte, feita.estado, nova))
      })
      .catch((erro: Error) => avisar("erro", erro.message))
  }
  const agrupar = async () => {
    const resposta = await executar(aba.documentoId, [{ acao: "conjunto", operacao: "agrupar", caminho, ids: selecionados.map((n) => n.id) }])
    if (!resposta) {
      const erro = useFormulas.getState().docs[aba.documentoId]?.erro
      if (erro) avisar("alerta", erro)
    }
  }
  const situacao = doc.avaliacao?.resultado.marcas.situacao
  const vista = doc.vistasDaPrancheta[prefixo]

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        <Botao onClick={() => useNovaMontagem.getState().abrir()}>
          <Plus size={13} />{t("newAssembly.button")}
        </Botao>
        <span className="rounded bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent" data-testid="parte-da-montagem">
          {t(`newAssembly.kind.${doc.parte ?? "solidos"}`)}
        </span>
        <div className="mx-1 h-5 w-px bg-line" />
        <select
          value={estado.modelo_atual ?? ""}
          onChange={(e) => e.target.value && void executar(aba.documentoId, [{ acao: "modelo", nome: e.target.value }])}
          className="h-7 max-w-[300px] rounded border border-line bg-surface px-1.5 text-[12px]"
          aria-label={t("builder.model")}
          data-testid="modelo"
        >
          <option value="">{estado.modelo_atual ? "" : t("builder.chooseModel")}</option>
          {[...new Set(catalogo.modelos.map((m) => m.pergunta))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((pergunta) => (
            <optgroup key={pergunta} label={pergunta}>
              {catalogo.modelos
                .filter((m) => m.pergunta === pergunta)
                .map((m) => (
                  <option key={m.nome} value={m.nome} title={m.dica}>
                    {m.nome}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <div className="mx-1 h-5 w-px bg-line" />
        <BotaoIcone rotulo={t("builder.undo")} atalho="Ctrl+Z" disabled={doc.calculando || !doc.passado.length} onClick={() => void desfazer(aba.documentoId)}>
          <Undo2 size={15} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("builder.redo")} atalho="Ctrl+Y" disabled={doc.calculando || !doc.futuro.length} onClick={() => void refazer(aba.documentoId)}>
          <Redo2 size={15} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("builder.arrange")} onClick={() => void api?.organizar()}>
          <LayoutGrid size={15} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("builder.fit")} atalho="F" onClick={() => api?.ajustar()}>
          <Maximize size={15} />
        </BotaoIcone>
        <BotaoIcone rotulo={t("builder.group")} disabled={selecionados.length < 2 || doc.calculando} onClick={() => void agrupar()}>
          <Group size={15} />
        </BotaoIcone>
        <div className="mx-1 h-5 w-px bg-line" />
        <NovaVariavelNaHora unidades={UNIDADES_DA_VARIAVEL} />
        <div className="mx-1 h-5 w-px bg-line" />
        <div className="flex items-center rounded border border-line" role="group" aria-label={t("builder.blockDetail")}>
          {(["compacto", "normal", "expandido"] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => definirDensidade(d)}
              className={cx("h-6 px-2 text-[11px] capitalize", densidade === d ? "bg-surface-2 text-text" : "text-muted")}
            >
              {t(`builder.density.${d}`)}
            </button>
          ))}
        </div>
        {doc.destaque && (
          <button
            type="button"
            onClick={() => destacar(aba.documentoId, null)}
            className="ml-2 inline-flex h-6 items-center gap-1 rounded bg-ok/15 px-2 text-[11px] text-ok"
          >
            {t("builder.traceHighlighted")} <X size={12} />
          </button>
        )}
        <div className="ml-auto flex items-center gap-2 text-[11.5px]">
          {situacao && (
            <span
              className={cx(
                "max-w-[420px] truncate",
                situacao.nivel === "ok" && "text-ok",
                situacao.nivel === "falta" && "text-accent",
                situacao.nivel === "alerta" && "text-warn",
                situacao.nivel === "erro" && "text-err",
              )}
              title={situacao.detalhe}
              data-testid="situacao"
            >
              <strong>{situacao.titulo}</strong>
              {situacao.detalhe && <span className="text-muted"> · {situacao.detalhe}</span>}
            </span>
          )}
          <BotaoIcone rotulo={t("builder.clear")} onClick={() => void executar(aba.documentoId, [{ acao: "limpar" }])}>
            <RotateCcw size={14} />
          </BotaoIcone>
        </div>
      </div>
      {caminho.length > 0 && (
        <nav aria-label={t("builder.path")} className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line bg-panel px-2">
          <Botao variante="fantasma" onClick={() => navegar(aba.documentoId, [])}>{t("builder.assembly")}</Botao>
          {conjuntos.map((n, i) => (
            <div className="flex shrink-0 items-center gap-0.5" key={n.id}>
              <ChevronRight size={12} className="text-muted" />
              {i === conjuntos.length - 1 ? (
                <span aria-current="location" className="px-2 text-[12px] font-semibold">{nomeDoNo(n, porChave)}</span>
              ) : (
                <Botao variante="fantasma" onClick={() => navegar(aba.documentoId, caminho.slice(0, i + 1))}>{nomeDoNo(n, porChave)}</Botao>
              )}
            </div>
          ))}
        </nav>
      )}
      <div className="relative min-h-0 flex-1">
        <ReactFlowProvider key={JSON.stringify([aba.documentoId, doc.restauracoes, caminho])}>
          <Prancheta
            grafo={grafo}
            prefixo={prefixo}
            marcas={doc.avaliacao?.resultado.marcas}
            porChave={porChave}
            lacos={catalogo.lacos}
            destaque={doc.destaque}
            densidade={densidade}
            viewportInicial={vista?.restauracao === doc.restauracoes ? vista.viewport : undefined}
            selecaoInicial={grafo.nos.filter((n) => doc.selecao.includes(`${prefixo}${n.id}`)).map((n) => n.id)}
            aoMudarVista={(viewport) => useFormulas.getState().guardarVista(aba.documentoId, prefixo, doc.restauracoes, viewport)}
            aoMudarGrafo={mudarGrafo}
            aoMover={(atual) => moverBlocos(aba.documentoId, comSubfluxo(estado.grafo, caminho, atual))}
            aoSelecionar={(ids) => selecionar(aba.documentoId, ids.map((id) => `${prefixo}${id}`))}
            aoRecusar={(texto) => avisar("alerta", texto)}
            registrarApi={definirApi}
          />
        </ReactFlowProvider>
        {repetidas?.documentoId === aba.documentoId && (
          <PerguntaDeLetras key={repetidas.no} pergunta={repetidas} fechar={() => perguntar(null)} />
        )}
        {doc.calculando && (
          <div className="pointer-events-none absolute top-2 right-2 rounded bg-panel/90 px-2 py-1 text-[11px] text-muted shadow" role="status">
            {t("builder.calculating")}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * O centro sem montagem aberta: as montagens do projeto para abrir com um clique e o botão de criar
 * uma nova, ali mesmo. Sem projeto aberto, diz isso e leva à lista de projetos.
 */
function SemMontagem() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const abrirAba = useEstacao((s) => s.abrirAba)
  const irPara = useEstacao((s) => s.irPara)
  const projeto = useProjeto(projetoId)
  if (!projetoId) {
    return (
      <Vazio titulo={t("builder.noProject")}>
        <p>{t("formulaParts.noProject")}</p>
        <Botao variante="primario" className="mt-2" onClick={() => irPara("overview")}>
          <FolderOpen size={13} />{t("docs.openProject")}
        </Botao>
      </Vazio>
    )
  }
  const montagens = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula")
    .sort((a, b) => a.nome.localeCompare(b.nome))
  return (
    <div className="flex h-full items-center justify-center p-6">
      <section aria-label={t("builder.projectAssemblies")} className="w-full max-w-lg space-y-3 rounded-lg border border-line bg-panel p-4">
        <div>
          <h2 className="text-[13px] font-semibold">{t("builder.noAssembly")}</h2>
          <p className="text-[12px] text-muted">{t("builder.openHelp")}</p>
        </div>
        <Botao variante="primario" onClick={() => useNovaMontagem.getState().abrir()}>
          <Plus size={13} />{t("shell.newAssembly")}
        </Botao>
        <div className="space-y-1">
          <h3 className="text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{t("builder.projectAssemblies")}</h3>
          {projeto.isPending ? <p className="text-muted">{t("formulaParts.loading")}</p>
            : montagens.length === 0 ? <p className="text-muted">{t("builder.noProjectAssemblies")}</p>
              : <ul className="max-h-[50vh] overflow-y-auto">{montagens.map((d) => <li key={d.id}>
                <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent-soft"
                  onClick={() => abrirAba({ documentoId: d.id, projetoId, tipo: "formula", nome: d.nome })}>
                  <Workflow size={13} className="shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{d.nome}</span>
                  <span className="shrink-0 text-muted">{t("formulaParts.version", { versao: d.versao })}</span>
                </button>
              </li>)}</ul>}
        </div>
      </section>
    </div>
  )
}
