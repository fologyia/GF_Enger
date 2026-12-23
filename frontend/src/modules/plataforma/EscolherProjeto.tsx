/** Uma parte do projeto foi pedida sem projeto aberto: escolher um aqui já mostra a parte dele. */
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { combina } from "@/modules/inicio/areas"
import { CampoDeBusca, GRADE_DE_FOTOS } from "@/modules/inicio/pecas"
import { mensagemDoErro } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { CartaoDoProjeto } from "./CartaoDoProjeto"
import { texto } from "./ProjetoUI"
import { ordenar, useListaDeProjetos } from "./projetos"

export function EscolherProjeto({ titulo }: { titulo: string }) {
  const { t } = useTranslation()
  const { abrirProjeto, irPara } = useEstacao()
  const [busca, buscar] = useState("")
  const { lista, carregando, erro } = useListaDeProjetos()
  const achados = ordenar(lista, "alterado").filter((p) => combina([p.nome, texto(p.linha.cliente), texto(p.linha.codigo)].join(" "), busca))
  return <div className="h-full overflow-y-auto" style={{ "--cor": "var(--accent)" } as React.CSSProperties}>
    <div className="mx-auto flex max-w-[2300px] flex-col gap-4 px-6.5 py-5 text-[13px]">
      <header className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1"><h1 className="text-[20px] font-semibold tracking-tight">{titulo}</h1><p className="text-muted">{t("projectList.pick")}</p></div>
        {lista.length > 0 && <CampoDeBusca rotulo={t("projectList.search")} valor={busca} mudar={buscar} className="w-full sm:w-80" />}
        <Botao onClick={() => irPara("overview")}>{t("projectList.new")}</Botao>
      </header>
      {carregando && <p role="status" className="text-muted">{t("projects.loading")}</p>}
      {erro && <p role="alert" className="text-err">{mensagemDoErro(erro)}</p>}
      <ul className={GRADE_DE_FOTOS}>{achados.map((p) => <CartaoDoProjeto key={p.id} p={p} abrir={() => abrirProjeto(p.id)} />)}</ul>
    </div>
  </div>
}
