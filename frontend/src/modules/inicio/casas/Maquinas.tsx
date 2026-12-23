import { Sigma } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useCatalogo } from "@/modules/maquinas/comum"
import { useEstacao } from "@/stores/workspace"

import { usePecaPedida } from "../abrir"
import { ehRecebidas, maisUsados } from "../areas"
import type { NomeDoDesenho } from "../desenhos"
import { Cartoes, Colunas, Grupo, useFerramentas, type ItemDaLista } from "../pecas"
import { GrupoDasRecebidas, GruposDoModulo } from "./comuns"
import type { Casa } from "./tipos"

const PECAS = "ferramenta:maquinas/assistente_cargas"
const DO_CASO: Record<string, NomeDoDesenho> = {
  parafuso_axial: "parafuso", rosca_arrancamento: "rosca", viga_reacoes: "diagrama", perfil_nbr8800: "perfil", coluna_simples: "coluna",
  eixo_transmissao: "eixo", rolamento: "rolamento", acionamento: "motor",
}
/** Para o caso sem desenho próprio, o do grupo dele. */
const DO_GRUPO: Record<string, NomeDoDesenho> = {
  "Parafusos e roscas": "parafuso", "Pinos, chapas e soldas": "juntas", "Barras e colunas": "coluna", Vigas: "diagrama", "Seções e perfis": "secao",
  "Treliças e pórticos": "trelica", "Motor e transmissão": "engrenagem", "Eixos e cubos": "eixo", "Mancais e contato": "rolamento", Molas: "mola",
  "Freios, embreagens e fusos": "motor", "Máquinas e vibração": "motor", Içamento: "icamento", "Vasos e tubos sob pressão": "tubo", "Cilindros e tampas": "tubo",
}

export const Maquinas: Casa = ({ modulos, filtro }) => {
  const { t } = useTranslation()
  const { usos, contarUso, irPara } = useEstacao()
  const pedir = usePecaPedida((s) => s.pedir)
  const comoItem = useFerramentas()
  const catalogo = useCatalogo()
  const maquinas = modulos.find((m) => m.id === "maquinas")
  const pecas = maquinas?.ferramentas.find((f) => f.id === "assistente_cargas")
  const motivo = maquinas && pecas ? comoItem(maquinas, pecas).motivo : null
  const casos = new Map((catalogo.data?.casos ?? []).map((c): [string, ItemDaLista] => [c.id, {
    chave: `${PECAS}#${c.id}`, nome: c.titulo, busca: c.busca, motivo,
    abrir: () => { contarUso(`${PECAS}#${c.id}`); pedir(c.id); irPara(PECAS) },
  }]))
  const grupos = Object.values(catalogo.data?.painel ?? {}).flatMap((g) => Object.entries(g))
  const grupoDe = (id: string) => grupos.find(([, ids]) => ids.includes(id))?.[0] ?? ""
  const destaques = maisUsados([...casos.entries()], ([, item]) => item.chave, usos,
    (catalogo.data?.mais_usados ?? []).map((id) => `${PECAS}#${id}`), 8)
  // Montar, desenhar, juntas e ajustes: as ferramentas que não são casos do catálogo de peças.
  const outras = modulos.filter((m) => m.id === "calculo" || m.id === "maquinas").reverse()
    .flatMap((m) => m.ferramentas.filter((f) => f !== pecas && !ehRecebidas(f)).map((f) => comoItem(m, f)))
  return <>
    {!filtro && <Cartoes estreitos titulo={t(destaques.some(([, i]) => usos[i.chave]) ? "area.mostUsed" : "area.start")}
      cartoes={destaques.map(([id, item]) => ({ ...item, desenho: DO_CASO[id] ?? DO_GRUPO[grupoDe(id)] }))} />}
    {catalogo.isPending && <p role="status" className="text-muted">{t("machines.partsLoading")}</p>}
    <Colunas muitas>
      <Grupo denso titulo={t("area.buildAndDraw")} Icone={Sigma} filtro={filtro} itens={outras} />
      {grupos.map(([titulo, ids]) => <Grupo key={titulo} denso titulo={titulo} filtro={filtro} itens={ids.flatMap((id) => casos.get(id) ?? [])} />)}
      {modulos.filter((m) => m.id !== "calculo" && m.id !== "maquinas").map((m) => <GruposDoModulo key={m.id} modulo={m} filtro={filtro} denso />)}
      <GrupoDasRecebidas modulos={modulos} filtro={filtro} denso />
    </Colunas>
  </>
}
