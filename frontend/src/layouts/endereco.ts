/**
 * A tela aberta vai no endereço (`#area:maquinas`, `#ferramenta:metalica/viga_de_piso`,
 * `#formula:<documento>`, `#caderno:<id>`). Sem nada depois do endereço, abre a tela de entrada: é assim que o programa
 * começa sempre. O F5 fica onde está, o Voltar do navegador volta de tela, e um favorito abre direto.
 */
import { areaDaVista } from "@/modules/inicio/areas"
import { obterDocumento } from "@/services/api"
import { deDocumento, moduloDaAba, MODULOS_DE_DOCUMENTO, MUDARAM, useEstacao, VISTA_DO_CADERNO, type Aba, type Modulo } from "@/stores/workspace"

const FIXAS: readonly string[] = ["overview", "library", "documentation", "settings"]
const COMPOSTAS = /^(modulo|ferramenta):[a-z0-9_]+(\/[a-z0-9_]+){0,2}$/

type Estado = Pick<ReturnType<typeof useEstacao.getState>, "modulo" | "abas" | "abaAtiva"> & { caderno?: string | null }

export function enderecoDe({ modulo, abas, abaAtiva, caderno }: Estado): string {
  if (modulo === "inicio") return ""
  if (modulo === VISTA_DO_CADERNO && caderno) return `#caderno:${caderno}`
  const aba = deDocumento(modulo) && abas.find((a) => a.documentoId === abaAtiva && moduloDaAba(a.tipo) === modulo)
  return aba ? `#${modulo}:${aba.documentoId}` : `#${modulo}`
}

export function lerEndereco(depois: string): { modulo: Modulo; documento?: string; caderno?: string } | null {
  const pedido = depois.replace(/^#/, ""), texto = MUDARAM[pedido] ?? pedido, caderno = /^caderno:([a-z0-9]+)$/.exec(texto)?.[1]
  if (caderno) return { modulo: VISTA_DO_CADERNO, caderno }
  if (texto.startsWith("area:")) return areaDaVista(texto as Modulo) ? { modulo: texto as Modulo } : null
  if (FIXAS.includes(texto) || COMPOSTAS.test(texto)) return { modulo: texto as Modulo }
  const [tipo = "", documento] = texto.split(":")
  if (!(MODULOS_DE_DOCUMENTO as readonly string[]).includes(tipo)) return null
  return { modulo: tipo as Modulo, ...(documento ? { documento } : {}) }
}

/** Leva a estação para a tela do endereço. Sem endereço, a tela de entrada. */
export function abrirPeloEndereco() {
  const pedida = lerEndereco(window.location.hash)
  const estacao = useEstacao.getState()
  if (!pedida) return estacao.irPara("inicio")
  const { modulo, documento, caderno } = pedida
  if (caderno) return estacao.abrirCaderno(caderno)
  if (!documento) return estacao.irPara(modulo)
  if (estacao.abas.some((a) => a.documentoId === documento)) return estacao.ativarAba(documento)
  estacao.irPara(modulo)
  // Um favorito ou um endereço de outro computador: o documento ainda não tem aba aqui.
  obterDocumento(documento).then(
    (doc) => useEstacao.getState().abrirAba({ documentoId: doc.id, projetoId: doc.projeto_id, tipo: doc.tipo as Aba["tipo"], nome: doc.nome }),
    () => undefined,
  )
}

/** Escreve cada troca de tela no histórico do navegador e atende o Voltar e o Avançar. */
export function acompanharEndereco() {
  const gravar = (trocar: boolean) => {
    const novo = enderecoDe(useEstacao.getState())
    if (novo === window.location.hash) return
    const destino = novo || window.location.pathname + window.location.search
    if (trocar) window.history.replaceState(null, "", destino)
    else window.history.pushState(null, "", destino)
  }
  gravar(true)
  const parar = useEstacao.subscribe(() => gravar(false))
  window.addEventListener("popstate", abrirPeloEndereco)
  return () => {
    parar()
    window.removeEventListener("popstate", abrirPeloEndereco)
  }
}
