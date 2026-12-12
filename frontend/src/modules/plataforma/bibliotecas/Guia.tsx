import { lazy, Suspense, useState } from "react"
import { useTranslation } from "react-i18next"

import { Tex, TextoMarcado } from "@/components/Tex"
import { Botao } from "@/components/ui"

import { Caixa, Escolha, EsperaProjeto, grade, PaginaProjeto, TabelaProjeto, Texto } from "../ProjetoUI"
import type { Projetos } from "../projeto-consultas"
import { AtalhoDeBiblioteca } from "./AtalhoDeBiblioteca"
import { normalizarBusca, opcoes, useBiblioteca } from "./consultas"

type Bloco =
  | { tipo: "titulo" | "subtitulo" | "texto" | "nota" | "aviso" | "latex" | "codigo"; texto: string }
  | { tipo: "figura"; dados: string }
  | { tipo: "atalho"; pagina: string; texto: string }
  | { tipo: "tabela"; colunas: string[]; linhas: string[][] }
type Guia = { commit: string; capitulos: { titulo: string; blocos: Bloco[] }[] }

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))

export function CentroDoGuia() {
  const guia = useBiblioteca<Guia>("guide")
  const { t } = useTranslation()
  const [filtro, setFiltro] = useState("")
  const [capitulo, setCapitulo] = useState("")
  const normalizado = normalizarBusca(filtro.trim())
  const capitulos = guia.data?.capitulos.filter((c) => normalizarBusca(c.titulo).includes(normalizado)) ?? []
  const atual = capitulos.find((c) => c.titulo === capitulo) ?? capitulos[0]

  return <PaginaProjeto titulo="library.guide">
    {!guia.data ? <EsperaProjeto erro={guia.error} /> : <>
      <div className={grade}>
        <Texto nome="library.searchTopic" valor={filtro} mudar={setFiltro} />
        <Escolha nome="library.topic" valor={atual?.titulo ?? ""} mudar={setCapitulo} opcoes={opcoes(capitulos.map((c) => c.titulo))} />
      </div>
      <article key={atual?.titulo} className="mx-auto max-w-5xl space-y-3 rounded border border-line bg-panel p-4 leading-relaxed">
        {atual?.blocos.map((bloco, i) => <Conteudo key={i} bloco={bloco} />)}
        {atual?.titulo === "Base técnica do projeto" && <Exemplo3D />}
        {!atual && <p className="text-muted">{t("project.noItems")}</p>}
      </article>
      <p className="text-muted">{t("library.guideSource", { commit: guia.data.commit.slice(0, 7) })}</p>
    </>}
  </PaginaProjeto>
}

function Conteudo({ bloco }: { bloco: Bloco }) {
  const { t } = useTranslation()
  switch (bloco.tipo) {
    case "titulo": return <h2 className="text-base font-semibold">{bloco.texto}</h2>
    case "subtitulo": return <h3 className="text-sm font-semibold">{bloco.texto}</h3>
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
  return <Caixa nome="library.guide3d">
    {!aberto ? <Botao onClick={() => setAberto(true)}>{t("library.showExample")}</Botao>
      : consulta.data ? <div className="h-80">
        <Suspense fallback={<p role="status">{t("scene.exampleLoading")}</p>}>
          <Cena3D dados={consulta.data} />
        </Suspense>
      </div> : <EsperaProjeto erro={consulta.error} />}
  </Caixa>
}
