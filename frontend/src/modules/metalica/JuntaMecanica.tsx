/** A junta mecânica do Projeto de parafusos: os parafusos vistos de frente, na escala da entrada, e o corte de um deles. */
import type { CSSProperties } from "react"
import { useTranslation } from "react-i18next"

import {
  ACO, cada, Caixa, CARGA, Centro, Circ, circulo, COR, Corpo, CotaH, CotaV, EIXO, FINO, naVolta, NoPapel, poligono, Reta, Rosca, Seta, Sextavada, type Ponto,
} from "@/components/desenho/tracos"

type Dados = Record<string, unknown>
const numero = (v: unknown, padrao: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : padrao)

/** O centro de cada parafuso em mm: as coordenadas digitadas ou, sem elas, o círculo (o primeiro à direita, como no cálculo). */
export function centrosDosParafusos(e: Dados): Ponto[] {
  const digitadas = (Array.isArray(e.coordenadas_mm) ? e.coordenadas_mm : [])
    .filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
  if (digitadas.length) return digitadas.map(([x, y]) => [x, y])
  return naVolta(Math.min(60, Math.max(1, Math.round(numero(e.numero_parafusos, 1)))), [0, 0], numero(e.diametro_circulo_mm, 100) / 2).map(([x, y]) => [x, -y])
}

export function JuntaMecanica({ entrada: e }: { entrada: Dados }) {
  const { t, i18n } = useTranslation()
  const mostrar = (v: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: 1, useGrouping: false })
  const centros = centrosDosParafusos(e)
  const noCirculo = !(Array.isArray(e.coordenadas_mm) && e.coordenadas_mm.length)
  const rosca = typeof e.rosca === "string" ? e.rosca : "M16"
  const d = numero(Number(/^M\s*(\d+(?:[.,]\d+)?)/i.exec(rosca)?.[1]?.replace(",", ".")), 16)
  const borda = numero(e.distancia_centro_borda_mm, 2 * d), chapa = numero(e.espessura_chapa_mm, 10)
  const [esq, dir] = [Math.min(...centros.map(([x]) => x)), Math.max(...centros.map(([x]) => x))]
  const [baixo, alto] = [Math.min(...centros.map(([, y]) => y)), Math.max(...centros.map(([, y]) => y))]
  const raio = numero(e.diametro_circulo_mm, 100) / 2
  // O quadro da vista de frente tem 250 de lado, com o centro em (170, 160).
  const meio: Ponto = noCirculo ? [0, 0] : [(esq + dir) / 2, (baixo + alto) / 2]
  const k = 125 / (noCirculo ? raio + borda : Math.max(dir - esq, alto - baixo, 1) / 2 + borda)
  const em = ([x, y]: Ponto): Ponto => [170 + (x - meio[0]) * k, 160 - (y - meio[1]) * k]
  const cabeca = Math.max(2.5, 0.82 * d * k)
  const parafusos = centros.map(em)
  // O corte: a espessura das chapas na proporção do parafuso, sem passar do papel.
  const r = 17, h = Math.min(62, Math.max(9, (chapa / d) * 2 * r))
  const folga = Math.min(8, Math.max(1.5, ((numero(e.diametro_furo_mm, d + 2) - d) / d) * r))
  const [topo, fundo] = [160 - h, 160 + h]
  const nota = (x: number, y: number, texto: string, cor = "var(--text)", ancora: "start" | "middle" | "end" = "middle") =>
    <text x={x} y={y} fill={cor} fontSize={12.5} textAnchor={ancora} dominantBaseline="middle">{texto}</text>
  return <figure className="flex min-h-72 flex-1 flex-col rounded-lg border border-line bg-panel p-2" data-testid="junta-mecanica"
    style={{ "--cor": "var(--accent)" } as CSSProperties}>
    <figcaption className="mb-1 font-medium">{t("steel.boltGroup.title", { count: centros.length, rosca, classe: String(e.classe ?? "") })}</figcaption>
    <svg viewBox="0 0 640 330" className="min-h-0 w-full flex-1" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={t("steel.boltGroup.label")}>
      {noCirculo ? <Corpo d={circulo([170, 160], 125)} e={2} /> : <Caixa x={em([esq, 0])[0] - borda * k} y={em([0, alto])[1] - borda * k}
        w={(dir - esq + 2 * borda) * k} h={(alto - baixo + 2 * borda) * k} e={2} />}
      {noCirculo && <Circ c={[170, 160]} r={raio * k} cor={FINO} e={1.2} traco={EIXO} />}
      <Centro de={[36, 160]} ate={[304, 160]} /><Centro de={[170, 26]} ate={[170, 294]} />
      {cada(parafusos, (c) => <><Corpo d={poligono(naVolta(6, c, cabeca, 30))} cor={COR} e={1.8} quanto={30} /><Circ c={c} r={cabeca * 0.52} cor={COR} e={1.2} /></>)}
      {noCirculo && <><CotaH x1={170 - raio * k} x2={170 + raio * k} y={303} de={160} />{nota(170, 318, `Ø ${mostrar(2 * raio)} mm`)}</>}

      <Caixa x={400} y={topo} w={170} h={h} corte /><Caixa x={440} y={160} w={170} h={h} corte />
      <Caixa x={505 - r - folga} y={topo} w={2 * (r + folga)} h={2 * h} cor={FINO} e={1} brilho={null} quanto={0} />
      <Caixa x={505 - r} y={topo} w={2 * r} h={2 * h} cor={COR} brilho="em-pe" quanto={28} />
      <Rosca x={505} y1={fundo + 30} y2={fundo + 48} r={r - 1} /><Sextavada x={505} y={topo - 28} w={68} h={23} /><Caixa x={465} y={topo - 5} w={80} h={5} cor={ACO} e={1.4} />
      <Caixa x={465} y={fundo} w={80} h={5} cor={ACO} e={1.4} /><Sextavada x={505} y={fundo + 5} w={68} h={25} />
      <Centro de={[505, topo - 44]} ate={[505, fundo + 58]} />
      <CotaV x={630} y1={160} y2={fundo} de={610} />{nota(626, fundo + 16, `t = ${mostrar(chapa)} mm`, undefined, "end")}
      {numero(e.carga_axial_kN, 0) > 0 && <><Seta de={[505, topo - 34]} ate={[505, topo - 62]} cor={CARGA} />{nota(516, topo - 52, `N = ${mostrar(numero(e.carga_axial_kN, 0))} kN`, CARGA, "start")}</>}
      {numero(e.carga_cortante_kN, 0) > 0 && <>
        <Seta de={[396, 160 - h / 2]} ate={[362, 160 - h / 2]} cor={CARGA} />{nota(392, 160 - h / 2 - 18, `V = ${mostrar(numero(e.carga_cortante_kN, 0))} kN`, CARGA, "end")}
        <Reta de={[400, 160]} ate={[610, 160]} cor={CARGA} e={1.4} traco="6 5" />
      </>}
      {numero(e.carga_axial_kN, 0) > 0 && <NoPapel c={[170, 160]} r={6} />}
    </svg>
  </figure>
}
