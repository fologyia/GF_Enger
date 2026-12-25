/** As ferramentas favoritas da conta: marcadas aqui, aparecem na tela inicial. */
import { Star, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { tituloNoIdioma } from "@/idioma"
import { combina, ehRecebidas } from "@/modules/inicio/areas"
import { CampoDeBusca } from "@/modules/inicio/pecas"
import { Quadro } from "@/modules/plataforma/MolduraDoProjeto"
import { usePreferenciasDaBiblioteca } from "@/modules/plataforma/bibliotecas/preferencias"
import { useModulos } from "@/services/consultas"

export function Favoritos() {
  const { t } = useTranslation()
  const { data } = useModulos()
  const { favoritos, atualizarFavoritos } = usePreferenciasDaBiblioteca()
  const [busca, setBusca] = useState("")
  const grupos = (data ?? []).filter((m) => m.liberado).map((m) => ({ id: m.id, titulo: tituloNoIdioma(m.titulo) ?? m.id,
    itens: m.ferramentas.filter((f) => f.id !== "inicio" && f.situacao === "disponivel" && !ehRecebidas(f)).map((f) => ({
      id: `${m.id}/${f.id}`, nome: tituloNoIdioma(f.titulo) ?? f.id, busca: [f.titulo.pt_br, f.titulo.en, ...f.outros_nomes].join(" ") })) }))
  const todas = grupos.flatMap((g) => g.itens)
  const marcadas = favoritos.flatMap((id) => todas.find((f) => f.id === id) ?? [])
  const alternar = (id: string) => atualizarFavoritos(favoritos.includes(id) ? favoritos.filter((f) => f !== id) : [...favoritos, id])
  const achados = grupos.map((g) => ({ ...g, itens: g.itens.filter((f) => combina(`${f.busca} ${g.titulo}`, busca)) })).filter((g) => g.itens.length)
  return <Quadro titulo={t("project.favorites")} ajuda={t("settings.favoritesHelp")}
    acoes={<CampoDeBusca rotulo={t("settings.findTool")} valor={busca} mudar={setBusca} className="w-full sm:w-64" />}>
    {!!marcadas.length && <ul aria-label={t("settings.chosen")} className="mb-4 flex flex-wrap gap-1.5">{marcadas.map((f) => <li key={f.id}>
      <button type="button" aria-label={t("settings.unstar", { nome: f.nome })} onClick={() => alternar(f.id)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 text-[12px] font-medium text-accent">{f.nome}<X size={12} aria-hidden /></button></li>)}</ul>}
    {!achados.length && <p className="text-muted">{t("libraryPage.nothing", { busca })}</p>}
    <div className="columns-[15rem] gap-x-8">{achados.map((g) => <section key={g.id} aria-label={g.titulo} className="mb-4 break-inside-avoid">
      <h3 className="mb-1 border-b border-line pb-1 text-[12px] font-semibold text-muted">{g.titulo}</h3>
      <ul>{g.itens.map((f) => {
        const marcada = favoritos.includes(f.id)
        return <li key={f.id}><button type="button" aria-pressed={marcada} onClick={() => alternar(f.id)}
          className="-mx-1.5 flex min-h-[26px] w-[calc(100%+0.75rem)] items-center gap-2 rounded px-1.5 text-left hover:bg-surface">
          <Star size={14} aria-hidden className={cx("shrink-0", marcada ? "fill-current text-warn" : "text-muted opacity-60")} /><span className="min-w-0 truncate">{f.nome}</span></button></li>
      })}</ul>
    </section>)}</div>
  </Quadro>
}
