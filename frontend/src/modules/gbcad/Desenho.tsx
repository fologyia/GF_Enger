/**
 * A tela de desenho do GB CAD: a árvore das operações à esquerda e a peça em 3D no resto. O esboço de cada operação abre no
 * lugar do 3D, no mesmo editor de Desenhar seção. A peça se refaz no navegador; o projeto guarda só as operações.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowUpFromLine, Check, Download, FileUp, Loader2, Redo2, Save, ScanEye, Scissors, SquareDashed, Trash2, Undo2, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { AvisoDaGravacao, useGravacao } from "@/components/Gravacao"
import { Botao, BotaoIcone, cx } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { vistaDaArea } from "@/modules/inicio/areas"
import { pedido, useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { NaBarra } from "@/modules/plataforma/TelaDeCalculo"
import { PranchetaDaSecao } from "@/modules/secao/PranchetaDaSecao"
import { mensagemDoErro } from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { CenaDaPeca, type PedidoDeVista } from "./cena/CenaDaPeca"
import { fotografar, type Vista } from "./cena/modelo3d"
import {
  ACEITOS, buscarArquivo, comExtrusao, consultaDaPeca, criarPeca, enviarStep, esbocoVazio, importada, nomeDaOperacao, PECA, resumoDe, rota,
  trocarOperacao, usePecaAberta, type PecaGbCad, type RascunhoDaPeca,
} from "./modelo"
import { useMontagem } from "./motor/cliente"
import { chaveDa, regioes, trazerContorno } from "./motor/contornos"
import { Parada, PLANOS, type Contorno, type EsbocoNaFace, type Esboco, type Extrusao, type FaceEscolhida, type Operacao, type Plano, type PlanoBase } from "./motor/tipos"
import { Arvore, DadosDaOperacao, useMotivo } from "./Operacoes"

/** Somado à versão quando o esboço é trocado por fora: o editor só aceita versão mais nova. */
const POR_FORA = 1_000_000
const PASSOS = 200

type Modo =
  | { tipo: "livre" }
  /** Escolhendo onde fica o esboço: de uma operação nova ou da que já existe. */
  | { tipo: "plano"; corta: boolean; id: string | null }
  | { tipo: "esboco"; id: string; antes: PecaGbCad; nova: boolean; esboco: Esboco; versao: number; ajustar: number; contorno: Contorno[] }
const LIVRE: Modo = { tipo: "livre" }

const Recado = ({ children }: { children: ReactNode }) =>
  <div className="grid h-full place-items-center p-6 text-center text-[13px] text-muted"><div className="grid justify-items-center gap-3">{children}</div></div>

export function Desenho() {
  const { t } = useTranslation()
  const { id: pedida, pedir } = useDocumentoPedido()
  const aberta = usePecaAberta((s) => s.id), irPara = useEstacao((s) => s.irPara)
  useEffect(() => {
    if (!pedida) return
    usePecaAberta.setState({ id: pedida })
    pedir(null)
  }, [pedida, pedir])
  const id = pedida ?? aberta
  const peca = useQuery({ ...consultaDaPeca(id ?? ""), enabled: !!id })
  const irParaAsPecas = <Botao onClick={() => irPara(vistaDaArea("gbcad"))}><ArrowLeft size={14} aria-hidden />{t("gbcad.allParts")}</Botao>
  if (!id) return <Recado><p>{t("gbcad.noneOpen")}</p><span className="flex gap-2">{irParaAsPecas}
    <Botao variante="primario" onClick={() => void criarPeca(t("gbcad.newPartName")).catch((e: unknown) => useMensagens.getState().avisar("erro", mensagemDoErro(e)))}>{t("gbcad.newPart")}</Botao></span></Recado>
  if (peca.isError) return <Recado><p role="alert">{mensagemDoErro(peca.error)}</p>{irParaAsPecas}</Recado>
  if (!peca.data) return <Recado><p role="status">{t("gbcad.opening")}</p></Recado>
  return <Trabalho key={id} id={id} r={peca.data} reabrir={() => peca.refetch()} />
}

function Trabalho({ id, r, reabrir }: { id: string; r: RascunhoDaPeca; reabrir: () => Promise<unknown> }) {
  const { t, i18n } = useTranslation()
  const motivo = useMotivo()
  const consultas = useQueryClient()
  const irPara = useEstacao((s) => s.irPara)
  const avisar = useMensagens((s) => s.avisar)
  const { peca } = r, { operacoes } = peca
  const [modo, definirModo] = useState<Modo>(LIVRE)
  const [selecionada, selecionar] = useState<string | null>(null)
  const [historico, guardar] = useState<{ antes: PecaGbCad[]; depois: PecaGbCad[] }>({ antes: [], depois: [] })
  const [face, definirFace] = useState<{ i: number; info: FaceEscolhida | null } | null>(null)
  const [vista, olhar] = useState<PedidoDeVista>({ direcao: "iso", chave: 0 })
  const [ocupado, ocupar] = useState(false)
  const escolherArquivo = useRef<HTMLInputElement>(null)

  const buscar = useCallback((sha: string) => buscarArquivo(r.projeto, sha), [r.projeto])
  // Trocando o plano de uma operação, a peça aparece como era antes dela.
  const ate = modo.tipo === "plano" && modo.id ? operacoes.findIndex((o) => o.id === modo.id) : operacoes.length
  const desenho = useMontagem(buscar, modo.tipo === "esboco" ? null : operacoes, ate)
  const { montada, motor, emDia } = desenho
  const naTela = montada?.peca ?? null
  const operacao = operacoes.find((o) => o.id === selecionada) ?? null

  const por = useCallback((troca: Partial<RascunhoDaPeca>) =>
    consultas.setQueryData<RascunhoDaPeca>(PECA.chave(id), (antes) => antes && { ...antes, ...troca, alterado: true }), [consultas, id])
  const mudar = useCallback((nova: PecaGbCad, antes = peca) => {
    guardar((h) => ({ antes: [...h.antes.slice(1 - PASSOS), antes], depois: [] }))
    por({ peca: nova, precisaFoto: true })
  }, [peca, por])
  const voltar = useCallback((de: "antes" | "depois") => {
    const para = de === "antes" ? "depois" : "antes", outra = historico[de].at(-1)
    if (!outra) return
    guardar((h) => ({ ...h, [de]: h[de].slice(0, -1), [para]: [...h[para], peca] }))
    // O número das operações nunca volta atrás: o nome das faces depende dele.
    por({ peca: { ...outra, proxima: Math.max(outra.proxima, peca.proxima) }, precisaFoto: true })
  }, [historico, peca, por])

  const salvar = useGravacao(PECA, id, r, t("gbcad.saved"))
  const registrar = useComandos((s) => s.registrar)
  const parado = modo.tipo === "esboco"
  useEffect(() => {
    // No esboço, o editor tem o desfazer dele.
    if (parado) return
    return registrar({
      ...(historico.antes.length ? { desfazer: () => voltar("antes") } : {}), ...(historico.depois.length ? { refazer: () => voltar("depois") } : {}),
      ajustar: () => olhar((v) => ({ direcao: v.direcao, chave: v.chave + 1 })),
    })
  }, [registrar, historico, voltar, parado])
  useEffect(() => {
    if (modo.tipo !== "plano") return
    const sair = (e: KeyboardEvent) => { if (e.key === "Escape") definirModo(LIVRE) }
    window.addEventListener("keydown", sair)
    return () => window.removeEventListener("keydown", sair)
  }, [modo])

  // A medida e a foto da lista saem do desenho pronto, e só quando ele mudou.
  useEffect(() => {
    if (!montada || modo.tipo !== "livre" || desenho.de !== operacoes || desenho.ate !== operacoes.length || desenho.erro) return
    const resumo = resumoDe(montada)
    if (!r.precisaFoto && JSON.stringify(resumo) === JSON.stringify(r.resumo)) return
    let foto = r.foto
    try { if (montada.peca) foto = fotografar(montada.peca.malha) } catch { /* sem WebGL sobrando: fica a foto de antes */ }
    por({ resumo, foto, precisaFoto: false })
  }, [montada, desenho.de, desenho.ate, desenho.erro, operacoes, modo.tipo, r, por])

  // Refeita a peça, a face escolhida continua se ainda é a mesma, pelo nome.
  const nomeDaFace = useRef<string | null>(null)
  useEffect(() => {
    const nome = nomeDaFace.current, iguais = nome ? (naTela?.faces ?? []).flatMap((f, i) => (f.nome === nome ? [i] : [])) : []
    if (iguais.length === 1) void escolherFace(iguais[0]!)
    else { nomeDaFace.current = null; definirFace(null) }
  }, [montada])

  async function escolherFace(i: number | null): Promise<FaceEscolhida | null> {
    if (i === null || !montada) { nomeDaFace.current = null; definirFace(null); return null }
    nomeDaFace.current = naTela?.faces[i]?.nome ?? null
    definirFace({ i, info: null })
    const info = await motor.face(i, montada.vez).catch(() => null)
    definirFace((f) => (f?.i === i ? { i, info } : f))
    return info
  }

  const daOperacao = useMemo(() => {
    const minhas = new Set<number>()
    if (selecionada) naTela?.faces.forEach((f, i) => { if (f.nome.split(" + ").some((n) => n.startsWith(`${selecionada}/`) || n.startsWith(`${selecionada}@`))) minhas.add(i) })
    return minhas
  }, [naTela, selecionada])
  const estados = useMemo(() => new Map((emDia && montada && desenho.de === operacoes ? montada.operacoes : []).map((e) => [e.id, e])), [montada, emDia, desenho.de, operacoes])

  /** Começa a operação no plano escolhido e abre o esboço dela. */
  function comecar(corta: boolean, plano: Plano, contorno: Contorno[]) {
    const { esboco, referencias } = trazerContorno(esbocoVazio(), contorno), nova = comExtrusao(peca, corta, plano, esboco, referencias)
    por({ peca: nova.peca, precisaFoto: true })
    selecionar(nova.id)
    definirModo({ tipo: "esboco", id: nova.id, antes: peca, nova: true, esboco, versao: POR_FORA, ajustar: 1, contorno })
  }
  function noPlano(escolha: { plano: Plano; contorno: Contorno[] }, corta: boolean, troca: string | null) {
    if (!troca) return comecar(corta, escolha.plano, escolha.contorno)
    const o = operacoes.find((x) => x.id === troca) as Extrusao, ha = new Set(escolha.contorno.map(chaveDa))
    // As referências que a face nova não tem ficam no esboço como linhas de construção paradas.
    mudar(trocarOperacao(peca, troca, { plano: { ...escolha.plano, afastamento: o.plano.afastamento }, referencias: o.referencias.filter((x) => ha.has(chaveDa(x))) }))
    definirModo(LIVRE)
  }
  const naBase = (base: PlanoBase) => ({ plano: { tipo: "base", base, afastamento: 0 } as Plano, contorno: [] })
  const naFace = (info: FaceEscolhida | null) => (info?.quadro ? { plano: { tipo: "face", face: info.ref, x: info.quadro.x, afastamento: 0 } as Plano, contorno: info.contorno } : null)
  function pedirOperacao(corta: boolean) {
    const escolha = naFace(face?.info ?? null)
    if (escolha) comecar(corta, escolha.plano, escolha.contorno)
    else definirModo({ tipo: "plano", corta, id: null })
  }
  async function clicarFace(i: number | null) {
    const info = await escolherFace(i)
    if (modo.tipo !== "plano" || i === null) return
    const escolha = naFace(info)
    if (escolha) noPlano(escolha, modo.corta, modo.id)
    else avisar("alerta", t("gbcad.needPlanar"))
  }
  function clicarPlano(base: PlanoBase) {
    if (modo.tipo === "plano") noPlano(naBase(base), modo.corta, modo.id)
    else comecar(false, naBase(base).plano, [])
  }

  const noMotor = async (o: Extrusao): Promise<EsbocoNaFace | null> => (emDia ? motor.esboco(operacoes.indexOf(o)).catch(() => null) : null)
  async function editar(o: Extrusao) {
    const aberto = await noMotor(o)
    selecionar(o.id)
    definirModo({ tipo: "esboco", id: o.id, antes: peca, nova: false, esboco: aberto?.esboco ?? o.esboco, versao: POR_FORA, ajustar: 1, contorno: aberto?.contorno ?? [] })
  }
  function desenhar(esboco: Esboco, mais: Partial<Extrusao> = {}) {
    if (modo.tipo === "esboco") por({ peca: trocarOperacao(peca, modo.id, { esboco, ...mais }), precisaFoto: true })
  }
  function concluir() {
    if (modo.tipo !== "esboco") return
    if (peca !== modo.antes) guardar((h) => ({ antes: [...h.antes.slice(1 - PASSOS), modo.antes], depois: [] }))
    definirModo(LIVRE)
  }
  function descartar() {
    if (modo.tipo !== "esboco") return
    if (peca !== modo.antes) por({ peca: { ...modo.antes, proxima: peca.proxima }, precisaFoto: true })
    definirModo(LIVRE)
  }

  async function importar(arquivo: File) {
    ocupar(true)
    try {
      const guardado = await enviarStep(r.projeto, arquivo)
      mudar({ ...peca, proxima: peca.proxima + 1, operacoes: [importada(peca.proxima, guardado)] })
    } catch (e) {
      avisar("erro", mensagemDoErro(e))
    } finally {
      ocupar(false)
    }
  }
  async function baixarStep() {
    ocupar(true)
    try {
      const texto = await motor.step()
      if (texto) baixarArquivo(new Blob([texto], { type: "model/step" }), `${r.nome.replace(/[\\/:*?"<>|]/g, "-")}.step`)
    } catch {
      avisar("erro", t("gbcad.stepError"))
    } finally {
      ocupar(false)
    }
  }
  async function apagarPeca() {
    if (!window.confirm(t("gbcad.confirmDelete", { nome: r.nome }))) return
    try {
      // A versão de agora: a gravação automática pode ter acabado de sair.
      const { versao } = await PECA.ler!(id)
      await pedido(`${rota}/parts/${id}?versao=${versao}`, "DELETE")
    } catch (e) {
      return avisar("erro", mensagemDoErro(e))
    }
    consultas.setQueryData<RascunhoDaPeca>(PECA.chave(id), (x) => x && { ...x, alterado: false })
    usePecaAberta.setState({ id: null })
    irPara(vistaDaArea("gbcad"))
    consultas.removeQueries({ queryKey: PECA.chave(id) })
    for (const queryKey of [["gbcad-pecas"], ["projetos"], ["projeto"]]) void consultas.invalidateQueries({ queryKey })
  }

  const numero = (v: number, casas = 2) => v.toLocaleString(i18n.language, { maximumFractionDigits: casas })
  const planoEm = (o: Operacao) => {
    if (o.tipo !== "extrusao") return ""
    if (o.plano.tipo === "base") return t(`gbcad.plane.${o.plano.base}`)
    const dona = operacoes.find((x) => x.id === (o.plano.tipo === "face" ? o.plano.face.origem[0]?.split(/[/@]/)[0] : ""))
    return t("gbcad.faceOf", { nome: dona ? nomeDaOperacao(dona) : "?" })
  }
  const barra = <NaBarra><section aria-label={t("gbcad.part")} className="flex min-w-0 flex-1 items-center gap-2">
    <Botao variante="fantasma" className="shrink-0 px-1.5" data-testid="casa-da-area" title={t("gbcad.allParts")} aria-label={t("gbcad.allParts")} onClick={() => irPara(vistaDaArea("gbcad"))}>
      <ArrowLeft size={15} aria-hidden /><span className="hidden @2xl:inline">{t("gbcad.parts")}</span></Botao>
    <input key={r.nome} aria-label={t("gbcad.partNameLabel")} data-testid="nome-da-peca" maxLength={200} defaultValue={r.nome}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }}
      onBlur={(e) => { const nome = e.currentTarget.value.trim(); if (!nome) e.currentTarget.value = r.nome; else if (nome !== r.nome) por({ nome }) }}
      className="h-7 max-w-[min(28rem,40%)] min-w-32 [field-sizing:content] rounded border border-transparent bg-transparent px-2 text-[13px] font-semibold outline-none hover:border-line focus:border-accent focus:bg-surface" />
    <span data-testid="gravacao" className={cx("shrink-0 text-[12px]", r.alterado ? "text-warn" : "text-muted")}>
      {r.gravacao === "salvando" ? t("gbcad.saving") : t(r.alterado ? "gbcad.unsaved" : "gbcad.savedShort")}</span>
    <span className="ml-auto flex shrink-0 items-center gap-1.5">
      <Botao variante="primario" onClick={salvar} title="Ctrl+S"><Save size={14} aria-hidden />{t("shell.save")}</Botao>
      <Botao disabled={!naTela || !emDia || ocupado || parado} onClick={() => void baixarStep()}><Download size={14} aria-hidden />STEP</Botao>
      <BotaoIcone rotulo={t("gbcad.deletePart")} onClick={() => void apagarPeca()}><Trash2 size={15} /></BotaoIcone>
    </span>
  </section></NaBarra>
  const aviso = <AvisoDaGravacao tipo={PECA} documento={id} gravacao={r.gravacao} conflito={t("gbcad.conflict")} naoSalvo={t("gbcad.notSaved")}
    abrirADeLa={() => void reabrir().then(() => { definirModo(LIVRE); guardar({ antes: [], depois: [] }) })} />

  if (modo.tipo === "esboco") {
    const dono = operacoes.find((o) => o.id === modo.id) as Extrusao | undefined
    return <>{barra}<div className="flex h-full min-h-0 flex-col">{aviso}
      {dono && <NoEsboco modo={modo} o={dono} onde={planoEm(dono)} concluir={concluir} descartar={descartar}
        editar={(esboco, versao) => { definirModo({ ...modo, esboco, versao }); desenhar(esboco) }}
        trazer={(faltam) => {
          const { esboco, referencias } = trazerContorno(modo.esboco, faltam), ha = new Set(esboco.curvas.map((c) => c.id))
          definirModo({ ...modo, esboco, versao: modo.versao + POR_FORA, ajustar: modo.ajustar + 1 })
          desenhar(esboco, { referencias: [...dono.referencias.filter((x) => ha.has(x.curva)), ...referencias] })
        }} />}
    </div></>
  }

  const botaoDaVista = (v: Vista, tecla?: string) => <Botao key={v} variante="fantasma" className="px-2" title={tecla} onClick={() => olhar((x) => ({ direcao: v, chave: x.chave + 1 }))}>{t(`gbcad.view.${v}`)}</Botao>
  const daFace = face?.info
  return <>{barra}<div className="flex h-full min-h-0 flex-col">{aviso}
    <div className="flex min-h-0 flex-1">
      <aside aria-label={t("gbcad.tree")} className="flex w-[300px] shrink-0 flex-col border-r border-line bg-panel">
        <div className={cx("min-h-0 overflow-y-auto", operacao ? "shrink" : "flex-1")}>
          <Arvore operacoes={operacoes} estados={estados} selecionada={selecionada} selecionar={selecionar} editar={(o) => void editar(o)} />
        </div>
        {operacao && <div className="min-h-[55%] flex-1 overflow-y-auto">
          <DadosDaOperacao o={operacao} estado={estados.get(operacao.id)} planoEm={planoEm(operacao)} mudar={(troca) => mudar(trocarOperacao(peca, operacao.id, troca))}
            editar={(o) => void editar(o)} trocarPlano={() => definirModo({ tipo: "plano", corta: false, id: operacao.id })}
            apagar={() => { selecionar(null); mudar({ ...peca, operacoes: operacoes.filter((o) => o.id !== operacao.id) }) }}
            soltarReferencias={() => void noMotor(operacao as Extrusao).then((a) => {
              if (a) mudar(trocarOperacao(peca, operacao.id, { esboco: a.esboco, referencias: (operacao as Extrusao).referencias.filter((x) => !a.perdidas.includes(x.curva)) }))
            })}
            confirmarFace={() => void noMotor(operacao as Extrusao).then((a) => {
              const { plano } = operacao as Extrusao
              if (a?.face && plano.tipo === "face") mudar(trocarOperacao(peca, operacao.id, { plano: { ...plano, face: a.face } }))
            })} />
        </div>}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div role="toolbar" aria-label={t("gbcad.tools")} className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1.5">
          <Botao aria-pressed={modo.tipo === "plano" && !modo.id && !modo.corta} onClick={() => pedirOperacao(false)}><ArrowUpFromLine size={14} aria-hidden />{t("gbcad.extrude")}</Botao>
          <Botao disabled={!naTela} title={naTela ? undefined : t("gbcad.why.corteSemPeca")} aria-pressed={modo.tipo === "plano" && !modo.id && modo.corta} onClick={() => pedirOperacao(true)}>
            <Scissors size={14} aria-hidden />{t("gbcad.cut")}</Botao>
          <Botao disabled={operacoes.length > 0 || ocupado} title={operacoes.length ? t("gbcad.why.stepSoNoComeco") : undefined} onClick={() => escolherArquivo.current?.click()}>
            <FileUp size={14} aria-hidden />{t("gbcad.importStep")}</Botao>
          <input ref={escolherArquivo} type="file" accept={ACEITOS} hidden data-testid="arquivo-step"
            onChange={(e) => { const arquivo = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (arquivo) void importar(arquivo) }} />
          <span aria-hidden className="mx-1 h-5 w-px bg-line" />
          <BotaoIcone rotulo={t("shell.undo")} atalho="Ctrl+Z" disabled={!historico.antes.length} onClick={() => voltar("antes")}><Undo2 size={15} /></BotaoIcone>
          <BotaoIcone rotulo={t("shell.redo")} atalho="Ctrl+Y" disabled={!historico.depois.length} onClick={() => voltar("depois")}><Redo2 size={15} /></BotaoIcone>
          <span className="ml-auto flex flex-wrap items-center gap-0.5">
            {(["iso", "front", "top", "right", "back"] as const).map((v) => botaoDaVista(v))}
            <BotaoIcone rotulo={t("gbcad.view.face")} disabled={!daFace?.quadro} onClick={() => { const n = daFace?.quadro?.n; if (n) olhar((x) => ({ direcao: Math.abs(n[2]) > 0.9999 ? [n[0], n[1] - 1e-4, n[2]] : n, chave: x.chave + 1 })) }}>
              <ScanEye size={15} /></BotaoIcone>
          </span>
        </div>
        {modo.tipo === "plano" && <div role="status" data-testid="escolher-plano" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-accent-soft px-3 py-1.5 text-[12.5px]">
          <span className="mr-1">{t(naTela ? "gbcad.choosePlaneOrFace" : "gbcad.choosePlane")}</span>
          {PLANOS.map((p) => <Botao key={p} onClick={() => clicarPlano(p)}>{t(`gbcad.plane.${p}`)}</Botao>)}
          <Botao variante="fantasma" className="ml-auto" title="Esc" onClick={() => definirModo(LIVRE)}><X size={14} aria-hidden />{t("gbcad.cancel")}</Botao>
        </div>}
        <div className="relative min-h-0 flex-1" data-testid="desenho-da-peca" data-em-dia={emDia && !!montada}>
          <CenaDaPeca malha={naTela?.malha ?? null} caixa={naTela?.caixa ?? null} escolhida={face?.i ?? null} daOperacao={daOperacao} planos={modo.tipo === "plano" || (!!montada && !naTela)}
            vista={vista} aoEscolher={(i) => void clicarFace(i)} aoEscolherPlano={clicarPlano} />
          {desenho.erro !== null ? <div role="alert" className="absolute inset-x-0 top-4 z-20 mx-auto flex w-fit max-w-[80%] items-center gap-3 rounded-md border border-err/50 bg-panel px-3 py-2 text-[12.5px] shadow-lg">
            <span>{t("gbcad.engineError")}</span><Botao onClick={desenho.tentarDeNovo}>{t("gbcad.tryAgain")}</Botao></div>
            : (!emDia || ocupado) && <p role="status" className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1 text-[12px] text-muted">
              <Loader2 size={13} aria-hidden className="animate-spin" />{t(montada ? "gbcad.rebuilding" : "gbcad.loadingEngine")}</p>}
          {montada && emDia && !operacoes.length && modo.tipo === "livre" && <p className="pointer-events-none absolute inset-x-0 bottom-10 z-20 mx-auto flex w-fit items-center gap-2 rounded-md border border-line bg-panel px-3.5 py-2 text-[13px] shadow-lg">
            <SquareDashed size={16} aria-hidden className="text-accent" />{t("gbcad.start")}</p>}
        </div>
        <footer data-testid="medidas-da-peca" className="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-panel px-3 text-[12px] whitespace-nowrap text-muted">
          {naTela && <>
            <span className="tabular-nums">{t("gbcad.size", { lados: resumoDe(montada!).lados_mm!.map((v) => numero(v)).join(" × ") })}</span>
            <span className="tabular-nums">{t("gbcad.volume", { volume: numero(naTela.volume / 1000, 3) })}</span>
            <span>{t("gbcad.faces", { count: naTela.faces.length })}</span>
            {naTela.corpos > 1 && <span className="text-warn">{t("gbcad.bodies", { count: naTela.corpos })}</span>}
          </>}
          {daFace && <span data-testid="face-escolhida" className="ml-auto truncate text-text">
            {t(daFace.quadro ? "gbcad.facePlanar" : "gbcad.faceCurved", { area: numero(daFace.area) })}</span>}
          {!daFace && montada && !!montada.operacoes.some((o) => o.falha) && <span className="ml-auto text-err">{motivo(montada.operacoes.find((o) => o.falha)!.falha!)}</span>}
        </footer>
      </div>
    </div>
  </div></>
}

/** O esboço de uma operação, no editor de Desenhar seção. A situação dos contornos sai na hora, sem o motor. */
function NoEsboco({ modo, o, onde, concluir, descartar, editar, trazer }: {
  modo: Extract<Modo, { tipo: "esboco" }>; o: Extrusao; onde: string; concluir: () => void; descartar: () => void
  editar: (esboco: Esboco, versao: number) => void; trazer: (faltam: Contorno[]) => void
}) {
  const { t } = useTranslation()
  const motivo = useMotivo()
  const { esboco, versao, ajustar, contorno } = modo
  const dados = useMemo(() => ({ esboco, versao, ajustar, problemas: [], marcas: null }), [esboco, versao, ajustar])
  const situacao = useMemo(() => {
    try { return { pronto: true, texto: t("gbcad.sketchReady", { count: regioes(esboco).length }) } }
    catch (e) { return { pronto: false, texto: e instanceof Parada ? motivo(e.motivo) : String((e as Error).message) } }
  }, [esboco, t])
  const curvas = new Set(esboco.curvas.map((c) => c.id)), ha = new Set(o.referencias.filter((x) => curvas.has(x.curva)).map(chaveDa))
  const faltam = contorno.filter((c) => !ha.has(chaveDa(c)))
  return <>
    <div role="toolbar" aria-label={t("gbcad.sketch")} className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5 text-[12.5px]">
      <b className="font-semibold">{t("gbcad.sketchOf", { nome: nomeDaOperacao(o) })}</b><span className="text-muted">{onde}</span>
      <span role="status" data-testid="situacao-do-esboco" data-pronto={situacao.pronto} className={situacao.pronto ? "text-ok" : "text-warn"}>{situacao.texto}</span>
      <span className="ml-auto flex items-center gap-1.5">
        {faltam.length > 0 && <Botao onClick={() => trazer(faltam)}>{t("gbcad.bringEdges")}</Botao>}
        <Botao onClick={descartar}><X size={14} aria-hidden />{t(modo.nova ? "gbcad.cancel" : "gbcad.discardSketch")}</Botao>
        <Botao variante="primario" onClick={concluir}><Check size={14} aria-hidden />{t("gbcad.finishSketch")}</Botao>
      </span>
    </div>
    <div className="flex min-h-0 flex-1 flex-col p-2">
      <PranchetaDaSecao semMontador dados={dados} aoEditar={(evento) => editar(evento.esboco as Esboco, evento.versao)} />
    </div>
  </>
}
