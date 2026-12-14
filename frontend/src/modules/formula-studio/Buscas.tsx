import { useQuery, useQueryClient } from "@tanstack/react-query"
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react"

import { Botao } from "@/components/ui"
import { cancelarBusca, consultarBusca, iniciarBusca, obterOpcoesDeBusca } from "@/services/api"
import { parteDe } from "@/stores/formulas"
import type { components } from "@/types/api"
import type { Acao, EstadoDaMontagem } from "@/types/montador"

import { numeroDaCelula } from "./lib/planilha"

type Contrato = components["schemas"]
type Trabalho = Contrato["BuscaEmAndamento"]
type Pedido = Contrato["PedidoDeFaixas"] | Contrato["PedidoDeCatalogo"]
type Campo = "de" | "ate" | "passo"
const Grafico = lazy(() => import("./GraficoDeExploracao"))
const campos: { id: Campo; rotulo: string }[] = [
  { id: "de", rotulo: "De" }, { id: "ate", rotulo: "Até" }, { id: "passo", rotulo: "Passo" },
]
const input = "h-7 min-w-0 rounded border border-line bg-surface px-2 text-[12px]"
const numero = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
const uso = (n: number | null) => n === null ? "—" : `${numero(n * 100)} %`
const emCurso = (t: Trabalho | undefined) => t?.situacao === "executando" || t?.situacao === "cancelando"

function Tabela({ titulo, cabecalho, linhas }: { titulo: string; cabecalho: string[]; linhas: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={titulo} className="w-full text-left whitespace-nowrap">
        <thead><tr>{cabecalho.map((h) => <th key={h} scope="col" className="px-2 py-1">{h}</th>)}</tr></thead>
        <tbody>
          {linhas.map((l, i) => <tr key={i}>{l.map((v, j) => <td key={j} className="border-t border-line px-2 py-1">{v}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  )
}

function ResultadoDeFaixas({ dados }: { dados: Contrato["ResultadoDeFaixas"] }) {
  const medidas = Object.keys(dados.grade[0]?.valores ?? {})
  const final = dados.convergido
  return (
    <section aria-label="Resultado da busca em faixas" className="space-y-2">
      <p>Testou {numero(dados.testadas)} combinações. Passaram {numero(dados.aprovadas)}.</p>
      {final && (
        <p className="text-ok">
          <strong>Ponto de convergência</strong>{" "}
          {Object.entries(final.valores).map(([chave, v]) => `${chave} = ${numero(v)}`).join(" · ")}
          {". "}Uso de {uso(final.uso)}. Manda {final.manda}.
          {final.area != null && ` Área de ${numero(final.area)} mm².`}
        </p>
      )}
      {!!dados.alertas.length && <ul className="list-disc pl-4 text-warn">{dados.alertas.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      {!!dados.grade.length && (
        <>
          <h4 className="font-semibold">Melhores da grade</h4>
          <Tabela titulo="Melhores da grade" cabecalho={[...medidas, "Uso", "Área (mm²)", "Manda"]}
            linhas={dados.grade.map((r) => [...medidas.map((k) => numero(r.valores[k])), uso(r.uso), numero(r.area), r.manda])} />
        </>
      )}
      {dados.mapa && (
        <Suspense fallback={<p role="status">Carregando o mapa de uso…</p>}>
          <Grafico dados={dados.mapa} titulo="Mapa de uso da busca" />
          {dados.mapa.terceira && <p className="text-muted">Mapa com {dados.mapa.terceira}.</p>}
        </Suspense>
      )}
      {!!dados.rodadas.length && (
        <details>
          <summary className="cursor-pointer">Como convergiu</summary>
          <Tabela titulo="Rodadas do refinamento" cabecalho={["Rodada", "Largura da busca", "Uso", "Área (mm²)"]}
            linhas={dados.rodadas.map((r) => [r.numero, uso(r.meia_largura), uso(r.uso), numero(r.area)])} />
        </details>
      )}
    </section>
  )
}

function ResultadoDeCatalogo({ dados, no, ocupado, aplicar }: {
  dados: Contrato["ResultadoDeCatalogo"]; no: string; ocupado: boolean
  aplicar: (acao: Acao) => Promise<unknown>
}) {
  const [peca, escolher] = useState(dados.pecas_aprovadas[0] ?? "")
  return (
    <section aria-label="Resultado do catálogo" className="space-y-2">
      <p>Testou {numero(dados.testadas)} peças. Passaram {numero(dados.aprovadas)}.</p>
      {dados.melhor ? <p className="text-ok"><strong>A mais leve que passa</strong>{" "}
        {dados.melhor.nome}. Uso de {uso(dados.melhor.uso)}. Manda {dados.melhor.manda}.
      </p> : <p className="text-warn">Nenhuma peça passa.
        {dados.linhas[0] && ` A que chega mais perto é ${dados.linhas[0].nome}, com uso de ${uso(dados.linhas[0].uso)}.`}
      </p>}
      {!!dados.alertas.length && <ul className="list-disc pl-4 text-warn">{dados.alertas.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      <Tabela titulo="Peças testadas" cabecalho={["Peça", "Massa (kg/m)", "Uso", "Manda", "Situação"]}
        linhas={dados.linhas.map((p) => [p.nome, numero(p.massa), uso(p.uso), p.manda, p.passa ? "Passa" : "Não passa"])} />
      {dados.pecas_aprovadas.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-0.5">
            Peça para usar no bloco {no}
            <select className={input} value={peca} onChange={(e) => escolher(e.target.value)} disabled={ocupado}>
              {dados.pecas_aprovadas.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <Botao variante="primario" disabled={ocupado || !peca}
            onClick={() => void aplicar({ acao: "catalogo", no, nome: peca })}>Usar esta peça</Botao>
        </div>
      )}
    </section>
  )
}

export function Buscas({ documento, assinatura, estado, visivel, ocupado, erroDoPedido, aplicar }: {
  documento: string; assinatura: string
  estado: EstadoDaMontagem; visivel: boolean; ocupado: boolean; erroDoPedido: string | null
  aplicar: (acao: Acao) => Promise<unknown>
}) {
  const [modo, definirModo] = useState<Pedido["tipo"] | null>(null)
  const [selecao, selecionar] = useState<string[] | null>(null)
  const [faixas, definirFaixas] = useState<Record<string, Partial<Record<Campo, string>>>>({})
  const [objetivo, definirObjetivo] = useState("")
  const [no, definirNo] = useState("")
  const [familias, definirFamilias] = useState<string[] | null>(null)
  const [trabalho, definirTrabalho] = useState<{ inicio: Trabalho; no: string } | null>(null)
  const [iniciando, definirInicio] = useState(false)
  const [erro, definirErro] = useState("")
  const cliente = useQueryClient()
  const aberto = useRef(true)
  const ativo = useRef<string | null>(null)
  useEffect(() => {
    aberto.current = true
    return () => {
      aberto.current = false
      if (ativo.current) void cancelarBusca(ativo.current).catch(() => {})
    }
  }, [])

  const opcoes = useQuery({
    queryKey: ["opcoes-de-busca", documento, assinatura, estado.unidades, selecao],
    queryFn: ({ signal }) => obterOpcoesDeBusca(estado, selecao ?? [], signal, parteDe(documento)),
    enabled: visivel && modo !== null,
    retry: false,
    staleTime: 60_000,
  })
  const dados = opcoes.data
  const escolhidas = selecao ?? (dados?.alvo ? [dados.alvo] : [])
  const objetivoAtual = dados?.objetivos.includes(objetivo) ? objetivo : dados?.objetivos[0]
  const fonte = dados?.fontes.find((f) => f.no === no) ?? dados?.fontes[0]
  const familiasAtuais = familias ?? fonte?.familias ?? []
  const chaveDoTrabalho = ["busca-em-andamento", trabalho?.inicio.id]
  const consulta = useQuery({
    queryKey: chaveDoTrabalho,
    queryFn: ({ signal }) => consultarBusca(trabalho?.inicio.id ?? "", signal),
    enabled: trabalho !== null,
    initialData: trabalho?.inicio,
    refetchInterval: (q) => emCurso(q.state.data) ? 350 : false,
    retry: false,
  })
  const atual = consulta.data
  const travado = ocupado || iniciando || emCurso(atual)

  const iniciar = async () => {
    if (travado) return
    definirErro("")
    definirInicio(true)
    try {
      const snapshot = estado as unknown as Record<string, unknown>
      let pedido: Pedido
      if (modo === "faixas" && dados && objetivoAtual) {
        const entradas = escolhidas.map((chave) => {
          const padrao = dados.letras.find((l) => l.chave === chave)
          if (!padrao) throw new Error("A letra selecionada não está mais na montagem.")
          const ler = (id: Campo) => {
            const entrada = faixas[chave]?.[id]
            const v = entrada === undefined ? padrao[id] : numeroDaCelula(entrada)
            if (v === null) throw new Error(`Preencha a faixa de ${padrao.texto}.`)
            return v
          }
          return { chave, de: ler("de"), ate: ler("ate"), passo: ler("passo") }
        })
        pedido = { tipo: "faixas", parte: parteDe(documento), estado: snapshot, faixas: entradas, objetivo: objetivoAtual }
      } else if (modo === "catalogo" && fonte) {
        pedido = { tipo: "catalogo", parte: parteDe(documento), estado: snapshot, no: fonte.no, familias: familiasAtuais }
      } else return
      const inicio = await iniciarBusca(pedido)
      if (!aberto.current) { await cancelarBusca(inicio.id); return }
      ativo.current = inicio.id
      definirTrabalho({ inicio, no: pedido.tipo === "catalogo" ? pedido.no : "" })
    } catch (falha) {
      if (aberto.current) definirErro(falha instanceof Error ? falha.message : String(falha))
    } finally {
      if (aberto.current) definirInicio(false)
    }
  }

  const cancelar = async () => {
    if (!atual) return
    try {
      const cancelado = await cancelarBusca(atual.id)
      await cliente.cancelQueries({ queryKey: chaveDoTrabalho })
      cliente.setQueryData(chaveDoTrabalho, cancelado)
    } catch (falha) {
      definirErro(falha instanceof Error ? falha.message : String(falha))
    }
  }

  return (
    <section aria-label="Procurar soluções" className="space-y-2 border-b border-line p-3 text-[12px]">
      <div className="flex flex-wrap gap-2">
        <Botao aria-pressed={modo === "faixas"} disabled={travado} onClick={() => definirModo(modo === "faixas" ? null : "faixas")}>Procurar em faixas</Botao>
        <Botao aria-pressed={modo === "catalogo"} disabled={travado} onClick={() => definirModo(modo === "catalogo" ? null : "catalogo")}>Escolher do catálogo</Botao>
      </div>
      {modo && opcoes.isPending && <p role="status">Preparando as opções de busca…</p>}
      {modo && opcoes.isError && <p role="alert" className="text-err">{opcoes.error.message}</p>}
      {modo === "faixas" && dados && (
        <fieldset disabled={travado} className="space-y-2">
          <details>
            <summary className="cursor-pointer">Incógnitas ({escolhidas.length} de {dados.maximo_de_incognitas})</summary>
            <div className="flex flex-wrap gap-2">
              {dados.letras.map((l) => <label key={l.chave} className="flex items-center gap-1">
                <input type="checkbox" checked={escolhidas.includes(l.chave)}
                  disabled={!escolhidas.includes(l.chave) && escolhidas.length >= dados.maximo_de_incognitas}
                  onChange={(e) => selecionar(e.target.checked ? [...escolhidas, l.chave] : escolhidas.filter((k) => k !== l.chave))} />
                {l.texto} · {l.nome}
              </label>)}
            </div>
          </details>
          {escolhidas.map((k) => {
            const letra = dados.letras.find((l) => l.chave === k)
            if (!letra) return null
            return <div key={k} className="flex flex-wrap gap-2">
              {campos.map(({ id, rotulo }) => <label key={id} className="flex w-32 flex-col">
                {letra.texto} · {rotulo}{letra.unidade ? ` (${letra.unidade})` : ""}
                <input className={input} inputMode="decimal" value={faixas[k]?.[id] ?? String(letra[id]).replace(".", ",")}
                  onChange={(e) => definirFaixas({ ...faixas, [k]: { ...faixas[k], [id]: e.target.value } })} />
              </label>)}
            </div>
          })}
          {escolhidas.length ? (
            <label className="flex max-w-xs flex-col">Objetivo da busca
              <select className={input} value={objetivoAtual ?? ""} onChange={(e) => definirObjetivo(e.target.value)}>
                {dados.objetivos.map((o) => <option key={o}>{o}</option>)}
              </select>
            </label>
          ) : <p className="text-muted">Escolha ao menos uma incógnita.</p>}
          <Botao variante="primario" disabled={!objetivoAtual || !escolhidas.length || opcoes.isFetching}
            onClick={() => void iniciar()}>Iniciar busca em faixas</Botao>
        </fieldset>
      )}
      {modo === "catalogo" && dados && (
        fonte ? (
          <fieldset disabled={travado} className="space-y-2">
            <label className="flex max-w-xs flex-col">Bloco do catálogo
              <select className={input} value={fonte.no} onChange={(e) => { definirNo(e.target.value); definirFamilias(null) }}>
                {dados.fontes.map((f) => <option value={f.no} key={f.no}>{f.rotulo} ({f.no})</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              {fonte.familias.map((f) => <label key={f} className="flex items-center gap-1">
                <input type="checkbox" checked={familiasAtuais.includes(f)}
                  onChange={(e) => definirFamilias(e.target.checked ? [...familiasAtuais, f] : familiasAtuais.filter((v) => v !== f))} />
                {f}
              </label>)}
            </div>
            <Botao variante="primario" disabled={!familiasAtuais.length} onClick={() => void iniciar()}>Testar peças do catálogo</Botao>
          </fieldset>
        ) : <p className="text-muted">A montagem não tem bloco com peças de catálogo e condições para conferir.</p>
      )}
      {iniciando && <p role="status">Iniciando a busca…</p>}
      {atual && (
        <div className="space-y-2">
          <p role="status" className="flex items-center gap-2">
            {atual.fase}
            {emCurso(atual) && <progress aria-label="Progresso da busca" className="w-24" />}
            {atual.situacao === "executando" && <Botao onClick={() => void cancelar()}>Cancelar busca</Botao>}
          </p>
          {atual.erro && <p role="alert" className="text-err">{atual.erro}</p>}
          {atual.resultado?.tipo === "faixas" && <ResultadoDeFaixas dados={atual.resultado} />}
          {atual.resultado?.tipo === "catalogo" && trabalho && (
            <ResultadoDeCatalogo key={atual.id} dados={atual.resultado} no={trabalho.no} ocupado={travado} aplicar={aplicar} />
          )}
        </div>
      )}
      {(erro || consulta.error || erroDoPedido) && <p role="alert" className="text-err">{erro || consulta.error?.message || erroDoPedido}</p>}
    </section>
  )
}
