/**
 * A gravação de um documento aberto, igual nas telas que trabalham com rascunho: o botão, o Ctrl+S, a gravação sozinha
 * e a faixa que avisa quando ela não saiu ou quando outra janela gravou antes.
 */
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { ErroDaApi, mensagemDoErro } from "@/services/api"
import { ficarComEste, gravarRascunho, type Rascunho, type TipoDeRascunho } from "@/services/rascunho"
import { useComandos } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"

/** Quanto se espera, depois da última mudança, para gravar sozinho; e para tentar de novo quando não deu. */
const ESPERA_DO_AUTOSALVAMENTO = 2500, ESPERA_DEPOIS_DA_FALHA = 8000

/** O campo com o cursor, também dentro das pranchetas (que ficam num shadow root). */
function campoEmDigitacao(): HTMLElement | null {
  let campo = document.activeElement
  while (campo?.shadowRoot?.activeElement) campo = campo.shadowRoot.activeElement
  return campo instanceof HTMLElement && campo.matches("input, textarea") ? campo : null
}

/** Liga a gravação do documento a esta tela. ``tipo`` tem de ser uma constante. Devolve o que o botão Salvar faz. */
export function useGravacao<R extends Rascunho>(tipo: TipoDeRascunho<R>, documento: string, rascunho: R | undefined, salvo: string) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)

  /** ``pedido``: o botão ou o Ctrl+S, que respondem na tela. A gravação automática só fala quando começa a falhar. */
  const salvar = useCallback(async (pedido: boolean) => {
    const gravacao = () => consultas.getQueryData<R>(tipo.chave(documento))?.gravacao
    const jaFalhava = gravacao() === "falhou"
    try {
      await gravarRascunho(consultas, tipo, documento)
      if (pedido) avisar("ok", salvo)
    } catch (erro) {
      if (pedido || (!jaFalhava && gravacao() === "falhou")) avisar("erro", mensagemDoErro(erro))
    }
  }, [consultas, tipo, documento, avisar, salvo])

  const registrar = useComandos((s) => s.registrar)
  useEffect(() => registrar({
    salvar: () => {
      // O campo que está sendo digitado só vale ao sair dele: sai, grava e volta.
      const campo = campoEmDigitacao()
      campo?.blur()
      campo?.focus()
      void salvar(true)
    },
  }), [registrar, salvar])

  // Salvamento automático, como no Montador. No conflito para, até o usuário escolher.
  useEffect(() => {
    if (!rascunho?.alterado || rascunho.gravacao === "salvando" || rascunho.gravacao === "conflito") return
    const espera = window.setTimeout(() => void salvar(false), rascunho.gravacao === "falhou" ? ESPERA_DEPOIS_DA_FALHA : ESPERA_DO_AUTOSALVAMENTO)
    return () => window.clearTimeout(espera)
  }, [rascunho, salvar])

  // Ao trocar de tela ou esconder a janela, o que falta vai já; ao recarregar ou fechar, o navegador pergunta antes.
  useEffect(() => {
    const atual = () => consultas.getQueryData<R>(tipo.chave(documento))
    const gravarJa = () => {
      if (!atual()?.alterado || atual()?.gravacao === "conflito") return
      gravarRascunho(consultas, tipo, documento).catch((erro: unknown) => {
        // 404: a tela saiu porque o documento foi excluído.
        if (!(erro instanceof ErroDaApi && erro.status === 404)) avisar("erro", mensagemDoErro(erro))
      })
    }
    const esconder = () => { if (document.visibilityState === "hidden") gravarJa() }
    const segurar = (e: BeforeUnloadEvent) => { if (atual()?.alterado) { gravarJa(); e.preventDefault() } }
    document.addEventListener("visibilitychange", esconder)
    window.addEventListener("beforeunload", segurar)
    return () => {
      document.removeEventListener("visibilitychange", esconder)
      window.removeEventListener("beforeunload", segurar)
      gravarJa()
    }
  }, [consultas, tipo, documento, avisar])

  return useCallback(() => void salvar(true), [salvar])
}

/** A faixa embaixo da barra: o que não foi salvo e, no conflito, a escolha entre esta tela e a outra. */
export function AvisoDaGravacao<R extends Rascunho>({ tipo, documento, gravacao, conflito, naoSalvo, abrirADeLa }: {
  tipo: TipoDeRascunho<R>; documento: string; gravacao: Rascunho["gravacao"]; conflito: string; naoSalvo: string; abrirADeLa: () => void
}) {
  const { t } = useTranslation()
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  if (gravacao !== "conflito" && gravacao !== "falhou") return null
  return (
    <div role="alert" data-testid="aviso-da-gravacao" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-warn/10 px-3 py-1.5 text-[12.5px]">
      <span className="mr-1">{gravacao === "conflito" ? conflito : naoSalvo}</span>
      {gravacao === "conflito" && <>
        <Botao onClick={abrirADeLa}>{t("calc.openTheirs")}</Botao>
        <Botao onClick={() => void ficarComEste(consultas, tipo, documento).catch((erro: unknown) => avisar("erro", mensagemDoErro(erro)))}>{t("calc.keepMine")}</Botao>
      </>}
    </div>
  )
}
