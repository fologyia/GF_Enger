import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { Caixa, Escolha, linhas } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"
import { useMotivoDoModulo } from "@/services/liberacao"

import { abrirAnalise } from "./repasse"

export function RepassesDaPeca({ resultado, pendente }: { resultado: Projetos["ResultadoMaquina"]; pendente: boolean }) {
  const { t } = useTranslation()
  const bloqueio = useMotivoDoModulo("analises")
  const pontos = linhas(resultado.dados.pontos)
  const fadiga = Array.isArray(resultado.dados.fadiga) ? resultado.dados.fadiga : null
  const [selecionado, selecionar] = useState("0")
  const p = pontos[Number(selecionado)] ?? pontos[0]
  if (!p && !fadiga) return null
  const tensoes = p ? { sigma_x_MPa: p.sigma_x, sigma_y_MPa: p.sigma_y, tau_xy_MPa: p.tau_xy } : {}
  return <Caixa nome="analysis.stressesFromPart">
    {p && <Escolha nome="analysis.stressesFromPart" valor={selecionado} mudar={selecionar}
      opcoes={pontos.map((x, i) => [String(i), String(x.nome ?? i + 1)])} />}
    <div className="mt-2 flex flex-wrap gap-2">
      {p && <Botao disabled={pendente || !!bloqueio} title={bloqueio ?? undefined} onClick={() => abrirAnalise(
        "circulo_mohr", p.sigma_z ? { ...tensoes, estado: "espacial", sigma_z_MPa: p.sigma_z } : tensoes,
      )}>{t("analysis.sendMohr")}</Botao>}
      {p && !p.sigma_z && <Botao disabled={pendente || !!bloqueio} title={bloqueio ?? undefined}
        onClick={() => abrirAnalise("analise_estatica", tensoes)}>{t("analysis.sendStatic")}</Botao>}
      {fadiga && <Botao disabled={pendente || !!bloqueio} title={bloqueio ?? undefined}
        onClick={() => abrirAnalise("analise_fadiga", { sigma_a_nominal_MPa: fadiga[0], sigma_m_MPa: fadiga[1] })}>
        {t("analysis.sendFatigue")}
      </Botao>}
    </div>
  </Caixa>
}
