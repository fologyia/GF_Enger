import * as Tooltip from "@radix-ui/react-tooltip"
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { useEffect, useLayoutEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { DefinicoesDoDesenho } from "@/components/desenho/tracos"
import { Protecao } from "@/components/Protecao"
import { Botao, Vazio } from "@/components/ui"
import { aplicarIdiomaDaConta } from "@/idioma"
import { abrirPeloEndereco } from "@/layouts/endereco"
import { Estacao } from "@/layouts/Estacao"
import { CHAVE_DA_SESSAO, ContextoDaConta } from "@/modules/contas/contexto"
import { Entrar } from "@/modules/contas/Entrar"
import { ErroDaApi, mensagemDoErro, obterSessao, tentarDeNovo, type SessaoPublica } from "@/services/api"
import { carregarEstacao } from "@/stores/workspace"

const cliente = new QueryClient({
  defaultOptions: { queries: { retry: tentarDeNovo, refetchOnWindowFocus: false } },
})

function semSessao(erro: unknown) {
  return erro instanceof ErroDaApi && erro.status === 401
}

function EstacaoDaConta({ sessao }: { sessao: SessaoPublica }) {
  const { t } = useTranslation()
  const [pronta, definirPronta] = useState(false)
  const { conta, local } = sessao
  useLayoutEffect(() => { if (!local) aplicarIdiomaDaConta(conta.idioma) }, [conta.idioma, local])
  useEffect(() => {
    let cancelado = false
    void carregarEstacao(local ? undefined : conta.id).then((ok) => {
      if (cancelado) return
      // O programa sempre começa pela tela de entrada, a não ser que o endereço peça outra.
      if (ok) abrirPeloEndereco()
      definirPronta(ok)
    })
    return () => { cancelado = true }
  }, [conta.id, local])
  if (!pronta) return <Vazio titulo={t("accounts.sessionLoading")} />
  return <ContextoDaConta.Provider value={sessao}><DefinicoesDoDesenho /><Estacao /></ContextoDaConta.Provider>
}

function SessaoDoStudio() {
  const { t } = useTranslation()
  const consulta = useQuery({
    queryKey: CHAVE_DA_SESSAO, queryFn: obterSessao,
    retry: (tentativas, erro) => !semSessao(erro) && tentativas < 1,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => query.state.data?.local === false ? 60_000 : false,
  })
  const anonima = semSessao(consulta.error)
  useLayoutEffect(() => { if (anonima) aplicarIdiomaDaConta(null) }, [anonima])
  if (anonima) return <Entrar />
  if (consulta.error && !consulta.data) return <Vazio titulo={t("accounts.sessionFailed")}>
    <p className="mb-2">{mensagemDoErro(consulta.error)}</p>
    <Botao onClick={() => void consulta.refetch()}>{t("accounts.retry")}</Botao>
  </Vazio>
  if (!consulta.data) return <Vazio titulo={t("accounts.sessionLoading")} />
  return <EstacaoDaConta key={consulta.data.conta.id} sessao={consulta.data} />
}

export function App() {
  return (
    <QueryClientProvider client={cliente}>
      <Tooltip.Provider>
        <Protecao><SessaoDoStudio /></Protecao>
      </Tooltip.Provider>
    </QueryClientProvider>
  )
}
