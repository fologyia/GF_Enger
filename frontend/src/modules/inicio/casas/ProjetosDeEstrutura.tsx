/**
 * Os projetos de estrutura metálica: começar um soltando os arquivos da macro e voltar aos que já existem, cada um com a
 * foto do 3D dele, a etapa em que está e se as barras atendem.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Box, Ellipsis, FolderPlus, History, Trash2 } from "lucide-react"
import { useState, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"

import { useMenuDeContexto } from "@/components/MenuDeContexto"
import { LugarDeSoltar, useSoltar } from "@/components/soltar"
import { Botao, BotaoIcone } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { quando } from "@/lib/quando"
import { BaixarMacro, type Vista } from "@/modules/modelo/Envio"
import { Andamento, PAGINA_DA_SEQUENCIA, useSequencia } from "@/modules/modelo/Sequencia"
import { uso } from "@/modules/pecas/modelo"
import { abrirDocumentoDoProjeto, pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { criarProjeto } from "@/services/api"
import { useApagarProjeto } from "@/services/apagar"
import { useModulos } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao, type Modulo } from "@/stores/workspace"

import { combina, semAcento } from "../areas"
import { Desenho, type NomeDoDesenho } from "../desenhos"
import { CartaoComFoto, GRADE_DE_FOTOS, Titulo } from "../pecas"

type Estrutura = Projetos["EstruturaNaLista"]

const rota = "/api/v1/modelo/structures"
const ACEITOS = ".csv,.txt,.json"
/** Duas filas numa tela de 1920; o resto abre a pedido. */
const A_VISTA = 14

/** O nome que o projeto ganha: "mesa_metalon_esqueleto.csv" é da peça "Mesa metalon". */
export function nomeDaPeca(arquivos: readonly Pick<File, "name">[]): string {
  const nomes = arquivos.map((a) => a.name.replace(/\.[^.]+$/, "").replace(/[\s_]+/g, " ").trim())
  const daMacro = nomes.map((n) => /^(.+?) (?:esqueleto|lista de corte)/i.exec(n)?.[1]).find(Boolean)
  const nome = daMacro ?? nomes[0] ?? ""
  return nome.charAt(0).toLocaleUpperCase() + nome.slice(1)
}

const igual = (a: string, b: string) => [a, b].map((n) => semAcento(n).replace(/[\s_]+/g, " ").trim()).every((n, _, todos) => n === todos[0])

/** O nome com o primeiro número livre: "Mesa (2)". */
export function nomeLivre(nome: string, usados: readonly string[]): string {
  for (let n = 2; ; n++) if (!usados.some((u) => igual(u, `${nome} (${n})`))) return `${nome} (${n})`
}

function abrirNaSequencia(projeto: string, vista: Modulo = PAGINA_DA_SEQUENCIA) {
  const estacao = useEstacao.getState()
  estacao.abrirProjeto(projeto)
  estacao.definirPassoAPasso(true)
  estacao.irPara(vista)
}

/** Um projeto novo, com a peça dentro ou em branco, ou a peça nova num projeto que já existe (`projeto`). */
function useComecar() {
  const cliente = useQueryClient()
  return useMutation({
    mutationFn: async ({ nome, arquivos, projeto }: { nome: string; arquivos?: File[]; projeto?: string }) => {
      if (!arquivos) return { id: (await criarProjeto(nome)).id, avisos: [] }
      const corpo = new FormData()
      arquivos.forEach((a) => corpo.append("arquivos", a))
      if (!projeto) corpo.append("nome", nome)
      else corpo.append("versao", String((await pedido<Vista>(`/api/v1/modelo/projects/${projeto}`, "GET")).documento?.versao ?? 0))
      const vista = await pedido<Vista>(projeto ? `/api/v1/modelo/projects/${projeto}/import/solidworks` : rota, "POST", corpo)
      return { id: vista.documento!.projeto_id, avisos: vista.avisos }
    },
    onSuccess: async ({ id, avisos }) => {
      if (avisos.length) useMensagens.getState().avisar("alerta", avisos.join(" "))
      abrirNaSequencia(id)
      await Promise.all([["projetos"], ["projeto", id]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
    },
  })
}

type Comecar = ReturnType<typeof useComecar>
interface MesmoNome { nome: string; arquivos: File[]; projeto: Estrutura }

function Comeco({ comecar, receber, sobre, repetido, responder, nomes }: {
  comecar: Comecar; receber: (arquivos: File[]) => void; sobre: boolean
  repetido: MesmoNome | null; responder: (r: null) => void; nomes: readonly string[]
}) {
  const { t } = useTranslation()
  const [nome, setNome] = useState("")
  return <section aria-label={t("structures.start")} className="rounded-[9px] border border-line bg-panel p-3 text-[12.5px]">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <LugarDeSoltar titulo={t("structures.drop")} ajuda={t("structures.dropHelp")} rotulo={t("structures.files")} aceitos={ACEITOS}
        enviar={receber} sobre={sobre} ocupado={comecar.isPending} />
      <div className="flex flex-col items-start gap-2">
        <BaixarMacro tipo="lista">{t("model.macroList")}</BaixarMacro>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (nome.trim()) comecar.mutate({ nome: nome.trim() }) }}>
          <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} placeholder={t("projects.newName")} aria-label={t("projects.newName")}
            className="h-7 w-52 rounded border border-line bg-surface px-2 text-[12px] outline-none focus:border-accent" />
          <Botao type="submit" disabled={!nome.trim() || comecar.isPending}><FolderPlus size={14} aria-hidden />{t("structures.blank")}</Botao>
        </form>
      </div>
    </div>
    {repetido && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
      <p className="mr-2">{t("structures.sameName", { nome: repetido.projeto.nome })}</p>
      <Botao variante="primario" onClick={() => { comecar.mutate({ nome: repetido.nome, arquivos: repetido.arquivos, projeto: repetido.projeto.projeto_id }); responder(null) }}>{t("structures.update")}</Botao>
      <Botao onClick={() => { comecar.mutate({ nome: nomeLivre(repetido.nome, nomes), arquivos: repetido.arquivos }); responder(null) }}>{t("structures.another", { nome: nomeLivre(repetido.nome, nomes) })}</Botao>
      <Botao variante="fantasma" onClick={() => responder(null)}>{t("project.cancel")}</Botao>
    </div>}
    <div className="empty:hidden [&:not(:empty)]:mt-2">
      {comecar.isPending && <p role="status">{t("structures.reading")}</p>}
      <ErroProjeto erro={comecar.error} />
    </div>
  </section>
}

function CartaoDoProjeto({ e, desenhos, acoes }: { e: Estrutura; desenhos: Partial<Record<string, NomeDoDesenho>>; acoes: (onde: MouseEvent, e: Estrutura) => void }) {
  const { t } = useTranslation()
  const aberto = useEstacao((s) => s.projetoId === e.projeto_id)
  const modulos = useModulos().data
  const { dados, etapas, proxima } = useSequencia(e.na_sequencia ? e.projeto_id : null)
  const { ultimo } = e
  const ferramenta = tituloNoIdioma(modulos?.find((m) => m.id === ultimo?.modulo)?.ferramentas.find((f) => f.id === ultimo?.ferramenta)?.titulo)
  const desenho = e.foto ? undefined : desenhos[ultimo?.ferramenta ?? ""]
  const reprovadas = etapas.filter((x) => x.fase === "verificar" && x.estado === "erro")
  // Na sequência, "atende" é só o das barras; uma etapa reprovada reprova o projeto.
  const [atende, texto, valor] = !e.na_sequencia ? [ultimo?.atende, t(ultimo?.atende ? "area.passes" : "area.fails"), ultimo?.uso]
    : reprovadas.length ? [false, t("area.fails"), dados?.atende === false ? dados.uso : null] : [dados?.atende, t("structures.barsPass"), dados?.uso]
  const hora = <span className="ml-auto shrink-0">{quando(e.atualizado_em)}</span>
  return <CartaoComFoto nome={e.nome} dica={e.nome} marca={aberto ? t("structures.isOpen") : undefined}
    abrir={() => e.na_sequencia || !ultimo ? abrirNaSequencia(e.projeto_id) : abrirDocumentoDoProjeto(ultimo)} onContextMenu={(onde) => acoes(onde, e)}
    foto={e.foto ? `${rota}/${e.projeto_id}/picture?v=${e.foto}` : undefined}
    semFoto={desenho ? <Desenho nome={desenho} className="w-3/4" /> : <span className="flex flex-col items-center gap-2 text-[12px] text-muted">
      <Box size={34} strokeWidth={1.2} aria-hidden />{!e.foto && t("structures.noModel")}</span>}
    selo={atende == null ? null : { cor: atende ? "border-ok/50 text-ok" : "border-err/50 text-err", dica: reprovadas.map((x) => x.nome).join(" · ") || undefined,
      texto: <>{texto}{valor != null && ` ${uso(valor)}`}</> }}
    detalhes={<span className="mt-1 flex min-h-[27px] flex-col justify-end">
      {e.na_sequencia ? dados ? <Andamento dados={dados} fim={hora} /> : <span className="flex text-[11px] text-muted">{hora}</span>
        : <span className="flex gap-2 text-[12px] text-muted"><span className="truncate">{[ferramenta, ultimo?.nome].filter(Boolean).join(" · ")}</span>{hora}</span>}
    </span>}>
    <div className="flex h-9 items-center gap-1 border-t border-line pr-1.5 pl-3 text-[12px]">
      {proxima && <button type="button" disabled={!proxima.vista} title={proxima.motivo ?? t("model.flow.continueAt", { n: proxima.numero, nome: proxima.nome })}
        onClick={() => abrirNaSequencia(e.projeto_id, proxima.vista)}
        className="flex min-w-0 items-center gap-1.5 text-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-muted">
        <span className="truncate">{proxima.numero}. {proxima.nome}</span><ArrowRight size={14} aria-hidden className="shrink-0" /></button>}
      <BotaoIcone rotulo={t("structures.actions", { nome: e.nome })} className="ml-auto shrink-0" onClick={(onde) => acoes(onde, e)}><Ellipsis size={15} /></BotaoIcone>
    </div>
  </CartaoComFoto>
}

export function ProjetosDeEstrutura({ filtro, desenhos }: { filtro: string; desenhos: Partial<Record<string, NomeDoDesenho>> }) {
  const { t } = useTranslation()
  const bloqueio = useMotivoDoModulo("modelo")
  const lista = useQuery({ queryKey: ["projetos", "estruturas"], queryFn: () => pedido<Estrutura[]>(rota, "GET"), refetchOnMount: "always" })
  const [todos, mostrarTodos] = useState(false)
  const [repetido, perguntar] = useState<MesmoNome | null>(null)
  const comecar = useComecar()
  const excluir = useApagarProjeto()
  const { abrir, menu } = useMenuDeContexto()
  const receber = (arquivos: File[]) => {
    const nome = nomeDaPeca(arquivos), projeto = lista.data?.find((e) => igual(e.nome, nome))
    comecar.reset()
    perguntar(projeto ? { nome, arquivos, projeto } : null)
    if (!projeto) comecar.mutate({ nome, arquivos })
  }
  const { sobre, lugar } = useSoltar(receber, ACEITOS)
  const achados = (lista.data ?? []).filter((e) => combina([e.nome, e.ultimo?.nome].join(" "), filtro))
  const vistos = todos || filtro ? achados : achados.slice(0, A_VISTA)
  const acoes = (onde: MouseEvent, e: Estrutura) => abrir(onde, [
    { rotulo: t("structures.data"), aoEscolher: () => { useEstacao.getState().abrirProjeto(e.projeto_id); useEstacao.getState().irPara("ferramenta:plataforma/gestao_projetos") } },
    { rotulo: t("delete.project"), icone: <Trash2 size={13} />, perigo: true, desligado: excluir.pendente,
      aoEscolher: () => excluir.apagar({ id: e.projeto_id, nome: e.nome, documentos: { length: e.documentos } }) },
  ])
  return <div className="flex flex-col gap-4" {...(bloqueio ? {} : lugar)}>
    {menu}
    {!filtro && !bloqueio && <Comeco comecar={comecar} receber={receber} sobre={sobre} repetido={repetido} responder={perguntar} nomes={(lista.data ?? []).map((e) => e.nome)} />}
    <ErroProjeto erro={lista.error} />
    {lista.isPending ? <p role="status" className="text-muted">{t("projects.loading")}</p> : vistos.length > 0 && <section aria-label={t("shell.projects")}>
      <Titulo Icone={History}>{t("shell.projects")}</Titulo>
      <ul className={GRADE_DE_FOTOS} data-testid="projetos-de-estrutura">{vistos.map((e) => <CartaoDoProjeto key={e.projeto_id} e={e} desenhos={desenhos} acoes={acoes} />)}</ul>
      {achados.length > vistos.length && <Botao className="mt-3" onClick={() => mostrarTodos(true)}>{t("structures.all", { count: achados.length })}</Botao>}
    </section>}
  </div>
}
