import { Droplet, SquareFunction, Thermometer, type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { iconeDoModulo } from "@/layouts/NavegacaoDeModulos"
import { useCatalogo } from "@/services/consultas"
import { motivoDeBloqueio } from "@/services/liberacao"

import { abrirModelo, useAbertura } from "../abrir"
import { ehRecebidas } from "../areas"
import type { NomeDoDesenho } from "../desenhos"
import { Cartoes, Colunas, Grupo, Titulo, useFerramentas } from "../pecas"
import { GrupoDasRecebidas } from "./comuns"
import type { Casa } from "./tipos"

export const DESENHOS: Record<string, NomeDoDesenho> = {
  rede_de_tubos: "rede", montador_fluidos: "tubo", tanques_e_linhas: "tanque", montador_termico: "trocador", circuito_fechado: "circuito",
  calor_no_tempo: "tempo", montador_processos: "processo",
}
/** Os modelos de fluidos por assunto. Um modelo novo do motor que não esteja aqui aparece em "Outros". */
const ASSUNTOS: Record<string, readonly string[]> = {
  pipes: ["Vazão num tubo por gravidade", "Diâmetro mínimo do tubo", "Velocidade no tubo", "Peças pelo Crane: vazão por gravidade",
    "Gás natural: diâmetro do tubo", "Lâmina num canal", "Golpe de aríete"],
  pumps: ["Ponto de operação da bomba", "Potência da bomba", "Altura da bomba", "Altura máxima de sucção"],
  meters: ["Medidor de orifício", "Placa de orifício pela ISO 5167", "Válvula de controle: K_v pedido"],
  forces: ["Pressão numa profundidade", "Força numa comporta", "Empuxo", "Arrasto numa peça"],
}
const PROPRIA = "Fórmula própria"

export const Fluidos: Casa = ({ modulos, filtro }) => {
  const { t } = useTranslation()
  const comoItem = useFerramentas()
  const { abrir, abrindo } = useAbertura()
  const bloqueio = (id: string) => {
    const modulo = modulos.find((m) => m.id === id)
    return modulo ? motivoDeBloqueio(modulo) : t("shell.unavailable")
  }
  const [fluidos, termica] = [bloqueio("fluidos"), bloqueio("termica")]
  const partes = {
    fluidos: useCatalogo(!fluidos, "fluidos").data, termico: useCatalogo(!termica, "termico").data, processos: useCatalogo(!termica, "processos").data,
  }
  const modelos = (parte: keyof typeof partes) => (partes[parte]?.modelos ?? []).filter((m) => m.nome !== PROPRIA)
  const grupo = (titulo: string, Icone: LucideIcon, parte: keyof typeof partes, nomes: readonly { nome: string; dica?: string }[]) =>
    <Grupo key={titulo} titulo={titulo} Icone={Icone} filtro={filtro} itens={nomes.map((m) => ({
      chave: m.nome, nome: m.nome, busca: m.dica, motivo: abrindo ? t("sheet.loading") : null, abrir: () => void abrir((cliente) => abrirModelo(cliente, parte, m.nome)),
    }))} />
  const deFluidos = modelos("fluidos")
  const conhecidos = Object.values(ASSUNTOS).flat()
  const outros = deFluidos.filter((m) => !conhecidos.includes(m.nome))
  const ferramentas = modulos.flatMap((m) => m.ferramentas.filter((f) => !ehRecebidas(f)).map((f) => ({
    ...comoItem(m, f), desenho: DESENHOS[f.id], Icone: iconeDoModulo(m), resumo: t(`area.card.${f.id}`, { defaultValue: "" }),
  })))
  return <>
    {!filtro && <Cartoes estreitos titulo={t("area.tools")} cartoes={ferramentas} />}
    <section aria-label={t("area.models")}>
      <Titulo Icone={SquareFunction}>{t("area.models")}</Titulo>
      <Colunas>
        {filtro && <Grupo titulo={t("area.tools")} filtro={filtro} itens={ferramentas} />}
        {Object.entries(ASSUNTOS).map(([assunto, nomes]) =>
          grupo(t(`area.subject.${assunto}`), Droplet, "fluidos", nomes.flatMap((n) => deFluidos.find((m) => m.nome === n) ?? [])))}
        {outros.length > 0 && grupo(t("area.subject.other"), Droplet, "fluidos", outros)}
        {grupo(t("area.subject.heat"), Thermometer, "termico", modelos("termico"))}
        {grupo(t("area.subject.processes"), Thermometer, "processos", modelos("processos"))}
        <GrupoDasRecebidas modulos={modulos} filtro={filtro} />
      </Colunas>
    </section>
  </>
}
