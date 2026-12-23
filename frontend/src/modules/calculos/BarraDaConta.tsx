/** Os botões que põem a forma na conta: fração, expoente, raiz… Cada um mostra a forma que ele põe. */
import { SquareFunction } from "lucide-react"
import { useState, type ReactNode, type RefObject } from "react"
import { useTranslation } from "react-i18next"

import { Dica, cx } from "@/components/ui"
import type { Modelo } from "@/lib/calculo/bonita"
import { FUNCOES_DE_CADERNO, nomeDaFuncao, type GrupoDeFuncao } from "@/lib/calculo/funcoes"
import { semAcento } from "@/lib/calculo/texto"

import { Balao, useEscrita, usoDaFuncao } from "./comum"
import type { CampoDeContaRef } from "./ContaBonita"

const Lugar = ({ className }: { className?: string }) => <i className={cx("conta-fila conta-vazia", className)} />
const X = () => <span className="conta-letra">x</span>
const MODELOS: readonly { modelo: Modelo; tecla: string; desenho: ReactNode }[] = [
  { modelo: "fracao", tecla: "/", desenho: <span className="conta-fracao"><Lugar className="conta-cima" /><Lugar className="conta-baixo" /></span> },
  { modelo: "quadrado", tecla: "^2", desenho: <><X /><span className="conta-expoente">2</span></> },
  { modelo: "expoente", tecla: "^", desenho: <><X /><span className="conta-expoente"><Lugar /></span></> },
  { modelo: "raiz", tecla: "raiz", desenho: <span className="conta-raiz"><svg aria-hidden viewBox="0 0 12 24" preserveAspectRatio="none" className="conta-radical"><path d="M0.6 14.2 3 12.6 6.4 22.6 11.6 0.6" fill="none" stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke" /></svg><span className="conta-fila conta-sob"><Lugar /></span></span> },
  { modelo: "parenteses", tecla: "(", desenho: <>(<Lugar />)</> },
  { modelo: "modulo", tecla: "abs(", desenho: <><span className="mr-px border-l border-current" />&nbsp;<X />&nbsp;<span className="border-l border-current" /></> },
]
const SIMBOLOS = [{ mostra: "×", texto: "*" }, { mostra: "π", texto: "π" }, { mostra: "%", texto: "%" }, { mostra: "≤", texto: "<=" }, { mostra: "≥", texto: ">=" }] as const
const BOTAO = "grid h-9 min-w-9 place-items-center rounded-md border border-transparent px-1.5 text-text outline-none hover:border-line hover:bg-surface-2 focus-visible:border-accent"
/** O clique no botão não tira o cursor da conta. */
const semTirarOFoco = (e: React.MouseEvent) => e.preventDefault()

const GRUPOS: readonly GrupoDeFuncao[] = ["soma", "condicao", "tabela", "arredondar", "matematica", "dinheiro", "data", "texto"]
function ListaDeFuncoes({ usar }: { usar: (nome: string) => void }) {
  const { t } = useTranslation(), escrita = useEscrita(), [busca, buscar] = useState("")
  const nome = (id: string) => nomeDaFuncao(id, escrita === "en"), procura = semAcento(busca.trim())
  const achadas = FUNCOES_DE_CADERNO.filter((f) => !procura || [nome(f.id), f.ingles, ...(f.outros ?? []), t(`calc.fn.${f.grupo}`)].some((x) => semAcento(x).includes(procura)))
  return <>
    <input autoFocus type="search" value={busca} onChange={(e) => buscar(e.target.value)} placeholder={t("calc.findFunction")} aria-label={t("calc.findFunction")}
      onKeyDown={(e) => { if (e.key === "Enter" && achadas[0]) { e.preventDefault(); usar(nome(achadas[0].id)) } }}
      className="mb-2 h-8 w-full rounded border border-line bg-surface px-2.5 text-[13px] outline-none focus:border-accent" />
    <div className="max-h-80 overflow-y-auto">
      {GRUPOS.map((g) => { const delas = achadas.filter((f) => f.grupo === g); return delas.length > 0 && <section key={g} className="mb-2">
        <h4 className="mb-0.5 text-[11.5px] font-semibold text-muted">{t(`calc.fn.${g}`)}</h4>
        {delas.map((f) => <button key={f.id} type="button" onClick={() => usar(nome(f.id))} className="flex w-full items-baseline gap-2 rounded px-1.5 py-0.5 text-left hover:bg-accent-soft">
          <span className="font-medium text-purple">{nome(f.id)}</span><span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-muted">{usoDaFuncao(f.uso)}</span></button>)}
      </section> })}
      {!achadas.length && <p className="py-2 text-muted">{t("calc.noFunction")}</p>}
    </div>
  </>
}

export function BarraDaConta({ campo, semCampo, className }: {
  campo: RefObject<CampoDeContaRef | null>; /** Nenhuma linha aberta: abre uma nova já com a forma. */ semCampo?: (fazer: (c: CampoDeContaRef) => void) => void; className?: string
}) {
  const { t } = useTranslation(), fazer = (f: (c: CampoDeContaRef) => void) => (campo.current ? f(campo.current) : semCampo?.(f))
  return <div role="toolbar" aria-label={t("calc.toolbar")} className={cx("flex flex-wrap items-center gap-0.5", className)}>
    {MODELOS.map(({ modelo, tecla, desenho }) => <Dica key={modelo} texto={`${t(`calc.shape.${modelo}`)} (${tecla})`}>
      <button type="button" aria-label={t(`calc.shape.${modelo}`)} onMouseDown={semTirarOFoco} onClick={() => fazer((c) => c.modelo(modelo))} className={BOTAO}><span aria-hidden className="conta conta-botao !text-[16px] !leading-none">{desenho}</span></button></Dica>)}
    <span aria-hidden className="mx-1.5 h-5 w-px bg-line" />
    {SIMBOLOS.map((s) => <button key={s.mostra} type="button" aria-label={t(`calc.symbol.${s.texto}`, { defaultValue: s.mostra })} onMouseDown={semTirarOFoco} onClick={() => fazer((c) => c.inserir(s.texto))} className={BOTAO}><span aria-hidden className="conta !text-[16px] !leading-none">{s.mostra}</span></button>)}
    <span aria-hidden className="mx-1.5 h-5 w-px bg-line" />
    <Balao rotulo={t("calc.functions")} className="w-[23rem]" daConta aoFechar={() => campo.current?.focar()} botao={({ aberto, alternar }) => <button type="button" aria-expanded={aberto} onMouseDown={semTirarOFoco} onClick={alternar} className={cx(BOTAO, "!flex items-center gap-1.5 text-[12.5px]", aberto && "border-line bg-surface-2")}><SquareFunction size={16} aria-hidden className="text-purple" />{t("calc.functions")}</button>}>
      {(fechar) => <ListaDeFuncoes usar={(nome) => { fechar(); fazer((c) => c.inserir(`${nome}()`)) }} />}
    </Balao>
  </div>
}
