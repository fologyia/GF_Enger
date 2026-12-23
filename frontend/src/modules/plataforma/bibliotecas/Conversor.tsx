import { useQuery } from "@tanstack/react-query"
import { ArrowLeftRight } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { idiomaAtual } from "@/idioma"

import { Quadro } from "../MolduraDoProjeto"
import { ErroProjeto, Escolha, EsperaProjeto, Numero } from "../ProjetoUI"
import { pedido, type Projetos } from "../projeto-consultas"
import { caminhoBiblioteca, opcoes, useUnidades } from "./consultas"
import { MolduraDaBiblioteca, Pilulas } from "./Moldura"

export function CentroDoConversor() {
  const categorias = useUnidades()
  return <MolduraDaBiblioteca titulo="library.converter" ajuda="libraryPage.converterHelp">
    {categorias.data?.length ? <Conversor categorias={categorias.data} /> : <EsperaProjeto erro={categorias.error} />}
  </MolduraDaBiblioteca>
}

const formatar = (valor: number) => new Intl.NumberFormat(idiomaAtual(), { maximumSignificantDigits: 8 }).format(valor)

function Conversor({ categorias }: { categorias: Projetos["CategoriaDeUnidade"][] }) {
  const { t } = useTranslation()
  const inicial = categorias[0]!
  const [categoria, setCategoria] = useState(inicial)
  const [origem, setOrigem] = useState(inicial.padrao[0])
  const [destino, setDestino] = useState(inicial.padrao[1])
  const [valor, setValor] = useState<number | null>(1)
  const resposta = useQuery({
    queryKey: ["conversao", categoria.id, origem, destino, valor],
    enabled: valor !== null && Number.isFinite(valor),
    queryFn: () => pedido<Projetos["ConversaoDeUnidade"]>(caminhoBiblioteca("units/convert"), "POST", {
      categoria: categoria.id, origem, destino, valor,
    }),
  })
  return <>
    <Pilulas nome={t("library.quantity")} valor={categoria.id} opcoes={categorias.map((c) => [c.id, t(`library.unit.${c.id}`, { defaultValue: c.id })])} mudar={(id) => {
      const nova = categorias.find((c) => c.id === id)!
      setCategoria(nova); setOrigem(nova.padrao[0]); setDestino(nova.padrao[1])
    }} />
    <div className="grid max-w-[1500px] items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Quadro titulo={t("library.convert")}>
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto_minmax(0,1fr)]">
          <Numero nome="project.value" valor={valor} mudar={setValor} />
          <Escolha nome="library.fromUnit" valor={origem} mudar={setOrigem} opcoes={opcoes(categoria.unidades)} />
          <Botao aria-label={t("library.swap")} title={t("library.swap")} className="h-[31px]" onClick={() => { setOrigem(destino); setDestino(origem) }}><ArrowLeftRight size={14} aria-hidden /></Botao>
          <Escolha nome="library.toUnit" valor={destino} mudar={setDestino} opcoes={opcoes(categoria.unidades)} />
        </div>
        <output className="mt-5 block text-[30px] leading-tight font-semibold tabular-nums" aria-label={t("project.result")} aria-live="polite">
          {resposta.data ? `${formatar(resposta.data.resultado)} ${destino}` : "—"}
        </output>
        <ErroProjeto erro={resposta.error} />
        <p className="mt-5 border-t border-line pt-3 text-[12px] text-muted">{t("library.unitReference")} {t("library.unitCare")}</p>
      </Quadro>
      <Quadro titulo={t("library.equivalences")} ajuda={t("libraryPage.pickUnit")}>
        <ul className="-mx-2 -my-1">{(resposta.data?.equivalencias ?? []).map(([unidade, convertido]) => <li key={unidade}>
          <button type="button" aria-pressed={unidade === destino} onClick={() => setDestino(unidade)}
            className={cx("flex h-9 w-full items-center justify-between gap-3 rounded-md px-2", unidade === destino ? "bg-accent-soft font-semibold text-accent" : "hover:bg-surface")}>
            <span>{unidade}</span><span className="tabular-nums">{formatar(convertido)}</span></button></li>)}</ul>
      </Quadro>
    </div>
  </>
}
