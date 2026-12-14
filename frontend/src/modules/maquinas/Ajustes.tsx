import { useTranslation } from "react-i18next"
import { useState } from "react"

import { Botao } from "@/components/ui"
import { Grupo, TelaDeCalculo, type AbaDaTela } from "@/modules/plataforma/TelaDeCalculo"
import { ErroProjeto, Escolha, Numero, linhas, objeto } from "@/modules/plataforma/ProjetoUI"

import { Campos, Documentos, EditarTabela, texto, useCatalogo, usePrevia, type Catalogo, type Coluna, type Entrada, type Pedido } from "./comum"
import { CartaoDoResultado, DesenhoDoResultado, Hipoteses, TabelasDoResultado } from "./Resultados"

type Modo = "ajuste" | "aperto" | "escolher" | "cadeia"
const modos: [Modo, string][] = [
  ["ajuste", "machines.fit"], ["aperto", "machines.pressFit"], ["escolher", "machines.chooseFit"], ["cadeia", "machines.stack"],
]
const padrao = { diametro: 50, furo: "H7", eixo: "g6" }
const numero = (v: unknown) => typeof v === "number" ? v : null
const classe = /^(\D+)(\d+)$/

function Classes({ nome, letras, graus, valor, mudar }: {
  nome: string; letras: string[]; graus: number[]; valor: string; mudar: (v: string) => void
}) {
  const [, letra = "", grau = ""] = classe.exec(valor) ?? []
  return <>
    <Escolha nome={nome === "furo" ? "machines.holeLetter" : "machines.shaftLetter"} valor={letra} mudar={(v) => mudar(v + grau)} opcoes={letras.map((l) => [l, l])} />
    <Escolha nome={nome === "furo" ? "machines.holeGrade" : "machines.shaftGrade"} valor={grau} mudar={(v) => mudar(letra + v)}
      opcoes={graus.map((g) => [String(g), "IT" + g])} />
  </>
}

function colunasDaCadeia(catalogo: Catalogo): Coluna[] {
  const c = { ajuda: "", unidade: "", opcoes: [], opcional: false }
  return [
    { ...c, chave: "nome", rotulo: "machines.link", padrao: "" },
    { ...c, chave: "sentido", rotulo: "machines.direction", padrao: catalogo.sentidos[1], opcoes: catalogo.sentidos },
    { ...c, chave: "nominal", rotulo: "machines.nominal", padrao: 0, unidade: "mm" },
    { ...c, chave: "classe", rotulo: "machines.isoClass", padrao: "", ajuda: "machines.isoClassHelp" },
    { ...c, chave: "inferior", rotulo: "machines.lowerDeviation", padrao: null, opcional: true, unidade: "mm" },
    { ...c, chave: "superior", rotulo: "machines.upperDeviation", padrao: null, opcional: true, unidade: "mm" },
  ]
}

export function Ajustes() {
  const { t } = useTranslation()
  const catalogo = useCatalogo()
  const [modo, setModo] = useState<Modo>("ajuste")
  const [ajuste, setAjuste] = useState<Entrada>(padrao)
  const [cadeia, setCadeia] = useState<Entrada>({})
  const dados = catalogo.data
  const elos = cadeia.elos === undefined ? dados?.cadeia ?? [] : linhas(cadeia.elos)
  const ped: Pedido | null = dados ? {
    modo, entrada: modo === "cadeia" ? { ...cadeia, elos } : ajuste,
  } : null
  const previa = usePrevia("ajustes_e_tolerancias", ped)
  const classeFuro = typeof ajuste.furo === "string" ? ajuste.furo : padrao.furo
  const classeEixo = typeof ajuste.eixo === "string" ? ajuste.eixo : padrao.eixo
  const alterar = (c: string, v: unknown) => setAjuste((a) => ({ ...a, [c]: v }))
  const mudarElo = (c: string, v: unknown) => setCadeia((a) => ({ ...a, [c]: v }))
  const selecionar = (valor: string) => {
    const [furo, eixo] = valor.split("/")
    if (furo && eixo) setAjuste((a) => ({ ...a, furo, eixo }))
  }
  const abrir = (p: Pedido) => {
    const nova = modos.find(([m]) => m === p.modo)?.[0]
    if (!nova) return
    setModo(nova)
    if (nova === "cadeia") setCadeia(p.entrada ?? {})
    else setAjuste({ ...padrao, ...p.entrada })
  }
  const r = previa.resultado
  const atual = !previa.erro ? r : undefined
  const comAperto = modo === "aperto" || modo === "escolher" && ajuste.avaliar_aperto === true

  const dadosDaTela = !dados ? null : modo === "cadeia" ? <Grupo titulo={t("machines.stackLinks")}>
    <Numero nome="machines.minimumRequired" valor={numero(cadeia.minima)} mudar={(v) => mudarElo("minima", v)} />
    <Numero nome="machines.maximumRequired" valor={numero(cadeia.maxima)} mudar={(v) => mudarElo("maxima", v)} />
    <div className="mt-2"><Botao onClick={() => setCadeia({})}>{t("machines.resetExample")}</Botao></div>
  </Grupo> : <>
    <Grupo titulo={t("machines.holeShaft")}>
      <Numero nome="machines.nominalDiameter" valor={numero(ajuste.diametro)} mudar={(v) => alterar("diametro", v)} minimo={0} maximo={500} />
      <Classes nome="furo" letras={dados.furo} graus={dados.graus} valor={classeFuro} mudar={(v) => alterar("furo", v)} />
      <Classes nome="eixo" letras={dados.eixo} graus={dados.graus} valor={classeEixo} mudar={(v) => alterar("eixo", v)} />
      <Escolha nome="machines.recommendedFit" valor={classeFuro + "/" + classeEixo in dados.recomendados ? classeFuro + "/" + classeEixo : ""}
        mudar={selecionar} opcoes={[["", t("machines.select")], ...Object.entries(dados.recomendados).map(([c, uso]): [string, string] => [c, c + " · " + uso])]} />
      {modo === "escolher" && <label className="flex items-center gap-2 py-1">
        <input type="checkbox" checked={ajuste.avaliar_aperto === true} onChange={(e) => alterar("avaliar_aperto", e.currentTarget.checked)} />
        {t("machines.includePress")}
      </label>}
    </Grupo>
    {comAperto && <Campos so="simples" campos={dados.aperto} entrada={objeto(ajuste.aperto)}
      mudar={(c, v) => alterar("aperto", { ...objeto(ajuste.aperto), [c]: v })} />}
  </>

  const detalhes = !atual ? null : modo === "cadeia" ? <div className="space-y-1 text-muted">
    {atual.dados.pior_atende != null && <p>{t("machines.worstPass")} {texto(atual.dados.pior_atende)}</p>}
    {atual.dados.estatistico_atende != null && <p>{t("machines.statPass")} {texto(atual.dados.estatistico_atende)}</p>}
    {typeof atual.dados.fora_abaixo === "number" && <p>{t("machines.belowMinimum")} {texto(100 * atual.dados.fora_abaixo)}%</p>}
    {typeof atual.dados.fora_acima === "number" && <p>{t("machines.aboveMaximum")} {texto(100 * atual.dados.fora_acima)}%</p>}
  </div> : <div className="space-y-1 text-muted">
    <p>{texto(atual.dados.sistema)} · {texto(atual.dados.tipo)}</p>
    <p>{t("machines.nominalRange")} {texto(atual.dados.faixa_inferior)} {t("machines.to")} {texto(atual.dados.faixa_superior)} mm</p>
    {typeof atual.dados.melhor === "string" && <p>{t("machines.lightestFit")} <strong>{atual.dados.melhor}</strong></p>}
  </div>

  const abas: AbaDaTela[] = !atual ? [] : [
    { id: "resultados", titulo: t("screen.results"), conteudo:
      <TabelasDoResultado r={atual} escolher={(c) => { selecionar(c); setModo("ajuste") }} detalhes={detalhes} /> },
    ...(atual.hipoteses.length || atual.referencias.length
      ? [{ id: "hipoteses", titulo: t("machines.hypotheses"), conteudo: <Hipoteses r={atual} /> }] : []),
  ]

  return <Documentos ferramenta="ajustes_e_tolerancias" dados={ped} titulo={r?.titulo ?? t("machines.fits")}
    pronto={!!r && !previa.pendente && !previa.erro} abrir={abrir}>
    {(barra) => <TelaDeCalculo titulo={<h1>{t("machines.fits")}</h1>} barra={barra} dados={dadosDaTela} abas={abas}
      resposta={atual && <CartaoDoResultado r={atual} desatualizado={previa.pendente} />}>
      <div className="space-y-3">
        <ErroProjeto erro={catalogo.error} />
        {!dados && !catalogo.error && <p role="status" className="text-muted">{t("machines.fitsLoading")}</p>}
        <nav className="flex flex-wrap gap-1" aria-label={t("machines.fitOperations")}>
          {modos.map(([id, nome]) => <Botao key={id} aria-pressed={modo === id} variante={modo === id ? "primario" : undefined}
            onClick={() => setModo(id)}>{t(nome)}</Botao>)}
        </nav>
        {previa.pendente && <p role="status" className="text-muted">{t("machines.calculating")}</p>}
        <ErroProjeto erro={previa.erro} />
        {atual?.alertas.map((a, i) => <p key={i} className="rounded border border-warn/50 p-2 text-warn">{a}</p>)}
        {dados && modo === "cadeia" &&
          <EditarTabela colunas={colunasDaCadeia(dados)} valores={elos} mudar={(v) => mudarElo("elos", v)} adicionar={t("machines.addLink")} limite={40} />}
        {atual && <DesenhoDoResultado r={atual} />}
      </div>
    </TelaDeCalculo>}
  </Documentos>
}
