import { useTranslation } from "react-i18next"
import { useMutation, useQuery } from "@tanstack/react-query"
import { ArrowLeft, Search, Undo2 } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

import { Tex } from "@/components/Tex"
import { traduzir as t } from "@/idioma"
import { Botao } from "@/components/ui"
import { usePecaPedida } from "@/modules/inicio/abrir"
import { ComIndice } from "@/modules/inicio/pecas"
import { RepassesDaPeca } from "@/modules/analises/RepassesDaPeca"
import { useBiblioteca } from "@/modules/plataforma/bibliotecas/consultas"
import { Caixa, campo, ErroProjeto, Numero } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"
import { TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { useEstacao } from "@/stores/workspace"

import { Campos, Documentos, padroes, rota, rotulo, texto, visivel, trocarCota, useCatalogo, usePrevia, type Campo, type Catalogo, type Entrada, type Pedido } from "./comum"
import { camposDoCroqui, identidade, QuadroDoCroqui } from "./croquis/Quadro"
import { CartaoDoResultado, DesenhoDoResultado, Hipoteses, TabelasDoResultado } from "./Resultados"

const normal = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

function Painel({ catalogo, recentes, abrir }: { catalogo: Catalogo; recentes: string[]; abrir: (id: string) => void }) {
  const [busca, buscar] = useState("")
  const irPara = useEstacao((s) => s.irPara)
  const palavras = normal(busca).trim().split(/\s+/).filter(Boolean)
  const achados = catalogo.casos.filter((c) => palavras.every((p) => normal(c.busca).includes(p)))
  const vigas = palavras.every((p) => normal("equilibrio_peca Equilíbrio de peça Vigas e eixos apoios equilíbrio reações").includes(p))
  const opcoes = (ids: string[]) => ids.flatMap((id) => {
    const c = catalogo.casos.find((item) => item.id === id)
    return c ? [<button key={id} type="button" className="rounded border border-line bg-bg p-2 text-left hover:border-accent focus-visible:outline-accent"
      onClick={() => abrir(id)}><span className="block font-semibold">{c.titulo}</span><span className="text-muted">{c.resumo}</span></button>] : []
  })
  const grade = "grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
  return <div className="space-y-3">
    <label className="flex items-center gap-2 rounded border border-line bg-panel px-3 py-2">
      <Search size={16} />
      <input type="search" className="w-full bg-transparent outline-none" aria-label={t("machines.search")}
        placeholder={t("machines.searchHint")} value={busca} onChange={(e) => buscar(e.currentTarget.value)} />
    </label>
    {palavras.length ? <Caixa nome="machines.searchResults">
      <div className={grade}>{opcoes(achados.map((c) => c.id))}
        {vigas && <Botao onClick={() => irPara("assembly")}>{t("machines.equilibrium")}</Botao>}
      </div>
      {!achados.length && !vigas && <p className="text-muted">{t("machines.noCases")}</p>}
    </Caixa> : <>
      <Caixa nome="machines.mostUsed"><div className={grade}>{opcoes(catalogo.mais_usados)}</div></Caixa>
      {recentes.length > 0 && <Caixa nome="machines.recent"><div className={grade}>{opcoes(recentes)}</div></Caixa>}
      {Object.entries(catalogo.painel).map(([area, grupos]) => <Caixa key={area} nome={area}>
        <div className="space-y-1">
          {Object.entries(grupos).map(([grupo, ids]) => <details key={grupo} className="rounded border border-line">
            <summary className="cursor-pointer p-2 font-medium">{grupo} ({ids.length})</summary>
            <div className={grade + " p-2 pt-0"}>{opcoes(ids)}</div>
          </details>)}
        </div>
      </Caixa>)}
      <Botao onClick={() => irPara("assembly")}>{t("machines.equilibrium")}</Botao>
    </>}
  </div>
}

/**
 * Qual propriedade do catálogo vai em cada campo. ``sy_MPa`` e ``sut_MPa`` são a peça principal; com
 * sufixo (``sy_chapa_MPa``, ``sy_eixo_MPa``...) é outra peça do mesmo caso, com material próprio.
 */
const PROPRIEDADE = /^(sy|fy|sut|fu|sigma_r)(?:_([a-z]+))?_MPa$/
const DO_CATALOGO: Record<string, string> = { sy: "Sy_MPa", fy: "Sy_MPa", sut: "Sut_MPa", fu: "Sut_MPa", sigma_r: "Sut_MPa" }
type Material = Projetos["CatalogoPublico"]["itens"][number]

/** Os campos de material do caso, agrupados por peça, na ordem em que aparecem. */
export function pecasComMaterial(campos: Campo[]) {
  const pecas = new Map<string, { campo: Campo; propriedade: string }[]>()
  for (const c of campos) {
    const achado = PROPRIEDADE.exec(c.chave)
    if (!achado) continue
    const peca = achado[2] ?? ""
    pecas.set(peca, [...(pecas.get(peca) ?? []), { campo: c, propriedade: DO_CATALOGO[achado[1] ?? ""] ?? "" }])
  }
  return [...pecas.entries()].map(([peca, itens]) => ({ peca, itens }))
}

const valorDoCatalogo = (m: Material, propriedade: string) => {
  const v = Number(m.dados[propriedade])
  return Number.isFinite(v) && v > 0 ? v : null
}

/** O material ainda vale se cada campo que ele preencheu continua com o valor dele. */
const aindaVale = (m: Material, itens: { campo: Campo; propriedade: string }[], valores: Entrada) =>
  itens.every(({ campo, propriedade }) => {
    const v = valorDoCatalogo(m, propriedade)
    return v === null || valores[campo.chave] === v
  })

function Material({ campos, entrada, mudar }: { campos: Campo[]; entrada: Entrada; mudar: (v: Entrada) => void }) {
  const pecas = pecasComMaterial(campos.filter((c) => visivel(c, { ...padroes(campos), ...entrada })))
  const consulta = useBiblioteca<Projetos["CatalogoPublico"]>("catalogs/materials", pecas.length > 0)
  const [escolhidos, escolher] = useState<Record<string, string>>({})
  if (!consulta.data || !pecas.length) return null
  const materiais = consulta.data.itens
  const valores = { ...padroes(campos), ...entrada }
  return <div className="space-y-2 border-b border-line px-3 py-2">
    <p className="text-muted">{t("machines.material")}</p>
    {pecas.map(({ peca, itens }) => {
      const m = materiais.find((item) => item.nome === escolhidos[peca])
      const vale = !!m && aindaVale(m, itens, valores)
      const nomes = itens.map(({ campo }) => rotulo(campo)).join(" · ")
      return <label key={peca} className="grid gap-1" data-testid={`material-${peca || "principal"}`}>
        {pecas.length > 1 && <span className="text-[11px] text-muted">{nomes}</span>}
        <select className={campo} value={vale ? m.nome : ""} aria-label={`${t("machines.material")}: ${nomes}`}
          onChange={(e) => {
            const novo = materiais.find((item) => item.nome === e.currentTarget.value)
            escolher({ ...escolhidos, [peca]: novo?.nome ?? "" })
            if (!novo) return
            const proximos = { ...entrada }
            for (const { campo: c, propriedade } of itens) {
              const v = valorDoCatalogo(novo, propriedade)
              if (v !== null) proximos[c.chave] = v
            }
            mudar(proximos)
          }}>
          <option value="">{t("machines.select")}</option>
          {materiais.map((item) => <option key={item.nome} value={item.nome}>{item.nome}</option>)}
        </select>
        {vale && <span className="text-[11px] text-ok">{t("machines.materialApplied", {
          valores: itens.map(({ campo: c }) => `${t(c.rotulo)} = ${String(valores[c.chave])} MPa`).join("; "),
        })}</span>}
      </label>
    })}
  </div>
}

function Croqui({ id, entrada, modelo, mudar }: {
  id: string; entrada: Entrada; modelo: Projetos["ModeloMaquina"]; mudar: (v: Entrada) => void
}) {
  const lista = useId()
  const [foco, focar] = useState("")
  const [digitado, digitar] = useState<number | null>(null)
  const [anterior, memorizar] = useState<Entrada | null>(null)
  const [invalida, avisar] = useState(false)
  const busca = useQuery({
    queryKey: ["croqui-maquina", id, entrada],
    queryFn: () => pedido<Projetos["CroquiMaquina"]>(rota + "/sketch", "POST", { modo: id, entrada }),
    placeholderData: (ultimo) => ultimo, retry: false,
  })
  const estudo = useMutation({
    mutationFn: ({ medida, dados }: { medida: Projetos["CotaMaquina"]; dados: Entrada }) =>
      pedido<Projetos["EstudoMaquina"]>(rota + "/study", "POST", {
        modo: id, entrada: dados, campo: medida.campo, linha: medida.linha, coluna: medida.coluna,
      }),
  })
  // Clicou na medida: o valor já fica marcado, é só digitar por cima.
  const barra = useRef<HTMLFormElement>(null)
  useEffect(() => { if (foco) barra.current?.querySelector("input")?.select() }, [foco])
  const croqui = busca.data
  if (!croqui) return <ErroProjeto erro={busca.error} />
  const cota = croqui.cotas.find((c) => identidade(c) === foco), valores = { ...padroes(modelo.campos), ...entrada }
  const estudoAtual = cota && estudo.variables?.dados === entrada && identidade(estudo.variables.medida) === foco
  function escolher(c: Projetos["CotaMaquina"]) {
    focar(identidade(c))
    digitar(c.valor)
    avisar(false)
  }
  function aplicar(v: number | null) {
    if (!cota) return
    if (v === null || (cota.minimo != null && v < cota.minimo) || (cota.maximo != null && v > cota.maximo)
      || (cota.inteiro && !Number.isInteger(v))) {
      avisar(true)
      return
    }
    memorizar(entrada)
    mudar(trocarCota(cota, entrada, modelo.campos, v))
    avisar(false)
  }
  const noDesenho = camposDoCroqui(id, valores, croqui.geometria), fora = croqui.cotas.filter((c) => !noDesenho.has(identidade(c)))
  return <Caixa nome="machines.sketch">
    <QuadroDoCroqui id={id} valores={valores} geometria={croqui.geometria} cotas={croqui.cotas} foco={foco} escolher={escolher} />
    <ErroProjeto erro={busca.error} />
    {cota ? <form ref={barra} className="mt-2 flex flex-wrap items-end gap-2 rounded-md border border-line bg-panel px-3 py-2" onSubmit={(e) => { e.preventDefault(); aplicar(digitado) }}>
      <Numero nome={cota.nome + (cota.unidade ? " (" + cota.unidade + ")" : "")} valor={digitado}
        mudar={digitar} passo={cota.inteiro ? 1 : "any"} minimo={cota.minimo ?? undefined} maximo={cota.maximo ?? undefined} />
      {!!cota.comerciais.length && <div className="grid gap-1">
        <label htmlFor={lista} className="text-muted">{t("machines.commercialSizes")}</label>
        <select id={lista} className={campo} value="" onChange={(e) => {
          if (e.currentTarget.value) digitar(Number(e.currentTarget.value))
        }}>
          <option value="">{t("machines.select")}</option>
          {cota.comerciais.map((v) => <option key={v} value={v}>{texto(v)} {cota.unidade}</option>)}
        </select>
      </div>}
      <Botao type="submit">{t("machines.applyDimension")}</Botao>
      <Botao disabled={estudo.isPending} onClick={() => estudo.mutate({ medida: cota, dados: entrada })}>{t("machines.findLimit")}</Botao>
      {estudoAtual && estudo.isPending && <p className="w-full text-muted" role="status">{t("machines.studying")}</p>}
      {estudoAtual && <ErroProjeto erro={estudo.error} />}
      {estudoAtual && estudo.data && <div className="w-full space-y-1">
        <p>{estudo.data.texto}</p>
        <div className="flex flex-wrap gap-1">
          {estudo.data.opcoes.map((o) => <Botao key={o.rotulo} title={o.texto}
            onClick={() => { digitar(o.valor); aplicar(o.valor) }}>{o.rotulo} · {texto(o.valor)} {cota.unidade}</Botao>)}
        </div>
      </div>}
      {invalida && <p role="alert" className="w-full text-err">{t("machines.dimensionRange")}</p>}
    </form> : <p className="mt-2 text-[12px] text-muted">{t("machines.sketchHint")}</p>}
    <div className="mt-2 flex flex-wrap items-start gap-2">
      {anterior && <Botao onClick={() => { mudar(anterior); memorizar(null); focar("") }}><Undo2 size={13} /> {t("machines.undoDimension")}</Botao>}
      {fora.length > 0 && <details>
        <summary className="cursor-pointer text-[12px] text-muted">{t("machines.otherDimensions")}</summary>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {fora.map((c) => <Botao key={identidade(c)} aria-pressed={foco === identidade(c)} onClick={() => escolher(c)}><ComIndice texto={t(c.nome)} /> {texto(c.valor)} {c.unidade}</Botao>)}
        </div>
      </details>}
    </div>
  </Caixa>
}

export function Pecas() {
  const { t } = useTranslation()
  const catalogo = useCatalogo()
  const irPara = useEstacao((s) => s.irPara)
  const [edicao, editar] = useState<Pedido | null>(null)
  const [recentes, listar] = useState<string[]>([])
  const id = edicao?.modo
  const modelo = useQuery({
    queryKey: ["caso-maquina", id], enabled: !!id,
    queryFn: () => pedido<Projetos["ModeloMaquina"]>(rota + "/parts/" + encodeURIComponent(id ?? ""), "GET"),
  })
  const entrada = edicao?.entrada ?? {}
  const previa = usePrevia("assistente_cargas", modelo.data ? edicao : null)
  const abrir = (p: Pedido) => {
    if (p.modo === "equilibrio_peca") {
      irPara("assembly")
      return
    }
    editar(p)
    listar((r) => [p.modo, ...r.filter((c) => c !== p.modo)].slice(0, 6))
  }
  const mudar = (v: Entrada) => { if (id) editar({ modo: id, entrada: v }) }
  // A tela de Elementos de máquinas abre um caso direto do índice dela.
  const { caso: pedida, pedir } = usePecaPedida()
  useEffect(() => {
    if (!pedida) return
    editar({ modo: pedida, entrada: {} })
    listar((r) => [pedida, ...r.filter((c) => c !== pedida)].slice(0, 6))
    pedir(null)
  }, [pedida, pedir])
  const r = id && !previa.erro ? previa.resultado : undefined
  const temTabelas = !!modelo.data?.campos.some((c) => c.colunas.length)

  const dadosDaTela = id && modelo.data ? <>
    <Material key={id} campos={modelo.data.campos} entrada={entrada} mudar={mudar} />
    <Campos so="simples" campos={modelo.data.campos} entrada={entrada} mudar={(c, v) => mudar({ ...entrada, [c]: v })} />
    <div className="flex flex-wrap gap-2 px-3 py-2">
      <Botao onClick={() => mudar(padroes(modelo.data.campos))}>{t("machines.resetExample")}</Botao>
      {modelo.data.campos.some((c) => c.chave === "desenho") &&
        <Botao onClick={() => irPara("section")}>{t("machines.drawSection")}</Botao>}
    </div>
  </> : <p className="p-3 text-muted">{t("machines.chooseCase")}</p>

  const abas: AbaDaTela[] = !r ? [] : [
    { id: "resultados", titulo: t("screen.results"), conteudo: <div className="space-y-3">
      <RepassesDaPeca key={id} resultado={r} pendente={previa.pendente} />
      {r.envios.length > 0 && <Caixa nome="machines.useResult">
        <div className="flex flex-wrap gap-2">
          {r.envios.map((e, i) => <Botao key={i} disabled={previa.pendente}
            onClick={() => abrir({ modo: e.destino, entrada: e.valores })}>{e.rotulo}</Botao>)}
        </div>
      </Caixa>}
      <TabelasDoResultado r={r} />
    </div> },
    ...(r.hipoteses.length || r.referencias.length
      ? [{ id: "hipoteses", titulo: t("machines.hypotheses"), conteudo: <Hipoteses r={r} /> }] : []),
  ]

  return <Documentos ferramenta="assistente_cargas" dados={edicao} titulo={modelo.data?.titulo ?? t("machines.parts")}
    pronto={!!previa.resultado && !previa.pendente && !previa.erro} abrir={abrir}>
    {(barra) => <TelaDeCalculo titulo={<h1>{t("machines.parts")}</h1>} dados={dadosDaTela} abas={abas}
      resposta={r && <CartaoDoResultado r={r} desatualizado={previa.pendente} />}
      barra={<>{id && <Botao onClick={() => editar(null)}><ArrowLeft size={14} /> {t("machines.backToCases")}</Botao>}{barra}</>}>
      <div className="space-y-3">
        <ErroProjeto erro={catalogo.error ?? modelo.error} />
        {!catalogo.data && !catalogo.error && <p role="status" className="text-muted">{t("machines.partsLoading")}</p>}
        {!id && catalogo.data && <Painel catalogo={catalogo.data} recentes={recentes} abrir={(modo) => abrir({ modo, entrada: {} })} />}
        {id && modelo.data && <>
          <div>
            <h2 className="font-semibold">{modelo.data.titulo}</h2>
            <p className="text-muted">{modelo.data.descricao}</p>
          </div>
          {previa.pendente && <p role="status" className="text-muted">{t("machines.calculating")}</p>}
          <ErroProjeto erro={previa.erro} />
          {r?.alertas.map((a, i) => <p key={i} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
          <Croqui key={id} id={id} entrada={entrada} modelo={modelo.data} mudar={mudar} />
          {temTabelas && <Campos so="tabelas" campos={modelo.data.campos} entrada={entrada} mudar={(c, v) => mudar({ ...entrada, [c]: v })} />}
          {r && <DesenhoDoResultado r={r} />}
          {modelo.data.formula && <Caixa nome="machines.equation"><div className="overflow-x-auto"><Tex latex={modelo.data.formula} /></div></Caixa>}
        </>}
      </div>
    </TelaDeCalculo>}
  </Documentos>
}
