/**
 * O desenho da Contenção lateral: a barra travada vista de lado (pilar) ou de cima (viga), com as contenções e a
 * flambagem entre elas, e o corte com o movimento que a contenção impede. É esquema: as distâncias não estão em escala.
 */
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  ACO, AZUL, cada, Caixa, Centro, Chao, COR, Corpo, CotaH, CotaV, Engaste, FINO, Momento, poligono, Reta, serie, Seta, TRACEJADO, Traco, type Ponto,
} from "@/components/desenho/tracos"

export type CasoDeContencao = "pilar" | "translacao" | "torcao" | "continua"

const K = "steel.restraint.draw"
/** O contorno do perfil I de 90 × 150, com o centro em (cx, cy). */
const perfilI = (cx: number, cy: number) => {
  const p = (x: number, y: number): Ponto => [cx + x, cy + y]
  return poligono([p(-45, -75), p(45, -75), p(45, -63), p(5, -63), p(5, 63), p(45, 63), p(45, 75), p(-45, 75), p(-45, 63), p(-5, 63), p(-5, -63), p(-45, -63)])
}
/** Meias-ondas para um lado e para o outro, uma em cada trecho entre os pontos travados. */
const ondas = (nos: readonly number[], fixo: number, sobe: number, emPe = false) => nos.slice(1).reduce((d, ate, i) => {
  const de = nos[i]!, pico = fixo + (i % 2 ? -1 : 1) * sobe * 2, meio = (de + ate) / 2
  return d + (emPe ? `Q${pico},${meio} ${fixo},${ate}` : `Q${meio},${pico} ${ate},${fixo}`)
}, emPe ? `M${fixo},${nos[0]}` : `M${nos[0]},${fixo}`)

export function ContencaoDesenhada({ caso, entrada: e }: { caso: CasoDeContencao; entrada: Record<string, unknown> }) {
  const { t, i18n } = useTranslation()
  const numero = (nome: string) => (typeof e[nome] === "number" && Number.isFinite(e[nome]) ? (e[nome] as number) : 0)
  const mostrar = (v: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: 1, useGrouping: false })
  const texto = (x: number, y: number, conteudo: ReactNode, { cor = "var(--text)", ancora = "middle", forte }: { cor?: string; ancora?: "start" | "middle" | "end"; forte?: boolean } = {}) =>
    <text x={x} y={y} fill={cor} fontSize={12.5} fontWeight={forte ? 600 : undefined} textAnchor={ancora} dominantBaseline="middle">{conteudo}</text>
  const Lb = `L_b = ${mostrar(numero("L_b"))} mm`
  // Até quatro contenções cabem sem embolar; quem não diz quantas são (translação) mostra duas.
  const quantas = caso === "translacao" ? 2 : Math.min(4, Math.max(1, Math.round(numero("n"))))
  const nos = (de: number, ate: number) => serie(quantas + 2).map((i) => de + ((ate - de) * i) / (quantas + 1))
  const alma = (y: number) => cada([-3, 3], (d) => <Reta de={[52, y + d]} ate={[508, y + d]} cor={FINO} e={1.1} traco="5 4" />)
  const viga = (y: number) => <><Caixa x={50} y={y - 17} w={460} h={34} brilho="deitado" />{alma(y)}</>

  const pilar = () => {
    const alturas = nos(292, 56), sobe = Math.min(34, 150 * Math.tan((Math.min(60, numero("angulo")) * Math.PI) / 180))
    return <>
      <Engaste x={400} y1={40} y2={298} lado={1} />
      {cada(alturas.slice(1, -1), (y) => <><Reta de={[232, y]} ate={[398, y - sobe]} cor={COR} e={7} /><Reta de={[232, y]} ate={[398, y - sobe]} cor="var(--papel, var(--panel))" e={2.6} /></>)}
      <Caixa x={209} y={56} w={22} h={236} brilho="em-pe" />{cada([216, 224], (x) => <Reta de={[x, 57]} ate={[x, 291]} cor={FINO} e={1.1} />)}
      <Traco d={ondas(alturas, 220, 26, true)} cor={AZUL} traco={TRACEJADO} />
      <Chao x1={184} x2={256} y={293} /><Seta de={[220, 22]} ate={[220, 53]} />{texto(232, 32, `N_Sd = ${mostrar(numero("N_Sd"))} kN`, { cor: "var(--carga)", ancora: "start" })}
      <CotaV x={150} y1={alturas[1]!} y2={alturas[0]!} de={209} />{texto(140, (alturas[0]! + alturas[1]!) / 2, Lb, { ancora: "end" })}
      {texto(316, alturas[1]! + 20, t(`${K}.brace`), { cor: COR, forte: true })}
    </>
  }
  const deCima = () => {
    const pontos = nos(60, 500), dentro = pontos.slice(1, -1)
    if (caso === "translacao") return <>
      <Chao x1={40} x2={520} y={262} />
      {cada(dentro, (x) => <Caixa x={x - 5} y={134} w={10} h={128} cor={COR} brilho="em-pe" quanto={28} />)}
      {viga(118)}<Traco d={ondas(pontos, 118, 26)} cor={AZUL} traco={TRACEJADO} />
      <CotaH x1={pontos[1]!} x2={pontos[2]!} y={62} de={101} />{texto((pontos[1]! + pontos[2]!) / 2, 48, Lb)}
      {texto(pontos[1]! + 16, 205, t(`${K}.brace`), { cor: COR, ancora: "start", forte: true })}
    </>
    if (caso === "torcao") return <>
      {cada(dentro, (x) => <><Caixa x={x - 9} y={110} w={18} h={132} cor={COR} brilho="em-pe" quanto={28} /><Centro de={[x, 108]} ate={[x, 244]} /></>)}
      {viga(104)}{viga(248)}<Traco d={ondas(pontos, 104, 22)} cor={AZUL} traco={TRACEJADO} />
      <CotaH x1={pontos[0]!} x2={pontos[1]!} y={56} de={87} />{texto((pontos[0]! + pontos[1]!) / 2, 42, Lb)}
      {texto(pontos[1]! + 20, 176, t(`${K}.crossBeam`), { cor: COR, ancora: "start", forte: true })}
    </>
    return <>
      <Caixa x={40} y={86} w={480} h={150} cor={COR} e={1.8} quanto={14} />{cada(serie(23), (i) => <Reta de={[60 + i * 20, 88]} ate={[60 + i * 20, 234]} cor={COR} e={0.9} />)}
      {viga(160)}
      <CotaH x1={50} x2={510} y={56} de={143} />{texto(280, 42, Lb)}
      {texto(280, 256, t(`${K}.deck`), { cor: COR, forte: true })}
    </>
  }

  const [cx, cy] = [640, 172]
  const perfil = <Corpo d={perfilI(cx, cy)} corte />
  const solto = (movimento: string) => <g transform={movimento}><Traco d={perfilI(cx, cy)} cor={AZUL} e={1.6} traco={TRACEJADO} /></g>
  const corte = () => {
    if (caso === "pilar") return <>{solto("translate(-22 0)")}<Caixa x={cx + 5} y={cy - 6} w={88} h={12} cor={COR} brilho="deitado" quanto={28} />{perfil}<Engaste x={cx + 94} y1={cy - 40} y2={cy + 40} lado={1} /></>
    if (caso === "translacao") return <>{solto(`rotate(-9 ${cx} ${cy + 75})`)}<Caixa x={cx + 45} y={cy - 75} w={48} h={12} cor={COR} brilho="deitado" quanto={28} />{perfil}<Engaste x={cx + 94} y1={cy - 100} y2={cy - 38} lado={1} /></>
    if (caso === "torcao") return <>
      {solto(`rotate(-9 ${cx} ${cy})`)}<Caixa x={cx + 8} y={cy - 34} w={96} h={68} cor={COR} e={1.9} quanto={22} brilho={null} />{cada([-26, 26], (d) => <Reta de={[cx + 9, cy + d]} ate={[cx + 103, cy + d]} cor={COR} e={1.3} />)}
      {numero("t_st") > 0 && cada(e.par_de_enrijecedores ? [-1, 1] : [1], (s) => <Caixa x={s > 0 ? cx + 5 : cx - 40} y={cy - 63} w={35} h={126} e={1.6} quanto={26} />)}
      {perfil}<Momento c={[cx, cy]} r={92} de={250} ate={200} cor={AZUL} />
    </>
    return <>{solto(`rotate(-9 ${cx} ${cy - 75})`)}<Caixa x={cx - 84} y={cy - 95} w={188} h={20} cor={COR} corte quanto={22} />{perfil}<Momento c={[cx, cy]} r={92} de={170} ate={130} cor={AZUL} /></>
  }

  return <figure className="flex min-h-64 flex-1 flex-col" style={{ "--cor": "var(--accent)", "--papel": "var(--bg)" } as CSSProperties} data-testid="contencao-desenhada">
    <svg viewBox="0 0 760 330" className="min-h-0 w-full flex-1" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={t("steel.restraint.figure")}>
      {texto(40, 12, t(`${K}.${caso === "pilar" ? "side" : "top"}`), { ancora: "start", cor: "var(--muted)" })}
      {texto(cx, 12, t(`${K}.section`), { cor: "var(--muted)" })}
      <Reta de={[540, 8]} ate={[540, 300]} cor={FINO} e={1} />
      {caso === "pilar" ? pilar() : deCima()}{corte()}
      <Reta de={[40, 322]} ate={[66, 322]} cor={AZUL} traco={TRACEJADO} />{texto(74, 322, t(`${K}.${caso === "continua" ? "sectionLegend" : "legend"}`), { ancora: "start", cor: "var(--muted)" })}
      {numero("M_Sd") > 0 && caso !== "pilar" && texto(cx, 284, `M_Sd = ${mostrar(numero("M_Sd"))} kN·m`, { cor: ACO })}
    </svg>
  </figure>
}
