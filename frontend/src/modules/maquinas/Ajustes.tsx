import { useTranslation } from "react-i18next"
import { useState } from "react"

import { Botao } from "@/components/ui"
import { Caixa, ErroProjeto, Escolha, Numero, PaginaProjeto, linhas, objeto } from "@/modules/plataforma/ProjetoUI"

import { Campos, Documentos, EditarTabela, texto, useCatalogo, usePrevia, type Catalogo, type Coluna, type Entrada, type Pedido } from "./comum"
import { Resultados } from "./Resultados"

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
  return <div className="grid grid-cols-2 gap-2">
    <Escolha nome={nome === "furo" ? "machines.holeLetter" : "machines.shaftLetter"} valor={letra} mudar={(v) => mudar(v + grau)} opcoes={letras.map((l) => [l, l])} />
    <Escolha nome={nome === "furo" ? "machines.holeGrade" : "machines.shaftGrade"} valor={grau} mudar={(v) => mudar(letra + v)}
      opcoes={graus.map((g) => [String(g), "IT" + g])} />
  </div>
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
  return <PaginaProjeto titulo="machines.fits">
    <ErroProjeto erro={catalogo.error} />
    {!dados && !catalogo.error && <p role="status" className="text-muted">{t("machines.fitsLoading")}</p>}
    <Documentos ferramenta="ajustes_e_tolerancias" dados={ped} titulo={r?.titulo ?? t("machines.fits")}
      pronto={!!r && !previa.pendente && !previa.erro} abrir={abrir}>
      <nav className="flex flex-wrap gap-1" aria-label={t("machines.fitOperations")}>
        {modos.map(([id, nome]) => <Botao key={id} aria-pressed={modo === id} variante={modo === id ? "primario" : undefined}
          onClick={() => setModo(id)}>{t(nome)}</Botao>)}
      </nav>
      {dados && <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-3">
          {modo === "cadeia" ? <Caixa nome="machines.stackLinks">
            <EditarTabela colunas={colunasDaCadeia(dados)} valores={elos} mudar={(v) => mudarElo("elos", v)} adicionar={t("machines.addLink")} limite={40} />
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Numero nome="machines.minimumRequired" valor={numero(cadeia.minima)} mudar={(v) => mudarElo("minima", v)} />
              <Numero nome="machines.maximumRequired" valor={numero(cadeia.maxima)} mudar={(v) => mudarElo("maxima", v)} />
            </div>
            <div className="mt-2"><Botao onClick={() => setCadeia({})}>{t("machines.resetExample")}</Botao></div>
          </Caixa> : <>
            <Caixa nome="machines.holeShaft">
              <div className="grid gap-3">
                <Numero nome="machines.nominalDiameter" valor={numero(ajuste.diametro)} mudar={(v) => alterar("diametro", v)} minimo={0} maximo={500} />
                <Classes nome="furo" letras={dados.furo} graus={dados.graus} valor={classeFuro} mudar={(v) => alterar("furo", v)} />
                <Classes nome="eixo" letras={dados.eixo} graus={dados.graus} valor={classeEixo} mudar={(v) => alterar("eixo", v)} />
                <Escolha nome="machines.recommendedFit" valor={classeFuro + "/" + classeEixo in dados.recomendados ? classeFuro + "/" + classeEixo : ""}
                  mudar={selecionar} opcoes={[["", t("machines.select")], ...Object.entries(dados.recomendados).map(([c, uso]): [string, string] => [c, c + " · " + uso])]} />
              </div>
            </Caixa>
            {modo === "escolher" && <label className="flex items-center gap-2">
              <input type="checkbox" checked={ajuste.avaliar_aperto === true} onChange={(e) => alterar("avaliar_aperto", e.currentTarget.checked)} />
              {t("machines.includePress")}
            </label>}
            {(modo === "aperto" || modo === "escolher" && ajuste.avaliar_aperto === true) && <Caixa nome="machines.pressData">
              <Campos campos={dados.aperto} entrada={objeto(ajuste.aperto)}
                mudar={(c, v) => alterar("aperto", { ...objeto(ajuste.aperto), [c]: v })} />
            </Caixa>}
          </>}
        </div>
        <div className="min-w-0 space-y-2">
          {previa.pendente && <p role="status" className="text-muted">{t("machines.calculating")}</p>}
          <ErroProjeto erro={previa.erro} />
          {!previa.erro && r && <Resultados r={r} escolher={(c) => { selecionar(c); setModo("ajuste") }} detalhes={
            modo === "cadeia" ? <div className="mt-2 space-y-1 text-muted">
              {r.dados.pior_atende != null && <p>{t("machines.worstPass")} {texto(r.dados.pior_atende)}</p>}
              {r.dados.estatistico_atende != null && <p>{t("machines.statPass")} {texto(r.dados.estatistico_atende)}</p>}
              {typeof r.dados.fora_abaixo === "number" && <p>{t("machines.belowMinimum")} {texto(100 * r.dados.fora_abaixo)}%</p>}
              {typeof r.dados.fora_acima === "number" && <p>{t("machines.aboveMaximum")} {texto(100 * r.dados.fora_acima)}%</p>}
            </div> : <div className="mt-2 space-y-1 text-muted">
              <p>{texto(r.dados.sistema)} · {texto(r.dados.tipo)}</p>
              <p>{t("machines.nominalRange")} {texto(r.dados.faixa_inferior)} {t("machines.to")} {texto(r.dados.faixa_superior)} mm</p>
              {typeof r.dados.melhor === "string" && <p>{t("machines.lightestFit")} <strong>{r.dados.melhor}</strong></p>}
            </div>
          } />}
        </div>
      </div>}
    </Documentos>
  </PaginaProjeto>
}
