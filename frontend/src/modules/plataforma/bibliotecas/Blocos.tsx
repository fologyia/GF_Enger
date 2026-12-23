/** Os blocos do Montador, com o que entra e o que sai de cada um, e os modelos prontos, que abrem já montados. */
import { useTranslation } from "react-i18next"

import { Linha } from "@/components/ui"
import { descreverPorta } from "@/modules/formula-studio/lib/portas"
import { PARTES } from "@/modules/formula-studio/NovaMontagem"
import { abrirModelo, useAbertura } from "@/modules/inicio/abrir"
import { combina } from "@/modules/inicio/areas"
import { CampoDeBusca, ComIndice } from "@/modules/inicio/pecas"
import { useCatalogo, useModulos } from "@/services/consultas"
import { motivoDoModulo } from "@/services/liberacao"
import { useEscolha } from "@/stores/escolhas"
import type { BlocoDoCatalogo, Catalogo, Porta } from "@/types/montador"

import { EsperaProjeto } from "../ProjetoUI"
import { Quadro } from "../MolduraDoProjeto"
import { ItemDaBiblioteca, ListaEFicha, MolduraDaBiblioteca, Pilulas } from "./Moldura"

/** O tipo e a grandeza da porta, sem repetir o nome dela, que já está no rótulo da linha. */
const tipoDaPorta = (p: Porta) => descreverPorta({ ...p, rotulo: "" }).replace(/^\s*\((.*?)\)/, "$1")

export function CentroDosBlocos() {
  const { t } = useTranslation()
  const [vista, verVista] = useEscolha("blocos:vista", "modelos")
  const [parte, mudarParte] = useEscolha("blocos:parte", "solidos")
  const [busca, buscar] = useEscolha("busca:blocos")
  const modulos = useModulos().data
  const dela = PARTES.find((p) => p.parte === parte) ?? PARTES[0]
  const motivo = motivoDoModulo(modulos, dela.modulo)
  const { data, error } = useCatalogo(!!modulos && !motivo, dela.parte)
  return <MolduraDaBiblioteca fixa titulo="libraryPage.blocks" ajuda="libraryPage.blocksHelp"
    acoes={<select aria-label={t("libraryPage.part")} value={dela.parte} onChange={(e) => mudarParte(e.target.value)} className="h-9 rounded-md border border-line bg-panel px-2.5">
      {PARTES.map((p) => <option key={p.parte} value={p.parte}>{t(`newAssembly.kind.${p.parte}`)}</option>)}</select>}>
    <div className="flex flex-wrap items-center gap-3">
      <Pilulas nome={t("project.sections")} valor={vista} mudar={verVista} opcoes={[["modelos", t("libraryPage.models"), data?.modelos.length], ["blocos", t("libraryPage.blocksOnly"), data?.blocos.length]]} />
      <CampoDeBusca rotulo={t("libraryPage.searchBlocks")} valor={busca} mudar={buscar} className="w-full sm:w-80" />
    </div>
    {motivo ? <p className="text-warn">{motivo}</p> : !data ? <EsperaProjeto erro={error} />
      : vista === "modelos" ? <Modelos catalogo={data} parte={dela.parte} busca={busca} /> : <Blocos catalogo={data} busca={busca} />}
  </MolduraDaBiblioteca>
}

function Modelos({ catalogo, parte, busca }: { catalogo: Catalogo; parte: string; busca: string }) {
  const { t } = useTranslation()
  const { abrir, abrindo } = useAbertura()
  const achados = catalogo.modelos.filter((m) => combina(`${m.nome} ${m.dica} ${m.pergunta}`, busca))
  return <div className="min-h-0 flex-1 overflow-y-auto">
    {!achados.length && <p className="text-muted">{t("libraryPage.nothing", { busca })}</p>}
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(19rem,1fr))] gap-3" data-testid="modelos-prontos">{achados.map((m) => <li key={m.nome}>
      <button type="button" disabled={abrindo} title={t("libraryPage.openModel")} onClick={() => void abrir((cliente) => abrirModelo(cliente, parte, m.nome))}
        className="flex h-full w-full flex-col rounded-[9px] border border-line bg-panel px-4 py-3 text-left hover:border-accent focus-visible:border-accent disabled:opacity-60">
        <span className="font-semibold"><ComIndice texto={m.nome} /></span><span className="mt-1 text-[12.5px] leading-snug text-muted"><ComIndice texto={m.dica} /></span>
      </button></li>)}</ul>
  </div>
}

function Blocos({ catalogo, busca }: { catalogo: Catalogo; busca: string }) {
  const { t } = useTranslation()
  const [escolhido, escolher] = useEscolha("blocos")
  const achados = catalogo.blocos.filter((b) => combina(`${b.nome} ${b.dica} ${b.grupo}`, busca))
  const bloco = achados.find((b) => b.chave === escolhido) ?? achados[0]
  return <ListaEFicha estreita lista={<div className="p-2">
    {!achados.length && <p className="p-2 text-muted">{t("libraryPage.nothing", { busca })}</p>}
    {catalogo.grupos.map((grupo) => {
      const dele = achados.filter((b) => b.grupo === grupo)
      return dele.length > 0 && <section key={grupo} aria-label={grupo} className="mb-2"><h2 className="px-2.5 py-1 text-[12px] font-semibold text-muted">{grupo}</h2>
        {dele.map((b) => <ItemDaBiblioteca key={b.chave} escolhido={b.chave === bloco?.chave} escolher={() => escolher(b.chave)}>{b.nome}</ItemDaBiblioteca>)}</section>
    })}</div>} ficha={bloco && <FichaDoBloco bloco={bloco} />} />
}

function FichaDoBloco({ bloco }: { bloco: BlocoDoCatalogo }) {
  const { t } = useTranslation()
  const portas = (titulo: string, lista: Porta[]) => <Quadro titulo={titulo}>
    {!lista.length && <p className="text-muted">{t("library.none")}</p>}{lista.map((p) => <Linha key={p.chave} rotulo={p.rotulo} valor={tipoDaPorta(p)} mono={false} />)}</Quadro>
  return <article className="flex max-w-5xl flex-col gap-4 p-5">
    <header><p className="text-[12px] text-muted">{bloco.grupo}{bloco.categoria && bloco.categoria.toLowerCase() !== bloco.grupo.toLowerCase() ? " · " + bloco.categoria : ""}</p>
      <h2 className="text-[18px] font-semibold">{bloco.nome}</h2><p className="mt-1 leading-relaxed">{bloco.dica}</p></header>
    {bloco.formula && <p className="rounded-md border border-line bg-bg px-4 py-3 font-mono text-[15px]">{bloco.formula}</p>}
    <div className="grid items-start gap-4 xl:grid-cols-2">{portas(t("library.inputs"), bloco.entradas)}{portas(t("library.outputs"), bloco.saidas)}</div>
    {!!bloco.opcoes?.length && <Quadro titulo={t("library.options")}><ul className="space-y-1.5">{bloco.opcoes.map((o) => <li key={o.chave}>
      <strong>{o.rotulo}</strong> — {o.ajuda} ({t("library.choices", { count: o.escolhas.length, padrao: o.padrao })})</li>)}</ul></Quadro>}
    <p className="text-[12px] text-muted">{t("library.provenance")}</p>
  </article>
}
