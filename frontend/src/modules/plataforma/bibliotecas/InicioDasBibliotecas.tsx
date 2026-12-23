/** A entrada das bibliotecas: uma busca só, que acha em todas, e um cartão para cada uma. */
import type { CSSProperties } from "react"
import { useTranslation } from "react-i18next"

import { combina } from "@/modules/inicio/areas"
import { Desenho, type NomeDoDesenho } from "@/modules/inicio/desenhos"
import { abrirModelo, useAbertura } from "@/modules/inicio/abrir"
import { CampoDeBusca, Grupo, type ItemDaLista } from "@/modules/inicio/pecas"
import { useCatalogo } from "@/services/consultas"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useEscolha, useEscolhas } from "@/stores/escolhas"
import { useEstacao } from "@/stores/workspace"

import type { Projetos } from "../projeto-consultas"
import { useBiblioteca } from "./consultas"
import type { Guia } from "./Guia"
import { BIBLIOTECA, GRUPOS, MolduraDaBiblioteca, type NomeDaBiblioteca } from "./Moldura"

const DESENHO: Record<NomeDaBiblioteca, NomeDoDesenho> = {
  perfis: "perfil", materiais: "material", secao: "secao", blocos: "blocos", normas: "norma", guia: "guia", conversor: "unidades", doProjeto: "lote", assistente: "lista",
}

export function InicioDasBibliotecas() {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const escolher = useEscolhas((s) => s.escolher)
  const [busca, buscar] = useEscolha("busca:tudo")
  const motivo = useMotivoDoModulo("calculo")
  const { abrir } = useAbertura()
  const perfis = useBiblioteca<Projetos["CatalogoPublico"]>("catalogs/profiles").data?.itens
  const materiais = useBiblioteca<Projetos["CatalogoPublico"]>("catalogs/materials").data?.itens
  const normas = useBiblioteca<Projetos["BibliotecaNormativa"]>("standards").data?.catalogo
  const capitulos = useBiblioteca<Guia>("guide", !!busca.trim()).data?.capitulos
  const blocos = useCatalogo(!motivo).data
  const quantos: Partial<Record<NomeDaBiblioteca, number>> = { perfis: perfis?.length, materiais: materiais?.length, blocos: blocos?.blocos.length, normas: normas?.length }
  const ir = (onde: NomeDaBiblioteca, chave: string, valor: string) => () => { escolher({ [chave]: valor, [`busca:${chave}`]: "" }); irPara(BIBLIOTECA[onde]) }
  const resultados: [string, ItemDaLista[]][] = !busca.trim() ? [] : [
    ["library.profiles", (perfis ?? []).map((p) => ({ chave: p.nome, nome: p.nome, busca: p.grupo, abrir: ir("perfis", "profiles", p.nome) }))],
    ["library.materialCatalog", (materiais ?? []).map((p) => ({ chave: p.nome, nome: p.nome, abrir: ir("materiais", "materials", p.nome) }))],
    ["library.standards", (normas ?? []).map((n) => ({ chave: n.id, nome: `${n.codigo} · ${n.titulo}`, busca: [n.aplicacao, ...(n.palavras_chave ?? [])].join(" "), abrir: ir("normas", "standards", n.id) }))],
    ["libraryPage.blocksOnly", (blocos?.blocos ?? []).map((b) => ({ chave: b.chave, nome: b.nome, busca: `${b.dica} ${b.grupo}`, abrir: () => { escolher({ "blocos:vista": "blocos" }); ir("blocos", "blocos", b.chave)() } }))],
    ["libraryPage.models", (blocos?.modelos ?? []).map((m) => ({ chave: m.nome, nome: m.nome, busca: m.dica, abrir: () => void abrir((cliente) => abrirModelo(cliente, "solidos", m.nome)) }))],
    ["library.guide", (capitulos ?? []).map((c) => ({ chave: c.titulo, nome: c.titulo, abrir: ir("guia", "guide", c.titulo) }))],
  ]
  // O título do grupo não entra na conta: buscar "perfis" traria todos.
  const achados = resultados.map(([titulo, itens]) => [titulo, itens.filter((i) => combina(`${i.nome} ${i.busca ?? ""}`, busca))] as const).filter(([, itens]) => itens.length)
  return <MolduraDaBiblioteca titulo="shell.libraries" ajuda="libraryPage.help">
    <CampoDeBusca rotulo={t("libraryPage.search")} valor={busca} mudar={buscar} className="h-11 w-full max-w-3xl" />
    {busca.trim() ? <div aria-live="polite" className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3" data-testid="achados-nas-bibliotecas">
      {achados.map(([titulo, itens]) => <div key={titulo} className="min-w-0 rounded-[9px] border border-line bg-panel px-4 pt-3 pb-2">
        <Grupo titulo={t(titulo)} itens={itens.slice(0, 12)} />
        {itens.length > 12 && <p className="text-[12px] text-muted">{t("libraryPage.firstOf", { total: itens.length })}</p>}</div>)}
      {!achados.length && <p className="text-muted">{t("libraryPage.nothing", { busca })}</p>}
    </div> : GRUPOS.map(({ titulo, itens }) => <section key={titulo} aria-label={t(titulo)}>
      <h2 className="mb-2 font-semibold">{t(titulo)}</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3" style={{ "--cor": "var(--accent)" } as CSSProperties}>
        {itens.map(([nome, rotulo]) => <li key={nome}><button type="button" onClick={() => irPara(BIBLIOTECA[nome])}
          className="flex h-full w-full items-center gap-3.5 rounded-[9px] border border-line bg-panel px-4 py-3 text-left hover:border-accent focus-visible:border-accent">
          <Desenho nome={DESENHO[nome]} className="w-24 shrink-0" />
          <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2 text-[14px] font-semibold">{t(rotulo)}
            {quantos[nome] !== undefined && <span className="ml-auto text-[12px] font-normal text-muted tabular-nums">{quantos[nome]}</span>}</span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{t(`libraryPage.about.${nome}`)}</span></span>
        </button></li>)}
      </ul>
    </section>)}
  </MolduraDaBiblioteca>
}
