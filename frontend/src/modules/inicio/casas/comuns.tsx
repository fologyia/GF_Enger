/** O que as telas das áreas dividem: os grupos de um módulo e as fórmulas que a área recebeu. */
import { useQueries } from "@tanstack/react-query"
import { Inbox, type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { iconeDoModulo } from "@/layouts/NavegacaoDeModulos"
import { tituloNoIdioma } from "@/idioma"
import { listarRecebidas, type ModuloDoCatalogo } from "@/services/api"
import { motivoDoModulo } from "@/services/liberacao"
import { useModulos } from "@/services/consultas"

import { abrirRecebida, useAbertura } from "../abrir"
import { ehRecebidas } from "../areas"
import { Grupo, useFerramentas } from "../pecas"

/** As ferramentas de um módulo num grupo só, ou um grupo para cada seção dele. */
export function GruposDoModulo({ modulo, filtro, porSecao = false, denso = false }: {
  modulo: ModuloDoCatalogo; filtro: string; porSecao?: boolean; denso?: boolean
}) {
  const { t } = useTranslation()
  const comoItem = useFerramentas()
  const uteis = modulo.ferramentas.filter((f) => !ehRecebidas(f))
  const Icone = iconeDoModulo(modulo)
  if (!porSecao) return <Grupo titulo={tituloNoIdioma(modulo.titulo)!} Icone={Icone} filtro={filtro} denso={denso} itens={uteis.map((f) => comoItem(modulo, f))} />
  return [...new Set(uteis.map((f) => f.secao))].map((secao) => <Grupo key={secao} Icone={Icone} filtro={filtro} denso={denso}
    titulo={t(`secoes.${secao}`, { defaultValue: secao })} itens={uteis.filter((f) => f.secao === secao).map((f) => comoItem(modulo, f))} />)
}

/** As fórmulas enviadas aos módulos da área, sem repetir a que foi para mais de um. */
export function GrupoDasRecebidas({ modulos, filtro, denso, Icone = Inbox }: {
  modulos: readonly ModuloDoCatalogo[]; filtro: string; denso?: boolean; Icone?: LucideIcon
}) {
  const { t } = useTranslation()
  const catalogo = useModulos().data
  const { abrir, abrindo } = useAbertura()
  const destinos = modulos.filter((m) => m.liberado && m.ferramentas.some(ehRecebidas)).map((m) => m.id)
  const respostas = useQueries({
    queries: destinos.map((area) => ({
      queryKey: ["formulas-salvas", "recebidas", area], queryFn: () => listarRecebidas(area), staleTime: 30_000,
    })),
  })
  if (!destinos.length) return null
  const vistas = new Set<string>()
  const formulas = respostas.flatMap((r, i) => (r.data ?? []).flatMap((f) => {
    if (vistas.has(f.id)) return []
    vistas.add(f.id)
    return [{ f, area: destinos[i]! }]
  }))
  // A folha calcula pelo motor do Montador: precisa das Fórmulas ou de Cálculo e desenho.
  const bloqueio = motivoDoModulo(catalogo, "formulas") && motivoDoModulo(catalogo, "calculo") ? t("received.blocked") : null
  return <Grupo titulo={t("received.title")} Icone={Icone} filtro={filtro} denso={denso} vazio={t("area.noReceived")}
    itens={formulas.map(({ f, area }) => ({
      chave: f.id, nome: `${f.assunto}: ${f.subtitulo}`, busca: [f.fonte, ...f.formulas.map((x) => x.texto)].join(" "),
      motivo: bloqueio ?? (abrindo ? t("sheet.loading") : null), abrir: () => void abrir((cliente) => abrirRecebida(cliente, f, area)),
    }))} />
}
