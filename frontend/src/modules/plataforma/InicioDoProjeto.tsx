import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { vistaDaFerramenta } from "@/layouts/NavegacaoDeModulos"
import { CartaoDaSequencia } from "@/modules/modelo/Sequencia"
import { useModulos } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { usePreferenciasDaBiblioteca } from "./bibliotecas/preferencias"
import { ListaDaCarteira } from "./Carteira"
import { Caixa, Escolha, TabelaProjeto, texto } from "./ProjetoUI"
import { abrirDocumentoDoProjeto, useCarteira } from "./projeto-consultas"

export function InicioDoProjeto() {
  const { t } = useTranslation()
  const { favoritos, atualizarFavoritos, nome } = usePreferenciasDaBiblioteca()
  const [ferramenta, setFerramenta] = useState("")
  const carteira = useCarteira(nome)
  const { data: modulos } = useModulos()
  const estacao = useEstacao()
  const ferramentas = modulos?.filter((m) => m.liberado).flatMap((m) =>
    m.ferramentas.filter((f) => f.situacao === "disponivel" && f.id !== "inicio").map((f) => ({
      id: `${m.id}/${f.id}`, nome: tituloNoIdioma(f.titulo), vista: vistaDaFerramenta(m, f),
    }))) ?? []
  return <div className="mt-4 grid gap-4 lg:grid-cols-2">
    <CartaoDaSequencia />
    <ListaDaCarteira resumida />
    <Caixa nome="project.agenda">
      <TabelaProjeto colunas={["project.tasks", "project.name", "project.deadline"]}
        linhas={(carteira.data?.agenda ?? []).map((a) => [
          texto(a.titulo), <Botao onClick={() => {
            estacao.abrirProjeto(texto(a.projeto_id))
            estacao.irPara("ferramenta:plataforma/gestao_projetos")
          }}>{texto(a.projeto)}</Botao>, texto(a.prazo_situacao),
        ])} />
    </Caixa>
    {!!carteira.data?.notificacoes.length && <Caixa nome="project.notifications">
      <ul className="space-y-2">{carteira.data.notificacoes.map((n, i) => <li key={i}>
        <Botao onClick={() => {
          estacao.abrirProjeto(texto(n.projeto_id))
          const pagina = texto(n.pagina).split("/").at(-1)?.replace(/\.py$/, "")
          if (pagina) estacao.irPara(`ferramenta:plataforma/${pagina}`)
        }}>{texto(n.origem)} · {texto(n.tipo)}</Botao>
        <p className="text-muted">{texto(n.mensagem)}</p>
      </li>)}</ul>
    </Caixa>}
    <Caixa nome="project.recent">
      <ul className="flex flex-wrap gap-2">{(carteira.data?.recentes ?? []).map((d) => <li key={d.id}>
        <Botao onClick={() => abrirDocumentoDoProjeto(d)}>{d.nome}</Botao>
      </li>)}</ul>
      {!carteira.data?.recentes.length && <p className="text-muted">{t("project.noItems")}</p>}
    </Caixa>
    <Caixa nome="project.favorites">
      <div className="mb-2 flex flex-wrap gap-2">
        {ferramentas.filter((f) => f.vista && favoritos.includes(f.id)).map((f) =>
          <span key={f.id} className="flex gap-1">
            <Botao onClick={() => { if (f.vista) estacao.irPara(f.vista) }}>{f.nome}</Botao>
            <Botao aria-label={t("project.removeFavorite", { nome: f.nome })}
              onClick={() => atualizarFavoritos(favoritos.filter((i) => i !== f.id))}>×</Botao>
          </span>)}
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
        e.preventDefault()
        if (ferramenta && !favoritos.includes(ferramenta)) atualizarFavoritos([...favoritos, ferramenta])
        setFerramenta("")
      }}>
        <Escolha nome="project.favoriteTool" valor={ferramenta} mudar={setFerramenta}
          opcoes={[["", "—"], ...ferramentas.filter((f) => f.vista && !favoritos.includes(f.id))
            .map((f): [string, string] => [f.id, f.nome ?? f.id])]} necessario />
        <Botao type="submit">{t("project.addFavorite")}</Botao>
      </form>
    </Caixa>
  </div>
}
