/** O inspetor do Montador: a resposta, a letra pedida, as unidades e o bloco selecionado. */
import { ANALISE } from "@/modules/analise-desenho/lib/rascunho"
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query"
import { Crosshair } from "lucide-react"
import { useCallback } from "react"

import { Botao, cx, Linha, Secao, Vazio } from "@/components/ui"
import { avaliarDesenho, criarDocumento, gravarDocumento, obterDocumento, salvarSecaoNoCatalogo } from "@/services/api"
import { chaveDoCatalogo, useProjeto } from "@/services/consultas"
import { useFormulas } from "@/stores/formulas"
import { gravarRascunho } from "@/services/rascunho"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"
import type { Acao, Catalogo, EstadoDaMontagem, OrigemNaAnalise, Resultado } from "@/types/montador"
import type { VinculoDeVariavel } from "@/lib/variaveis"
import { AvisoDeVariaveis, ProvedorDeVinculos, useVinculosConferidos } from "@/modules/variaveis/contexto"

import { CampoDeValor } from "./CampoDeValor"
import { EditorDeFormula } from "./EditorDeFormula"
import { InspetorDeConjunto } from "./InspetorDeConjunto"
import { VariaveisDaFolha } from "@/modules/formulas/formulas-de-artigos/Variaveis"
import { useCatalogoDaParte, useDocumentoAtivo, useFolha, usePorChave } from "./contexto"
import { nomeDoNo, noPeloCaminho, subfluxo } from "./lib/grafo"
import { secaoDaOpcao, situacaoDaReferencia } from "./lib/referencias"
import { type MarcaComValores, marcaComOsNumeros } from "./lib/volta"
import { descreverPorta, portasDoNo } from "./lib/portas"
import { useTranslation } from "react-i18next"

const CLASSE_DA_RESPOSTA: Record<string, string> = {
  "": "border-ok/40 bg-ok/10",
  falta: "border-accent/40 bg-accent-soft",
  erro: "border-err/40 bg-err/10",
}

function CaixaDaResposta({ resultado }: { resultado: Resultado }) {
  const caixa = resultado.resposta_no_inspetor
  if (!caixa) return null
  return (
    <div className={cx("mx-3 mt-3 rounded-md border px-3 py-2", CLASSE_DA_RESPOSTA[caixa.classe] ?? "")} data-testid="resposta">
      <div className="text-[10px] font-semibold tracking-[0.09em] text-muted uppercase">Resposta</div>
      <div className="mt-0.5 font-mono text-[17px] leading-tight font-bold break-words">{caixa.valor}</div>
      <div className="mt-1 text-[11.5px] leading-snug text-muted">{caixa.sub}</div>
    </div>
  )
}

export function InspetorDoMontador() {
  return useFolha() ? <VariaveisDaFolha /> : <InspetorDaMontagem />
}

/** As unidades em que a tela escreve; trocar não muda a conta. */
export function UnidadesDaTela({ catalogo, estado, fazer }: {
  catalogo: Catalogo; estado: EstadoDaMontagem; fazer: (acoes: Acao[]) => void
}) {
  return (
    <Secao titulo="Unidades da tela">
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        {catalogo.seletores.map((s, i) => (
          <label key={s.dimensao} className="block" title={s.ajuda}>
            <span className="block truncate text-[11px] text-muted">{s.rotulo}</span>
            <select
              value={estado.unidades[i] ?? s.padrao}
              onChange={(e) => fazer([{ acao: "unidades", escolhas: { [s.dimensao]: e.target.value } }])}
              className="h-7 w-full rounded border border-line bg-surface px-1 text-[12px]"
            >
              {s.opcoes.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-muted">
        Trocar a unidade não muda a conta: os valores ficam guardados na base ({catalogo.aviso_da_base}).
      </p>
    </Secao>
  )
}

function InspetorDaMontagem() {
  const { t } = useTranslation()
  const { aba, doc } = useDocumentoAtivo()
  const { data: catalogo } = useCatalogoDaParte()
  const executar = useFormulas((s) => s.executar)
  const destacar = useFormulas((s) => s.destacar)
  const estado = doc?.estado ?? null
  const resultado = doc?.avaliacao?.resultado ?? null

  const noId = doc?.selecao.length === 1 ? doc.selecao[0] : undefined
  const selecionado = estado && noId ? noPeloCaminho(estado.grafo, noId) : undefined

  if (!aba || !doc) return <p className="p-3 text-[12px] text-muted">{t("builder.inspectorEmpty")}</p>
  if (!estado || !resultado) return <Vazio titulo={doc.erro ? "Sem resposta" : "Fazendo a conta…"}>{doc.erro}</Vazio>

  const fazer = (acoes: Acao[]) => void executar(aba.documentoId, acoes)
  const campos = resultado.marcas.campos
  const campoDoAlvo = resultado.alvo ? campos[resultado.alvo] : undefined
  const grafo = subfluxo(estado.grafo, doc.caminho).grafo

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {doc.origem && <VoltaParaODesenho origem={doc.origem} estado={estado} />}
      <CaixaDaResposta resultado={resultado} />
      {resultado.resposta?.manda && (
        <div className="px-3 pt-2">
          <Botao
            variante="fantasma"
            className="w-full justify-center"
            onClick={() => destacar(aba.documentoId, resultado.marcas.rastro)}
            data-testid="rastrear"
          >
            <Crosshair size={13} /> Rastrear este resultado
          </Botao>
        </div>
      )}
      {selecionado?.tipo === "conjunto" && noId ? (
        <InspetorDeConjunto
          key={JSON.stringify([aba.documentoId, noId, selecionado.nome])}
          documentoId={aba.documentoId}
          grafo={estado.grafo}
          no={selecionado}
          noId={noId}
          opcoes={resultado.editores_de_conjunto?.[noId]}
          ocupado={doc.calculando || doc.gravando}
          erroDoPedido={doc.erro}
        />
      ) : selecionado && noId ? (
        <InspetorDoBloco
          key={aba.documentoId}
          estado={estado}
          resultado={resultado}
          noId={noId}
          fazer={fazer}
          dimensoes={catalogo?.dimensoes_de_formula ?? {}}
          ocupado={doc.calculando || doc.gravando}
          erroDoPedido={doc.erro}
        />
      ) : (
        <>
          {resultado.opcoes_de_alvo.length > 0 && (
            <Secao titulo="Em função de">
              <select
                value={resultado.alvo ?? ""}
                onChange={(e) => fazer([{ acao: "alvo", chave: e.target.value }])}
                className="h-7 w-full rounded border border-line bg-surface px-1.5 text-[12px]"
                aria-label="Deixar em função de"
                data-testid="alvo"
              >
                {resultado.opcoes_de_alvo.map((o) => (
                  <option key={o.chave} value={o.chave}>
                    {o.texto}: {o.nome}
                  </option>
                ))}
              </select>
              {campoDoAlvo && (
                <div className="mt-1.5">
                  <CampoDeValor
                    rotulo="Valor adotado (opcional)"
                    marcador="o que você vai usar"
                    valor={resultado.adotado_na_tela}
                    unidade={campoDoAlvo.u}
                    aoConfirmar={(v) => fazer([{ acao: "adotado", valor: v }])}
                    testId="adotado"
                  />
                </div>
              )}
            </Secao>
          )}
          {catalogo && catalogo.seletores.length > 0 && <UnidadesDaTela catalogo={catalogo} estado={estado} fazer={fazer} />}
          <Secao titulo="Valores da montagem">
            <ValoresDaMontagem estado={estado} resultado={resultado} chaves={Object.keys(campos)} fazer={fazer} />
          </Secao>
          <Secao titulo="Blocos">
            <Linha rotulo="Blocos na prancheta" valor={grafo.nos.length} />
            <Linha rotulo="Fios" valor={grafo.fios.length} />
            <Linha rotulo="Condições" valor={resultado.condicoes} />
            <p className="mt-1.5 text-[11px] text-muted">Selecione um bloco para ver as portas, as opções e as letras dele.</p>
          </Secao>
        </>
      )}
      {!selecionado && doc.selecao.length > 1 && (
        <div className="px-3 py-2 text-[12px] text-muted">{doc.selecao.length} blocos selecionados.</div>
      )}
    </div>
  )
}

function ValoresDaMontagem({
  estado,
  resultado,
  chaves,
  fazer,
}: {
  estado: EstadoDaMontagem
  resultado: Resultado
  chaves: string[]
  fazer: (acoes: Acao[]) => void
}) {
  const campos = resultado.marcas.campos
  const { aba, doc } = useDocumentoAtivo()
  const id = aba?.documentoId
  const vinculos = doc?.variaveis ?? SEM_VINCULOS
  const vincular = useCallback((chave: string, v: VinculoDeVariavel | null) => {
    if (id) useFormulas.getState().vincularVariavel(id, chave, v)
  }, [id])
  const conferidos = useVinculosConferidos(vinculos, (chave) => {
    const campo = campos[chave]
    return campo && !campo.alvo ? { valor: campo.v, unidade: campo.u } : null
  })
  if (!chaves.length) return <p className="text-[12px] text-muted">A montagem ainda não tem letras.</p>
  return (
    <ProvedorDeVinculos vinculos={vinculos} vincular={vincular}>
      <AvisoDeVariaveis className="mb-1.5" conferidos={conferidos}
        aoAtualizar={(itens) => {
          for (const c of itens) vincular(c.chave, c.novo)
          fazer(itens.map((c) => ({ acao: "valor", chave: c.chave, valor: c.novo!.valor, unidade: c.novo!.unidade })))
        }}
        aoSoltar={(itens) => itens.forEach((c) => vincular(c.chave, null))} />
      {chaves.map((chave) => {
        const campo = campos[chave]
        if (!campo) return null
        const origem = estado.origens[chave]
        return (
          <div key={chave} title={origem ? `De onde veio: ${origem}` : undefined}>
            <CampoDeValor
              rotulo={`${campo.t}: ${campo.n}${campo.copia ? " · cópia" : ""}`}
              valor={campo.alvo ? null : campo.v}
              unidade={campo.u}
              desabilitado={campo.alvo}
              marcador={campo.alvo ? "letra pedida" : "letra"}
              aoConfirmar={(v) => fazer([{ acao: "valor", chave, valor: v, unidade: campo.u }])}
              testId={`valor-${chave}`}
              chave={campo.alvo ? undefined : chave}
            />
          </div>
        )
      })}
    </ProvedorDeVinculos>
  )
}

const SEM_VINCULOS: Record<string, VinculoDeVariavel> = {}

/** A montagem veio de uma marca da Análise sobre desenho: leva os números de volta para ela. */
function VoltaParaODesenho({ origem, estado }: { origem: OrigemNaAnalise; estado: EstadoDaMontagem }) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const { abas, abrirAba } = useEstacao()
  const voltar = useMutation({
    mutationFn: async () => {
      // O que ainda não foi gravado na análise vai antes: os números entram por cima.
      await gravarRascunho(consultas, ANALISE, origem.analise)
      const fonte = await obterDocumento(origem.analise)
      const conteudo = fonte.conteudo as { estado?: { marcas?: { id: string }[]; fundo?: { tipo?: string } | null } }
      const marcas = conteudo.estado?.marcas ?? []
      if (!marcas.some((m) => m.id === origem.marca)) throw new Error(`A marca ${origem.nome} não está mais na análise.`)
      // A marca gravada só tem o que foi mudado; a completa (com os valores padrão) vem da conta.
      const fundo = conteudo.estado?.fundo
      const calculadas = await avaliarDesenho({
        marcas: marcas as Parameters<typeof avaliarDesenho>[0]["marcas"],
        fundo: fundo?.tipo === "esboco" ? { ...fundo, curvas: [] } as unknown as Parameters<typeof avaliarDesenho>[0]["fundo"] : null,
      })
      const completa = calculadas.find((a) => a.marca.id === origem.marca)!.marca as MarcaComValores & { id: string }
      const novas = marcas.map((m) => m.id === origem.marca ? marcaComOsNumeros(completa, {
        valores: Object.fromEntries(Object.entries(estado.valores).filter((par): par is [string, number] => par[1] != null)), alvo: estado.alvo ?? null, adotado: estado.adotado ?? null,
      }) : m)
      await gravarDocumento(origem.analise, fonte.versao, { ...conteudo, estado: { ...conteudo.estado, marcas: novas } })
      await consultas.resetQueries({ queryKey: ANALISE.chave(origem.analise) })
      void consultas.invalidateQueries({ queryKey: ["projeto"] })
    },
    onSuccess: () => {
      avisar("ok", `Os números voltaram para a marca ${origem.nome}.`)
      const aba = abas.find((a) => a.documentoId === origem.analise)
      if (aba) abrirAba(aba)
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  return (
    <div className="mx-3 mt-3 rounded-md border border-accent/40 bg-accent-soft p-2 text-[12px]" data-testid="origem-na-analise">
      <p>Esta montagem veio da marca <b>{origem.nome}</b> da Análise sobre desenho.</p>
      <Botao className="mt-1.5" disabled={voltar.isPending} onClick={() => voltar.mutate()} data-testid="voltar-ao-desenho"
        title="Grava na marca os valores, a letra pedida e o valor adotado desta montagem.">
        Levar os números de volta ao desenho
      </Botao>
    </div>
  )
}

/** A opção do bloco Seção desenhada com o nome da seção salva (``OPCAO_DO_DESENHO`` do original). */
const OPCAO_DO_DESENHO = "desenho"

/** Os documentos de seção do projeto com o nome com que cada um foi gravado no catálogo. */
function useSecoesDoProjeto() {
  const { aba } = useDocumentoAtivo()
  const projeto = useProjeto(aba?.projetoId ?? null)
  const secoes = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "section")
  const conteudos = useQueries({
    queries: secoes.map((d) => ({ queryKey: ["catalogo-da-secao", d.id, d.versao], queryFn: () => obterDocumento(d.id) })),
  })
  return {
    secoes: secoes.map((d, i) => ({
      id: d.id, versao: d.versao,
      catalogo: ((conteudos[i]?.data?.conteudo as { catalogo?: string | null } | undefined)?.catalogo) ?? null,
    })),
    secoesPendentes: projeto.isPending || conteudos.some((consulta) => consulta.isPending),
  }
}

/** O vínculo do bloco com o documento de seção: em dia, desatualizado (a seção mudou) ou quebrado. */
function VinculoDaSecao({ noId, escolhida }: { noId: string; escolhida: string }) {
  const { aba, doc } = useDocumentoAtivo()
  const projeto = useProjeto(aba?.projetoId ?? null)
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const referencia = doc?.referencias[noId]
  const atualizar = useMutation({
    mutationFn: async () => {
      const fonte = await obterDocumento(referencia!.documento)
      const conteudo = fonte.conteudo as { esboco?: Record<string, unknown>; configuracoes?: unknown[] }
      if (!conteudo.esboco) throw new Error("O documento de seção está vazio.")
      await salvarSecaoNoCatalogo(referencia!.nome, conteudo.esboco, conteudo.configuracoes ?? [])
      await consultas.refetchQueries({ queryKey: chaveDoCatalogo })
      await useFormulas.getState().executar(aba!.documentoId, [], { historia: false })
      useFormulas.getState().vincular(aba!.documentoId, noId, { ...referencia!, versao: fonte.versao })
    },
    onSuccess: () => avisar("ok", `A seção ${referencia!.nome} foi atualizada e a conta refeita.`),
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!aba || !referencia || referencia.nome !== escolhida || !projeto.data) return null
  const situacao = situacaoDaReferencia(referencia, projeto.data.documentos)
  const fonte = projeto.data.documentos.find((d) => d.id === referencia.documento)
  if (situacao === "em dia") {
    return <p className="mt-1 text-[11px] text-muted" data-testid={`vinculo-${noId}`}>
      Vinculada ao documento de seção {fonte?.nome} (versão {referencia.versao}).
    </p>
  }
  if (situacao === "quebrada") {
    return <p className="mt-1 text-[11px] text-warn" data-testid={`vinculo-${noId}`}>
      Referência quebrada: o documento da seção {referencia.nome} não está mais no projeto. A conta usa a seção
      gravada no catálogo.
    </p>
  }
  return (
    <div className="mt-1 rounded border border-warn/40 bg-warn/10 p-1.5 text-[11px]" data-testid={`vinculo-${noId}`}>
      <p>A seção {referencia.nome} mudou depois de escolhida (versão {referencia.versao} → {fonte?.versao}).</p>
      <div className="mt-1 flex gap-1">
        <Botao variante="primario" disabled={atualizar.isPending} onClick={() => atualizar.mutate()}
          title="Grava a seção de agora no catálogo e refaz a conta.">Atualizar</Botao>
        <Botao title="Continua com a seção que estava no catálogo, sem refazer a conta."
          onClick={() => useFormulas.getState().vincular(aba.documentoId, noId, { ...referencia, versao: fonte!.versao })}>
          Manter fixada
        </Botao>
      </div>
    </div>
  )
}

/** ``Desenhar uma seção nova``: abre uma seção no projeto que volta para este bloco ao salvar. */
function DesenharSecaoNova({ noId }: { noId: string }) {
  const { aba } = useDocumentoAtivo()
  const { abrirAba, definirVolta } = useEstacao()
  const avisar = useMensagens((s) => s.avisar)
  const consultas = useQueryClient()
  const criar = useMutation({
    mutationFn: (projetoId: string) => criarDocumento(projetoId, "section", "Seção"),
    onSuccess: (doc) => {
      if (!aba) return
      definirVolta({ secao: doc.id, montagem: aba.documentoId, no: noId, rotulo: aba.nome })
      abrirAba({ documentoId: doc.id, tipo: "section", nome: doc.nome, projetoId: doc.projeto_id })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  if (!aba) return null
  return (
    <Botao className="mt-1 w-full justify-center" disabled={criar.isPending} data-testid={`desenhar-secao-${noId}`}
      title="Abre o Desenhar seção; ao salvar, a seção volta já escolhida neste bloco."
      onClick={() => criar.mutate(aba.projetoId)}>
      Desenhar uma seção nova
    </Botao>
  )
}

function InspetorDoBloco({
  estado,
  resultado,
  noId,
  fazer,
  dimensoes,
  ocupado,
  erroDoPedido,
}: {
  estado: EstadoDaMontagem
  resultado: Resultado
  noId: string
  fazer: (acoes: Acao[]) => void
  dimensoes: Record<string, string>
  ocupado: boolean
  erroDoPedido: string | null
}) {
  const porChave = usePorChave()
  const { secoes, secoesPendentes } = useSecoesDoProjeto()
  const { aba: abaAtual } = useDocumentoAtivo()
  const vincularPelaOpcao = (chave: string, valor: string) => {
    const nome = secaoDaOpcao(chave, valor)
    if (nome === null || !abaAtual) return
    const fonte = secoes.find((d) => d.catalogo === nome)
    useFormulas.getState().vincular(abaAtual.documentoId, noId, fonte ? { documento: fonte.id, nome, versao: fonte.versao } : null)
  }
  const no = noPeloCaminho(estado.grafo, noId)
  if (!no) return null
  const bloco = porChave.get(no.tipo)
  const portas = portasDoNo(no, porChave)
  const letras = estado.letras_por_no?.[noId]?.[2] ?? []
  const face = resultado.marcas.faces[noId]
  const erro = resultado.marcas.erros[noId]
  const texto = String(no.opcoes?.texto ?? "")
  const editor = resultado.editores_de_formula[noId]
  return (
    <>
      <Secao titulo="Bloco">
        <div className="text-[13px] font-semibold">{nomeDoNo(no, porChave)}</div>
        <div className="text-[11px] text-muted">
          {bloco?.grupo ?? "Conjunto"} · {no.id}
        </div>
        {bloco?.dica && <p className="mt-1.5 text-[12px] leading-snug">{bloco.dica}</p>}
        {no.tipo !== "formula" && bloco?.formula && <p className="mt-1 font-mono text-[11.5px] text-muted">{bloco.formula}</p>}
        {erro && !(editor && "erro" in editor) && <p className="mt-1.5 text-[12px] text-err">{erro}</p>}
        {face?.b && <p className="mt-1.5 font-mono text-[12px] font-semibold">{face.b}</p>}
        {no.tipo === "eixo_trechos" && (
          <p className="mt-1.5 text-[12px] text-muted">Edite os trechos e os elementos na aba Eixos, abaixo da prancheta.</p>
        )}
      </Secao>
      {no.tipo === "formula" && (
        <EditorDeFormula
          key={JSON.stringify([noId, texto])}
          texto={texto}
          opcoes={editor}
          dimensoes={dimensoes}
          ocupado={ocupado}
          erroDoPedido={erroDoPedido}
          aplicar={(mudanca) => fazer([{ acao: "formula", no: noId, ...mudanca }])}
        />
      )}
      {bloco?.opcoes && bloco.opcoes.length > 0 && (
        <Secao titulo="Opções">
          {bloco.opcoes.map((o) => {
            const atual = String(no.opcoes?.[o.chave] ?? o.padrao)
            const aguardaVinculo = secoesPendentes && (o.chave === OPCAO_DO_DESENHO || o.chave === "medida")
            return (
              <label key={o.chave} className="block py-0.5" title={aguardaVinculo ? "Carregando os documentos de seção…" : o.ajuda}>
                <span className="block text-[11px] text-muted">{o.rotulo}</span>
                <select
                  value={o.escolhas.includes(atual) ? atual : o.padrao}
                  disabled={aguardaVinculo}
                  onChange={(e) => {
                    fazer([{ acao: "opcao", no: noId, chave: o.chave, texto: e.target.value }])
                    vincularPelaOpcao(o.chave, e.target.value)
                  }}
                  className="h-7 w-full rounded border border-line bg-surface px-1 text-[12px]"
                  data-testid={`opcao-${no.id}-${o.chave}`}
                >
                  {o.escolhas.map((e) => (
                    <option key={e}>{e}</option>
                  ))}
                </select>
                {secaoDaOpcao(o.chave, atual) !== null && <VinculoDaSecao noId={noId} escolhida={secaoDaOpcao(o.chave, atual)!} />}
                {o.chave === OPCAO_DO_DESENHO && <DesenharSecaoNova noId={noId} />}
              </label>
            )
          })}
        </Secao>
      )}
      {letras.length > 0 && (
        <Secao titulo="Letras deste bloco">
          <ValoresDaMontagem estado={estado} resultado={resultado} chaves={letras} fazer={fazer} />
        </Secao>
      )}
      <Secao titulo="Portas">
        {[...portas.entradas.map((p) => ["Entrada", p] as const), ...portas.saidas.map((p) => ["Saída", p] as const)].map(
          ([lado, p]) => (
            <Linha key={`${lado}-${p.chave}`} rotulo={lado} valor={descreverPorta(p)} mono={false} />
          ),
        )}
        {portas.entradas.length + portas.saidas.length === 0 && <p className="text-[12px] text-muted">Sem portas.</p>}
      </Secao>
    </>
  )
}
