/**
 * O painel de baixo do Montador: o que a tela original mostrava em abas abaixo da prancheta
 * (Condições, Passo a passo, De onde veio cada valor, Hipóteses), agora ao lado da montagem,
 * sem rolar a página.
 */
import { Copy, Crosshair } from "lucide-react"

import { Tex, TextoMarcado } from "@/components/Tex"
import { Botao, BotaoIcone, cx, Vazio } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { precisaGravar, useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { useComandos } from "@/stores/comandos"
import { useEstacao, type ModoDaFormula } from "@/stores/workspace"
import type { BlocoDeResposta, Resultado } from "@/types/montador"

import { ResultadoDaFolha } from "@/modules/formulas/formulas-de-artigos/Resultado"
import { useDocumentoAtivo, useFolha } from "./contexto"
import { Buscas } from "./Buscas"
import { Comparar } from "./Comparar"
import { EditorDeCasos } from "./EditorDeCasos"
import { TabelasDoEixo } from "./EditorDeEixo"
import { Explorar } from "./Explorar"
import { chaveDaConta } from "./lib/foto"
import { ateOInicio } from "./lib/grafo"
import { useTranslation } from "react-i18next"

type Aba = "Condições" | "Resposta" | "Explorar" | "Comparar A/B" | "Equacionamento" | "De onde veio" | "Hipóteses" | "Mensagens" | "Eixos" | "Casos de carga" | "Resultados por caso"
const ABAS: Record<ModoDaFormula, readonly Aba[]> = {
  Modelo: ["Condições", "Equacionamento", "Hipóteses", "Mensagens"],
  Resultados: ["Resposta", "Condições", "Equacionamento", "De onde veio", "Hipóteses", "Mensagens"],
  Exploração: ["Explorar", "Comparar A/B"],
  Memorial: [],
}

function copiar(texto: string) {
  void navigator.clipboard?.writeText(texto).then(
    () => useMensagens.getState().avisar("ok", "Copiado."),
    () => useMensagens.getState().avisar("erro", "O navegador não deixou copiar."),
  )
}

export function PainelInferiorDoMontador() {
  return useFolha() ? <ResultadoDaFolha /> : <PainelDaMontagem />
}

function PainelDaMontagem() {
  const { t } = useTranslation()
  const { aba: documento, doc } = useDocumentoAtivo()
  const id = documento?.documentoId
  const vista = useEstacao((s) => id ? s.vistas[id] : undefined)
  const definirAba = useEstacao((s) => s.definirAbaDoPainel)
  const modo = vista?.modo ?? "Modelo"
  const baixarWord = useComandos((s) => s.comandos.baixarWord)
  const baixarExcel = useComandos((s) => s.comandos.baixarExcel)
  const resultado = doc?.avaliacao?.resultado
  const mensagens = useMensagens((s) => s.historico)
  const avisos = (resultado?.avisos.length ?? 0) + (resultado?.resposta?.alertas.length ?? 0)
  const eixos = Object.entries(resultado?.editores_de_eixo ?? {})
  const casos = resultado?.editor_de_casos
  const abas: Aba[] = [...ABAS[modo]]
  if (modo === "Modelo" && casos) abas.push("Casos de carga")
  if (modo === "Modelo" && eixos.length) abas.push("Eixos")
  if (modo === "Resultados" && casos?.resumo?.length) abas.splice(2, 0, "Resultados por caso")
  const visivel = abas.find((a) => a === vista?.abasDoPainel?.[modo]) ?? abas[0]
  const executar = useFormulas((s) => s.executar)
  const estadoDaBusca = doc?.estado
  const chaveDaBusca = estadoDaBusca && chaveDaConta(estadoDaBusca)

  if (modo === "Memorial") return <section className="h-full overflow-y-auto bg-panel p-3" aria-label="Memorial da montagem">
    <div className="mb-2 flex gap-2">
      {documento && doc && <RegistrarNoProjeto projetoId={documento.projetoId} documentoId={documento.documentoId}
        versao={doc.versao} motivo={doc.calculando || doc.gravando || precisaGravar(doc)
          ? "Aguarde o cálculo e salve a montagem antes de registrar."
          : resultado?.resposta?.valor == null || resultado.resposta.faltam.length
            ? "Complete a conta da montagem para registrar." : undefined} />}
      <Botao disabled={!baixarWord || doc?.calculando} onClick={baixarWord}>Baixar em Word</Botao>
      <Botao disabled={!baixarExcel || doc?.calculando} onClick={baixarExcel}>Baixar em Excel</Botao>
    </div>
    {resultado && documento && <RespostaPrincipal resultado={resultado} documentoId={documento.documentoId} />}
  </section>

  if (!documento || !doc) return <p className="h-full bg-panel p-3 text-[12px] text-muted">{t("builder.panelEmpty")}</p>

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 whitespace-nowrap" role="tablist">
        {abas.map((nome) => (
          <button
            key={nome}
            type="button"
            role="tab"
            aria-selected={visivel === nome}
            onClick={() => { if (id) definirAba(id, modo, nome) }}
            className={cx(
              "h-6 rounded px-2.5 text-[11.5px]",
              visivel === nome ? "bg-surface-2 font-semibold text-text" : "text-muted hover:text-text",
            )}
          >
            {nome}
            {nome === "Mensagens" && avisos + mensagens.length > 0 && (
              <span className="ml-1 rounded bg-surface px-1 text-[10px]">{avisos + mensagens.length}</span>
            )}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {documento && doc && estadoDaBusca && chaveDaBusca && resultado && (
          <div hidden={visivel !== "Explorar"}>
            <Buscas
              key={JSON.stringify([documento.documentoId, chaveDaBusca])}
              documento={documento.documentoId}
              assinatura={chaveDaBusca}
              estado={estadoDaBusca}
              visivel={visivel === "Explorar"}
              ocupado={doc.calculando || doc.gravando}
              erroDoPedido={doc.erro}
              aplicar={(acao) => executar(documento.documentoId, [acao])}
            />
          </div>
        )}
        {documento && doc && casos && (
          <div hidden={visivel !== "Casos de carga"}>
            <EditorDeCasos
              key={JSON.stringify([
                documento.documentoId, casos.ligado, casos.base, casos.letras, casos.lista,
                casos.opcoes.map((o) => [o.chave, o.unidade]),
              ])}
              dados={casos}
              avisos={resultado.avisos_dos_casos}
              ocupado={doc.calculando || doc.gravando}
              erroDoPedido={doc.erro}
              aplicar={async (acao) =>
                (await executar(documento.documentoId, [acao]))?.resultado.editor_de_casos
              }
            />
          </div>
        )}
        {documento && doc && eixos.length > 0 && (
          <div hidden={visivel !== "Eixos"}>
            {eixos.map(([no, dados]) => (
              <TabelasDoEixo
                key={JSON.stringify([documento.documentoId, no, dados.trechos, dados.elementos, dados.unidades])}
                no={no}
                dados={dados}
                ocupado={doc.calculando || doc.gravando}
                erroDoPedido={doc.erro}
                aplicar={(acao) => void executar(documento.documentoId, [acao])}
              />
            ))}
          </div>
        )}
        {!documento || !doc ? (
          <p className="p-3 text-[12px] text-muted">{t("builder.panelEmpty")}</p>
        ) : !resultado ? (
          <Vazio titulo={doc.erro ? "Sem resposta" : "Fazendo a conta…"}>{doc.erro}</Vazio>
        ) : visivel === "Eixos" || visivel === "Casos de carga" ? null : visivel === "Condições" ? (
          <Condicoes resultado={resultado} documentoId={documento.documentoId} />
        ) : visivel === "Explorar" ? (
          doc.estado && resultado.resposta?.valor != null
            ? <Explorar key={documento.documentoId} documento={documento.documentoId}
                estado={doc.estado} assinatura={resultado.assinatura} />
            : <Vazio titulo="Ainda não há resposta numérica">Preencha os valores da montagem para explorar o resultado.</Vazio>
        ) : visivel === "Comparar A/B" ? (
          <Comparar documentoId={documento.documentoId} />
        ) : visivel === "Resultados por caso" && casos ? (
          <table className="w-full text-left text-[12px]">
            <thead><tr>{["Caso", "Pede", "Quem manda no caso", "Manda"].map((titulo) => <th key={titulo} className="px-2 py-1">{titulo}</th>)}</tr></thead>
            <tbody>{casos.resumo.map((linha) => <tr key={linha.Caso}>{[linha.Caso, linha.Pede, linha["Quem manda no caso"], linha.Manda].map((valor, i) => <td key={i} className="border-t border-line px-2 py-1">{valor}</td>)}</tr>)}</tbody>
          </table>
        ) : visivel === "Resposta" ? (
          <RespostaPrincipal resultado={resultado} documentoId={documento.documentoId} />
        ) : visivel === "Equacionamento" ? (
          <PassoAPasso resultado={resultado} />
        ) : visivel === "De onde veio" ? (
          <DeOndeVeio resultado={resultado} />
        ) : visivel === "Hipóteses" ? (
          <Hipoteses resultado={resultado} />
        ) : (
          <Mensagens resultado={resultado} />
        )}
      </div>
    </div>
  )
}

function Condicoes({ resultado, documentoId }: { resultado: Resultado; documentoId: string }) {
  const destacar = useFormulas((s) => s.destacar)
  const grafo = useFormulas((s) => s.docs[documentoId]?.estado?.grafo)
  const resposta = resultado.resposta
  if (!resposta) {
    return (
      <Vazio titulo={resultado.marcas.situacao.titulo}>
        {resultado.marcas.situacao.detalhe || "Ponha um critério e o bloco Em função de."}
      </Vazio>
    )
  }
  const { linhas, legenda, adotado } = resposta.quadro
  const comAdotado = linhas.some((l) => "Uso no adotado (%)" in l)
  return (
    <div className="p-2">
      <table className="w-full border-collapse text-[12px]" data-testid="quadro-de-condicoes">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            <th className="px-2 py-1 font-medium">Condição</th>
            <th className="px-2 py-1 font-medium">Pede</th>
            <th className="px-2 py-1 text-right font-medium">Atua</th>
            <th className="px-2 py-1 text-right font-medium">Limite</th>
            <th className="px-2 py-1 text-right font-medium">Uso (%)</th>
            {comAdotado && <th className="px-2 py-1 text-right font-medium">Uso no adotado (%)</th>}
            <th className="px-2 py-1 text-center font-medium">Manda</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => {
            const uso = l["Uso (%)"]
            const usoAdotado = l["Uso no adotado (%)"]
            return (
              <tr
                key={`${l.Condição}-${l._no}`}
                className={cx("border-t border-line font-mono", l.Manda && "bg-accent-soft")}
              >
                <td className="px-2 py-1 font-sans">{l.Condição}</td>
                <td className="px-2 py-1">{l.Pede}</td>
                <td className="px-2 py-1 text-right">{l.Atua}</td>
                <td className="px-2 py-1 text-right">{l.Limite}</td>
                <td className={cx("px-2 py-1 text-right", uso !== null && uso > 100 && "text-err")}>
                  {uso === null ? "—" : uso.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}
                </td>
                {comAdotado && (
                  <td className={cx("px-2 py-1 text-right", usoAdotado != null && usoAdotado > 100 && "text-err")}>
                    {usoAdotado == null ? "—" : usoAdotado.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}
                  </td>
                )}
                <td className="px-2 py-1 text-center text-accent">{l.Manda}</td>
                <td className="px-1">
                  <BotaoIcone
                    rotulo={`Mostrar de onde vem ${l.Condição}`}
                    onClick={() => grafo && destacar(documentoId, [...ateOInicio(grafo, [l._no])])}
                  >
                    <Crosshair size={13} />
                  </BotaoIcone>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-2 px-2 text-[11.5px] text-muted">{legenda}</p>
      {adotado && <p className={cx("mt-1 px-2 text-[12px]", adotado.tipo === "erro" ? "text-err" : "text-muted")}>{adotado.texto}</p>}
    </div>
  )
}

function BlocoDaResposta({ bloco }: { bloco: BlocoDeResposta }) {
  switch (bloco.tipo) {
    case "sucesso":
      return (
        <div className="rounded border border-ok/40 bg-ok/10 px-3 py-2 text-[13px]">
          <TextoMarcado texto={bloco.texto} />
        </div>
      )
    case "latex":
      return (
        <div className="group relative">
          <Tex latex={bloco.texto} />
          <div className="absolute top-0 right-0 hidden group-hover:block">
            <BotaoIcone rotulo="Copiar LaTeX" onClick={() => copiar(bloco.texto)}>
              <Copy size={13} />
            </BotaoIcone>
          </div>
        </div>
      )
    case "info":
      return <div className="rounded border border-accent/40 bg-accent-soft px-3 py-2 text-[12px]">{bloco.texto}</div>
    case "titulo":
      return <div className="pt-2 text-[12.5px] font-semibold">{bloco.texto}</div>
    default:
      return <p className="text-[11.5px] text-muted">{bloco.texto}</p>
  }
}

function RespostaPrincipal({ resultado, documentoId }: { resultado: Resultado; documentoId: string }) {
  const destacar = useFormulas((s) => s.destacar)
  const resposta = resultado.resposta
  if (!resposta) return <Vazio titulo={resultado.marcas.situacao.titulo}>{resultado.marcas.situacao.detalhe}</Vazio>
  return (
    <div className="space-y-2 p-3">
      {resposta.principal.blocos.map((b, i) => (
        <BlocoDaResposta key={i} bloco={b} />
      ))}
      {resposta.quem_manda && <p className="text-[12px] leading-relaxed">{resposta.quem_manda}</p>}
      {resposta.manda && (
        <Botao onClick={() => destacar(documentoId, resultado.marcas.rastro)}>
          <Crosshair size={13} /> Rastrear este resultado
        </Botao>
      )}
      {resposta.materiais.length > 0 && (
        <p className="text-[11.5px] text-muted">Materiais do cadastro que servem: {resposta.materiais.join("; ")}.</p>
      )}
    </div>
  )
}

function PassoAPasso({ resultado }: { resultado: Resultado }) {
  const etapas = resultado.resposta?.passo_a_passo ?? []
  if (!etapas.length) return <Vazio titulo="Sem passo a passo">A montagem ainda não tem condição resolvida.</Vazio>
  return (
    <div className="divide-y divide-line">
      {etapas.map((etapa, i) => (
        <section key={`${etapa.condicao}-${i}`} className="px-3 py-2">
          <h4 className="text-[12.5px] font-semibold">{etapa.condicao}</h4>
          {etapa.latex.map((linha, j) => (
            <Tex key={j} latex={linha} />
          ))}
          {etapa.formula && (
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Tex latex={etapa.formula} />
              </div>
              <BotaoIcone rotulo="Copiar LaTeX" onClick={() => copiar(etapa.formula as string)}>
                <Copy size={13} />
              </BotaoIcone>
              {etapa.formula_texto && (
                <Botao variante="fantasma" onClick={() => copiar(etapa.formula_texto as string)}>
                  Fórmula em texto
                </Botao>
              )}
            </div>
          )}
          {etapa.legenda && <p className="text-[11.5px] text-muted">{etapa.legenda}</p>}
        </section>
      ))}
    </div>
  )
}

function DeOndeVeio({ resultado }: { resultado: Resultado }) {
  const linhas = resultado.de_onde_veio
  if (!linhas.length) return <Vazio titulo="Sem valores">A montagem ainda não tem letras.</Vazio>
  const colunas = Object.keys(linhas[0] as Record<string, string>)
  return (
    <table className="w-full border-collapse text-[12px]">
      <thead>
        <tr className="text-left text-[11px] text-muted">
          {colunas.map((c) => (
            <th key={c} className="px-2 py-1 font-medium">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l, i) => (
          <tr key={i} className="border-t border-line">
            {colunas.map((c) => (
              <td key={c} className={cx("px-2 py-1", c === "Valor" && "font-mono")}>
                {l[c]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Hipoteses({ resultado }: { resultado: Resultado }) {
  return (
    <ul className="space-y-1.5 p-3 text-[12px] leading-relaxed">
      {resultado.hipoteses.map((h, i) => (
        <li key={i} className={cx("flex gap-2", i === 0 && "font-semibold text-warn")}>
          <span className="text-muted">•</span>
          {h}
        </li>
      ))}
    </ul>
  )
}

function Mensagens({ resultado }: { resultado: Resultado }) {
  const historico = useMensagens((s) => s.historico)
  const itens = [
    ...resultado.avisos.map((a) => ({ tipo: a.tipo, texto: a.texto })),
    ...(resultado.resposta?.invalidos ?? []).map((t) => ({ tipo: "erro" as const, texto: t })),
    ...(resultado.resposta?.alertas ?? []).map((t) => ({ tipo: "alerta" as const, texto: t })),
    ...resultado.avisos_dos_casos.map((t) => ({ tipo: "alerta" as const, texto: t })),
    ...Object.entries(resultado.marcas.erros).map(([no, t]) => ({ tipo: "erro" as const, texto: `${no}: ${t}` })),
  ]
  return (
    <div className="p-2 text-[12px]">
      {itens.length === 0 && historico.length === 0 && <p className="p-2 text-muted">Nenhuma mensagem.</p>}
      {itens.map((m, i) => (
        <div key={`c${i}`} className={cx("border-b border-line px-2 py-1", m.tipo === "erro" ? "text-err" : "text-warn")}>
          {m.texto}
        </div>
      ))}
      {historico.map((m) => (
        <div key={m.id} className="flex gap-3 border-b border-line px-2 py-1 text-muted">
          <span className="font-mono text-[11px]">{m.quando.toLocaleTimeString("pt-BR")}</span>
          <span className={cx(m.tipo === "erro" && "text-err", m.tipo === "alerta" && "text-warn")}>{m.texto}</span>
        </div>
      ))}
    </div>
  )
}
