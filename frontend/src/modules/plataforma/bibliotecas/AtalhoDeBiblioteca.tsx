import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { vistaDaFerramenta } from "@/layouts/NavegacaoDeModulos"
import { useModulos } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

const aliases: Record<string, string> = {
  vento_nbr6123: "vento_edificio",
  gestao_projeto: "gestao_projetos",
  analise_de_sensibilidade: "analise_sensibilidade",
}

export function useDestino(pagina: string) {
  const { data } = useModulos()
  const final = pagina.split("/").at(-1)?.replace(/\.py$/, "") ?? ""
  const id = aliases[final] ?? final
  const modulo = data?.find((m) => m.ferramentas.some((f) => f.id === id))
  const ferramenta = modulo?.ferramentas.find((f) => f.id === id)
  const vista = modulo && ferramenta ? vistaDaFerramenta(modulo, ferramenta) : undefined
  return { vista, titulo: ferramenta && tituloNoIdioma(ferramenta.titulo), bloqueio: modulo?.motivo_bloqueio }
}

export function AtalhoDeBiblioteca({ pagina, rotulo }: { pagina: string; rotulo?: string }) {
  const { t } = useTranslation()
  const irPara = useEstacao((s) => s.irPara)
  const { vista, titulo, bloqueio } = useDestino(pagina)
  return <Botao disabled={!vista} title={bloqueio ?? (!vista ? t("shell.planned") : undefined)}
    onClick={() => { if (vista) irPara(vista) }}>
    {titulo ? t("library.openTool", { nome: titulo }) : rotulo ?? t("shell.open")}
  </Botao>
}
