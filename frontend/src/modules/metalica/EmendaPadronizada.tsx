import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { useFormato } from "@/modules/metalica/comum"
import { Caixa, objeto, texto } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

type Repasse = Projetos["Repasse"]

/** O par de perfis da emenda padronizada no idioma da tela. */
function perfisDaEmenda(detalhes: Record<string, unknown>, t: TFunction): string {
  const superior = texto(detalhes.perfil_superior), inferior = texto(detalhes.perfil_inferior)
  if (!superior) return texto(detalhes.perfis)
  return superior === inferior ? superior : t("steel.spliceProfiles", { superior, inferior })
}

/** O nome do repasse na lista Trazer do modelo: o grupo da emenda padronizada no idioma da tela. */
export function tituloDoRepasse(repasse: Repasse, t: TFunction): string {
  const detalhes = objeto(repasse.detalhes)
  if (texto(detalhes.tipo) !== "padronizada" || !Array.isArray(detalhes.emendas)) return t(repasse.titulo)
  const estado = texto(detalhes.estado)
  const nome = t("steel.spliceGroup", { perfis: perfisDaEmenda(detalhes, t), count: detalhes.emendas.length })
  return estado && estado !== "ELU normal" ? `${nome} · ${estado}` : nome
}

/** As talas que o original sugere para a envoltória da emenda padronizada (a mesma tala em todas
 *  as emendas do grupo). Ficam editáveis: o botão só as leva para os campos e refaz a conta. */
export function TalasSugeridas({ repasse, entrada, adotar }: {
  repasse: Repasse; entrada: Record<string, unknown>; adotar: (campos: Record<string, unknown>) => void
}) {
  const { t } = useTranslation()
  const formato = useFormato()
  const detalhes = objeto(repasse.detalhes)
  const talas = objeto(detalhes.talas_sugeridas)
  // A placa de base também tem repasse padronizado, o dos pés: só o das emendas traz talas.
  if (texto(detalhes.tipo) !== "padronizada" || !Array.isArray(detalhes.emendas)) return null
  const n = (chave: string) => typeof talas[chave] === "number" ? formato(talas[chave] as number, 1) : "—"
  const emUso = Object.keys(talas).length > 0 && Object.entries(talas).every(([k, v]) => entrada[k] === v)
  const emendas = detalhes.emendas.map(String)
  return <Caixa nome="steel.spliceStandard"><div data-testid="talas-sugeridas" className="space-y-2">
    <p className="text-muted">{t("steel.spliceStandardHelp", { perfis: perfisDaEmenda(detalhes, t), count: emendas.length,
      emendas: emendas.join("; ") })}</p>
    {Object.keys(talas).length ? <>
      <p>{t("steel.spliceSuggested", {
        bp: n("bp"), tp: n("tp"), nl: talas.nl, nr: talas.nr, bw: n("bw"), twp: n("twp"), nc: talas.nc, m: talas.m,
      })}</p>
      {emUso ? <p className="text-ok">{t("steel.spliceSuggestedInUse")}</p>
        : <Botao onClick={() => adotar(talas)}>{t("steel.spliceUseSuggested")}</Botao>}
    </> : <p className="text-warn">{t("steel.spliceNoSuggestion")}</p>}
  </div></Caixa>
}
