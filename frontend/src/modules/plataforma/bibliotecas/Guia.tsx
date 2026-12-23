import { lazy, Suspense, useState } from "react"
import { useTranslation } from "react-i18next"

import { Tex, TextoMarcado } from "@/components/Tex"
import { Botao } from "@/components/ui"

import { CampoDeBusca } from "@/modules/inicio/pecas"
import { useEscolha } from "@/stores/escolhas"

import { Quadro } from "../MolduraDoProjeto"
import { EsperaProjeto, TabelaProjeto } from "../ProjetoUI"
import type { Projetos } from "../projeto-consultas"
import { AtalhoDeBiblioteca } from "./AtalhoDeBiblioteca"
import { normalizarBusca, useBiblioteca } from "./consultas"
import { ItemDaBiblioteca, ListaEFicha, MolduraDaBiblioteca } from "./Moldura"

type Bloco =
  | { tipo: "titulo" | "subtitulo" | "texto" | "nota" | "aviso" | "latex" | "codigo"; texto: string }
  | { tipo: "figura"; dados: string }
  | { tipo: "atalho"; pagina: string; texto: string }
  | { tipo: "tabela"; colunas: string[]; linhas: string[][] }
export type Guia = { commit: string; capitulos: { titulo: string; blocos: Bloco[] }[] }

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))

export function CentroDoGuia() {
  const guia = useBiblioteca<Guia>("guide")
  const { t } = useTranslation()
  const [filtro, setFiltro] = useEscolha("busca:guide")
  const [capitulo, setCapitulo] = useEscolha("guide")
  const normalizado = normalizarBusca(filtro.trim())
  const capitulos = guia.data?.capitulos.filter((c) => normalizarBusca(c.titulo).includes(normalizado)) ?? []
  const atual = capitulos.find((c) => c.titulo === capitulo) ?? capitulos[0]

  return <MolduraDaBiblioteca fixa titulo="library.guide" ajuda="libraryPage.guideHelp"
    acoes={<CampoDeBusca rotulo={t("library.searchTopic")} valor={filtro} mudar={setFiltro} className="w-full sm:w-80" />}>
    {!guia.data ? <EsperaProjeto erro={guia.error} /> : <ListaEFicha estreita
      lista={<nav aria-label={t("library.topic")} className="p-2">{capitulos.map((c) => <ItemDaBiblioteca key={c.titulo} escolhido={c === atual} escolher={() => setCapitulo(c.titulo)}>{c.titulo}</ItemDaBiblioteca>)}
        {!atual && <p className="p-2 text-muted">{t("libraryPage.nothing", { busca: filtro })}</p>}</nav>}
      ficha={<article key={atual?.titulo} className="max-w-5xl space-y-3 p-6 text-[13.5px] leading-relaxed">
        {atual?.blocos.map((bloco, i) => <Conteudo key={i} bloco={bloco} />)}
        {atual?.titulo === "Base técnica do projeto" && <Exemplo3D />}
        <p className="border-t border-line pt-3 text-[12px] text-muted">{t("library.guideSource", { commit: guia.data.commit.slice(0, 7) })}</p>
      </article>} />}
  </MolduraDaBiblioteca>
}

function Conteudo({ bloco }: { bloco: Bloco }) {
  const { t } = useTranslation()
  switch (bloco.tipo) {
    case "titulo": return <h2 className="text-[18px] font-semibold">{bloco.texto}</h2>
    case "subtitulo": return <h3 className="pt-2 text-[15px] font-semibold">{bloco.texto}</h3>
    case "tabela": return <TabelaProjeto colunas={bloco.colunas} linhas={bloco.linhas} />
    case "atalho": return <AtalhoDeBiblioteca pagina={bloco.pagina} rotulo={bloco.texto} />
    case "figura": return <img src={bloco.dados} alt={t("library.guideFigure")} className="max-h-[26rem] w-auto max-w-full rounded bg-white" />
    case "latex": return <Tex latex={bloco.texto} />
    case "codigo": return <pre className="overflow-x-auto rounded bg-bg p-2 text-xs">{bloco.texto}</pre>
    default: return <div className={`whitespace-pre-line ${bloco.tipo === "aviso" ? "text-warn" : bloco.tipo === "nota" ? "text-muted" : ""}`}>
      <TextoMarcado texto={bloco.texto} />
    </div>
  }
}

function Exemplo3D() {
  const { t } = useTranslation()
  const [aberto, setAberto] = useState(false)
  const consulta = useBiblioteca<Projetos["CenaParaVisualizar"]>("guide/scene", aberto)
  return <Quadro titulo={t("library.guide3d")}>
    {!aberto ? <Botao onClick={() => setAberto(true)}>{t("library.showExample")}</Botao>
      : consulta.data ? <div className="h-80">
        <Suspense fallback={<p role="status">{t("scene.exampleLoading")}</p>}>
          <Cena3D dados={consulta.data} />
        </Suspense>
      </div> : <EsperaProjeto erro={consulta.error} />}
  </Quadro>
}
