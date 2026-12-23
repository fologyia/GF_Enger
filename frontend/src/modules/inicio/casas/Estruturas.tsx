import { useTranslation } from "react-i18next"

import { useEstacao } from "@/stores/workspace"

import { ehRecebidas, maisUsados } from "../areas"
import type { NomeDoDesenho } from "../desenhos"
import { iconeDoModulo } from "@/layouts/NavegacaoDeModulos"
import { Cartoes, Colunas, useFerramentas } from "../pecas"
import { GrupoDasRecebidas, GruposDoModulo } from "./comuns"
import { ProjetosDeEstrutura } from "./ProjetosDeEstrutura"
import type { Casa } from "./tipos"

export const DESENHOS: Partial<Record<string, NomeDoDesenho>> = {
  viga_de_piso: "viga", flambagem_colunas: "coluna", estruturas_aco: "trelica", ligacoes_estruturais: "ligacao", placa_de_base: "base",
  vento_nbr6123: "vento", contraventamento_estrutura: "contraventamento", lista_de_material: "lista", projeto_parafusos: "parafuso",
  estudo_secao: "secao", vigas_eixos: "trelica", vento_estrutura_aberta: "vento", plano_cargas: "viga", cargas_esqueleto: "viga",
  ligacao_contraventamento: "contraventamento", ligacao_rigida: "ligacao", emenda_pilar: "ligacao", monovia: "viga", viga_mista: "viga",
  forcas_localizadas: "viga", tercas: "viga", contencao_lateral: "coluna", analise_estatica: "diagrama", circulo_mohr: "rolamento",
}
const DE_SEMPRE = ["viga_de_piso", "flambagem_colunas", "estruturas_aco", "ligacoes_estruturais", "placa_de_base", "vento_nbr6123"]

export const Estruturas: Casa = ({ modulos, filtro }) => {
  const { t } = useTranslation()
  const usos = useEstacao((s) => s.usos)
  const comoItem = useFerramentas()
  const todas = modulos.flatMap((m) => m.ferramentas.filter((f) => !ehRecebidas(f)).map((f) => ({ m, f, item: comoItem(m, f) })))
  const deSempre = DE_SEMPRE.map((id) => todas.find(({ f }) => f.id === id)?.item.chave ?? id)
  const destaques = maisUsados(todas, ({ item }) => item.chave, usos, deSempre, 6)
  return <>
    <ProjetosDeEstrutura filtro={filtro} desenhos={DESENHOS} />
    {!filtro && <Cartoes titulo={t(destaques.some(({ item }) => usos[item.chave]) ? "area.mostUsed" : "area.start")} cartoes={destaques.map(({ m, f, item }) => ({
      ...item, desenho: DESENHOS[f.id], Icone: iconeDoModulo(m), resumo: t(`area.card.${f.id}`, { defaultValue: "" }),
    }))} />}
    <Colunas>
      {modulos.map((m) => <GruposDoModulo key={m.id} modulo={m} filtro={filtro} porSecao={m.id === "metalica"} />)}
      <GrupoDasRecebidas modulos={modulos} filtro={filtro} />
    </Colunas>
  </>
}
