import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { vistaDaFerramenta } from "@/layouts/NavegacaoDeModulos"
import { useModulos } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

import { texto } from "./ProjetoUI"

/** Partes da página do projeto: o nome é o do menu dela. */
const PARTES: Record<string, string> = {
  gestao_projetos: "projectPage.data", central_validacao: "projectPage.check", painel_industrial: "projectPage.summary", base_tecnica: "projectPage.basis",
  documentacao: "projectPage.report", central_relatorios: "projectPage.report", calculos_manuais: "projectPage.external",
}

/** A página do programa original que o servidor indica, como botão para a ferramenta daqui. */
export function Atalho({ pagina, nome }: { pagina: unknown; nome?: string }) {
  const { t } = useTranslation()
  const estacao = useEstacao()
  const { data } = useModulos()
  const id = texto(pagina).split("/").at(-1)?.replace(/\.py$/, "")
  const modulo = data?.find((m) => m.ferramentas.some((f) => f.id === id))
  const ferramenta = modulo?.ferramentas.find((f) => f.id === id)
  if (!modulo || !ferramenta) return nome
  return <Botao disabled={!modulo.liberado || ferramenta.situacao !== "disponivel"}
    title={modulo.motivo_bloqueio ?? undefined}
    onClick={() => { const vista = vistaDaFerramenta(modulo, ferramenta); if (vista) estacao.irPara(vista) }}>
    {nome || (PARTES[ferramenta.id] && t(PARTES[ferramenta.id]!)) || tituloNoIdioma(ferramenta.titulo)}
  </Botao>
}
