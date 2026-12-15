import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { useModulos, useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"
import { vistaDaFerramenta } from "@/layouts/NavegacaoDeModulos"
import { tituloNoIdioma } from "@/idioma"

import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, linhas, Numero, objeto, PaginaProjeto, PaineisProjeto, TabelaProjeto, Texto, texto } from "./ProjetoUI"
import { pedido, useDadosTecnicos, useEdicaoProjeto, usePainel, type Projetos } from "./projeto-consultas"

function Atalho({ pagina, nome }: { pagina: unknown; nome?: string }) {
  const estacao = useEstacao()
  const { data } = useModulos()
  const id = texto(pagina).split("/").at(-1)?.replace(/\.py$/, "")
  const modulo = data?.find((m) => m.ferramentas.some((f) => f.id === id))
  const ferramenta = modulo?.ferramentas.find((f) => f.id === id)
  if (!modulo || !ferramenta) return nome
  return <Botao disabled={!modulo.liberado || ferramenta.situacao !== "disponivel"}
    title={modulo.motivo_bloqueio ?? undefined}
    onClick={() => { const vista = vistaDaFerramenta(modulo, ferramenta); if (vista) estacao.irPara(vista) }}>
    {nome || tituloNoIdioma(ferramenta.titulo)}
  </Botao>
}

export function CentroDoPainel() {
  const id = useEstacao((s) => s.projetoId)
  const painel = usePainel(id)
  return <PaginaProjeto titulo="project.dashboard">
    {painel.data && id ? <PaineisProjeto key={id} paineis={[
      ["project.integrity", <Integridade id={id} painel={painel.data} />],
      ["project.links", <Vinculos id={id} />],
    ]} /> : <EsperaProjeto id={id} erro={painel.error} />}
  </PaginaProjeto>
}

function Integridade({ id, painel }: { id: string; painel: Projetos["PainelDoProjeto"] }) {
  const { t } = useTranslation()
  const estacao = useEstacao()
  const { data: projeto } = useProjeto(id)
  const { data: modulos } = useModulos()
  const consolidacao = objeto(painel.integridade.consolidacao)
  return <>
    <div className="flex flex-wrap items-center gap-3">
      <strong>{projeto?.nome}</strong><span>{painel.situacao}</span>
      <span>{texto(consolidacao.estado)}</span>
      <Botao onClick={() => estacao.irPara("ferramenta:plataforma/central_validacao")}>{t("project.validation")}</Botao>
    </div>
    <Caixa nome="project.next">
      <ul className="space-y-2">{painel.proximos_passos.map((p, i) => <li key={i}>
        <strong>{texto(p.titulo)}</strong> {texto(p.detalhe)} <Atalho pagina={p.pagina} />
      </li>)}</ul>
    </Caixa>
    <Caixa nome="project.integrity">
      <TabelaProjeto colunas={["project.name", "project.status", "project.details"]}
        linhas={linhas(painel.integridade.verificacoes).map((r) => [
          texto(r.verificacao ?? r.titulo), texto(r.estado), texto(r.motivo ?? r.detalhe),
        ])} />
      {!!linhas(painel.integridade.sem_verificacao).length && <p className="mt-2 text-warn">
        {t("project.unchecked", { itens: linhas(painel.integridade.sem_verificacao).map((r) => texto(r.rotulo)).join(", ") })}
      </p>}
    </Caixa>
    <Caixa nome="project.modules">
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{modulos?.filter((m) => m.id !== "plataforma").map((m) =>
        <li key={m.id}>
          <Botao disabled={!m.liberado} title={m.motivo_bloqueio ?? undefined} onClick={() => estacao.irPara(`modulo:${m.id}`)}>
            {tituloNoIdioma(m.titulo)}
          </Botao>
          <p className="text-muted">{m.ferramentas.filter((f) => f.situacao === "disponivel").length} {t("project.tools")}</p>
        </li>)}</ul>
    </Caixa>
  </>
}

export function CentroDoRoteiro() {
  const id = useEstacao((s) => s.projetoId)
  const { data, error } = usePainel(id)
  const { t } = useTranslation()
  return <PaginaProjeto titulo="project.roadmap">
    {!data ? <EsperaProjeto id={id} erro={error} /> : <>
      <ol className="space-y-2">{linhas(data.roteiro.passos).map((p) => <li key={texto(p.numero)}
        className="rounded border border-line bg-panel px-3 py-2">
        <details open={p.numero === data.roteiro.proximo || undefined}>
          <summary className="cursor-pointer font-medium">
            {texto(p.numero)}. {texto(p.titulo)} <span className="ml-2 text-muted">
              {p.feito === true ? "✓ " : p.numero === data.roteiro.proximo ? t("project.nextStep") + " · " : ""}{texto(p.texto)}
            </span>
          </summary>
          <div className="mt-2 space-y-1">
            <p>{texto(p.fase)} · {texto(p.onde)}</p>
            {([["project.inputs", p.entra], ["project.outputs", p.sai]] as const).map(([rotulo, valor]) =>
              texto(valor).trim() && texto(valor).trim() !== "—"
                ? <p key={rotulo}><span className="text-muted">{t(rotulo)}:</span> {texto(valor)}</p> : null)}
            <ul className="list-disc pl-5">{Array.isArray(p.fazer) && p.fazer.map((x, i) => <li key={i}>{texto(x)}</li>)}</ul>
            <p>{texto(p.conferir)}</p><Atalho pagina={p.pagina} />
          </div>
        </details>
      </li>)}</ol>
      <Caixa nome="project.recommended">
        <TabelaProjeto colunas={["project.name", "project.status", "project.details", "project.actions"]}
          linhas={linhas(data.roteiro.verificacoes).map((r) => [
            texto(r.titulo), texto(r.estado ?? r.situacao), texto(r.motivo ?? r.detalhe),
            <Atalho pagina={r.pagina} />,
          ])} />
      </Caixa>
    </>}
  </PaginaProjeto>
}

export function CentroDaValidacao() {
  const id = useEstacao((s) => s.projetoId)
  const { data, error } = usePainel(id)
  return <PaginaProjeto titulo="project.validation">
    <CasosDeAceite />
    {id && data ? <Validacao key={id} id={id} painel={data} /> : <EsperaProjeto id={id} erro={error} />}
  </PaginaProjeto>
}

function CasosDeAceite() {
  const { t } = useTranslation()
  const [aberto, setAberto] = useState(false)
  const consulta = useQuery({
    queryKey: ["casos-de-aceite"], enabled: aberto, staleTime: 60_000,
    queryFn: () => pedido<{ total: number; aprovados: number; casos: unknown[][] }>("/api/v1/platform/project-calculation-acceptance", "GET"),
  })
  return <details className="rounded border border-line bg-panel p-2" onToggle={(e) => setAberto(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">
      {t("project.acceptance")} {consulta.data && `· ${consulta.data.aprovados}/${consulta.data.total}`}
    </summary>
    {consulta.data ? <TabelaProjeto colunas={["project.modules", "project.name", "project.external.grandeza",
      "project.expected", "project.observed", "project.difference", "project.result"]}
      linhas={consulta.data.casos.map((r) => r.map(texto))} /> : aberto && <EsperaProjeto erro={consulta.error} />}
  </details>
}

function Validacao({ id, painel }: { id: string; painel: Projetos["PainelDoProjeto"] }) {
  const { t } = useTranslation()
  const [filtro, setFiltro] = useState("")
  const [motivo, setMotivo] = useState("")
  const edicao = useEdicaoProjeto(id, "validacao")
  const versao = painel.documento?.versao ?? 0
  const contagens = objeto(painel.validacao.contagens)
  const achados = linhas(painel.validacao.achados)
  return <>
    <p><strong>{texto(painel.validacao.prontidao)}</strong> · {t("project.documentIndex", { valor: painel.validacao.indice_documental })}</p>
    <p className="text-muted">{texto(painel.validacao.aviso)}</p>
    <ul className="flex flex-wrap gap-4">{Object.entries(contagens).map(([chave, valor]) =>
      <li key={chave}>{chave} <strong>{texto(valor)}</strong></li>)}</ul>
    <Caixa nome="project.findings">
      <Escolha nome="project.severity" valor={filtro} mudar={setFiltro} opcoes={[
        ["", t("project.all")], ...Object.keys(contagens).map((c): [string, string] => [c, c]),
      ]} />
      <ul className="divide-y divide-line">
        {achados.filter((a) => !filtro || a.severidade === filtro).map((a) => {
          const gerado = painel.checklist.some((i) => i.origem_validacao === a.chave)
          return <li key={texto(a.id)} className="space-y-1 py-2">
            <strong>{texto(a.severidade)} · {texto(a.titulo)}</strong>
            <p>{texto(a.detalhe)} {texto(a.recomendacao)}</p>
            <div className="flex flex-wrap gap-2">
              <Atalho pagina={a.origem} />
              <Botao disabled={gerado || edicao.isPending}
                onClick={() => edicao.mutate({ subrota: "checklist/findings", metodo: "POST", corpo: { versao, chave: a.chave } })}>
                {t(gerado ? "project.inChecklist" : "project.toChecklist")}
              </Botao>
            </div>
          </li>
        })}
      </ul>
    </Caixa>
    <Caixa nome="project.workflow">
      <p className="mb-2 font-medium">{painel.situacao}</p>
      <Texto nome="project.reason" valor={motivo} mudar={setMotivo} />
      <ul className="divide-y divide-line">{painel.transicoes.map((x) => <li key={texto(x.destino)} className="space-y-1 py-2">
        <Botao disabled={!x.permitida || edicao.isPending} onClick={() =>
          edicao.mutate({ subrota: "workflow", metodo: "PUT", corpo: { versao, destino: x.destino, motivo } })}>
          {texto(x.destino)}
        </Botao>
        <p className="text-warn">{[x.impedimentos, x.avisos].flat().map(texto).filter(Boolean).join(" ")}</p>
      </li>)}</ul>
    </Caixa>
    <ErroProjeto erro={edicao.error} />
  </>
}

function Vinculos({ id }: { id: string }) {
  const { t } = useTranslation()
  const { grafo } = useDadosTecnicos(id)
  const { data: projeto } = useProjeto(id)
  const edicao = useEdicaoProjeto(id, "vinculos")
  const [nome, setNome] = useState("")
  const [altura, setAltura] = useState<number | null>(6)
  const [pisos, setPisos] = useState<number | null>(1)
  const [alvo, setAlvo] = useState("")
  const [entrada, setEntrada] = useState("altura_m")
  const [modo, setModo] = useState("dinamico")
  const [fonte, setFonte] = useState("")
  if (!grafo.data) return <EsperaProjeto erro={grafo.error} />
  const { documento, resultados, vinculos, fontes } = grafo.data
  const versao = documento?.versao ?? 0
  const campoDaFonte = (f: Projetos["CampoVinculavel"]) => JSON.stringify(f.origem)
  const selecionada = fontes.find((f) => campoDaFonte(f) === fonte)
  const nomes = new Map(projeto?.documentos.map((d) => [d.id, d.nome]))
  const operar = (subrota: string, corpo: object, metodo = "POST") =>
    edicao.mutate({ subrota, metodo, corpo: { ...corpo, versao } })
  return <>
    <Caixa nome="project.displacement">
      <form className="space-y-2" onSubmit={(e) => {
        e.preventDefault()
        operar("linked-checks", { nome, altura_m: altura, pisos })
      }}>
        <div className={grade}>
          <Texto nome="project.checkName" valor={nome} mudar={setNome} necessario />
          <Numero nome="project.altura_m" valor={altura} mudar={setAltura} minimo={0.001} necessario />
          <Numero nome="project.pisos" valor={pisos} mudar={setPisos} minimo={1} passo={1} necessario />
        </div>
        <Botao type="submit" disabled={edicao.isPending}>{t("project.addVerification")}</Botao>
      </form>
      <ol className="divide-y divide-line">
        {Object.entries(resultados).map(([docId, item]) => {
          const doc = projeto?.documentos.find((d) => d.id === docId)
          const resultado = objeto(item.resultado)
          const indisponivel = !item.resultado || !!item.desatualizado
          return <li key={docId} className="space-y-1 py-2">
            <strong>{texto(item.nome)}</strong>
            <p>{item.desatualizado ? t("project.desatualizado") : item.resultado
              ? `δ ≤ ${texto(resultado.deslocamento_mm)} mm · ${texto(resultado.referencia)}`
              : t("project.awaitingRun")}</p>
            <div className="flex flex-wrap gap-2">
              <Botao disabled={edicao.isPending} onClick={() => operar("document-links/run", { documento_id: docId })}>{t("project.run")}</Botao>
              {doc && <RegistrarNoProjeto projetoId={id} documentoId={docId} versao={doc.versao}
                motivo={indisponivel ? t("project.awaitingRun") : undefined} />}
            </div>
          </li>
        })}
      </ol>
    </Caixa>
    {!!Object.keys(resultados).length && <Caixa nome="project.links">
      <form className="space-y-2" onSubmit={(e) => {
        e.preventDefault()
        if (selecionada) operar("document-links", { destino: alvo, entrada, modo,
          origem: selecionada.origem, revisao: selecionada.revisao })
      }}>
        <div className={grade}>
          <Escolha nome="project.target" valor={alvo} mudar={setAlvo} necessario
            opcoes={[["", "—"], ...Object.entries(resultados).map(([d, x]): [string, string] => [d, texto(x.nome)])]} />
          <Escolha nome="project.input" valor={entrada} mudar={(x) => { setEntrada(x); setFonte("") }}
            opcoes={["altura_m", "pisos"].map((x) => [x, t(`project.${x}`)])} />
          <Escolha nome="project.mode" valor={modo} mudar={setModo}
            opcoes={["dinamico", "fixado", "copia"].map((x) => [x, t(`project.${x}`)])} />
          <Escolha nome="project.source" valor={fonte} mudar={setFonte} necessario
            opcoes={[["", "—"], ...fontes.filter((f) => f.dado.dimensao === (entrada === "pisos" ? "adimensional" : "comprimento"))
              .map((f): [string, string] => [campoDaFonte(f), `${f.titulo} · ${f.dado.valor} ${f.dado.unidade} (v${f.revisao})`])]} />
        </div>
        <Botao type="submit" disabled={edicao.isPending || !selecionada}>{t("project.attach")}</Botao>
      </form>
      <TabelaProjeto colunas={["project.target", "project.source", "project.mode", "project.status", "project.actions"]}
        linhas={vinculos.map((x) => [
          `${nomes.get(x.destino) ?? x.destino} · ${t(`project.${x.entrada}`)}`,
          `${x.origem ? fontes.find((f) => campoDaFonte(f) === JSON.stringify(x.origem))?.titulo ?? x.origem.caminho : ""} ` +
          `${x.dado.valor} ${x.dado.unidade}${x.revisao ? ` · v${x.revisao}` : ""}`,
          t(`project.${x.modo}`), t(`project.${x.situacao}`),
          <Botao disabled={edicao.isPending} onClick={() => edicao.mutate({
            subrota: `document-links/${x.id}?versao=${versao}`, metodo: "DELETE",
          })}>{t("project.remove")}</Botao>,
        ])} />
    </Caixa>}
    <ErroProjeto erro={edicao.error} />
  </>
}
