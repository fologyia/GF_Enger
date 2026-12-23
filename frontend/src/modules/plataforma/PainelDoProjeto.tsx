import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { PaginaDaSequencia } from "@/modules/modelo/Sequencia"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { Atalho } from "./Atalho"
import { MolduraDoProjeto, Quadro, SECAO, Situacao } from "./MolduraDoProjeto"
import { ErroProjeto, Escolha, EsperaProjeto, grade, linhas, Numero, objeto, TabelaProjeto, Texto, texto } from "./ProjetoUI"
import { pedido, useDadosTecnicos, useEdicaoProjeto, usePainel, type Projetos } from "./projeto-consultas"

export function CentroDosVinculos() {
  return <MolduraDoProjeto titulo="project.links" ajuda="projectPage.linksHelp">{(id) => <Vinculos key={id} id={id} />}</MolduraDoProjeto>
}

export function CentroDoRoteiro() {
  const { t } = useTranslation()
  const id = useEstacao((s) => s.projetoId)
  const { data } = usePainel(id)
  return <PaginaDaSequencia>
    {data && <details className="rounded-lg border border-line bg-panel px-4 py-2.5">
      <summary className="cursor-pointer font-medium">{t("project.recommended")}</summary>
      <div className="mt-2"><TabelaProjeto colunas={["project.name", "project.status", "project.details", "project.actions"]}
        linhas={linhas(data.roteiro.verificacoes).map((r) => [
          texto(r.titulo), texto(r.estado ?? r.situacao), texto(r.motivo ?? r.detalhe),
          <Atalho pagina={r.pagina} />,
        ])} /></div>
    </details>}
  </PaginaDaSequencia>
}

export function CentroDaValidacao() {
  return <MolduraDoProjeto titulo="projectPage.check" ajuda="projectPage.checkHelp">{(id) => <Conferencia key={id} id={id} />}</MolduraDoProjeto>
}

function Conferencia({ id }: { id: string }) {
  const { data, error } = usePainel(id)
  return data ? <><Validacao id={id} painel={data} /><CasosDeAceite /></> : <EsperaProjeto erro={error} />
}

function CasosDeAceite() {
  const { t } = useTranslation()
  const [aberto, setAberto] = useState(false)
  const consulta = useQuery({
    queryKey: ["casos-de-aceite"], enabled: aberto, staleTime: 60_000,
    queryFn: () => pedido<{ total: number; aprovados: number; casos: unknown[][] }>("/api/v1/platform/project-calculation-acceptance", "GET"),
  })
  return <details className="rounded-[9px] border border-line bg-panel px-4 py-2.5" onToggle={(e) => setAberto(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">
      {t("project.acceptance")} {consulta.data && `· ${consulta.data.aprovados}/${consulta.data.total}`}
    </summary>
    {consulta.data ? <TabelaProjeto colunas={["project.modules", "project.name", "project.external.grandeza",
      "project.expected", "project.observed", "project.difference", "project.result"]}
      linhas={consulta.data.casos.map((r) => r.map(texto))} /> : aberto && <EsperaProjeto erro={consulta.error} />}
  </details>
}

const GRAVIDADE: Record<string, string> = { Bloqueio: "border-err/50 text-err", "Atenção": "border-warn/60 text-warn", "Pendência": "border-accent/50 text-accent" }

/** A parte do projeto onde se resolve cada categoria de achado do servidor. */
const ONDE_RESOLVER: Record<string, keyof typeof SECAO> = {
  "Identificação": "dados", "Responsabilidades": "dados", "Base de projeto": "dados", "Critério numérico": "dados", "Escopo físico": "dados",
  "Normas": "dados", "Materiais": "dados", "Cálculos": "memorial", "Registros técnicos": "memorial", "Resultado técnico": "memorial",
}

function Validacao({ id, painel }: { id: string; painel: Projetos["PainelDoProjeto"] }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const [filtro, setFiltro] = useState("")
  const [motivo, setMotivo] = useState("")
  const edicao = useEdicaoProjeto(id, "validacao")
  const versao = painel.documento?.versao ?? 0
  const contagens = objeto(painel.validacao.contagens)
  const achados = linhas(painel.validacao.achados)
  const consolidacao = objeto(painel.integridade.consolidacao)
  const semVerificacao = linhas(painel.integridade.sem_verificacao)
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
    <div className="flex min-w-0 flex-col gap-4">
      <Quadro titulo={t("project.findings")} ajuda={texto(painel.validacao.aviso)}>
        <div role="group" aria-label={t("project.severity")} className="mb-2 flex flex-wrap gap-1.5">
          {[["", t("project.all"), achados.length] as const, ...Object.entries(contagens).map(([c, n]) => [c, c, n] as const)].map(([chave, nome, n]) =>
            <button key={chave} type="button" aria-pressed={filtro === chave} onClick={() => setFiltro(chave)}
              className={cx("h-8 rounded-full border px-3", filtro === chave ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line hover:bg-surface")}>{nome} <span className="tabular-nums">{texto(n)}</span></button>)}
        </div>
        <ul className="divide-y divide-line">
          {achados.filter((a) => !filtro || a.severidade === filtro).map((a) => {
            const onde = ONDE_RESOLVER[texto(a.categoria)]
            const gerado = painel.checklist.some((i) => i.origem_validacao === a.chave)
            return <li key={texto(a.id)} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
              <span className={cx("mt-px w-24 shrink-0 rounded-full border text-center text-[11.5px] font-semibold", GRAVIDADE[texto(a.severidade)] ?? "border-line text-muted")}>{texto(a.severidade)}</span>
              <div className="min-w-72 flex-1"><p className="font-semibold">{texto(a.titulo)}</p><p className="max-w-[80ch] text-muted">{texto(a.detalhe)} {texto(a.recomendacao)}</p></div>
              <div className="flex gap-2">
                {onde && <Botao onClick={() => irPara(SECAO[onde])}>{t("projectPage.fix")}</Botao>}
                <Botao disabled={gerado || edicao.isPending}
                  onClick={() => edicao.mutate({ subrota: "checklist/findings", metodo: "POST", corpo: { versao, chave: a.chave } })}>
                  {t(gerado ? "project.inChecklist" : "project.toChecklist")}
                </Botao>
              </div>
            </li>
          })}
        </ul>
      </Quadro>
      <Quadro titulo={t("project.integrity")} ajuda={texto(consolidacao.texto)}>
        <TabelaProjeto colunas={["project.name", "project.status", "project.details"]}
          linhas={linhas(painel.integridade.verificacoes).map((r) => [
            texto(r.verificacao ?? r.titulo), texto(r.estado), texto(r.motivo ?? r.detalhe),
          ])} />
        {!!semVerificacao.length && <p className="mt-2 text-warn">{t("project.unchecked", { itens: semVerificacao.map((r) => texto(r.rotulo)).join(", ") })}</p>}
      </Quadro>
    </div>
    <div className="flex min-w-0 flex-col gap-4">
      <Quadro titulo={t("projectPage.readiness")}>
        <p className="font-semibold">{texto(painel.validacao.prontidao)}</p>
        <p className="mt-1 text-muted">{t("project.documentIndex", { valor: painel.validacao.indice_documental })}</p>
      </Quadro>
      <Quadro titulo={t("project.workflow")}>
        <div className="mb-3"><Situacao nome={painel.situacao} /></div>
        <Texto nome="project.reason" valor={motivo} mudar={setMotivo} />
        <ul className="mt-3 flex flex-col gap-3">{painel.transicoes.map((x) => <li key={texto(x.destino)}>
          <Botao disabled={!x.permitida || edicao.isPending} onClick={() =>
            edicao.mutate({ subrota: "workflow", metodo: "PUT", corpo: { versao, destino: x.destino, motivo } })}>
            {texto(x.destino)}
          </Botao>
          <p className="mt-1 text-[12px] text-warn">{[x.impedimentos, x.avisos].flat().map(texto).filter(Boolean).join(" ")}</p>
        </li>)}</ul>
      </Quadro>
      <ErroProjeto erro={edicao.error} />
    </div>
  </div>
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
    <Quadro titulo={t("project.displacement")}>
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
    </Quadro>
    {!!Object.keys(resultados).length && <Quadro titulo={t("projectPage.linkValues")}>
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
    </Quadro>}
    <ErroProjeto erro={edicao.error} />
  </>
}
