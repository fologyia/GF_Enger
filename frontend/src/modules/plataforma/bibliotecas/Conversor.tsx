import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { idiomaAtual } from "@/idioma"

import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, Numero, PaginaProjeto, TabelaProjeto } from "../ProjetoUI"
import { pedido, type Projetos } from "../projeto-consultas"
import { caminhoBiblioteca, opcoes, useUnidades } from "./consultas"

export function CentroDoConversor() {
  const categorias = useUnidades()
  return <PaginaProjeto titulo="library.converter">
    {categorias.data?.length ? <Conversor categorias={categorias.data} /> : <EsperaProjeto erro={categorias.error} />}
  </PaginaProjeto>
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
    <Caixa nome="library.convert">
      <div className={grade}>
        <Escolha nome="library.quantity" valor={categoria.id} mudar={(id) => {
          const nova = categorias.find((c) => c.id === id)!
          setCategoria(nova); setOrigem(nova.padrao[0]); setDestino(nova.padrao[1])
        }} opcoes={categorias.map((c) => [c.id, t(`library.unit.${c.id}`, { defaultValue: c.id })])} />
        <Numero nome="project.value" valor={valor} mudar={setValor} />
        <Escolha nome="library.fromUnit" valor={origem} mudar={setOrigem} opcoes={opcoes(categoria.unidades)} />
        <Escolha nome="library.toUnit" valor={destino} mudar={setDestino} opcoes={opcoes(categoria.unidades)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Botao onClick={() => { setOrigem(destino); setDestino(origem) }}>{t("library.swap")}</Botao>
        <output className="font-mono text-lg" aria-label={t("project.result")} aria-live="polite">
          {resposta.data ? `${formatar(resposta.data.resultado)} ${destino}` : "—"}
        </output>
      </div>
      <ErroProjeto erro={resposta.error} />
    </Caixa>
    <Caixa nome="library.equivalences">
      <TabelaProjeto colunas={["library.unit", "project.value"]}
        linhas={(resposta.data?.equivalencias ?? []).map(([unidade, convertido]) => [unidade, formatar(convertido)])} />
    </Caixa>
    <Caixa nome="library.unitsInStudio">
      <p>{t("library.unitReference")}</p>
      <p className="mt-2 text-muted">{t("library.unitCare")}</p>
    </Caixa>
  </>
}
