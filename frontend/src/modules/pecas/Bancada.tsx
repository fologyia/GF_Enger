/**
 * A bancada da Análise de peças: a peça em 3D no centro com todo o espaço que sobra, os dados à esquerda, uma parte por vez,
 * e os resultados ao lado ou embaixo. O nome do estudo e as ações dele vão no meio da barra do programa.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react"
import { useTranslation } from "react-i18next"

import type { Foco } from "@/components/cena-3d/CampoNaPeca"
import { useSoltar } from "@/components/soltar"
import { cx } from "@/components/ui"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { mensagemDoErro } from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"

import { abasDoEstudo, PainelDeResultados, type Focar } from "./Abas"
import { mudarEstudo as mudar, useEnvio, useEstudoAberto, useEstudoDaTela } from "./aberto"
import { Barra } from "./Barra"
import { ACEITOS, Comeco } from "./Comeco"
import { Faixa, PainelDeDados } from "./Dados"
import { useAbrirPedido, useDocumento } from "./documento"
import { DA_FADIGA, DOS_CICLOS, useCampo, usePrevia, type Grandeza, type Referencia } from "./modelo"
import { Peca } from "./Peca"
import { alternarSoPeca, guardarMedida, MEDIDAS, mostrarDados, mostrarResultados, useVista, type Medida } from "./vista"

const LIMITES: Record<Medida, [number, number]> = { dados: [270, 640], lado: [380, 1200], baixo: [180, 1000] }
/** Numa tela menor do que a de quando se arrastou, a peça ainda fica com a maior parte. */
const TETO: Record<Medida, string> = { dados: "38%", lado: "58%", baixo: "72%" }
const medidaDe = (qual: Medida, px: number): CSSProperties => ({ [qual === "baixo" ? "height" : "width"]: `min(${px}px, ${TETO[qual]})` })

/** A borda que se arrasta entre a peça e um painel; dois cliques voltam ao tamanho de fábrica. */
function Divisoria({ de }: { de: Medida }) {
  const { t } = useTranslation()
  const valor = useVista((s) => s.medidas[de])
  const deitada = de === "baixo", depois = de !== "dados", [menor, maior] = LIMITES[de]
  const dentro = (px: number) => Math.round(Math.min(maior, Math.max(menor, px)))
  const arrastar = (e: PointerEvent<HTMLDivElement>) => {
    const borda = e.currentTarget, painel = (depois ? borda.nextElementSibling : borda.previousElementSibling) as HTMLElement
    const onde = (x: { clientX: number; clientY: number }) => (deitada ? x.clientY : x.clientX)
    const inicio = onde(e), tamanho = deitada ? painel.offsetHeight : painel.offsetWidth
    let nova = dentro(tamanho)
    // Enquanto arrasta, muda só o painel; o tamanho é guardado ao soltar.
    const mover = (x: globalThis.PointerEvent) => {
      nova = dentro(tamanho + (depois ? inicio - onde(x) : onde(x) - inicio))
      Object.assign(painel.style, medidaDe(de, nova))
    }
    const soltar = () => {
      borda.removeEventListener("pointermove", mover)
      borda.removeEventListener("lostpointercapture", soltar)
      guardarMedida(de, nova)
    }
    borda.setPointerCapture(e.pointerId)
    borda.addEventListener("pointermove", mover)
    borda.addEventListener("lostpointercapture", soltar)
  }
  return <div role="separator" tabIndex={0} aria-label={t(`fea.resize.${de}`)} aria-orientation={deitada ? "horizontal" : "vertical"}
    aria-valuenow={valor} aria-valuemin={menor} aria-valuemax={maior} onPointerDown={arrastar} onDoubleClick={() => guardarMedida(de, MEDIDAS[de])}
    onKeyDown={(e) => {
      const passo = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
      if (passo) { e.preventDefault(); guardarMedida(de, dentro(valor + 24 * (depois ? -passo : passo))) }
    }}
    className={cx("relative z-10 shrink-0 touch-none bg-line outline-none after:absolute hover:bg-accent focus-visible:bg-accent",
      deitada ? "h-px cursor-row-resize after:inset-x-0 after:-inset-y-[3px]" : "w-px cursor-col-resize after:inset-y-0 after:-inset-x-[3px]")} />
}

export function Bancada() {
  const { t } = useTranslation()
  const vez = useEstudoAberto((s) => s.vez)
  if (useAbrirPedido()) return <p role="status" className="grid h-full place-items-center text-[13px] text-muted">{t("fea.opening")}</p>
  // Outro estudo na bancada: o campo, o corte e as peças à mostra recomeçam.
  return <Trabalho key={vez} />
}

function Trabalho() {
  const { t } = useTranslation()
  const { estudo } = useEstudoDaTela()
  const vista = useVista()
  const [escolha, escolher] = useState<{ rodada: string; grandeza: Grandeza; etapa: number | null } | null>(null)
  const [descontada, descontar] = useState<Referencia | null>(null)
  const [daVez, verRodada] = useState("")
  /** Peças no 3D: vazio mostra a montagem inteira. */
  const [visiveis, mostrar] = useState<string[]>([])
  const [completar, completarPeloFos] = useState(true)
  const [foco, focarEm] = useState<Foco | null>(null)
  const [deformada, deformar] = useState(false)
  const { previa, erro, pendente } = usePrevia(estudo)
  const resultado = previa?.resultado
  const chave = [daVez, resultado?.principal].find((c) => c && estudo.rodadas.some((r) => r.chave === c)) ?? estudo.rodadas[0]?.chave ?? ""
  const r = resultado?.rodadas.find((x) => x.chave === chave)

  // A escolha vale enquanto o campo existir; senão, a tensão da etapa avaliada.
  const campos = r?.campos ?? []
  const padrao = campos.find((c) => c.grandeza === "tensao_vm" && c.etapa === r?.etapa_avaliada) ?? campos.find((c) => c.grandeza === "tensao_vm") ?? campos[0]
  const atual = escolha?.rodada === chave ? campos.find((c) => c.grandeza === escolha.grandeza && (c.etapa ?? null) === escolha.etapa) : undefined
  const ativo = atual ?? padrao
  const grandeza = ativo?.grandeza ?? "tensao_vm", etapa = ativo?.etapa ?? null
  // Só entra na diferença quem tem o mesmo campo: outra rodada ou outra etapa.
  const referencias = (resultado?.rodadas ?? []).flatMap((x) => (x.campos ?? []).filter((c) => c.grandeza === grandeza && c.local === ativo?.local)
    .map((c) => ({ rodada: x.chave, etapa: c.etapa ?? null, nome: [x.nome, c.etapa != null && `${t("fea.step").toLowerCase()} ${c.etapa}`].filter(Boolean).join(", ") })))
    .filter((x) => !DOS_CICLOS.includes(grandeza) && !DA_FADIGA.includes(grandeza) && (x.rodada !== chave || x.etapa !== etapa))
  const comparar = referencias.find((x) => x.rodada === descontada?.rodada && x.etapa === descontada.etapa)
  const conhecidas = new Set(r?.pecas?.map((p) => p.nome))
  const pecas = visiveis.filter((p) => conhecidas.has(p))
  const cena = useCampo(estudo, r && ativo ? chave : "", grandeza, etapa, completar && grandeza === "tensao_vm" && !!r?.nos_so_no_fos,
    comparar ? { rodada: comparar.rodada, etapa: comparar.etapa } : null, pecas, deformada)
  const pico = cena.campo?.bruto.pico

  const focar = useCallback<Focar>((ponto, alcance = 12) =>
    focarEm((antes) => ({ ponto, alcance: Math.max(alcance, 4), chave: (antes?.chave ?? 0) + 1 })), [])
  // O nó vai para o último par; se ele já tem esse lado, abre um par novo. Ligar os critérios é o que se espera ao escolher a boca.
  const usarNo = (lado: "e" | "d", no: number) => mudar((e) => {
    const pares = [...(e.projeto.pares ?? [])]
    const ultimo = pares.at(-1)
    if (ultimo && !ultimo[lado]) pares[pares.length - 1] = { ...ultimo, [lado]: no }
    else if (pares.length < 8) pares.push({ nome: "", e: lado === "e" ? no : 0, d: lado === "d" ? no : 0 })
    return { ...e, projeto: { ...e.projeto, usar: true, pares } }
  })
  const usarNaLinha = (ponta: "inicio" | "fim", no: number) => mudar((e) => {
    const linhas = [...e.linhas]
    const ultima = linhas.at(-1)
    if (ultima && !ultima[ponta]) linhas[linhas.length - 1] = { ...ultima, [ponta]: no }
    else if (linhas.length < 6) linhas.push({ nome: "", inicio: ponta === "inicio" ? no : 0, fim: ponta === "fim" ? no : 0, etapa: null })
    return { ...e, linhas }
  })
  // O ponto clicado vira o centro da última região sem ponto, ou de uma região nova.
  const usarNaRegiao = (ponto: [number, number, number]) => mudar((e) => {
    const regioes = [...(e.regioes_de_malha ?? [])]
    const livre = regioes.findIndex((x) => !x.ponto)
    if (livre >= 0) regioes[livre] = { ...regioes[livre]!, ponto }
    else if (regioes.length < 6) regioes.push({ nome: "", ponto, raio_mm: e.criterios?.raio_do_pico_mm ?? 5 })
    return { ...e, regioes_de_malha: regioes }
  })
  const renomear = (face: string, nome: string) => mudar((e) => {
    const nomes = { ...e.nomes_das_faces }
    if (nome) nomes[face] = nome
    else delete nomes[face]
    return { ...e, nomes_das_faces: nomes }
  })

  const acoes = useDocumento()
  const envio = useEnvio()
  const enviar = (arquivos: File[]) => {
    if (!arquivos.length) return
    const { avisar } = useMensagens.getState()
    envio.mutate({ arquivos }, {
      onSuccess: (x) => x.recusados?.forEach((a) => avisar("alerta", `${a.nome}: ${a.motivo}`)),
      onError: (e) => avisar("erro", mensagemDoErro(e)),
    })
  }
  const { sobre, lugar: solta } = useSoltar(enviar, ACEITOS)

  const daTela = useRef(acoes)
  useEffect(() => { daTela.current = acoes })
  useEffect(() => useComandos.getState().registrar({
    salvar: () => { if (daTela.current.podeSalvar) daTela.current.salvar.mutate(false) },
    alternarDados: () => { const s = useVista.getState(); mostrarDados(s.soPeca || !s.dados) },
    alternarResultados: () => { const s = useVista.getState(); mostrarResultados(s.soPeca || !s.resultados) },
    maximizar: alternarSoPeca,
  }), [])

  const temEstudo = estudo.rodadas.length > 0
  const dadosAbertos = vista.dados && !vista.soPeca, resultadosAbertos = vista.resultados && !vista.soPeca && !!r && !!resultado
  return <div className="relative flex h-full min-h-0 flex-col text-[12px]" style={{ "--cor": "var(--rose)" } as CSSProperties} data-testid="bancada" {...solta}>
    <Barra acoes={acoes} resultado={resultado} pendente={pendente} temEstudo={temEstudo} />
    <h1 className="sr-only">{t("fea.title")}</h1>
    {!!(acoes.erro ?? erro ?? cena.erro) && <div className="shrink-0 border-b border-line bg-panel px-3 py-1.5"><ErroProjeto erro={acoes.erro ?? erro ?? cena.erro} /></div>}
    {!temEstudo ? <div className="min-h-0 flex-1 overflow-y-auto"><div className="mx-auto max-w-6xl p-6"><Comeco envio={envio} enviar={enviar} sobre={sobre} /></div></div>
      : <div className="flex min-h-0 flex-1">
        <Faixa roteiro={r?.roteiro ?? []} />
        {dadosAbertos && <aside aria-label={t("fea.studyData")} className="min-h-0 shrink-0" style={medidaDe("dados", vista.medidas.dados)}>
          <PainelDeDados estudo={estudo} resultados={resultado?.rodadas ?? []} mudancas={resultado?.mudancas_do_modelo ?? []} arquivos={previa?.arquivos ?? []}
            fyDeduzido={r?.fy_deduzido_MPa ?? null} />
        </aside>}
        {dadosAbertos && <Divisoria de="dados" />}
        <div className={cx("flex min-h-0 min-w-0 flex-1", vista.lugar === "baixo" && "flex-col")}>
          <div className="relative min-h-0 min-w-0 flex-1" data-testid="lugar-da-peca">
            {r && ativo && cena.campo && <Peca campo={cena.campo} r={r}
              rodadas={estudo.rodadas.map((x) => ({ chave: x.chave, nome: x.nome || x.modelo || x.chave }))}
              grandeza={grandeza} etapa={etapa} completar={completar} pendente={pendente || cena.pendente} foco={foco} apelidos={estudo.nomes_das_faces}
              referencias={referencias} comparar={comparar ?? null} descontar={descontar} pecas={pecas} mostrarPecas={mostrar}
              escolher={(g, e) => escolher({ rodada: chave, grandeza: g, etapa: e })} trocarRodada={verRodada} mudarCompletar={completarPeloFos}
              deformada={deformada} deformar={deformar} usarNo={usarNo} usarNaLinha={usarNaLinha} usarNaRegiao={usarNaRegiao}
              irAoPico={() => pico && focar(pico.ponto, 0.15 * Math.hypot(...[0, 1, 2].map((k) => cena.campo!.bruto.caixa_max[k]! - cena.campo!.bruto.caixa_min[k]!)))} />}
            {!cena.campo && !erro && !cena.erro && <p role="status" className="grid h-full place-items-center text-[13px] text-muted">{t(r && !campos.length ? "fea.noFields" : "fea.updating")}</p>}
          </div>
          {resultadosAbertos && <Divisoria key={vista.lugar} de={vista.lugar} />}
          {resultadosAbertos && <aside aria-label={t("fea.results")} className="min-h-0 shrink-0" style={medidaDe(vista.lugar, vista.medidas[vista.lugar])}>
            <PainelDeResultados r={r} pendente={pendente} embaixo={vista.lugar === "baixo"}
              abas={abasDoEstudo({ r, resultado, estudo, arquivos: previa.arquivos, campo: cena.campo, focar, renomear, t,
                verFadiga: (qual) => escolher({ rodada: chave, grandeza: qual, etapa: null }),
                verRegime: () => escolher({ rodada: chave, grandeza: "regime", etapa: r.regime?.alivios[1] ?? null }) })} />
          </aside>}
        </div>
      </div>}
    {temEstudo && (sobre || envio.isPending) && <div className="pointer-events-none absolute inset-0 z-40 grid place-items-center border-2 border-dashed border-(--cor) bg-bg/70">
      <p role="status" className="rounded-md border border-line bg-panel px-4 py-2.5 text-[14px] font-semibold shadow-xl">{t(envio.isPending ? "fea.sending" : "fea.dropToAdd")}</p>
    </div>}
  </div>
}
