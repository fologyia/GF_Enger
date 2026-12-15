import { CheckCircle2, Wand2 } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { corDoStatus, Metrica, TabelaDeVerificacoes, useFormato, useStatus, type LinhaDeVerificacao } from "@/modules/metalica/comum"
import { Caixa, campo, Escolha, objeto, TabelaProjeto, texto } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

type Alteracao = Omit<Projetos["Alteracao"], "versao">
type Linha = Record<string, unknown>
export type AcaoDoDiagnostico = NonNullable<Alteracao["acao_diagnostico"]>

/** Linhas da tabela das barras mostradas de uma vez; o filtro e a busca acham as outras. */
const LIMITE = 300
const COMPRIMENTOS = ["lx_m", "ly_m", "lb_m"] as const
const COR_DO_NIVEL: Record<string, string> = { erro: "text-err", atencao: "text-warn", info: "text-accent" }

/** Status da verificação da barra: os do núcleo e o "PENDENTE" (sem dados para verificar). */
function useSituacao() {
  const { t } = useTranslation()
  const status = useStatus()
  return {
    rotulo: (valor: string) => valor === "PENDENTE" ? t("model.pending") : status(valor),
    cor: (valor: string) => valor === "PENDENTE" ? "text-warn" : corDoStatus(valor),
  }
}

function lista(valor: unknown): unknown[] {
  return Array.isArray(valor) ? valor : []
}

function opcoes(valores: unknown, vazio?: string): [string, string][] {
  const itens = lista(valores).map(texto).map((v): [string, string] => [v, v])
  return vazio === undefined ? itens : [["", vazio], ...itens]
}

/** "Antes de verificar: o que conferir": os achados, como corrigir e as correções de um clique. */
export function Diagnostico({ dados, corrigir, pendente }: {
  dados: Linha; corrigir: (acao: AcaoDoDiagnostico) => void; pendente: boolean
}) {
  const { t } = useTranslation()
  const achados = lista(dados.achados).map(objeto)
  const tratados = lista(dados.tratados).map(objeto)
  const certos = lista(dados.certos).map(texto)
  return <Caixa nome="model.beforeChecking">
    {dados.tudo_certo
      ? <p className="flex items-center gap-1 text-ok"><CheckCircle2 size={14} /> {t("model.allGood")}</p>
      : <div className="flex flex-wrap gap-2">
        <Metrica rotulo={t("model.toFix")} valor={texto(dados.erros) || "0"} className={Number(dados.erros) ? "text-err" : ""} />
        <Metrica rotulo={t("model.toReview")} valor={texto(dados.atencoes) || "0"} className={Number(dados.atencoes) ? "text-warn" : ""} />
        <Metrica rotulo={t("model.alreadyOk")} valor={String(certos.length)} />
      </div>}
    {achados.length > 0 && <div className="mt-2 space-y-1">
      {achados.map((achado, i) => {
        const nivel = texto(achado.nivel)
        const passos = lista(achado.passos).map(texto)
        const acao = texto(achado.acao) as AcaoDoDiagnostico | ""
        const mapa = Object.entries(objeto(achado.mapa)).map(([de, para]) => `${de} → ${texto(para)}`).join(", ")
        return <details key={i} open={nivel === "erro"} className="rounded border border-line p-2">
          <summary className="cursor-pointer">
            <span className={"font-medium " + (COR_DO_NIVEL[nivel] ?? "")}>{t("model.severity." + nivel, { defaultValue: nivel })}</span>
            {" · "}{texto(achado.titulo)}
          </summary>
          <p className="mt-1"><strong>{t("model.whatIsWrong")}</strong> {texto(achado.problema)}</p>
          {passos.length > 0 && <>
            <p className="mt-1 font-medium">{t("model.howToFix")}</p>
            <ol className="list-decimal space-y-0.5 pl-5">{passos.map((passo, j) => <li key={j}>{passo}</li>)}</ol>
          </>}
          {acao && <Botao className="mt-2" variante="primario" disabled={pendente} onClick={() => corrigir(acao)}>
            <Wand2 size={14} /> {t("model.fix." + acao, { mapa })}
          </Botao>}
        </details>
      })}
    </div>}
    {tratados.length > 0 && <details className="mt-2 rounded border border-line p-2">
      <summary className="cursor-pointer font-medium">{t("model.autoTreated", { count: tratados.length })}</summary>
      <p className="mt-1 text-muted">{t("model.autoTreatedHelp")}</p>
      <ul className="mt-1 space-y-1">{tratados.map((item, i) =>
        <li key={i}><strong>{texto(item.titulo)}.</strong> {texto(item.texto)}</li>)}</ul>
    </details>}
    {certos.length > 0 && <ul className="mt-2 space-y-0.5 text-muted">{certos.map((certo, i) =>
      <li key={i} className="flex items-start gap-1"><CheckCircle2 size={12} className="mt-0.5 shrink-0 text-ok" /> {certo}</li>)}
    </ul>}
  </Caixa>
}

/** O perfil da verificação é outro que a seção com que o Robot calculou (a rigidez da análise muda). */
function outraSecao(robot: unknown, perfil: unknown): boolean {
  const nome = (v: unknown) => texto(v).toUpperCase().replace(/[.,]0+\b/g, "").replace(/[^A-Z0-9]/g, "")
  return !!nome(robot) && !!nome(perfil) && nome(robot) !== nome(perfil)
}

/** A tabela das barras (perfil, tipo, eixo forte, aço e comprimentos) com a situação de cada uma. */
export function TabelaDasBarras({ edicao, situacao, salvar, sugerir, pendente }: {
  edicao: Linha; situacao: Record<string, unknown>
  salvar: (membros: Linha[]) => void; sugerir?: () => void; pendente: boolean
}) {
  const { t } = useTranslation()
  const formato = useFormato()
  const situacaoDaBarra = useSituacao()
  const idPerfis = useId()
  const membros = lista(edicao.membros).map(objeto)
  const robot = membros.some((m) => "secao_robot" in m)
  const bases = lista(edicao.bases)
  const sugestoes = Number(edicao.sugestoes ?? 0)
  const [editadas, editar] = useState<Record<string, Linha>>({})
  const [filtro, setFiltro] = useState("todas")
  const [busca, setBusca] = useState("")
  const valor = (m: Linha, chave: string) => {
    const editada = editadas[texto(m.barra)]
    return editada && chave in editada ? editada[chave] : m[chave]
  }
  const mudar = (barra: string, chave: string, novo: unknown) =>
    editar((antes) => ({ ...antes, [barra]: { ...antes[barra], [chave]: novo } }))
  const situacaoDe = (barra: string) => lista(situacao[barra])
  const procura = busca.trim().toLocaleLowerCase()
  const visiveis = membros.filter((m) => {
    const barra = texto(m.barra)
    if (procura && !barra.toLocaleLowerCase().includes(procura)
      && !texto(valor(m, "perfil")).toLocaleLowerCase().includes(procura)) return false
    const estado = texto(situacaoDe(barra)[0])
    return filtro === "todas" || (filtro === "pendentes" && estado === "PENDENTE")
      || (filtro === "reprovadas" && estado === "NÃO OK") || (filtro === "alteradas" && barra in editadas)
  })
  const escolha = (m: Linha, chave: string, itens: [string, string][]) => (
    <select className={campo + " min-w-28"} aria-label={t("model.field." + chave) + " " + texto(m.barra)}
      value={texto(valor(m, chave))} onChange={(e) => mudar(texto(m.barra), chave, e.currentTarget.value)}>
      {itens.map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
    </select>
  )
  const colunas = ["model.field.barra", ...(robot ? ["model.field.secao_robot", "model.field.material_robot", "model.field.l_m"] : []),
    "model.field.situacao", "model.field.perfil", "model.field.tipo", "model.field.eixo_forte", "model.field.aco",
    ...COMPRIMENTOS.map((c) => "model.field." + c), ...(bases.length ? ["model.field.base"] : [])]
  const alteradas = Object.keys(editadas).length
  return <Caixa nome="model.adjustMembers">
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      salvar(Object.entries(editadas).map(([barra, mudancas]) => ({ barra, ...mudancas })))
    }}>
      {robot && <p className="text-muted">{t("model.robotAxesHelp")}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-44"><Escolha nome="model.filter" valor={filtro} mudar={setFiltro}
          opcoes={["todas", "pendentes", "reprovadas", "alteradas"].map((id) => [id, t("model.filter." + id)])} /></div>
        <label className="grid w-56 gap-1">
          <span className="text-muted">{t("model.search")}</span>
          <input className={campo} type="search" value={busca} onChange={(e) => setBusca(e.currentTarget.value)} />
        </label>
        {sugerir && <Botao type="button" disabled={pendente || !sugestoes || alteradas > 0} onClick={sugerir}
          title={t(robot ? "model.robotLengthsHelp" : "model.suggestionsHelp")}>
          <Wand2 size={14} /> {sugestoes ? t(robot ? "model.applyRobotLengths" : "model.applySuggestions", { count: sugestoes })
            : t("model.noSuggestions")}
        </Botao>}
      </div>
      <datalist id={idPerfis}>{lista(edicao.perfis).map((p) => <option key={texto(p)} value={texto(p)} />)}</datalist>
      <div className="max-h-[32rem] overflow-auto">
        <TabelaProjeto colunas={colunas} linhas={visiveis.slice(0, LIMITE).map((m) => {
          const barra = texto(m.barra)
          const [estado, aproveitamento, motivo] = situacaoDe(barra)
          return [
            <span className={barra in editadas ? "font-semibold text-accent" : "font-medium"}>{barra}</span>,
            ...(robot ? [texto(m.secao_robot), texto(m.material_robot),
              typeof m.l_m === "number" ? formato(m.l_m, 3) : "—"] : []),
            <span className={"whitespace-nowrap " + situacaoDaBarra.cor(texto(estado))} title={texto(motivo)}>
              {estado ? situacaoDaBarra.rotulo(texto(estado)) : "—"}
              {typeof aproveitamento === "number" ? ` · ${formato(100 * aproveitamento, 0)} %` : ""}
            </span>,
            <input className={campo + " min-w-36" + (outraSecao(m.secao_robot, valor(m, "perfil")) ? " border-warn text-warn" : "")}
              list={idPerfis} aria-label={t("model.field.perfil") + " " + barra}
              title={outraSecao(m.secao_robot, valor(m, "perfil")) ? t("model.otherThanRobot", { secao: texto(m.secao_robot) }) : undefined}
              value={texto(valor(m, "perfil"))} onChange={(e) => mudar(barra, "perfil", e.currentTarget.value)} />,
            escolha(m, "tipo", opcoes(edicao.tipos)),
            escolha(m, "eixo_forte", opcoes(edicao.eixos, robot ? "—" : undefined)),
            escolha(m, "aco", opcoes(edicao.acos, t("model.typeValue"))),
            ...COMPRIMENTOS.map((chave) => <input key={chave} className={campo + " min-w-20"} type="number" min={0.001} step="any"
              aria-label={t("model.field." + chave) + " " + barra} placeholder={t("model.typeValue")}
              value={texto(valor(m, chave))} onChange={(e) => {
                const novo = e.currentTarget.value
                mudar(barra, chave, novo === "" ? null : Number(novo))
              }} />),
            ...(bases.length ? [escolha(m, "base", opcoes(bases))] : []),
          ]
        })} />
      </div>
      {visiveis.length > LIMITE && <p className="text-muted">{t("model.moreMembers", { shown: LIMITE, count: visiveis.length })}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Botao type="submit" variante="primario" disabled={pendente || !alteradas}>
          {t("model.saveMembers", { count: alteradas })}
        </Botao>
        {alteradas > 0 && <Botao type="button" onClick={() => editar({})}>{t("model.discardChanges")}</Botao>}
      </div>
    </form>
  </Caixa>
}

/** Norma e parâmetros por tipo (aço, comprimentos de flambagem, Cb e B₂). */
export function ParametrosDaVerificacao({ edicao, salvar, pendente }: {
  edicao: Linha; salvar: (alteracao: Alteracao) => void; pendente: boolean
}) {
  const { t } = useTranslation()
  const robot = lista(edicao.membros).some((m) => "secao_robot" in objeto(m))
  const [norma, setNorma] = useState(texto(edicao.norma))
  const [linhas, editar] = useState(() => lista(edicao.parametros).map(objeto))
  const mudar = (i: number, chave: string, novo: unknown) =>
    editar((antes) => antes.map((linha, j) => j === i ? { ...linha, [chave]: novo } : linha))
  const numero = (i: number, chave: string, minimo: number, maximo?: number) => (
    <input className={campo + " min-w-20"} type="number" min={minimo} max={maximo} step="any"
      required={chave === "cb" || chave === "b2"} aria-label={t("model.field." + chave) + " " + texto(linhas[i]?.tipo)}
      value={texto(linhas[i]?.[chave])} onChange={(e) => {
        const novo = e.currentTarget.value
        mudar(i, chave, novo === "" ? null : Number(novo))
      }} />
  )
  return <Caixa nome="model.checkParameters">
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      salvar({ norma, parametros: linhas.map((l) => ({
        tipo: texto(l.tipo), aco: texto(l.aco), lx_m: l.lx_m as number | null, ly_m: l.ly_m as number | null,
        lb_m: l.lb_m as number | null, cb: Number(l.cb ?? 1), b2: Number(l.b2 ?? 1),
      })) })
    }}>
      <div className="w-72"><Escolha nome="model.standard" valor={norma} mudar={setNorma}
        opcoes={lista(edicao.normas).map(objeto).map((n): [string, string] => [texto(n.id), texto(n.rotulo)])} /></div>
      <TabelaProjeto colunas={["model.field.tipo", ...(robot ? [] : ["model.field.aco"]), "model.field.lx_m",
        "model.field.ly_m", "model.field.lb_m", "model.field.cb", "model.field.b2"]}
        linhas={linhas.map((linha, i) => [
          texto(linha.tipo) === "—" ? t("model.noType") : texto(linha.tipo),
          ...(robot ? [] : [<select className={campo + " min-w-36"} aria-label={t("model.field.aco") + " " + texto(linha.tipo)}
            value={texto(linha.aco)} onChange={(e) => mudar(i, "aco", e.currentTarget.value)}>
            {opcoes(edicao.acos).map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
          </select>]),
          numero(i, "lx_m", 0.001), numero(i, "ly_m", 0.001), numero(i, "lb_m", 0.001), numero(i, "cb", 1, 3), numero(i, "b2", 1, 2),
        ])} />
      <p className="text-muted">{t(robot ? "model.robotParametersHelp" : "model.parametersHelp")}</p>
      <Botao type="submit" variante="primario" disabled={pendente}>{t("model.saveParameters")}</Botao>
    </form>
  </Caixa>
}

/** Atendem, não atendem, sem dados e o maior aproveitamento; e o cálculo de cada barra. */
export function SinteseDaVerificacao({ dados }: { dados: Linha }) {
  const { t } = useTranslation()
  const formato = useFormato()
  const situacao = useSituacao()
  const detalhes = lista(dados.detalhes).map(objeto)
  const [escolhida, escolher] = useState(texto(dados.pior))
  const detalhe = detalhes.find((d) => d.barra === escolhida) ?? detalhes[0]
  const maior = typeof dados.maior === "number" ? `${formato(100 * dados.maior, 0)} %` : texto(dados.maior) || "—"
  const kN = (valor: unknown) => typeof valor === "number" ? formato(valor, 2) : "—"
  return <Caixa nome="model.checkSummary">
    <div className="flex flex-wrap gap-2">
      <Metrica rotulo={t("model.pass")} valor={texto(dados.atendem) || "0"} className="text-ok" />
      <Metrica rotulo={t("model.fail")} valor={texto(dados.nao_atendem) || "0"} className={Number(dados.nao_atendem) ? "text-err" : ""} />
      <Metrica rotulo={t("model.noDataMembers")} valor={texto(dados.pendentes) || "0"} className={Number(dados.pendentes) ? "text-warn" : ""} />
      <Metrica rotulo={t("model.highestUtilization")} valor={dados.pior ? `${maior} · ${texto(dados.pior)}` : "—"} />
    </div>
    {detalhe && <div className="mt-3 space-y-2">
      <div className="max-w-md"><Escolha nome="model.memberDetail" valor={texto(detalhe.barra)} mudar={escolher}
        opcoes={detalhes.map((d): [string, string] => [texto(d.barra), [texto(d.barra), texto(d.perfil),
          typeof d.aproveitamento === "number" ? `${formato(100 * d.aproveitamento, 0)} %` : situacao.rotulo(texto(d.status))].join(" · ")])} /></div>
      <p className={situacao.cor(texto(detalhe.status))}>{t("model.memberDetailCaption", {
        perfil: texto(detalhe.perfil), combinacao: texto(detalhe.combinacao), ponto: texto(detalhe.ponto),
        n: kN(detalhe.n), forte: kN(detalhe.m_forte), fraco: kN(detalhe.m_fraco), metodo: texto(detalhe.metodo),
      })}</p>
      <TabelaDeVerificacoes linhas={lista(detalhe.linhas) as LinhaDeVerificacao[]} />
      {Number(dados.verificadas) > detalhes.length &&
        <p className="text-muted">{t("model.detailLimited", { count: detalhes.length })}</p>}
    </div>}
  </Caixa>
}
