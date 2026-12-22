/** Juntas aparafusadas (Shigley, cap. 8): modelo, vistas, resultado e memorial de uma junta com um ou vários parafusos. */
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { Grupo, TelaDeCalculo } from "@/modules/plataforma/TelaDeCalculo"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

import { Avisos, abasDaJunta, CartaoDaJunta } from "./Abas"
import { CorteDaPilha, Selecao, VistaXY } from "./Desenho"
import { BarraDoDocumento } from "./Documento"
import { Formulario } from "./Formulario"
import { juntaInicial, useCatalogoDeJuntas, usePreviaDaJunta, type Catalogo, type Junta } from "./modelo"
import { useRepasseJunta, type RepasseDaJunta } from "./repasse"

/** Um parafuso vindo de outra ferramenta: junta de um parafuso, com a rosca pelo diâmetro do nome e um caso por etapa. */
function daOutraFerramenta(r: RepasseDaJunta, catalogo: Catalogo | undefined): Junta {
  const base = juntaInicial()
  const rosca = r.diametro_mm == null ? undefined
    : catalogo?.roscas.find((x) => x.familia === "iso_grossa" && x.designacao.toLowerCase().startsWith(`m${r.diametro_mm}x`))
  return {
    ...base, nome: r.nome, cargas: r.cargas,
    fixador: rosca ? { ...base.fixador, rosca: { ...base.fixador.rosca, familia: rosca.familia, designacao: rosca.designacao } } : base.fixador,
    grupo: { ...base.grupo, tipo: "livre", parafusos: [{ id: "P1", x_mm: 0, y_mm: 0 }] },
  }
}

export function Juntas() {
  const { t } = useTranslation()
  const catalogo = useCatalogoDeJuntas()
  const [junta, mudar] = useState<Junta>(juntaInicial)
  const [caso, escolherCaso] = useState(0)
  const [parafuso, selecionar] = useState("")
  const previa = usePreviaDaJunta(junta)
  const repasse = useRepasseJunta((s) => s.atual)
  // Espera o catálogo para achar a rosca pelo diâmetro; sem catálogo, a rosca fica a de partida.
  useEffect(() => {
    if (!repasse || (catalogo.isPending && repasse.diametro_mm != null)) return
    mudar(daOutraFerramenta(repasse, catalogo.data)); selecionar(""); escolherCaso(0)
    useRepasseJunta.setState({ atual: null })
  }, [repasse, catalogo.isPending, catalogo.data])
  const r = previa.resultado
  const nomeDoCaso = junta.cargas[Math.min(caso, junta.cargas.length - 1)]?.nome ?? ""
  const pronto = !!r && !previa.pendente && !previa.erro && r.conclusao !== "BLOQUEADO"

  const aplicar = (a: Projetos["Alternativa"]) => {
    const familia = catalogo.data?.roscas.find((x) => x.designacao === a.designacao)?.familia ?? junta.fixador.rosca.familia
    const g = junta.grupo
    const grupo = g.tipo === "retangular" ? { ...g, ny: Math.max(1, Math.ceil(a.quantidade / g.nx)) }
      : g.tipo === "circular" || g.tipo === "linha" ? { ...g, n: a.quantidade } : g
    mudar({
      ...junta, grupo, fixador: { ...junta.fixador, classe: a.classe, comprimento_mm: a.comprimento_mm, comprimento_roscado_mm: null, rosca: { ...junta.fixador.rosca, familia, designacao: a.designacao } },
      pretensao: { ...junta.pretensao, metodo: "percentual_prova", fracao_prova: a.fracao_prova },
    })
  }

  return <TelaDeCalculo titulo={<h1>{t("joints.title")}</h1>}
    barra={<BarraDoDocumento junta={junta} pronto={pronto} abrir={(j) => { mudar(j); selecionar(""); escolherCaso(0) }} />}
    resposta={r && <CartaoDaJunta r={r} desatualizado={previa.pendente} />}
    dados={<Formulario junta={junta} catalogo={catalogo.data} mudar={mudar} />}
    abas={r ? abasDaJunta({ r, junta, bolt: parafuso, selecionar, aplicar, t: (k) => t(k) }) : []}>
    <div className="space-y-3">
      <ErroProjeto erro={catalogo.error} />
      {previa.pendente && <p role="status" className="text-muted">{t("joints.calculating")}</p>}
      <ErroProjeto erro={previa.erro} />
      {r && <Avisos r={r} />}
      {junta.cargas.length > 1 && <nav className="flex flex-wrap gap-1" aria-label={t("joints.cases")}>
        {junta.cargas.map((c, i) => <Botao key={i} aria-pressed={i === caso} variante={i === caso ? "primario" : undefined} onClick={() => escolherCaso(i)}>{c.nome}</Botao>)}
      </nav>}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <VistaXY resultado={r} caso={nomeDoCaso} selecionado={parafuso} selecionar={selecionar} />
        <CorteDaPilha junta={junta} resultado={r} />
      </div>
      <Selecao id={parafuso} resultado={r} caso={nomeDoCaso} />
      {!r && !previa.erro && <p role="status" className="text-muted">{t("joints.calculating")}</p>}
      <Grupo titulo={t("joints.howToRead")} fechado><p className="text-muted">{t("joints.howToReadText")}</p></Grupo>
    </div>
  </TelaDeCalculo>
}
