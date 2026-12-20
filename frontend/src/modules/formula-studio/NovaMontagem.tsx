/**
 * "Nova montagem": o Montador é um só, mas cada montagem nasce numa parte (mecânica, fluidos,
 * térmica ou processos), que define a biblioteca de blocos e os modelos. Este diálogo pergunta qual
 * antes de criar; todas as entradas gerais (menu Projeto, explorador, Visão geral e o próprio
 * Montador) passam por aqui.
 */
import { useQueryClient } from "@tanstack/react-query"
import { Droplet, Factory, Sigma, Thermometer, Wrench, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { BotaoIcone } from "@/components/ui"
import { criarMontagem } from "@/modules/overview/VisaoGeral"
import { motivoDoModulo } from "@/services/liberacao"
import { useModulos, useProjeto } from "@/services/consultas"
import { useMensagens } from "@/stores/mensagens"
import { useNovaMontagem } from "@/stores/novaMontagem"
import { useEstacao } from "@/stores/workspace"

/** `parte` é o nome no motor; `modulo`, o que precisa estar liberado na conta. */
export const PARTES = [
  { parte: "solidos", modulo: "calculo", Icone: Wrench },
  { parte: "fluidos", modulo: "fluidos", Icone: Droplet },
  { parte: "termico", modulo: "termica", Icone: Thermometer },
  { parte: "processos", modulo: "termica", Icone: Factory },
] as const

export function DialogoNovaMontagem() {
  const aberto = useNovaMontagem((s) => s.aberto)
  return aberto ? <Dialogo /> : null
}

function Dialogo() {
  const { t } = useTranslation()
  const fechar = useNovaMontagem((s) => s.fechar)
  const estacao = useEstacao()
  const cliente = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const modulos = useModulos()
  const projeto = useProjeto(estacao.projetoId)
  const [criando, setCriando] = useState(false)
  const caixa = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialogo = caixa.current
    // `showModal` prende o foco e fecha com Esc; o jsdom dos testes não o tem.
    if (dialogo && !dialogo.open) dialogo.showModal?.()
  }, [])

  const criar = async (parte: string) => {
    setCriando(true)
    let nome: string | undefined
    if (parte === "artigos") {
      const iguais = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula" && d.nome.startsWith(t("sheet.group")))
      nome = t("sheet.newName", { numero: iguais.length + 1 })
    } else if (parte !== "solidos") {
      const titulo = t(`formulaParts.title.${parte}`)
      const iguais = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula" && d.nome.startsWith(titulo))
      nome = t("formulaParts.newName", { titulo, numero: iguais.length + 1 })
    }
    try {
      await criarMontagem(useEstacao.getState(), cliente, nome, parte === "artigos" ? "solidos" : parte, parte === "artigos" ? "artigos" : undefined)
      fechar()
    } catch (falha) {
      avisar("erro", (falha as Error).message)
      setCriando(false)
    }
  }

  return (
    <dialog ref={caixa} onClose={fechar} aria-labelledby="nova-montagem-titulo"
      onClick={(e) => e.target === e.currentTarget && fechar()}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-line bg-panel p-0 text-text shadow-2xl backdrop:bg-black/50">
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="nova-montagem-titulo" className="text-[15px] font-semibold">{t("newAssembly.title")}</h2>
            <p className="text-[12px] text-muted">{t("newAssembly.help")}</p>
          </div>
          <BotaoIcone rotulo={t("newAssembly.close")} onClick={fechar}><X size={15} /></BotaoIcone>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {[...PARTES, { parte: "artigos", modulo: "formulas", Icone: Sigma } as const].map(({ parte, modulo, Icone }) => {
            const motivo = motivoDoModulo(modulos.data, modulo)
            return (
              <button key={parte} type="button" data-testid={`nova-montagem-${parte}`} disabled={criando || !!motivo} onClick={() => void criar(parte)}
                title={motivo ?? undefined}
                className="flex items-start gap-3 rounded-md border border-line bg-bg p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-45">
                <Icone size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>
                  <span className="block text-[13px] font-semibold">{t(`newAssembly.kind.${parte}`)}</span>
                  <span className="block text-[11.5px] text-muted">{motivo ?? t(`newAssembly.about.${parte}`)}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </dialog>
  )
}
