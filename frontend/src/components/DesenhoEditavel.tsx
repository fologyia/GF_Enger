/**
 * Um desenho do núcleo em que os rótulos de entrada se clicam e editam ali mesmo. O desenho é o
 * do memorial; aqui só se diz qual rótulo abre quais campos (`casa`). O grupo que não tem rótulo
 * no desenho (uma carga ainda zerada, por exemplo) vira um botão "+" embaixo.
 */
import { X } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Desenho2D, rotulosDoDesenho, type DadosDoDesenho2D } from "@/components/Desenho2D"
import { BotaoIcone, cx } from "@/components/ui"

export type CampoDoDesenho =
  | { rotulo: string; valor: number; mudar: (v: number) => void; minimo?: number; maximo?: number; passo?: number }
  | { rotulo: string; valor: string; opcoes: [string, string][]; mudar: (v: string) => void }
type CampoNumerico = Extract<CampoDoDesenho, { valor: number }>
export type EdicaoNoDesenho = { titulo: string; casa: (rotulo: string) => boolean; campos: CampoDoDesenho[] }

/** `x` e `y` em fração do quadro, para a caixa acompanhar o desenho em qualquer tamanho. */
type Aberta = { indice: number; x: number; y: number }

export function DesenhoEditavel({ dados, edicoes, caber = false, dica = true }: {
  dados: DadosDoDesenho2D; edicoes: EdicaoNoDesenho[]
  /** Ocupa a área inteira de quem o contém, na maior escala que couber em largura e altura. */
  caber?: boolean
  /** A frase que diz que os rótulos azuis se clicam; some quando há vários desenhos juntos. */
  dica?: boolean
}) {
  const { t } = useTranslation()
  const [aberta, setAberta] = useState<Aberta | null>(null)
  const caixa = useRef<HTMLDivElement>(null)
  const rotulos = rotulosDoDesenho(dados)
  const semRotulo = edicoes.map((e, indice) => ({ e, indice })).filter(({ e }) => !rotulos.some(e.casa))

  useEffect(() => {
    if (!aberta) return
    const fora = (ev: PointerEvent) => { if (!caixa.current?.contains(ev.target as Node)) setAberta(null) }
    document.addEventListener("pointerdown", fora)
    return () => document.removeEventListener("pointerdown", fora)
  }, [aberta])

  const razao = (Number(dados.largura) || 640) / (Number(dados.altura) || 360)
  const quadro = <div ref={caixa} className={cx("relative", !caber && "mx-auto max-w-4xl")}
    style={caber ? { width: `min(100cqw, calc(100cqh * ${razao}), ${2 * (Number(dados.largura) || 640)}px)` } : undefined}>
      <Desenho2D dados={dados} ampliar editar={(rotulo, x, y) => {
        const indice = edicoes.findIndex((e) => e.casa(rotulo))
        if (indice < 0) return null
        return { dica: t("drawing.edit", { nome: edicoes[indice]!.titulo }), abrir: () => setAberta({ indice, x, y }) }
      }} />
      {aberta && edicoes[aberta.indice] && <Caixa key={aberta.indice} edicao={edicoes[aberta.indice]!}
        x={aberta.x} y={aberta.y} fechar={() => setAberta(null)} />}
  </div>

  return <div className={caber ? "flex h-full min-h-72 flex-col gap-1.5" : "space-y-1.5"}>
    {caber ? <div className="flex min-h-0 flex-1 items-center justify-center [container-type:size]">{quadro}</div> : quadro}
    <div className="flex flex-wrap items-center gap-2">
      {dica && <span className="text-muted">{t("drawing.hint")}</span>}
      {semRotulo.map(({ e, indice }) => <button key={indice} type="button"
        className="rounded border border-dashed border-line px-2 py-0.5 text-accent hover:bg-accent-soft"
        onClick={() => setAberta({ indice, x: 0.5, y: 0.35 })}>+ {e.titulo}</button>)}
    </div>
  </div>
}

/** A caixa de valores que se abre sobre um desenho; `x` e `y` em fração do quadro que a contém. */
export function Caixa({ edicao, x, y, fechar }: { edicao: EdicaoNoDesenho; x: number; y: number; fechar: () => void }) {
  const { t } = useTranslation()
  const titulo = useId()
  // Perto das bordas a caixa encosta no rótulo pelo lado de dentro, para não sair do quadro.
  const lado = x < 0.25 ? "0" : x > 0.75 ? "-100%" : "-50%"
  const acima = y > 0.6
  return <div role="dialog" aria-labelledby={titulo}
    className="absolute z-20 w-60 space-y-2 rounded-lg border border-accent bg-panel p-2.5 shadow-xl"
    style={{ left: `${100 * x}%`, top: `${100 * y}%`, transform: `translate(${lado}, ${acima ? "calc(-100% - 14px)" : "14px"})` }}
    onKeyDown={(ev) => { if (ev.key === "Escape" || ev.key === "Enter") { ev.preventDefault(); fechar() } }}>
    <div className="flex items-center justify-between gap-2">
      <strong id={titulo}>{edicao.titulo}</strong>
      <BotaoIcone rotulo={t("drawing.close")} onClick={fechar}><X size={13} /></BotaoIcone>
    </div>
    {edicao.campos.map((campo, i) => "opcoes" in campo
      ? <label key={campo.rotulo} className="grid gap-0.5"><span className="text-muted">{campo.rotulo}</span>
        <select className="w-full rounded border border-line bg-bg px-2 py-1 outline-none focus:border-accent" value={campo.valor}
          onChange={(ev) => campo.mudar(ev.currentTarget.value)}>
          {campo.opcoes.map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
        </select></label>
      : <Entrada key={campo.rotulo} campo={campo} focar={i === 0} />)}
  </div>
}

/** Aceita o que se digita no meio do caminho e só passa número dentro da faixa. */
function Entrada({ campo, focar }: { campo: CampoNumerico; focar: boolean }) {
  const id = useId()
  const [texto, setTexto] = useState(String(campo.valor))
  const entrada = useRef<HTMLInputElement>(null)
  useEffect(() => { if (focar) entrada.current?.select() }, [focar])
  const numero = Number(texto)
  const serve = (n: number) => Number.isFinite(n) && (campo.minimo == null || n >= campo.minimo)
    && (campo.maximo == null || n <= campo.maximo)
  const fora = texto === "" || !serve(numero)
  return <label htmlFor={id} className="grid gap-0.5">
    <span className="text-muted">{campo.rotulo}</span>
    <input ref={entrada} id={id} type="number" inputMode="decimal" value={texto} min={campo.minimo} max={campo.maximo}
      step={campo.passo ?? "any"} aria-invalid={fora || undefined}
      className={cx("w-full rounded border border-line bg-bg px-2 py-1 outline-none focus:border-accent", fora && "border-err")}
      onChange={(ev) => {
        const digitado = ev.currentTarget.value
        setTexto(digitado)
        if (digitado !== "" && serve(ev.currentTarget.valueAsNumber)) campo.mudar(ev.currentTarget.valueAsNumber)
      }} />
  </label>
}
