/**
 * Conjuntos mecânicos no Studio (Adendo A, P2): o documento `assembly` do projeto, o esquema 2D,
 * as tabelas editáveis do modelo e o equilíbrio determinado resolvido pelo backend.
 *
 * Modos: **Modelo** (árvore, esquema e as tabelas Componentes, Interfaces, Fontes e casos e
 * Parâmetros, com a conferência ao lado) e **Resultados** (reações por interface e caso, em λ quando
 * λ é incógnita, resíduos de equilíbrio e caminho de carga destacado no esquema).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FilePlus, Plus, Save, Trash2, Upload } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"

import { Botao, BotaoIcone, cx, Secao, Vazio } from "@/components/ui"
import {
  conferirConjunto, criarDocumento, exemplosDeConjunto, gravarDocumento, obterDocumento, resolverConjunto,
  unidadesDoConjunto,
} from "@/services/api"
import { useMensagens } from "@/stores/mensagens"
import { MODOS_DO_CONJUNTO, useEstacao, type ModoDoConjunto } from "@/stores/workspace"

import { Esquema } from "./Esquema"
import {
  aplicarCasos, aplicarComponentes, aplicarFontes, aplicarInterfaces, aplicarParametros, assinatura,
  conjuntoVazio, ErroDaTabela, FORMATO, linhasDeCasos, linhasDeComponentes, linhasDeFontes,
  linhasDeInterfaces, linhasDeParametros, TIPOS_DE_INTERFACE, textoDaReacao, type Conjunto,
} from "./lib/conjunto"

type Rascunho = { versao: number; conjunto: Conjunto; alterado: boolean }
const CAMPO = "h-6 w-full min-w-0 rounded border border-line bg-surface px-1 text-[12px]"
const SUBABAS = ["Componentes", "Interfaces", "Fontes e casos", "Parâmetros"] as const
const NOME_DO_ESTADO: Record<string, string> = {
  valido: "Válido", indeterminado: "Indeterminado", incompativel: "Incompatível", desatualizado: "Desatualizado",
}

export function CentroDoConjunto() {
  const { abas, abaAtiva, projetoId, abrirAba, irPara } = useEstacao()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const aba = abas.find((a) => a.documentoId === abaAtiva && a.tipo === "assembly")
  const criar = useMutation({
    mutationFn: (id: string) => criarDocumento(id, "assembly", "Conjunto", { formato: FORMATO, conjunto: conjuntoVazio() }),
    onSuccess: (doc) => {
      abrirAba({ documentoId: doc.id, tipo: "assembly", nome: doc.nome, projetoId: doc.projeto_id })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!aba) {
    return (
      <Vazio titulo="Conjuntos mecânicos">
        <Botao variante="primario" disabled={criar.isPending} data-testid="novo-conjunto"
          onClick={() => (projetoId ? criar.mutate(projetoId) : irPara("overview"))}>
          <FilePlus size={14} /> {projetoId ? "Novo conjunto" : "Abrir um projeto"}
        </Botao>
      </Vazio>
    )
  }
  return <DocumentoDeConjunto key={aba.documentoId} documento={aba.documentoId} />
}

function DocumentoDeConjunto({ documento }: { documento: string }) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const chave = useMemo(() => ["rascunho-do-conjunto", documento], [documento])
  const modo = useEstacao((s) => s.vistas[documento]?.modoDoConjunto) ?? "Modelo"
  const trocarModo = useEstacao((s) => s.definirModoDoConjunto)
  const [subaba, definirSubaba] = useState<(typeof SUBABAS)[number]>("Componentes")
  const [selecionada, selecionar] = useState<string | null>(null)

  const rascunho = useQuery({
    queryKey: chave, staleTime: Infinity, gcTime: Infinity,
    queryFn: async (): Promise<Rascunho> => {
      const doc = await obterDocumento(documento)
      const salvo = doc.conteudo as { formato?: string; conjunto?: Conjunto }
      return { versao: doc.versao, conjunto: salvo.formato === FORMATO && salvo.conjunto ? salvo.conjunto : conjuntoVazio(), alterado: false }
    },
  })
  const conjunto = rascunho.data?.conjunto
  // Só o modelo (sem as posições do esquema) entra na chave: mover caixa não pede conta.
  const chaveDoModelo = conjunto ? assinatura(conjunto) : ""
  const conferencia = useQuery({
    queryKey: ["conferencia-do-conjunto", chaveDoModelo],
    queryFn: ({ signal }) => conferirConjunto(conjunto!, signal),
    enabled: !!conjunto, placeholderData: (a) => a,
  })
  const resultado = useQuery({
    queryKey: ["resultado-do-conjunto", chaveDoModelo],
    queryFn: ({ signal }) => resolverConjunto(conjunto!, signal),
    enabled: !!conjunto && conjunto.instancias.length > 0, placeholderData: (a) => a,
  })
  const exemplos = useQuery({ queryKey: ["exemplos-de-conjunto"], queryFn: exemplosDeConjunto, staleTime: Infinity })
  const unidades = useQuery({ queryKey: ["unidades-do-conjunto"], queryFn: unidadesDoConjunto, staleTime: Infinity })

  function mudar(novo: Conjunto) {
    consultas.setQueryData<Rascunho>(chave, (atual) => atual && { ...atual, conjunto: novo, alterado: true })
  }

  const salvar = useMutation({
    mutationFn: async () => {
      const atual = consultas.getQueryData<Rascunho>(chave)!
      const gravado = await gravarDocumento(documento, atual.versao, { formato: FORMATO, conjunto: atual.conjunto })
      consultas.setQueryData<Rascunho>(chave, (depois) =>
        depois && { ...depois, versao: gravado.versao, alterado: depois.conjunto !== atual.conjunto })
    },
    onSuccess: () => {
      avisar("ok", "Conjunto salvo no projeto.")
      void consultas.invalidateQueries({ queryKey: ["projeto"] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })

  if (!rascunho.data || !conjunto) {
    return <Vazio titulo={rascunho.isError ? "O conjunto não abriu" : "Abrindo o conjunto…"}>{rascunho.error?.message}</Vazio>
  }
  const res = resultado.data
  const casoMostrado = conjunto.casos[0]?.id
  const caminho = new Set((res?.caminho?.[casoMostrado ?? ""] ?? []).flat())
  const rotulos = Object.fromEntries((res?.reacoes ?? [])
    .filter((r) => r.caso === casoMostrado && r.grau === "uy")
    .map((r) => [r.interface, textoDaReacao(r)]))
  const diagnosticos = conferencia.data?.diagnosticos ?? []

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        <div role="tablist" aria-label="Modos do conjunto" className="flex items-center gap-0.5">
          {MODOS_DO_CONJUNTO.map((m: ModoDoConjunto) => (
            <button key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => trocarModo(documento, m)}
              className={cx("h-7 rounded px-2.5 text-[12px]", modo === m ? "bg-surface-2 font-semibold" : "text-muted hover:text-text")}>
              {m}
            </button>
          ))}
        </div>
        <div className="ml-2 text-[11.5px] text-muted" data-testid="estado-do-conjunto">
          {resultado.isFetching ? "Resolvendo…" : res ? NOME_DO_ESTADO[res.estado] : conjunto.instancias.length ? "" : "Conjunto vazio"}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {(exemplos.data ?? []).map((ex) => (
            <Botao key={ex.id} data-testid="carregar-exemplo"
              onClick={() => mudar({ ...(ex as unknown as Conjunto), revisao: conjunto.revisao + 1 })}>
              <Upload size={14} /> Carregar exemplo: {ex.nome.toLowerCase()}
            </Botao>
          ))}
          <Botao disabled={!rascunho.data.alterado || salvar.isPending} onClick={() => salvar.mutate()} data-testid="salvar-conjunto">
            <Save size={14} /> {rascunho.data.alterado ? "Salvar conjunto" : "Salvo"}
          </Botao>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[180px_minmax(0,1fr)]">
        <Arvore conjunto={conjunto} selecionada={selecionada} aoSelecionar={selecionar} />
        <div className="grid min-h-0 grid-rows-[minmax(180px,45%)_minmax(0,1fr)]">
          <div className="min-h-0 border-b border-line bg-bg p-2">
            {conjunto.instancias.length ? (
              <Esquema conjunto={conjunto} selecionada={selecionada} aoSelecionar={selecionar}
                rotulos={modo === "Resultados" ? rotulos : {}} caminho={modo === "Resultados" ? caminho : undefined}
                aoMover={(id, esquema) => mudar({
                  ...conjunto, instancias: conjunto.instancias.map((i) => (i.id === id ? { ...i, esquema } : i)),
                })} />
            ) : (
              <p className="p-4 text-[12px] text-muted">Sem componentes. Carregue o exemplo ou acrescente na tabela Componentes.</p>
            )}
          </div>
          <div className="min-h-0 overflow-auto p-2">
            {modo === "Modelo" ? (
              <>
                <div role="tablist" aria-label="Tabelas do modelo" className="mb-2 flex gap-0.5">
                  {SUBABAS.map((s) => (
                    <button key={s} type="button" role="tab" aria-selected={subaba === s} onClick={() => definirSubaba(s)}
                      className={cx("h-7 rounded px-2.5 text-[12px]", subaba === s ? "bg-surface-2 font-semibold" : "text-muted hover:text-text")}>
                      {s}
                    </button>
                  ))}
                </div>
                <TabelasDoModelo subaba={subaba} conjunto={conjunto} aoMudar={mudar}
                  unidadesDeForca={unidades.data?.forca ?? ["N", "kN"]} />
                {diagnosticos.length > 0 && (
                  <Secao titulo="Conferência">
                    <ul className="space-y-0.5 text-[12px]" data-testid="diagnosticos-do-conjunto">
                      {diagnosticos.map((d, k) => (
                        <li key={k} className={d.nivel === "erro" ? "text-err" : "text-warn"}>
                          <b>{d.onde}</b>: {d.texto}
                        </li>
                      ))}
                    </ul>
                  </Secao>
                )}
              </>
            ) : (
              <Resultados conjunto={conjunto} resultado={res} erro={resultado.error?.message} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Arvore({ conjunto, selecionada, aoSelecionar }: { conjunto: Conjunto; selecionada: string | null; aoSelecionar: (id: string) => void }) {
  return (
    <nav aria-label="Árvore do conjunto" className="min-h-0 overflow-y-auto border-r border-line bg-panel py-1 text-[12px]">
      <div className="truncate px-2 py-1 font-semibold" title={conjunto.nome}>{conjunto.nome}</div>
      {conjunto.instancias.map((i) => (
        <div key={i.id}>
          <button type="button" onClick={() => aoSelecionar(i.id)} data-testid={`arvore-${i.id}`}
            className={cx("w-full truncate py-0.5 pr-2 pl-4 text-left hover:bg-surface", selecionada === i.id && "bg-accent-soft text-accent")}>
            {i.nome}
          </button>
          {selecionada === i.id && (
            <ul className="pl-7 text-[11px] text-muted">
              {i.portas.map((p) => <li key={p.id}>porta {p.id} ({p.ponto.coordenadas[0]}; {p.ponto.coordenadas[1]}) mm</li>)}
              {i.regioes.map((r) => <li key={r.id}>região {r.id}</li>)}
              {i.modelos.map((m) => <li key={m.id}>modelo {m.id}: {m.subfluxo.nome} v{m.subfluxo.versao}</li>)}
            </ul>
          )}
        </div>
      ))}
    </nav>
  )
}

// ---------------------------------------------------------------- tabelas editáveis

interface Coluna<L> { chave: keyof L & string; titulo: string; opcoes?: [string, string][]; largura?: string }

/**
 * Tabela de linhas de texto: a edição fica local até sair da célula (ou Enter); então a tabela
 * inteira volta ao contrato. Erro de leitura aparece embaixo e nada é gravado.
 */
function Tabela<L extends object>({ nome, linhas, colunas, aplicar, nova }: {
  nome: string; linhas: L[]; colunas: Coluna<L>[]; aplicar: (linhas: L[]) => void; nova: () => L
}) {
  const [erro, definirErro] = useState("")
  function gravar(novas: L[]) {
    try {
      aplicar(novas)
      definirErro("")
    } catch (e) {
      if (e instanceof ErroDaTabela) definirErro(e.message)
      else throw e
    }
  }
  const celula = (k: number, c: Coluna<L>, valor: string): ReactNode => {
    const trocar = (v: string | boolean) => gravar(linhas.map((l, j) => (j === k ? { ...l, [c.chave]: v } : l)))
    if (typeof (linhas[k] as Record<string, unknown>)[c.chave] === "boolean") {
      return <input type="checkbox" aria-label={`${c.titulo} da linha ${k + 1}`} checked={(linhas[k] as Record<string, unknown>)[c.chave] as boolean}
        onChange={(e) => trocar(e.target.checked)} />
    }
    if (c.opcoes) {
      return <select className={CAMPO} aria-label={`${c.titulo} da linha ${k + 1}`} value={valor} onChange={(e) => trocar(e.target.value)}>
        {c.opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    }
    return <input key={valor} className={CAMPO} aria-label={`${c.titulo} da linha ${k + 1}`} defaultValue={valor}
      data-testid={`${nome}-${k}-${c.chave}`}
      onBlur={(e) => e.target.value !== valor && trocar(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
  }
  return (
    <div className="mb-3">
      <table className="w-full border-collapse text-[12px]" aria-label={nome}>
        <thead>
          <tr className="text-left text-muted">
            {colunas.map((c) => <th key={c.chave} className={cx("px-1 py-0.5 font-normal", c.largura)}>{c.titulo}</th>)}
            <th className="w-6" />
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, k) => (
            <tr key={k}>
              {colunas.map((c) => <td key={c.chave} className="px-0.5 py-px">{celula(k, c, String((l as Record<string, unknown>)[c.chave] ?? ""))}</td>)}
              <td>
                <BotaoIcone rotulo={`Remover linha ${k + 1} de ${nome}`} onClick={() => gravar(linhas.filter((_, j) => j !== k))}>
                  <Trash2 size={12} />
                </BotaoIcone>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 flex items-center gap-2">
        <Botao onClick={() => gravar([...linhas, nova()])}><Plus size={13} /> Linha</Botao>
        {erro && <span className="text-[12px] text-err" role="alert">{erro}</span>}
      </div>
    </div>
  )
}

function proximoId(prefixo: string, usados: string[]): string {
  let n = usados.length + 1
  while (usados.includes(`${prefixo}${n}`)) n++
  return `${prefixo}${n}`
}

function TabelasDoModelo({ subaba, conjunto, aoMudar, unidadesDeForca }: {
  subaba: (typeof SUBABAS)[number]; conjunto: Conjunto; aoMudar: (c: Conjunto) => void; unidadesDeForca: string[]
}) {
  const instancias = conjunto.instancias.map((i) => i.id)
  if (subaba === "Componentes") {
    return <Tabela nome="Componentes" linhas={linhasDeComponentes(conjunto)}
      colunas={[{ chave: "id", titulo: "Id", largura: "w-28" }, { chave: "nome", titulo: "Nome" }, { chave: "portas", titulo: "Portas (nome=x;y em mm)" }]}
      aplicar={(l) => aoMudar(aplicarComponentes(conjunto, l))}
      nova={() => ({ id: proximoId("peca", instancias), nome: "Peça", portas: "p=0;0" })} />
  }
  if (subaba === "Interfaces") {
    return <Tabela nome="Interfaces" linhas={linhasDeInterfaces(conjunto)}
      colunas={[
        { chave: "id", titulo: "Id", largura: "w-20" },
        { chave: "tipo", titulo: "Tipo", opcoes: Object.entries(TIPOS_DE_INTERFACE) },
        { chave: "a", titulo: "Lado a (peça.porta)" }, { chave: "b", titulo: "Lado b (peça.porta ou solo)" },
        { chave: "graus", titulo: "Graus transferidos" },
      ]}
      aplicar={(l) => aoMudar(aplicarInterfaces(conjunto, l))}
      nova={() => ({ id: proximoId("i", conjunto.interfaces.map((i) => i.id)), tipo: "articulacao" as const, a: `${instancias[0] ?? "peca"}.p`, b: "solo", graus: "padrão" })} />
  }
  if (subaba === "Parâmetros") {
    return <Tabela nome="Parâmetros" linhas={linhasDeParametros(conjunto)}
      colunas={[{ chave: "id", titulo: "Id", largura: "w-28" }, { chave: "incognita", titulo: "Incógnita (λ da trajetória)" }, { chave: "valor", titulo: "Valor (vazio = sem número)" }]}
      aplicar={(l) => aoMudar(aplicarParametros(conjunto, l))}
      nova={() => ({ id: proximoId("p", conjunto.parametros.map((p) => p.id)), incognita: false, valor: "1" })} />
  }
  return (
    <>
      <Tabela nome="Fontes" linhas={linhasDeFontes(conjunto)}
        colunas={[
          { chave: "id", titulo: "Id", largura: "w-16" },
          { chave: "instancia", titulo: "Peça", opcoes: instancias.map((i) => [i, i]) },
          { chave: "x", titulo: "x (mm)" }, { chave: "y", titulo: "y (mm)" },
          { chave: "fx", titulo: "Fx" }, { chave: "fy", titulo: "Fy" },
          { chave: "unidade", titulo: "Unidade", opcoes: unidadesDeForca.map((u) => [u, u]) },
          { chave: "multiplicador", titulo: "Multiplicador" },
        ]}
        aplicar={(l) => aoMudar(aplicarFontes(conjunto, l))}
        nova={() => ({ id: proximoId("F", conjunto.fontes.map((f) => f.id)), instancia: instancias[0] ?? "", x: "0", y: "0", fx: "0", fy: "-1", unidade: "kN", multiplicador: "" })} />
      <Tabela nome="Casos" linhas={linhasDeCasos(conjunto)}
        colunas={[{ chave: "id", titulo: "Id", largura: "w-16" }, { chave: "nome", titulo: "Nome" }, { chave: "parcelas", titulo: "Parcelas (fonte ou fator×fonte)" }]}
        aplicar={(l) => aoMudar(aplicarCasos(conjunto, l))}
        nova={() => ({ id: proximoId("c", conjunto.casos.map((k) => k.id)), nome: "Caso", parcelas: conjunto.fontes.map((f) => f.id).join(", ") })} />
    </>
  )
}

// ---------------------------------------------------------------- resultados

const GRAU = { ux: "Rx", uy: "Ry", rz: "Mz", uz: "Rz", rx: "Mx", ry: "My" } as const

function Resultados({ conjunto, resultado, erro }: {
  conjunto: Conjunto; resultado: import("@/services/api").ResultadoDoConjunto | undefined; erro?: string
}) {
  if (erro) return <p className="text-[12px] text-err">{erro}</p>
  if (!resultado) return <p className="text-[12px] text-muted">Monte o conjunto no modo Modelo.</p>
  const nomeDoCaso = Object.fromEntries(conjunto.casos.map((k) => [k.id, k.nome]))
  return (
    <div className="space-y-3 text-[12px]" data-testid="resultados-do-conjunto">
      <div>
        Estado: <b data-testid="estado-do-resultado">{NOME_DO_ESTADO[resultado.estado]}</b>
        {resultado.faltam.map((f) => <p key={f} className="text-muted">Falta: {f}</p>)}
        {resultado.avisos.map((a) => <p key={a} className="text-warn">{a}</p>)}
      </div>
      {resultado.reacoes.length > 0 && (
        <Secao titulo="Reações nas interfaces (esforço do lado b sobre o lado a)">
          <table className="w-full border-collapse" aria-label="Reações">
            <thead><tr className="text-left text-muted"><th>Interface</th><th>Caso</th><th>Componente</th><th>Valor</th></tr></thead>
            <tbody>
              {resultado.reacoes.map((r) => (
                <tr key={`${r.interface}-${r.caso}-${r.grau}`} data-testid={`reacao-${r.interface}-${r.grau}`}>
                  <td>{r.interface}</td><td>{nomeDoCaso[r.caso] ?? r.caso}</td><td>{GRAU[r.grau]}</td>
                  <td className="font-mono">{textoDaReacao(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Secao>
      )}
      {Object.entries(resultado.equilibrio).map(([caso, residuos]) => (
        <Secao key={caso} titulo={`Equilíbrio — ${nomeDoCaso[caso] ?? caso} (resíduo, N ou N·mm)`}>
          <ul className="font-mono">{Object.entries(residuos).map(([corpo, r]) => <li key={corpo}>{corpo}: {r.toExponential(2)}</li>)}</ul>
        </Secao>
      ))}
      {Object.entries(resultado.caminho).map(([caso, caminhos]) => (
        <Secao key={caso} titulo={`Caminho de carga — ${nomeDoCaso[caso] ?? caso}`}>
          <ul data-testid="caminho-de-carga">{caminhos.map((c) => <li key={c.join()}>{c.join(" → ")}</li>)}</ul>
        </Secao>
      ))}
    </div>
  )
}
