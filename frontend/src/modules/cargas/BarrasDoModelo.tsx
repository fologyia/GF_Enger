import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { campo, objeto } from "@/modules/plataforma/ProjetoUI"

import type { Catalogo, Entrada } from "./Edicao"

const POR_PAGINA = 50

/** As barras do esqueleto na conta do vento: tirar uma, trocar o perfil, a medida ou a direção da alma. */
export function BarrasDoModelo({ barras, ajustes, mudar, catalogo, formulario, sujo, pendente }: {
  barras: Entrada[]; ajustes: Entrada; mudar: (ajustes: Entrada) => void; catalogo: Catalogo
  formulario: string; sujo: boolean; pendente: boolean
}) {
  const { t, i18n } = useTranslation()
  const lista = useId()
  const [busca, setBusca] = useState("")
  const [pagina, setPagina] = useState(0)
  const [soMudadas, setSoMudadas] = useState(false)
  const numero = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const mudadas = barras.filter((b) => ajustes[String(b.nome)])
  const termo = busca.trim().toLowerCase()
  const achadas = (soMudadas ? mudadas : barras)
    .filter((b) => `${b.nome} ${b.perfil_do_modelo} ${b.perfil}`.toLowerCase().includes(termo))
  const paginas = Math.max(1, Math.ceil(achadas.length / POR_PAGINA))
  const ativa = Math.min(pagina, paginas - 1)
  const editar = (nome: string, novo: Entrada) => {
    const { [nome]: atual, ...resto } = ajustes
    const junto = Object.fromEntries(Object.entries({ ...objeto(atual), ...novo })
      .filter(([k, v]) => k === "usar" ? v === false : v !== "" && v != null))
    mudar(Object.keys(junto).length ? { ...resto, [nome]: junto } : resto)
  }
  const colunas = ["use", "member", "length", "profile", "larger", "smaller", "web", ""]

  return <fieldset disabled={pendente} className="space-y-3">
    <p className="max-w-[110ch] text-muted">{t("loads.openWind.about.model")}</p>
    <div className="flex flex-wrap items-center gap-3">
      <input type="search" className={campo + " !w-64"} value={busca} placeholder={t("loads.openWind.bars.search")}
        aria-label={t("loads.openWind.bars.search")} onChange={(e) => { setBusca(e.currentTarget.value); setPagina(0) }} />
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={soMudadas} onChange={(e) => { setSoMudadas(e.currentTarget.checked); setPagina(0) }} />
        {t("loads.openWind.bars.onlyChanged")}
      </label>
      <span role="status" className="text-muted">{t("loads.openWind.bars.count", { mudadas: mudadas.length, total: barras.length })}</span>
      <Botao type="submit" form={formulario} variante="primario" disabled={!sujo}>{t("loads.openWind.bars.recalculate")}</Botao>
      <Botao disabled={!Object.keys(ajustes).length} onClick={() => mudar({})}>{t("loads.openWind.bars.resetAll")}</Botao>
    </div>
    <datalist id={lista}>{(catalogo.opcoes.perfis_barras ?? []).map((p) => <option key={p} value={p} />)}</datalist>
    {!achadas.length ? <p className="text-muted">{t("loads.openWind.bars.none")}</p> : <div className="overflow-x-auto">
      <table className="w-full min-w-[60rem] text-left">
        <thead><tr>{colunas.map((c) => <th key={c} scope="col" className="px-2 py-1 font-medium text-muted">
          {c && t(`loads.openWind.bars.${c}`)}</th>)}</tr></thead>
        <tbody>{achadas.slice(ativa * POR_PAGINA, (ativa + 1) * POR_PAGINA).map((b) => {
          const nome = String(b.nome)
          const ajuste = objeto(ajustes[nome])
          const usar = ajuste.usar !== false
          const perfil = String(ajuste.perfil ?? "")
          const rotulo = (coluna: string) => `${t(`loads.openWind.bars.${coluna}`)}: ${nome}`
          // Com outro perfil, as medidas saem do catálogo e só chegam com a conta.
          const medida = (chave: "maior_m" | "menor_m") => {
            const m = perfil ? (b.perfil === perfil ? b[chave] : null) : ajuste[chave] ?? b[`${chave}_do_modelo`]
            return m == null ? "" : String(Math.round(Number(m) * 1e4) / 10)
          }
          return <tr key={nome} className={"border-t border-line" + (ajustes[nome] ? " bg-accent-soft" : "")}>
            <td className="px-2 py-1"><input type="checkbox" checked={usar} aria-label={rotulo("use")}
              onChange={(e) => editar(nome, { usar: e.currentTarget.checked })} /></td>
            <th scope="row" className={"px-2 py-1 font-normal" + (usar ? "" : " text-muted line-through")}>{nome}</th>
            <td className="px-2 py-1 tabular-nums">{numero.format(Number(b.comprimento_m))}</td>
            <td className="px-2 py-1"><Celula rotulo={rotulo("profile")} valor={perfil} lista={lista} desligada={!usar}
              dica={String(b.perfil_do_modelo || t("loads.openWind.bars.fromModel"))}
              aceitar={(v) => editar(nome, v ? { perfil: v, maior_m: null, menor_m: null } : { perfil: "" })} /></td>
            {(["maior_m", "menor_m"] as const).map((chave) => <td key={chave} className="w-28 px-2 py-1">
              <Celula rotulo={rotulo(chave === "maior_m" ? "larger" : "smaller")} valor={medida(chave)} numero
                desligada={!usar || Boolean(perfil)}
                aceitar={(v) => editar(nome, { [chave]: Number(v) > 0 ? Number(v) / 1000 : null })} />
            </td>)}
            <td className="px-2 py-1"><select className={campo + " !w-44"} aria-label={rotulo("web")} disabled={!usar}
              value={String(ajuste.alma ?? "")} onChange={(e) => editar(nome, { alma: e.currentTarget.value })}>
              {(catalogo.opcoes.alma ?? [""]).map((a) => <option key={a} value={a}>{a === ""
                ? t("loads.openWind.bars.webModel", { eixo: b.alma_do_modelo === "livre" ? t("loads.openWind.bars.webFree")
                  : b.alma_do_modelo || t("loads.openWind.bars.webInclined") })
                : a === "livre" ? t("loads.openWind.bars.webFree") : a}</option>)}
            </select></td>
            <td className="px-2 py-1">{Boolean(ajustes[nome]) && <Botao className="whitespace-nowrap" aria-label={`${t("loads.openWind.bars.reset")}: ${nome}`}
              onClick={() => mudar(Object.fromEntries(Object.entries(ajustes).filter(([k]) => k !== nome)))}>
              {t("loads.openWind.bars.reset")}</Botao>}</td>
          </tr>
        })}</tbody>
      </table>
    </div>}
    {paginas > 1 && <nav className="flex items-center gap-2" aria-label={t("loads.openWind.pagination")}>
      <Botao disabled={ativa === 0} onClick={() => setPagina(ativa - 1)}>{t("loads.openWind.previous")}</Botao>
      <span>{t("loads.openWind.page", { atual: ativa + 1, total: paginas })}</span>
      <Botao disabled={ativa === paginas - 1} onClick={() => setPagina(ativa + 1)}>{t("loads.openWind.next")}</Botao>
    </nav>}
  </fieldset>
}

/** Guarda o que se digita e só entrega ao sair do campo ou com Enter. */
function Celula({ rotulo, valor, aceitar, dica, lista, numero, desligada }: {
  rotulo: string; valor: string; aceitar: (v: string) => void
  dica?: string; lista?: string; numero?: boolean; desligada: boolean
}) {
  return <input key={valor} className={campo} type={numero ? "number" : "text"} min={numero ? 1 : undefined} step="any"
    aria-label={rotulo} defaultValue={valor} placeholder={dica} list={lista} disabled={desligada}
    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }}
    onBlur={(e) => {
      const novo = e.currentTarget.value.trim()
      if (novo === valor) return
      aceitar(novo)
      // Apagar devolve a medida do modelo; se o valor não mudou, o campo precisa voltar sozinho.
      if (!novo) e.currentTarget.value = valor
    }} />
}
