import { Plus } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, EntradaDeArquivo, NomeComAjuda } from "@/components/ui"
import { Ajuda } from "@/modules/metalica/comum"
import { Escolha, linhas, Numero, objeto, Texto } from "@/modules/plataforma/ProjetoUI"
import { Grupo } from "@/modules/plataforma/TelaDeCalculo"

export type Entrada = Record<string, unknown>
export type Catalogo = { padrao: Entrada; opcoes: Record<string, string[]>; linhas: Record<string, Entrada> }

type Editor = { dados: Entrada; mudar: (dados: Entrada) => void; catalogo: Catalogo }
const numeros = (valor: unknown) => Array.isArray(valor) ? valor.map(Number) : []
// Uma coluna no painel da direita, várias no centro: quem decide é a largura do lugar.
const colunas = "grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(18rem,100%),1fr))]"
const textos = (valor: unknown) => Array.isArray(valor) ? valor.map(String) : []
const cap = (valor: string) => valor.slice(0, 1).toUpperCase() + valor.slice(1)
const tecnicos = ["id", "atualizado_em", "registro_id", "modelo", "geometria", "escolha", "chapas"]
const numericosNulos = new Set(["s3", "ca", "phi", "periodo_fundamental_s", "afastamento_vizinha_m",
  "razao_aberturas", "ce_da_zona", "cota_do_terreno_m", "de_m", "ate_m"])

/** A ajuda do campo de cargas, se houver: `loads.h.<chave>`. */
function useAjuda(chave: string): string | undefined {
  const { t, i18n } = useTranslation()
  return i18n.exists(`loads.h.${chave}`) ? t(`loads.h.${chave}`) : undefined
}

/** O "?" ao lado do título de um grupo de cargas. */
function AjudaDoGrupo({ chave, titulo }: { chave: string; titulo: string }) {
  const ajuda = useAjuda(chave)
  return ajuda ? <Ajuda texto={ajuda} rotulo={titulo} /> : null
}

function ListaNumerica({ nome, valores, mudar, ajuda }: { nome: string; valores: number[]; mudar: (v: number[]) => void; ajuda?: string }) {
  const [entrada, setEntrada] = useState(valores.join("; "))
  return <Texto nome={nome} ajuda={ajuda} valor={entrada} mudar={(texto) => {
    setEntrada(texto)
    const itens = texto.trim() ? texto.split(/[;\s]+/).filter(Boolean).map((v) => Number(v.replace(",", "."))) : []
    mudar(itens)
  }} />
}

function Campo({ chave, valor, padrao, catalogo, set }: {
  chave: string; valor: unknown; padrao?: unknown; catalogo: Catalogo; set: (v: unknown) => void
}) {
  const { t } = useTranslation()
  const nome = t(`loads.field.${chave}`, { defaultValue: cap(chave.replaceAll("_", " ")) })
  const ajuda = useAjuda(chave)
  const opcoes = catalogo.opcoes[chave]
  if (typeof valor === "boolean") {
    return <label className="flex items-center gap-2 self-center">
      <input type="checkbox" checked={valor} onChange={(e) => set(e.currentTarget.checked)}
        aria-description={ajuda?.replaceAll("**", "")} /><NomeComAjuda titulo={nome} ajuda={ajuda} />
    </label>
  }
  if ((Array.isArray(valor) && opcoes) || chave === "direcoes") {
    const valores = textos(valor)
    const lista = opcoes ?? ["0", "45", "90", "135", "180", "225", "270", "315"]
    return <fieldset className="flex flex-wrap gap-2">
      <legend className="text-muted"><NomeComAjuda titulo={nome} ajuda={ajuda} /></legend>
      {lista.map((o) => <label key={o} className="flex items-center gap-1">
        <input type="checkbox" checked={valores.includes(o)} onChange={(e) => {
          const proximos = e.currentTarget.checked ? [...valores, o] : valores.filter((v) => v !== o)
          set(chave === "direcoes" ? proximos.map(Number) : proximos)
        }} />{o}
      </label>)}
    </fieldset>
  }
  if (opcoes && chave !== "codigo") {
    return <Escolha nome={nome} ajuda={ajuda} valor={String(valor ?? "")} mudar={set} opcoes={opcoes.map((o) => [
      o, t(`loads.option.${o}`, { defaultValue: o || t("loads.auto") }),
    ])} />
  }
  if (Array.isArray(valor) || Array.isArray(padrao) || ["cpis_informados", "ponto_2", "direcao_maior"].includes(chave)) {
    return <ListaNumerica nome={nome} ajuda={ajuda} valores={numeros(valor)} mudar={(v) => set(v.length ? v : null)} />
  }
  if (typeof valor === "number" || typeof padrao === "number" || numericosNulos.has(chave)) {
    return <Numero nome={nome} ajuda={ajuda} valor={typeof valor === "number" ? valor : null} mudar={set} />
  }
  return <Texto nome={nome} ajuda={ajuda} valor={String(valor ?? "")} mudar={set} />
}

function Campos({ dados, mudar, catalogo, chaves, padrao }: Editor & { chaves?: string[]; padrao?: Entrada }) {
  return <div className={colunas}>
    {(chaves ?? Object.keys(dados)).map((chave) => <Campo key={chave} chave={chave} valor={dados[chave]}
      catalogo={catalogo} padrao={padrao?.[chave]} set={(valor) => mudar({ ...dados, [chave]: valor })} />)}
  </div>
}

function Lista({ nome, dados, mudar, catalogo, chaves, extras, podeRemover }: Editor & {
  nome: string; chaves?: string[]; extras?: (item: Entrada, set: (item: Entrada) => void) => React.ReactNode
  podeRemover?: (item: Entrada) => boolean
}) {
  const { t } = useTranslation()
  const itens = linhas(dados[nome])
  const set = (proximos: Entrada[]) => mudar({ ...dados, [nome]: proximos })
  const padrao = catalogo.linhas[nome] ?? {}
  const [codigo, setCodigo] = useState("PE")
  const campos = chaves ?? Object.keys(padrao).filter((k) => !tecnicos.includes(k))
  return <Grupo titulo={t(`loads.field.${nome}`)} ajuda={<AjudaDoGrupo chave={nome} titulo={t(`loads.field.${nome}`)} />}>
    <div className="space-y-2">
      {itens.map((item, i) => {
        const editar = (novo: Entrada) => set(itens.map((x, j) => i === j ? novo : x))
        return <details key={String(item.id ?? i)} className="rounded border border-line p-2" open>
          <summary className="cursor-pointer font-medium">{String(item.nome ?? item.codigo ?? i + 1)}</summary>
          <div className="grid gap-2 pt-2">
            <Campos dados={item} mudar={editar} catalogo={catalogo} chaves={campos} padrao={padrao} />
            {extras?.(item, editar)}
            <div><Botao disabled={podeRemover ? !podeRemover(item) : false}
              onClick={() => set(itens.filter((_, j) => i !== j))}>{t("loads.remove")}</Botao></div>
          </div>
        </details>
      })}
      {nome === "acoes" && <Escolha nome="loads.actionToAdd" ajuda={t("loads.actionToAddHelp")} valor={codigo} mudar={setCodigo}
        opcoes={[...(catalogo.opcoes.codigo ?? []), ""].map((c) => [c, c || t("loads.customAction")])} />}
      <Botao disabled={nome === "acoes" && Boolean(codigo) && itens.some((item) => item.codigo === codigo)}
        onClick={() => {
        const novo = structuredClone(catalogo.linhas[`acao_${codigo}`] && nome === "acoes"
          ? catalogo.linhas[`acao_${codigo}`] ?? padrao : padrao)
        if (nome === "acoes" && !codigo) Object.assign(novo, { codigo: "", nome: "" })
        if ("id" in novo) novo.id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join("-")
        set([...itens, novo])
      }}><Plus size={13} aria-hidden />{t([`loads.addOne.${nome}`, "loads.add"], { nome: t(`loads.field.${nome}`) })}</Botao>
    </div>
  </Grupo>
}

function Subgrupo({ nome, dados, mudar, catalogo, children }: Editor & {
  nome: string; children?: (e: Editor) => React.ReactNode
}) {
  const { t } = useTranslation()
  const sub = { dados: objeto(dados[nome]), mudar: (d: Entrada) => mudar({ ...dados, [nome]: d }), catalogo }
  return <Grupo titulo={t(`loads.field.${nome}`)} ajuda={<AjudaDoGrupo chave={nome} titulo={t(`loads.field.${nome}`)} />}>{children ? children(sub) : <Campos {...sub} />}</Grupo>
}

function Bloco({ nome, children }: { nome: string; children: React.ReactNode }) {
  const { t } = useTranslation()
  return <Grupo titulo={t(nome)}>{children}</Grupo>
}

export function Esqueleto({ upload, ...props }: Editor & { upload: (arquivo: File, chave: string) => void }) {
  const { dados, mudar, catalogo } = props
  const escolha = objeto(dados.escolha)
  const chapas = objeto(escolha.chapas)
  return <>
    <Bloco nome="loads.general">
      <Campos {...props} chaves={["metodo"]} />
      {dados.metodo === "modelo" && <>
        <Importador arquivo={dados.modelo} carregar={(a) => upload(a, "modelo")} />
        <Campos {...props} chaves={["eixo_vertical"]} />
      </>}
      {dados.metodo !== "modelo" &&
        <Campos {...props} chaves={["eixos_x_m", "eixos_y_m", "guarda_corpo_kN_m", "acrescimo_ligacoes_pct", "temperatura"]} />}
    </Bloco>
    {dados.metodo === "modelo" ? <>
      <Subgrupo {...props} nome="escolha">{(sub) => <div className="space-y-2">
        <Campos {...sub} dados={{ peso: catalogo.opcoes.peso?.[0], so_no_trecho: true, tirar_a_grade: true,
          acrescimo_ligacoes_pct: 7, temperatura: false, ...sub.dados }}
          chaves={["peso", "so_no_trecho", "tirar_a_grade", "acrescimo_ligacoes_pct", "temperatura"]} />
        {Object.entries(chapas).map(([nome, dado]) => <details key={nome}>
          <summary>{nome}</summary>
          <Campos catalogo={catalogo} dados={objeto(dado)} mudar={(linha) => mudar({ ...dados,
            escolha: { ...escolha, chapas: { ...chapas, [nome]: linha } },
          })} />
        </details>)}
      </div>}</Subgrupo>
      <Subgrupo {...props} nome="guarda_do_modelo">{(sub) => <>
        <Campos {...sub} chaves={["peso_kN_m", "altura_m", "phi", "acesso_pelas_longarinas", "guarda_corpo_nos_lances"]} />
        <Lista {...sub} nome="a_mao" />
        <div className="grid gap-1 py-2">
          {linhas(dados.bordas_modelo).map((borda) => <label key={String(borda.id)} className="flex items-center gap-2">
            <input type="checkbox" disabled={!borda.viga || Boolean(borda.a_mao)}
              checked={Boolean(objeto(sub.dados.trocados)[String(borda.chave)] ?? borda.usado)}
              onChange={(e) => sub.mudar({ ...sub.dados, trocados: {
                ...objeto(sub.dados.trocados), [String(borda.chave)]: e.currentTarget.checked,
              } })} />
            {String(borda.id)} · {String(borda.viga || "—")} · {Number(borda.comprimento_m).toFixed(2)} m · {String(borda.situacao)}
          </label>)}
        </div>
      </>}</Subgrupo>
    </> : <>
      {["niveis", "escadas", "equipamentos", "cargas_lineares"].map((nome) => <Lista key={nome} {...props} nome={nome} />)}
    </>}
  </>
}

export function VentoAberto({ upload, ...props }: Editor & { upload: (arquivo: File, chave: string) => void }) {
  const { t } = useTranslation()
  const { dados, mudar, catalogo } = props
  const grade = dados.metodo === "grade"
  const ident = objeto(dados.identificacao)
  const origem = String(dados.origem_barras || (dados.modelo && !linhas(dados.barras).length ? "modelo" : "digitadas"))
  const modelo = origem === "modelo"
  const formaPerfil: [string, string][] = [["", t("loads.openWind.manualSize")],
    ...(catalogo.opcoes.perfis_vento ?? []).map((p): [string, string] => [p, p])]
  const geometria = {
    dados: objeto(dados.geometria), catalogo, padrao: objeto(catalogo.padrao.geometria),
    mudar: (geometria: Entrada) => mudar({ ...dados, geometria }),
  }
  return <>
    <Bloco nome="loads.general">
      <Escolha nome="loads.openWind.method" ajuda={t("loads.openWind.h.method")} valor={String(dados.metodo)} mudar={(metodo) => mudar({ ...dados, metodo })}
        opcoes={["grade", "barras"].map((m) => [m, t(`loads.openWind.method.${m}`)])} />
      <details className="rounded border border-line px-2 py-1.5">
        <summary className="cursor-pointer font-medium">{t("loads.openWind.scope")}</summary>
        <ul className="list-disc space-y-1.5 py-2 pl-4 text-muted">
          {[grade ? "scopeGrade" : "scopeMembers", "scopeDynamic", "scopeCover", "scopeRound", "scopeCombinations"].map((item) =>
            <li key={item}>{t(`loads.openWind.${item}`)}</li>)}
        </ul>
      </details>
    </Bloco>
    <Grupo titulo={t("loads.openWind.identification")} fechado resumo={String(ident.tag || ident.obra || "")}>
      {["obra", "tag", "responsavel", "data_do_calculo"].map((chave) => <Texto key={chave}
        nome={`loads.openWind.field.${chave}`} tipo={chave === "data_do_calculo" ? "date" : "text"}
        valor={String(ident[chave] ?? "")} mudar={(valor) => mudar({ ...dados, identificacao: { ...ident, [chave]: valor } })} />)}
    </Grupo>
    {grade ? <>
      <Grupo titulo={t("loads.openWind.structure")}>
        {["perfil_pilares", "perfil_vigas"].map((chave) => <Escolha key={chave}
          nome={`loads.openWind.field.${chave}`} ajuda={t(`loads.openWind.h.${chave}`)} valor={String(dados[chave] ?? "")} opcoes={formaPerfil}
          mudar={(valor) => mudar({ ...dados, [chave]: valor })} />)}
        <Campos {...geometria}
          chaves={["comprimento_x_m", "largura_y_m", "vaos_x", "vaos_y", "cotas_m",
            ...(!dados.perfil_pilares ? ["largura_pilar_m"] : []), ...(!dados.perfil_vigas ? ["altura_viga_m"] : []),
            "guarda_corpo", ...(geometria.dados.guarda_corpo ? ["altura_guarda_corpo_m", "indice_guarda_corpo"] : [])]} />
      </Grupo>
      <Grupo titulo={t("loads.openWind.bracing")} fechado>
        {["x", "y"].map((eixo) => <fieldset key={eixo} className="space-y-2">
          <legend className="font-medium">{t("loads.openWind.axis", { eixo: eixo.toUpperCase() })}</legend>
          <Campos {...geometria}
            chaves={["largura_diagonal", "diagonais_por_painel", "meio_painel", "paineis_contraventados", "linhas_contraventadas"]
              .map((campo) => campo === "largura_diagonal" ? `${campo}_${eixo}_m` : `${campo}_${eixo}`)} />
        </fieldset>)}
      </Grupo>
      <Lista {...geometria} nome="equipamentos" />
    </> : <>
      <Bloco nome="loads.modelOptions">
        <Escolha nome="loads.openWind.source" ajuda={t("loads.openWind.h.source")} valor={origem}
          opcoes={["digitadas", "modelo"].map((o) => [o, t(`loads.openWind.source.${o}`)])}
          mudar={(origem_barras) => mudar({ ...dados, origem_barras })} />
        {modelo ? <>
          <Importador arquivo={dados.modelo} carregar={(a) => upload(a, "modelo")} />
          <Campos {...props} chaves={["eixo_vertical", "incluir_guarda_modelo"]} />
          {Boolean(dados.modelo) && <p className="text-muted">{t("loads.openWind.bars.where")}</p>}
        </> : <Escolha nome="loads.openWind.outputAxis" valor={String(dados.eixo_vertical ?? "Y")}
          opcoes={["Y", "Z"].map((e) => [e, e])} mudar={(eixo_vertical) => mudar({ ...dados, eixo_vertical })} />}
      </Bloco>
      {(!modelo || linhas(dados.elementos).length > 0) && <p className="px-3 py-2 text-muted">{t("loads.openWind.coordinates")}</p>}
      {!modelo && <Lista {...props} nome="barras" />}
      <Lista {...props} nome="elementos" />
      <Bloco nome="loads.openWind.directions">
        <Campos {...props} chaves={["direcoes", "cota_do_terreno_m", "protecao"]} />
      </Bloco>
    </>}
    <Subgrupo {...props} nome="vento">{(sub) => <Campos {...sub} padrao={objeto(catalogo.padrao.vento)} />}</Subgrupo>
  </>
}

export function Edificacao(props: Editor) {
  const casos = textos(props.dados.opcoes_portico)
  return <>
    <Bloco nome="loads.site">
      <Campos {...props} chaves={["v0_m_s", "s1", "categoria", "grupo_s3", "s3", "classe", "referencia_altura", "vedacoes_com_092"]} />
    </Bloco>
    <Bloco nome="loads.building">
      <Campos {...props} chaves={["comprimento_a_m", "largura_b_m", "altura_h_m", "cobertura", "theta_graus",
        "espacamento_porticos_m", "beiral_m", "periodo_fundamental_s"]} />
    </Bloco>
    <Bloco nome="loads.environment">
      <Campos {...props} chaves={["cenario_permeabilidade", "cpis_informados", "alta_turbulencia",
        "altura_media_vizinhanca_m", "extensao_vizinhanca_m", "com_vizinhanca", "afastamento_vizinha_m", "ct_atrito"]} />
      <Subgrupo {...props} nome="abertura" />
    </Bloco>
    <Subgrupo {...props} nome="portico">{(sub) => <>
      {!!casos.length && <Campos {...props} chaves={["caso_portico"]}
        catalogo={{ ...props.catalogo, opcoes: { ...props.catalogo.opcoes, caso_portico: ["", ...casos] } }} />}
      <Campos {...sub} chaves={["bases_engastadas"]} />
      <Subgrupo {...sub} nome="pilar" />
      <Subgrupo {...sub} nome="rafter" />
    </>}</Subgrupo>
  </>
}

export function PlanoOpcoes({ upload, ...props }: Editor & { upload: (arquivo: File, chave: string) => void }) {
  return <Bloco nome="loads.general">
    <Campos {...props} chaves={["estados", "sistema", "eixos", "temperatura_referencia", "anglo",
      "incluir_sobrecarga_base", "incluir_temperatura_anglo"]} />
    <Importador arquivo={props.dados.geometria} carregar={(a) => upload(a, "geometria")} />
    <Campos {...props} chaves={["eixo_vertical"]} />
  </Bloco>
}

export function PlanoAcoes(props: Editor) {
  return <>
    <Subgrupo {...props} nome="plano">{(sub) => <>
      <Campos {...sub} chaves={["fator_peso_proprio"]} />
      <Lista {...sub} nome="acoes"
        extras={(item, set) => <Lista dados={item} mudar={set} catalogo={props.catalogo} nome="cargas" />} />
    </>}</Subgrupo>
  </>
}

export function Casos(props: Editor) {
  const { t } = useTranslation()
  const casos = linhas(props.dados.casos_carga)
  return <>
    <Lista {...props} nome="casos_carga"
      podeRemover={(caso) => linhas(props.dados.combinacoes_carga).every(
        (comb) => !Number(objeto(comb.fatores)[String(caso.id)] ?? 0),
      )}
      chaves={["nome", "codigo", "condicao", "natureza", "tag", "origem", "referencia", "observacoes", "ativo"]}
      extras={(item, set) => <Campos dados={objeto(item.cargas)} catalogo={props.catalogo}
        mudar={(cargas) => set({ ...item, cargas })} />} />
    <Lista {...props} nome="combinacoes_carga" chaves={["nome", "tipo", "descricao", "ativo"]} extras={(item, set) =>
      <div className={colunas}>{casos.map((c) => <Numero key={String(c.id)}
        nome={t("loads.factor", { caso: String(c.nome) })} valor={Number(objeto(item.fatores)[String(c.id)] ?? 0)}
        mudar={(valor) => set({ ...item, fatores: { ...objeto(item.fatores), [String(c.id)]: valor ?? 0 } })} />)}</div>
    } />
  </>
}

export function CasosOpcoes(props: Editor) {
  return <Bloco nome="loads.general"><Campos {...props} chaves={["com_casos_isolados"]} /></Bloco>
}

function Importador({ arquivo, carregar }: { arquivo: unknown; carregar: (a: File) => void }) {
  const { t } = useTranslation()
  return <div className="grid max-w-sm gap-1">
    <span>{t("loads.importModel")}</span>
    <EntradaDeArquivo rotulo={t("loads.importModel")} accept=".csv,.xlsx,.txt,.tsv" onChange={(e) => {
      const a = e.currentTarget.files?.[0]
      if (a) carregar(a)
      e.currentTarget.value = ""
    }} />
    {Boolean(arquivo) && <span role="status" className="text-ok">
      {t("loads.modelLoaded", { arquivo: String(objeto(arquivo).arquivo ?? "") })}</span>}
  </div>
}
