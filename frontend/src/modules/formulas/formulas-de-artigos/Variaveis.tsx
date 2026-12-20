/** A direita da folha: a resposta, o que se escolheu na prancheta e as variáveis para preencher. */
import { Crosshair, Split, Trash2 } from "lucide-react"
import { useCallback, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { idiomaAtual } from "@/idioma"
import { Tex } from "@/components/Tex"
import { Botao, BotaoIcone, cx, Secao } from "@/components/ui"
import type { VinculoDeVariavel } from "@/lib/variaveis"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"
import { fazerNaFolha, useCatalogoDaParte, useFolha, usePrancheta } from "@/modules/formula-studio/contexto"
import { UnidadesDaTela } from "@/modules/formula-studio/Inspetor"
import { AvisoDeVariaveis, ProvedorDeVinculos, useVinculosConferidos } from "@/modules/variaveis/contexto"
import { useFormulas } from "@/stores/formulas"
import type { Acao, ComparacaoDaFolha, FormulaDaFolha, PainelDaFolha, VariavelDaFolha } from "@/types/montador"

const SELECAO = "h-7 w-full rounded border border-line bg-surface px-1.5 text-[12px] text-text"
const SEM_VINCULOS: Record<string, VinculoDeVariavel> = {}
type Fazer = (...acoes: Acao[]) => void

export function VariaveisDaFolha() {
  const { t } = useTranslation()
  const folha = useFolha()
  const { data: catalogo } = useCatalogoDaParte()
  const ligacao = usePrancheta((s) => s.ligacao)
  const [todas, mostrarTodas] = useState(false)
  if (!folha) return null
  const { id, doc, estado, painel } = folha
  const fazer: Fazer = (...acoes) => void fazerNaFolha(id, ...acoes)
  const no = doc.selecao.length === 1 ? doc.selecao[0]! : null
  const formula = no ? painel.formulas[no] : undefined
  const comparacao = no ? painel.comparacoes[no] : undefined
  const escolhida = !no && ligacao ? painel.ligacoes.find((l) => `${l.de}=>${l.para}` === ligacao) : undefined
  const daFormula = formula ? new Set(formula.letras.map((l) => l.nome)) : null
  const variaveis = daFormula && !todas ? painel.variaveis.filter((v) => daFormula.has(v.nome)) : painel.variaveis

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="variaveis-da-folha">
      <Resposta painel={painel} fazer={fazer} />
      {escolhida && <Secao titulo={t("sheet.link")}>
        <ul className="space-y-1">{escolhida.letras.map((l) => (
          <li key={`${l.saida}-${l.entrada}`} className="flex items-center gap-2 text-[12.5px]" data-testid="passa-pela-linha">
            <Tex latex={l.latex} bloco={false} />
            {l.entrada !== l.saida && <span className="text-muted">→ {l.entrada}</span>}
            <span className="ml-auto font-mono">{l.valor || "—"}</span>
          </li>
        ))}</ul>
        <Botao className="mt-2" onClick={() => usePrancheta.getState().api?.excluirSelecao()}>
          <Trash2 size={13} />{t("sheet.unlink")}
        </Botao>
      </Secao>}
      {no && formula && <EditorDaFormula key={`${no}:${formula.texto}:${formula.titulo}`}
        no={no} formula={formula} painel={painel} fazer={fazer} />}
      {no && comparacao && <EditorDoComparar no={no} comparacao={comparacao} fazer={fazer} />}
      <Secao titulo={t(daFormula && !todas ? "sheet.formulaVariables" : "sheet.variables")}>
        {daFormula && <label className="mb-1.5 flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={todas} onChange={(e) => mostrarTodas(e.target.checked)} />{t("sheet.showAll")}
        </label>}
        {painel.variaveis.length === 0 && <p className="text-[12px] text-muted">{t("sheet.noVariables")}</p>}
        <ListaDeVariaveis id={id} variaveis={variaveis} todas={painel.variaveis} vinculos={doc.variaveis} fazer={fazer}
          grandezas={catalogo?.dimensoes_de_formula ?? {}} />
      </Secao>
      {catalogo && catalogo.seletores.length > 0 &&
        <UnidadesDaTela catalogo={catalogo} estado={estado} fazer={(acoes) => fazer(...acoes)} />}
    </div>
  )
}

function Resposta({ painel, fazer }: { painel: PainelDaFolha; fazer: Fazer }) {
  const { t } = useTranslation()
  const { resposta, variaveis } = painel
  if (!resposta) return null
  return (
    <div className="border-b border-line p-3">
      <label className="block text-[11px] text-muted">{t("sheet.find")}
        <select className={SELECAO} value={resposta.chave} data-testid="o-que-achar"
          onChange={(e) => fazer({ acao: "alvo", chave: e.target.value })}>
          {variaveis.map((v) => <option key={v.chave} value={v.chave}>{v.nome}{v.descricao && `: ${v.descricao}`}</option>)}
        </select>
      </label>
      <div data-testid="resposta-da-folha"
        className={cx("mt-2 rounded border px-3 py-2", resposta.valor ? "border-ok/40 bg-ok/10" : "border-line bg-surface")}>
        {resposta.valor
          ? <span className="text-[16px] font-semibold">
            <Tex latex={resposta.latex} bloco={false} /> {resposta.sentido} <span className="font-mono">{resposta.valor}</span>
          </span>
          : <span className="text-[12px] text-muted">
            {resposta.faltam.length ? t("sheet.missing", { letras: resposta.faltam.join(", ") }) : t("sheet.noAnswer")}
          </span>}
        {resposta.alertas.map((a, i) => <p key={i} className="mt-1 text-[12px] text-err">{a}</p>)}
      </div>
    </div>
  )
}

const CRITERIOS = [
  ["Menor valor", "sheet.lowest"], ["Maior valor", "sheet.highest"], ["Média", "sheet.average"], ["Um deles", "sheet.oneOf"],
] as const

function EditorDoComparar({ no, comparacao, fazer }: { no: string; comparacao: ComparacaoDaFolha; fazer: Fazer }) {
  const { t } = useTranslation()
  return <Secao titulo={t("sheet.compare")}>
    <label className="block text-[12px]">{t("sheet.passOn")}
      <select className={SELECAO} value={comparacao.criterio} data-testid="criterio"
        onChange={(e) => fazer({ acao: "folha", operacao: "comparar", no, criterio: e.target.value })}>
        {CRITERIOS.map(([valor, chave]) => <option key={valor} value={valor}>{t(chave)}</option>)}
      </select>
    </label>
    {comparacao.criterio === "Um deles" && <select className={cx(SELECAO, "mt-1")} aria-label={t("sheet.whichOne")}
      value={comparacao.linhas.find((l) => l.escolhida)?.no ?? ""}
      onChange={(e) => fazer({ acao: "folha", operacao: "comparar", no, de: e.target.value })}>
      {comparacao.linhas.map((l) => <option key={l.no} value={l.no}>{l.nome}{l.titulo && `: ${l.titulo}`}</option>)}
    </select>}
  </Secao>
}

function EditorDaFormula({ no, formula, painel, fazer }: {
  no: string; formula: FormulaDaFolha; painel: PainelDaFolha; fazer: Fazer
}) {
  const { t } = useTranslation()
  // Na parte Geral a unidade é só o rótulo da letra (R$, %): sempre à mostra e escrita à vontade.
  const geral = useFolha()?.doc.parte === "geral"
  const [texto, definirTexto] = useState(formula.texto)
  const [titulo, definirTitulo] = useState(formula.titulo)
  const editar = (mudanca: { texto?: string; titulo?: string; fixa?: boolean }) =>
    fazer({ acao: "folha", operacao: "editar", no, ...mudanca })
  // Só faz sentido separar uma letra que outra fórmula também usa.
  const repetida = (nome: string) => formula.letras.some((l) => l.nome === nome && l.vem_de)
    || Object.entries(painel.formulas).some(([outra, f]) => outra !== no && f.letras.some((l) => l.nome === nome))
  return (
    <Secao titulo={t("sheet.formula")}>
      <label className="block text-[11px] text-muted">{t("sheet.formulaTitle")}
        <input value={titulo} maxLength={120} placeholder={t("sheet.formulaTitleExample")}
          onChange={(e) => definirTitulo(e.target.value)}
          onBlur={() => titulo !== formula.titulo && editar({ titulo })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="block h-7 w-full rounded border border-line bg-surface px-2 text-[12px] text-text" />
      </label>
      <form className="mt-1.5" onSubmit={(e) => {
        e.preventDefault()
        if (texto.trim() && texto !== formula.texto) editar({ texto })
      }}>
        <label className="block text-[11px] text-muted">{t("sheet.formulaText")}
          <textarea rows={2} spellCheck={false} value={texto} data-testid="editar-formula"
            onChange={(e) => definirTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
            className="block w-full resize-y rounded border border-line bg-surface px-2 py-1 font-mono text-[12px] text-text" />
        </label>
        {texto !== formula.texto && <Botao type="submit" variante="primario" className="mt-1">{t("sheet.apply")}</Botao>}
      </form>
      {formula.duvidas.map((d, i) => <p key={i} className="mt-1.5 text-[11.5px] text-warn">
        {d.texto}{" "}
        {d.letra && d.sugestao && <button type="button" className="text-accent underline"
          onClick={() => editar({ texto: formula.texto.replace(d.letra, d.sugestao) })}>{t("sheet.use", { texto: d.sugestao })}</button>}
      </p>)}
      {formula.avisos.map((a, i) => <p key={i} className="mt-1.5 text-[11.5px] text-warn">{a}</p>)}
      {geral ? <p className="mt-2 text-[11.5px] text-muted">{t("sheet.labelHelp")}</p>
        : <label className="mt-2 flex items-start gap-1.5 text-[12px]" title={t("sheet.fixedHelp")}>
        <input type="checkbox" className="mt-0.5" checked={formula.fixa} data-testid="unidade-fixa"
          onChange={(e) => editar({ fixa: e.target.checked })} />
        {t("sheet.fixed")}
      </label>}
      <ul className="mt-2 space-y-1">{formula.letras.map((l) => {
        const artigo = l.unidade_do_artigo
        const unidades = artigo && !l.unidades.includes(artigo) ? [artigo, ...l.unidades] : l.unidades
        return <li key={l.nome} className="flex items-center gap-2 text-[12px]">
          <Tex latex={l.latex} bloco={false} />
          <span className="min-w-0 flex-1 truncate text-right font-mono text-[11.5px] text-muted">{l.valor || "—"}</span>
          {geral ? <RotuloDaLetra nome={l.nome} valor={artigo ?? ""} opcoes={unidades}
            mudar={(unidade) => fazer({ acao: "folha", operacao: "letra", letra: l.nome, no, unidade })} />
            : formula.fixa && <select value={artigo ?? ""} aria-label={t("sheet.articleUnit", { nome: l.nome })}
            onChange={(e) => fazer({ acao: "folha", operacao: "letra", letra: l.nome, no, unidade: e.target.value })}
            className="h-6 rounded border border-line bg-surface px-1 text-[11.5px]">
            {unidades.map((u) => <option key={u} value={u}>{u || t("sheet.noUnit")}</option>)}
          </select>}
          {repetida(l.nome) && l.nome !== formula.nome && <BotaoIcone className="h-6 w-6"
            rotulo={t("sheet.separate", { nome: l.nome })} dica={t("sheet.separateHelp", { nome: l.nome })}
            onClick={() => fazer({ acao: "folha", operacao: "separar", no, letra: l.nome })}>
            <Split size={13} />
          </BotaoIcone>}
        </li>
      })}</ul>
    </Secao>
  )
}

function ListaDeVariaveis({ id, variaveis, todas, vinculos, grandezas, fazer }: {
  id: string; variaveis: VariavelDaFolha[]; todas: VariavelDaFolha[]
  vinculos: Record<string, VinculoDeVariavel> | undefined; grandezas: Record<string, string>; fazer: Fazer
}) {
  const ligados = vinculos ?? SEM_VINCULOS
  const vincular = useCallback((chave: string, v: VinculoDeVariavel | null) =>
    useFormulas.getState().vincularVariavel(id, chave, v), [id])
  const porChave = (chave: string) => todas.find((v) => v.chave === chave)
  const conferidos = useVinculosConferidos(ligados, (chave) => {
    const v = porChave(chave)
    return v && !v.alvo ? { valor: v.digitado, unidade: v.unidade } : null
  })
  return (
    <ProvedorDeVinculos vinculos={ligados} vincular={vincular}>
      <AvisoDeVariaveis className="mb-1.5" conferidos={conferidos}
        aoAtualizar={(itens) => {
          for (const c of itens) vincular(c.chave, c.novo)
          fazer(...itens.flatMap((c): Acao[] => {
            const v = porChave(c.chave)
            return v && c.novo
              ? [{ acao: "folha", operacao: "preencher", letra: v.nome, valor: c.novo.valor, unidade: c.novo.unidade }] : []
          }))
        }}
        aoSoltar={(itens) => itens.forEach((c) => vincular(c.chave, null))} />
      <div className="space-y-2">
        {variaveis.map((v) => <Variavel key={v.chave} v={v} grandezas={grandezas} fazer={fazer} />)}
      </div>
    </ProvedorDeVinculos>
  )
}

function Variavel({ v, grandezas, fazer }: { v: VariavelDaFolha; grandezas: Record<string, string>; fazer: Fazer }) {
  const { t } = useTranslation()
  const [aberta, abrir] = useState(false)
  // Um resultado também recebe número quando a folha procura uma entrada a partir dele.
  const recebe = !v.alvo && (v.papel === "entrada" || (v.papel === "resultado" && (v.digitado !== null || !v.valor)))
  const grandeza = t(`sheet.quantity.${v.dimensao}`, { defaultValue: v.rotulo_da_dimensao })
  // A sugestão vem do motor, em português; em inglês vale o nome da grandeza.
  const explicacao = v.descricao || (idiomaAtual() === "en" ? "" : v.sugestao) || grandeza
  return (
    <div className="rounded border border-line p-2" data-testid={`variavel-${v.nome}`}>
      <div className="flex items-baseline gap-2">
        <span className="text-[14px]"><Tex latex={v.latex} bloco={false} /></span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted" title={explicacao}>{explicacao}</span>
        {v.alvo ? <Crosshair size={13} className="self-center text-accent" aria-label={t("sheet.wanted")} />
          : v.papel !== "entrada" && <span className="text-[10.5px] text-muted">
            {t(v.papel === "ligada" ? "sheet.linked" : "sheet.calculated")}</span>}
      </div>
      {recebe
        ? <CampoDeValor rotulo={t(v.papel === "resultado" ? "sheet.knownValue" : "sheet.value")} valor={v.digitado}
          unidade={v.unidade} chave={v.chave} marcador={t("sheet.fill")} testId={`valor-${v.nome}`}
          aoConfirmar={(valor) => fazer({ acao: "folha", operacao: "preencher", letra: v.nome, valor, unidade: v.unidade })} />
        : <div className="mt-0.5 font-mono text-[12.5px]">{v.valor || "—"}</div>}
      <div className="mt-1 flex items-baseline justify-between gap-2 text-[11.5px]">
        <button type="button" aria-expanded={aberta} onClick={() => abrir(!aberta)} className="text-accent hover:underline">
          {t("sheet.details")}
        </button>
        {v.proposta && <button type="button" title={t("sheet.guessedHelp")} className="truncate text-warn hover:underline"
          onClick={() => fazer({ acao: "folha", operacao: "letra", letra: v.nome, dimensao: v.dimensao })}>
          {t("sheet.guessed", { grandeza: grandeza.charAt(0).toLowerCase() + grandeza.slice(1) })}
        </button>}
      </div>
      {aberta && <div className="mt-1 space-y-1.5">
        <Escrito rotulo={t("sheet.whatIs")} valor={v.descricao} exemplo={explicacao}
          aoMudar={(descricao) => fazer({ acao: "folha", operacao: "letra", letra: v.nome, descricao })} />
        <label className="block text-[11px] text-muted">{t("sheet.quantity")}
          <select className={SELECAO} value={v.dimensao} data-testid={`grandeza-${v.nome}`}
            onChange={(e) => fazer({ acao: "folha", operacao: "letra", letra: v.nome, dimensao: e.target.value })}>
            {Object.entries(grandezas).map(([chave, nome]) => <option key={chave} value={chave}>{t(`sheet.quantity.${chave}`, { defaultValue: nome })}</option>)}
            {!(v.dimensao in grandezas) && <option value={v.dimensao}>{grandeza}</option>}
          </select>
        </label>
        <Escrito rotulo={t("sheet.letter")} valor={v.nome}
          aoMudar={(para) => para && fazer({ acao: "folha", operacao: "renomear", letra: v.nome, para })} />
        <label className="flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={v.sinal}
            onChange={(e) => fazer({ acao: "folha", operacao: "letra", letra: v.nome, sinal: e.target.checked })} />
          {t("sheet.canBeNegative")}
        </label>
      </div>}
    </div>
  )
}

/** Campo de texto que só manda ao sair dele ou com Enter. */
function Escrito({ rotulo, valor, exemplo, aoMudar }: {
  rotulo: ReactNode; valor: string; exemplo?: string; aoMudar: (valor: string) => void
}) {
  return <label className="block text-[11px] text-muted">{rotulo}
    <input key={valor} defaultValue={valor} placeholder={exemplo} maxLength={120} className={SELECAO}
      onBlur={(e) => e.target.value.trim() !== valor && aoMudar(e.target.value.trim())}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
  </label>
}


/** O rótulo de uma letra na parte Geral: escolhe da lista ou escreve outro, e vale ao sair do campo. */
function RotuloDaLetra({ nome, valor, opcoes, mudar }: {
  nome: string; valor: string; opcoes: string[]; mudar: (rotulo: string) => void
}) {
  const { t } = useTranslation()
  const [texto, definirTexto] = useState(valor)
  const lista = `rotulos-${nome}`
  return <>
    <input value={texto} maxLength={20} list={lista} aria-label={t("sheet.label", { nome })} placeholder={t("sheet.noUnit")}
      onChange={(e) => definirTexto(e.target.value)}
      onBlur={() => texto.trim() !== valor && mudar(texto.trim())}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="h-6 w-16 rounded border border-line bg-surface px-1 text-[11.5px]" />
    <datalist id={lista}>{opcoes.filter(Boolean).map((u) => <option key={u} value={u} />)}</datalist>
  </>
}
