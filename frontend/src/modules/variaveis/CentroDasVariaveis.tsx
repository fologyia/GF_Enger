/**
 * Variáveis do projeto: uma tabela por projeto com nome, conta, unidade e descrição. O valor sai na
 * hora, com a grandeza conferida; cada mudança é gravada ao sair do campo. "Usada em" mostra os
 * campos dos documentos que recebem a variável e se estão em dia.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, Plus, Sparkles, Trash2, Variable } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { Botao, cx, Secao, Vazio } from "@/components/ui"
import {
  avaliarTabela, conteudoDasVariaveis, textoDaGrandeza, UNIDADES_SUGERIDAS, type LinhaDeVariavel,
} from "@/lib/variaveis"
import { criarDocumento, ErroDaApi, gravarDocumento, obterDocumento, usosDasVariaveis, type ResumoDeDocumento } from "@/services/api"
import { useProjeto } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao, type Aba } from "@/stores/workspace"

import { NOME_DAS_VARIAVEIS } from "./contexto"

const CAMPO = "h-7 w-full min-w-0 rounded border border-line bg-surface px-1.5 text-[12px]"

const EXEMPLO: LinhaDeVariavel[] = [
  { nome: "F", expressao: "10", unidade: "kN", descricao: "Força aplicada no braço" },
  { nome: "F_pino", expressao: "25% * F", unidade: "kN", descricao: "Parte que vai para o pino" },
  { nome: "F_braco", expressao: "F - F_pino", unidade: "kN", descricao: "O resto, no braço" },
  { nome: "M_braco", expressao: "F_braco * 300 mm", unidade: "kN·m", descricao: "Momento no braço (300 mm)" },
]

export function CentroDasVariaveis() {
  const projetoId = useEstacao((s) => s.projetoId)
  const projeto = useProjeto(projetoId)
  const { abrirAba, irPara } = useEstacao()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const documento = projeto.data?.documentos.find((d) => d.tipo === "variables") ?? null
  const criar = useMutation({
    mutationFn: (linhas: LinhaDeVariavel[]) =>
      criarDocumento(projetoId!, "variables", NOME_DAS_VARIAVEIS, conteudoDasVariaveis(linhas) as unknown as Record<string, unknown>),
    onSuccess: async (doc) => {
      await consultas.invalidateQueries({ queryKey: ["projeto", projetoId] })
      abrirAba({ documentoId: doc.id, projetoId: doc.projeto_id, tipo: "variables", nome: doc.nome })
    },
    onError: (e) => avisar("erro", e.message),
  })
  if (!projetoId) return <Vazio titulo="Nenhum projeto aberto"><Botao onClick={() => irPara("overview")}>Abrir projeto</Botao></Vazio>
  if (!projeto.data) return <Vazio titulo="Abrindo o projeto…">{projeto.error?.message}</Vazio>
  if (!documento) {
    return (
      <Vazio titulo="Variáveis do projeto">
        <div className="max-w-md space-y-2 text-[12px]">
          <p>
            Valores com nome que valem para todos os documentos do projeto. Por exemplo, a força no braço{" "}
            <b>F = 10 kN</b>, e a parte que vai para o pino <b>F_pino = 25% * F</b>. Num campo da montagem ou do conjunto,
            digite <b>=F_pino</b>: o campo recebe 2,5 kN e avisa quando F mudar.
          </p>
          <div className="flex justify-center gap-2">
            <Botao variante="primario" disabled={criar.isPending} onClick={() => criar.mutate(EXEMPLO)} data-testid="criar-variaveis-exemplo">
              <Sparkles size={13} /> Começar com um exemplo
            </Botao>
            <Botao disabled={criar.isPending} onClick={() => criar.mutate([{ nome: "", expressao: "", unidade: "", descricao: "" }])}
              data-testid="criar-variaveis">
              <Plus size={13} /> Tabela vazia
            </Botao>
          </div>
        </div>
      </Vazio>
    )
  }
  return <EditorDasVariaveis key={documento.id} documento={documento} documentos={projeto.data.documentos} />
}

function EditorDasVariaveis({ documento, documentos }: { documento: ResumoDeDocumento; documentos: ResumoDeDocumento[] }) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const { abrirAba } = useEstacao()
  const doc = useQuery({ queryKey: ["documento-das-variaveis", documento.id, documento.versao], queryFn: () => obterDocumento(documento.id), staleTime: Infinity })
  const [linhas, definirLinhas] = useState<LinhaDeVariavel[] | null>(null)
  const versao = useRef(documento.versao)
  const [aberta, definirAberta] = useState<string | null>(null)
  const [geracao, definirGeracao] = useState(0)
  useEffect(() => {
    // Também quando a tabela foi gravada por fora (uma variável criada na hora num campo).
    if (doc.data && (linhas === null || doc.data.versao > versao.current)) {
      versao.current = doc.data.versao
      const lidas = ((doc.data.conteudo as { variaveis?: LinhaDeVariavel[] }).variaveis ?? [])
      definirLinhas(lidas.map((l) => ({ nome: l.nome ?? "", expressao: l.expressao ?? "", unidade: l.unidade ?? "", descricao: l.descricao ?? "" })))
    }
  }, [doc.data, linhas])
  const assinatura = documentos.map((d) => `${d.id}:${d.versao}`).join(",")
  const usos = useQuery({
    queryKey: ["usos-das-variaveis", documento.projeto_id, assinatura],
    queryFn: () => usosDasVariaveis(documento.projeto_id),
    placeholderData: (a) => a,
  })
  const avaliada = useMemo(() => avaliarTabela(linhas ?? []), [linhas])

  // Uma gravação por vez: duas mudanças seguidas com o servidor lento mandariam a mesma versão e a
  // segunda voltaria como conflito (409). Cada uma espera a anterior e parte da versão que ela deu.
  const fila = useRef<Promise<unknown>>(Promise.resolve())
  const gravar = useMutation({
    mutationFn: (novas: LinhaDeVariavel[]) => {
      const vez = fila.current.catch(() => undefined).then(async () => {
        const gravado = await gravarDocumento(documento.id, versao.current, conteudoDasVariaveis(novas) as unknown as Record<string, unknown>)
        versao.current = gravado.versao
        return gravado
      })
      fila.current = vez
      return vez
    },
    onSuccess: (gravado) => {
      consultas.setQueryData(["documento-das-variaveis", gravado.id, gravado.versao], gravado)
      void consultas.invalidateQueries({ queryKey: ["projeto", gravado.projeto_id] })
    },
    onError: (erro) => {
      avisar("erro", erro instanceof ErroDaApi && erro.status === 409
        ? "As variáveis foram mudadas em outra janela: recarregue antes de continuar."
        : erro.message)
    },
  })
  if (!linhas) return <Vazio titulo="Abrindo as variáveis…">{doc.error?.message}</Vazio>

  const mudar = (novas: LinhaDeVariavel[]) => {
    definirLinhas(novas)
    gravar.mutate(novas)
  }
  const mudarLinha = (k: number, parcial: Partial<LinhaDeVariavel>) => {
    const atual = linhas[k]!
    if (Object.entries(parcial).every(([c, v]) => atual[c as keyof LinhaDeVariavel] === v)) return
    if (parcial.nome !== undefined && atual.nome.trim()) {
      const usada = (usos.data ?? []).filter((u) => u.variaveis.includes(atual.nome.trim()))
      if (usada.length && !window.confirm(`${atual.nome} é usada em ${usada.length} campo(s). Com outro nome, eles ficam com a referência quebrada até você trocar a conta neles. Renomear assim mesmo?`)) {
        definirGeracao((g) => g + 1)
        return
      }
    }
    mudar(linhas.map((l, j) => (j === k ? { ...l, ...parcial } : l)))
  }
  const novoNome = () => {
    let n = linhas.length + 1
    while (linhas.some((l) => l.nome === `V${n}`)) n++
    return `V${n}`
  }

  return (
    <div className="h-full overflow-y-auto p-3 text-[12px]" data-testid="editor-das-variaveis">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-1.5 text-[14px] font-semibold"><Variable size={16} /> {documento.nome}</h1>
        <span className="text-muted" data-testid="estado-das-variaveis">
          {gravar.isPending ? "Gravando…" : gravar.isError ? "Não gravado" : "Gravado"}
        </span>
      </div>
      <Secao titulo="Como usar">
        <ul className="list-disc space-y-0.5 pl-4 text-muted">
          <li>Num campo de valor (Montador: valores da montagem; Conjunto: cargas e "resiste a"), digite <b className="text-text">=</b> e o nome: <code>=F_pino</code>, ou uma conta: <code>=F/4</code>. Ao digitar "=" aparece a lista.</li>
          <li>O campo guarda a conta. Mudou aqui, o documento avisa e atualiza com um clique; o memorial consolidado não sai com campo desatualizado.</li>
          <li>Contas: <code>+ − * / ^</code>, parênteses, <code>25%</code>, <code>1/4</code>, unidade no número (<code>2 kN</code>, <code>300 mm</code>, <code>30°</code>), <code>raiz()</code>, <code>sen(30°)</code>, <code>cos()</code>, <code>min(a; b)</code>, <code>max(a; b)</code>, <code>pi</code>. A grandeza é conferida: força + comprimento é erro.</li>
          <li>Unidade vazia: a conta decide (força sai em kN, momento em kN·m). Um número sozinho vale na unidade escolhida.</li>
        </ul>
      </Secao>
      <table className="mt-2 w-full border-collapse" aria-label="Variáveis do projeto">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            <th className="w-32 px-1 font-medium">Nome</th>
            <th className="px-1 font-medium">Conta</th>
            <th className="w-24 px-1 font-medium">Unidade</th>
            <th className="w-40 px-1 font-medium">Valor</th>
            <th className="px-1 font-medium">Descrição</th>
            <th className="w-24 px-1 font-medium">Usada em</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {avaliada.linhas.map((l, k) => {
            const usadaEm = (usos.data ?? []).filter((u) => l.nome.trim() && u.variaveis.includes(l.nome.trim()))
            const atrasados = usadaEm.filter((u) => u.situacao !== "em dia").length
            return [
              <tr key={`l${k}`} className="border-t border-line align-top" data-testid={`variavel-${k}`}>
                <td className="p-1">
                  <input key={`n${k}-${l.nome}-${geracao}`} className={cx(CAMPO, "font-mono")} defaultValue={l.nome} aria-label={`Nome da variável ${k + 1}`}
                    data-testid={`variavel-${k}-nome`} placeholder="F_pino"
                    onBlur={(e) => mudarLinha(k, { nome: e.target.value.trim() })} onKeyDown={enter} />
                </td>
                <td className="p-1">
                  <input key={`e${k}-${l.expressao}`} className={cx(CAMPO, "font-mono")} defaultValue={l.expressao} aria-label={`Conta de ${l.nome || `variável ${k + 1}`}`}
                    data-testid={`variavel-${k}-conta`} placeholder="10 kN · 25% * F · F/4"
                    onBlur={(e) => mudarLinha(k, { expressao: e.target.value })} onKeyDown={enter} />
                </td>
                <td className="p-1">
                  <input key={`u${k}-${l.unidade}`} className={CAMPO} defaultValue={l.unidade} list="unidades-das-variaveis" placeholder="auto"
                    aria-label={`Unidade de ${l.nome || `variável ${k + 1}`}`} data-testid={`variavel-${k}-unidade`}
                    onBlur={(e) => mudarLinha(k, { unidade: e.target.value.trim() })} onKeyDown={enter} />
                </td>
                <td className="p-1 pt-1.5" data-testid={`variavel-${k}-valor`}>
                  {l.erro
                    ? <span className="text-err">{l.erro}</span>
                    : l.valor && <span className="font-mono font-semibold">{textoDaGrandeza(l.valor, l.unidade)}</span>}
                </td>
                <td className="p-1">
                  <input key={`d${k}-${l.descricao}`} className={CAMPO} defaultValue={l.descricao ?? ""} aria-label={`Descrição de ${l.nome || `variável ${k + 1}`}`}
                    onBlur={(e) => mudarLinha(k, { descricao: e.target.value })} onKeyDown={enter} />
                </td>
                <td className="p-1 pt-1.5">
                  {usadaEm.length ? (
                    <button type="button" className={cx("flex items-center gap-0.5", atrasados ? "text-warn" : "text-accent")}
                      onClick={() => definirAberta(aberta === l.nome ? null : l.nome)} data-testid={`variavel-${k}-usos`}>
                      {aberta === l.nome ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      {usadaEm.length} campo{usadaEm.length > 1 ? "s" : ""}{atrasados ? ` · ${atrasados} a atualizar` : ""}
                    </button>
                  ) : <span className="text-muted">—</span>}
                </td>
                <td className="p-1">
                  <button type="button" aria-label={`Apagar ${l.nome || `variável ${k + 1}`}`} className="rounded p-1 text-muted hover:bg-surface hover:text-err"
                    onClick={() => {
                      if (usadaEm.length && !window.confirm(`${l.nome} é usada em ${usadaEm.length} campo(s): eles ficam com a referência quebrada. Apagar?`)) return
                      mudar(linhas.filter((_, j) => j !== k))
                    }}>
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>,
              aberta === l.nome && usadaEm.length > 0 && (
                <tr key={`u${k}`}>
                  <td />
                  <td colSpan={6} className="pb-2">
                    <ul className="space-y-0.5 rounded border border-line bg-bg p-1.5" data-testid={`usos-de-${l.nome}`}>
                      {usadaEm.map((u) => (
                        <li key={`${u.documento}-${u.chave}`} className="flex items-center gap-2">
                          <button type="button" className="text-accent underline"
                            onClick={() => abrirAba({ documentoId: u.documento, projetoId: documento.projeto_id, tipo: u.tipo as Aba["tipo"], nome: u.nome_do_documento })}>
                            {u.nome_do_documento}
                          </button>
                          <span>{u.rotulo}</span>
                          <span className="font-mono text-muted">={u.expressao}</span>
                          <span className={cx("rounded px-1 text-[10.5px]", u.situacao === "em dia" ? "bg-ok/15 text-ok" : u.situacao === "desatualizado" ? "bg-warn/15 text-warn" : "bg-err/15 text-err")}>
                            {u.situacao === "em dia" ? "em dia" : u.situacao === "desatualizado" ? "a atualizar no documento" : "quebrada"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ),
            ]
          })}
        </tbody>
      </table>
      <datalist id="unidades-das-variaveis">{UNIDADES_SUGERIDAS.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="mt-2 flex gap-2">
        <Botao onClick={() => mudar([...linhas, { nome: novoNome(), expressao: "", unidade: "", descricao: "" }])} data-testid="nova-variavel">
          <Plus size={13} /> Variável
        </Botao>
        {!linhas.length && <Botao onClick={() => mudar(EXEMPLO)}><Sparkles size={13} /> Exemplo</Botao>}
      </div>
    </div>
  )
}

function enter(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") e.currentTarget.blur()
}
