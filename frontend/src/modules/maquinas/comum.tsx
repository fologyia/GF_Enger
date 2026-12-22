import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Plus, Trash2 } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"

import { idiomaAtual, traduzir as t } from "@/idioma"
import { Botao, NomeComAjuda } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { Grupo } from "@/modules/plataforma/TelaDeCalculo"
import { campo, ErroProjeto, TabelaProjeto, linhas, objeto } from "@/modules/plataforma/ProjetoUI"
import { pedido, useAtenderPedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { mensagemDoErro } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

export const rota = "/api/v1/machines"
export type Ferramenta = "assistente_cargas" | "ajustes_e_tolerancias"
export type Entrada = Record<string, unknown>
export type Pedido = Projetos["PedidoMaquina"]
export type Catalogo = Projetos["CatalogoMaquinas"]
export type Campo = Projetos["CampoMaquina"]
export type Coluna = Projetos["ColunaMaquina"]
export type Resultado = Projetos["ResultadoMaquina"]
export type Documento = Projetos["MaquinaGravada"]

export function useCatalogo() {
  return useQuery({ queryKey: ["catalogo-maquinas"], queryFn: () => pedido<Catalogo>(rota + "/catalog", "GET") })
}

export function usePrevia(ferramenta: Ferramenta, dados: Pedido | null) {
  const chave = JSON.stringify(dados)
  const [estavel, estabilizar] = useState(chave)
  useEffect(() => {
    const espera = window.setTimeout(() => estabilizar(chave), 220)
    return () => window.clearTimeout(espera)
  }, [chave])
  const consulta = useQuery({
    queryKey: ["previa-maquinas", ferramenta, estavel],
    queryFn: () => pedido<Resultado>(rota + "/" + ferramenta + "/preview", "POST", JSON.parse(estavel)),
    enabled: dados !== null && estavel === chave,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const pendente = dados !== null && (estavel !== chave || consulta.isFetching)
  return { resultado: dados ? consulta.data : undefined, erro: pendente ? null : consulta.error, pendente }
}

export const texto = (valor: unknown, casas = 4): string => {
  if (typeof valor === "number") return new Intl.NumberFormat(idiomaAtual(), { maximumFractionDigits: casas }).format(valor)
  if (typeof valor === "boolean") return valor ? t("machines.yes") : t("machines.no")
  if (Array.isArray(valor)) return valor.map((v) => texto(v, casas)).join(", ")
  if (typeof valor === "string") return valor || "—"
  if (valor && typeof valor === "object") return Object.entries(valor).map(([k, v]) => k + " " + texto(v, casas)).join(", ")
  return "—"
}

export const rotulo = (c: Coluna) => t(c.rotulo) + (c.unidade ? " (" + c.unidade + ")" : "")
export const padroes = (campos: Campo[]) => Object.fromEntries(campos.map((c) => [c.chave, c.padrao]))
export const visivel = (c: Campo, entrada: Entrada) => !c.quando || c.quando[1].includes(entrada[c.quando[0]])

export function Controle({ c, valor, mudar, nome = rotulo(c), descricao }: {
  c: Coluna & { passo?: number | null }; valor: unknown; mudar: (valor: unknown) => void; nome?: string; descricao?: string
}) {
  if (typeof c.padrao === "boolean") return <input type="checkbox" aria-label={nome} aria-description={descricao} checked={valor === true}
    onChange={(e) => mudar(e.currentTarget.checked)} />
  if (c.opcoes.length) return <select className={campo} aria-label={nome} aria-description={descricao} value={String(valor ?? "")}
    onChange={(e) => mudar(e.currentTarget.value)}>
    {c.opcional && <option value="">—</option>}
    {c.opcoes.map((o) => <option key={o}>{o}</option>)}
  </select>
  if (typeof c.padrao === "number" || (c.padrao === null && c.opcional)) {
    return <input type="number" aria-label={nome} aria-description={descricao} className={campo} min={c.minimo ?? undefined}
      max={c.maximo ?? undefined} step={c.passo ?? "any"} value={typeof valor === "number" ? valor : ""}
      onChange={(e) => mudar(Number.isFinite(e.currentTarget.valueAsNumber) ? e.currentTarget.valueAsNumber : null)} />
  }
  return <input aria-label={nome} aria-description={descricao} className={campo} value={typeof valor === "string" ? valor : ""}
    onChange={(e) => mudar(e.currentTarget.value)} />
}

export function EditarTabela({ colunas, valores, mudar, adicionar = t("machines.addRow"), limite = 500 }: {
  colunas: Coluna[]; valores: Entrada[]; mudar: (v: Entrada[]) => void; adicionar?: string; limite?: number
}) {
  return <div className="space-y-2">
    <TabelaProjeto colunas={[...colunas.map(rotulo), t("machines.actions")]} linhas={valores.map((linha, i) => [
      ...colunas.map((c) => <div key={c.chave} className={c.opcoes.length ? "min-w-32" : "min-w-24"} title={t(c.ajuda)}>
        <Controle c={c} nome={rotulo(c) + " · " + (i + 1)} valor={linha[c.chave]}
          mudar={(v) => mudar(valores.map((l, j) => j === i ? { ...l, [c.chave]: v } : l))} />
      </div>),
      <Botao key="remover" aria-label={t("machines.removeRow", { row: i + 1 })} onClick={() => mudar(valores.filter((_, j) => j !== i))}>
        <Trash2 size={13} />
      </Botao>,
    ])} />
    <Botao disabled={valores.length >= limite} onClick={() => mudar([...valores, Object.fromEntries(colunas.map((c) => [c.chave, c.padrao]))])}>
      <Plus size={13} /> {adicionar}
    </Botao>
  </div>
}

/** Os campos do caso. Os simples vão para o painel, um por linha; os de tabela são largos e ficam no centro. */
export function Campos({ campos, entrada, mudar, so }: {
  campos: Campo[]; entrada: Entrada; mudar: (chave: string, v: unknown) => void; so: "simples" | "tabelas"
}) {
  const valores = { ...padroes(campos), ...entrada }
  const mostrar = campos.filter((c) => visivel(c, valores) && (so === "tabelas") === !!c.colunas.length)
  if (so === "tabelas") {
    return <>{mostrar.map((c) => <div key={c.chave} className="space-y-1">
      <p className="font-medium">{rotulo(c)}</p>
      {c.ajuda && <p className="text-muted">{t(c.ajuda)}</p>}
      <EditarTabela colunas={c.colunas} valores={linhas(valores[c.chave])} mudar={(v) => mudar(c.chave, v)} />
    </div>)}</>
  }
  const secoes = [...new Set(mostrar.map((c) => c.secao))]
  return <>{secoes.map((secao) => <Grupo key={secao} titulo={secao || t("screen.inputs")}>
    {mostrar.filter((c) => c.secao === secao).map((c) => <label data-campo key={c.chave} className="grid content-start gap-1">
      <span className="text-muted"><NomeComAjuda titulo={rotulo(c)} ajuda={c.ajuda ? t(c.ajuda) : undefined} /></span>
      <Controle c={c} valor={valores[c.chave]} mudar={(v) => mudar(c.chave, v)} descricao={c.ajuda ? t(c.ajuda) : undefined} />
    </label>)}
  </Grupo>)}</>
}

export function Documentos({ ferramenta, dados, pronto, titulo, abrir, children }: {
  ferramenta: Ferramenta; dados: Pedido | null; pronto: boolean; titulo: string;
  abrir: (p: Pedido) => void; children: (barra: ReactNode) => ReactNode
}) {
  const projetoId = useEstacao((s) => s.projetoId)
  const [selecao, selecionar] = useState<{ projeto: string | null; doc: Documento } | null>(null)
  const doc = selecao?.projeto === projetoId ? selecao?.doc : undefined
  const [nome, nomear] = useState("")
  const cache = useQueryClient()
  const caminho = rota + "/" + ferramenta
  const documentos = caminho + "/projects/" + projetoId
  const chave = ["documentos-maquinas", ferramenta, projetoId]
  const lista = useQuery({ queryKey: chave, queryFn: () => pedido<Documento[]>(documentos, "GET"), enabled: !!projetoId })
  const salvar = useMutation({
    mutationFn: (atualizar: boolean) => {
      const atual = atualizar ? doc?.documento : undefined
      return pedido<Documento>(atual ? documentos + "/" + atual.id : documentos, atual ? "PUT" : "POST",
        { ...dados, nome: nome.trim() || titulo, versao: atual?.versao ?? 0 })
    },
    onSuccess: (d) => {
      selecionar({ projeto: projetoId, doc: d })
      nomear(d.documento.nome)
      void cache.invalidateQueries({ queryKey: chave })
      void cache.invalidateQueries({ queryKey: ["projetos"] })
    },
  })
  const exportar = useMutation({
    mutationFn: async (formato: "csv" | "docx") => {
      const resposta = await fetch(caminho + "/report/" + formato, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados),
      })
      if (!resposta.ok) throw new Error(mensagemDoErro(await resposta.json()))
      baixarArquivo(await resposta.blob(), ferramenta + "." + formato)
    },
  })
  const alterado = !!doc && (JSON.stringify(doc.pedido) !== JSON.stringify(dados) || !!nome.trim() && nome.trim() !== doc.documento.nome)
  const escolher = (escolhido: Documento | undefined) => {
    selecionar(escolhido ? { projeto: projetoId, doc: escolhido } : null)
    nomear(escolhido?.documento.nome ?? "")
    if (escolhido) abrir(escolhido.pedido)
  }
  useAtenderPedido(lista.data, (d) => { if (d.documento.id !== doc?.documento.id) escolher(d) })
  return children(<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    {projetoId && <section aria-label={t("machines.projectDocuments")} className="contents">
      <label htmlFor="calculo-aberto" className="sr-only">{t("machines.openDocument")}</label>
      <select id="calculo-aberto" className={campo + " !w-56"} value={doc?.documento.id ?? ""}
        onChange={(e) => escolher(lista.data?.find((d) => d.documento.id === e.currentTarget.value))}>
        <option value="">{t("machines.newCalculation")}</option>
        {lista.data?.map((d) => <option key={d.documento.id} value={d.documento.id}>{d.documento.nome}</option>)}
      </select>
      {dados && <>
        <label htmlFor="calculo-nome" className="sr-only">{t("machines.calculationName")}</label>
        <input id="calculo-nome" className={campo + " !w-44"} placeholder={t("machines.calculationName")} value={nome}
          onChange={(e) => nomear(e.currentTarget.value)} />
        <Botao disabled={!pronto || salvar.isPending} onClick={() => salvar.mutate(false)}>{t("machines.saveNew")}</Botao>
      </>}
      {doc && <>
        <Botao disabled={!pronto || salvar.isPending || !alterado} onClick={() => salvar.mutate(true)}>{t("machines.update")}</Botao>
        <RegistrarNoProjeto projetoId={projetoId} documentoId={doc.documento.id} versao={doc.documento.versao}
          motivo={alterado ? t("machines.saveForRecord") : undefined} />
      </>}
    </section>}
    {dados && <div className="ml-auto flex flex-wrap gap-2">
      <Botao disabled={!pronto || exportar.isPending} onClick={() => exportar.mutate("csv")}><Download size={14} /> CSV</Botao>
      <Botao disabled={!pronto || exportar.isPending} onClick={() => exportar.mutate("docx")}><Download size={14} /> Word</Botao>
    </div>}
    <ErroProjeto erro={lista.error ?? salvar.error ?? exportar.error} />
  </div>)
}

export function trocarCota(cota: Projetos["CotaMaquina"], entrada: Entrada, campos: Campo[], valor: number): Entrada {
  if (cota.linha == null || !cota.coluna) return { ...entrada, [cota.campo]: valor }
  const valores = linhas(entrada[cota.campo] ?? campos.find((c) => c.chave === cota.campo)?.padrao)
  return { ...entrada, [cota.campo]: valores.map((l, i) => i === cota.linha ? { ...objeto(l), [cota.coluna!]: valor } : l) }
}
