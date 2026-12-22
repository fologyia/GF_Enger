/**
 * Desenho 2D do núcleo em SVG: as primitivas de `core.cena_3d.desenho_para_dicionario` (o mesmo
 * desenho que o memorial grava em PNG). Porta de `components/cena_3d_svg.svg_da_cena` e de
 * `components/desenho_svg.py` do programa original, nas cores do tema (`desenho/cores`): título no
 * canto, setas com ponta triangular, etiquetas sobre pílula e a legenda das cores embaixo.
 */
import type { ReactNode } from "react"

import { corNoTema } from "@/components/desenho/cores"
import { cx } from "@/components/ui"

const FONTE = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif"
const COR_TEXTO = "#1f2328"
const COR_SUAVE = "#6b7280"
const COR_VENTO_ESCURO = "#a14f00"

type Ponto = [number, number]

export type DadosDoDesenho2D = Record<string, unknown>

/** Largura aproximada do texto, como `core.cena_3d.largura_do_texto`. */
export function larguraDoTexto(conteudo: string, tamanho: number): number {
  let estreitas = 0
  let largas = 0
  const caracteres = Array.from(conteudo)
  for (const c of caracteres) {
    if ("il.,:;|'!()[]/ ·".includes(c)) estreitas += 1
    else if ("mwMWÇ".includes(c)) largas += 1
  }
  return tamanho * (0.53 * (caracteres.length - estreitas - largas) + 0.3 * estreitas + 0.8 * largas)
}

const numero = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null
const texto = (v: unknown, padrao = ""): string => typeof v === "string" ? v : padrao

function ponto(v: unknown): Ponto | null {
  if (!Array.isArray(v) || v.length !== 2) return null
  const x = numero(v[0])
  const y = numero(v[1])
  return x === null || y === null ? null : [x, y]
}

type Ancora = "start" | "middle" | "end"
const ancoraDe = (v: unknown): Ancora => v === "start" || v === "end" ? v : "middle"

function Texto({ x, y, conteudo, tamanho = 12, ancora = "middle", cor = COR_TEXTO, peso = "normal", giro = 0 }: {
  x: number; y: number; conteudo: string; tamanho?: number; ancora?: Ancora; cor?: string; peso?: string; giro?: number
}) {
  return <text x={x} y={y} fontSize={tamanho} textAnchor={ancora} dominantBaseline="middle" fontFamily={FONTE}
    fontWeight={peso} fill={corNoTema(cor, "texto")} transform={giro ? `rotate(${giro} ${x} ${y})` : undefined}>{conteudo}</text>
}

function Linha({ a, b, cor, largura, tracejado = "", opacidade = 1 }: {
  a: Ponto; b: Ponto; cor: string; largura: number; tracejado?: string; opacidade?: number
}) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={corNoTema(cor, "traco")} strokeWidth={largura} strokeLinecap="round"
    strokeDasharray={tracejado || undefined} strokeOpacity={opacidade < 1 ? opacidade : undefined} />
}

function Poligono({ pontos, preenchimento = "none", contorno = "none", largura = 1, opacidade = 1 }: {
  pontos: Ponto[]; preenchimento?: string; contorno?: string; largura?: number; opacidade?: number
}) {
  return <polygon points={pontos.map(([x, y]) => `${x},${y}`).join(" ")} fill={corNoTema(preenchimento, "cheio")} fillOpacity={opacidade}
    stroke={corNoTema(contorno, "traco")} strokeWidth={largura} strokeLinejoin="round" />
}

/** A ponta da seta: cheia, na cor da haste. */
const Ponta = ({ pontos, cor }: { pontos: Ponto[]; cor: string }) => <polygon points={pontos.map(([x, y]) => `${x},${y}`).join(" ")} fill={corNoTema(cor, "traco")} />

/** Seta fina (força): haste e ponta triangular em `b`. */
function Seta({ a, b, cor, largura, cabeca }: { a: Ponto; b: Ponto; cor: string; largura: number; cabeca: number }) {
  const comprimento = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (comprimento <= 1e-9) return null
  const ux = (b[0] - a[0]) / comprimento
  const uy = (b[1] - a[1]) / comprimento
  const cab = Math.min(cabeca, comprimento * 0.6)
  const base: Ponto = [b[0] - cab * ux, b[1] - cab * uy]
  const meia = cab * 0.45
  return <>
    <Linha a={a} b={base} cor={cor} largura={largura} />
    <Ponta cor={cor} pontos={[b, [base[0] - meia * uy, base[1] + meia * ux], [base[0] + meia * uy, base[1] - meia * ux]]} />
  </>
}

/** Seta larga e cheia, com contorno, para a direção do vento. */
function SetaDeVento({ a, b, cor, espessura = 16 }: { a: Ponto; b: Ponto; cor: string; espessura?: number }) {
  const comprimento = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (comprimento <= 1e-9) return null
  const ux = (b[0] - a[0]) / comprimento
  const uy = (b[1] - a[1]) / comprimento
  const px = -uy
  const py = ux
  const cabeca = Math.min(espessura * 1.6, comprimento * 0.5)
  const meia = espessura / 2
  const aba = espessura * 1.05
  const bx = b[0] - cabeca * ux
  const by = b[1] - cabeca * uy
  return <Poligono preenchimento={cor} contorno={COR_VENTO_ESCURO} largura={1} pontos={[
    [a[0] + meia * px, a[1] + meia * py], [bx + meia * px, by + meia * py], [bx + aba * px, by + aba * py], b,
    [bx - aba * px, by - aba * py], [bx - meia * px, by - meia * py], [a[0] - meia * px, a[1] - meia * py],
  ]} />
}

/** Texto sobre uma pílula (não some em cima das linhas). */
function Etiqueta({ x, y, conteudo, tamanho, cor, peso, ancora }: {
  x: number; y: number; conteudo: string; tamanho: number; cor: string; peso: string; ancora: Ancora
}) {
  const largura = larguraDoTexto(conteudo, tamanho) + 10
  const altura = tamanho + 7
  const x0 = ancora === "start" ? x - 5 : ancora === "end" ? x - largura + 5 : x - largura / 2
  return <>
    <rect x={x0} y={y - altura / 2} width={largura} height={altura} rx={altura / 2} fill="var(--panel)" fillOpacity={0.92}
      stroke="var(--line)" strokeWidth={0.8} />
    <Texto x={x} y={y + 0.5} conteudo={conteudo} tamanho={tamanho} cor={cor} peso={peso} ancora={ancora} />
  </>
}

/** Os textos dos rótulos do desenho. */
export function rotulosDoDesenho(dados: DadosDoDesenho2D): string[] {
  const itens = Array.isArray(dados.itens) ? dados.itens : []
  return itens.flatMap((dado) => Array.isArray(dado) && dado[0] === "e" && typeof dado[3] === "string" ? [dado[3]] : [])
}

/** O que um rótulo clicável faz; `x` e `y` chegam em fração do quadro. */
export type EditarRotulo = (rotulo: string, x: number, y: number) => { dica: string; abrir: () => void } | null

/** Rótulo de um dado de entrada: pílula azul, que se clica (ou Enter) para editar. */
function RotuloEditavel({ x, y, conteudo, tamanho, cor, peso, ancora, dica, abrir, giro }: {
  x: number; y: number; conteudo: string; tamanho: number; cor: string; peso: string; ancora: Ancora
  dica: string; abrir: () => void; giro: number
}) {
  const largura = larguraDoTexto(conteudo, tamanho) + 16
  const altura = tamanho + 10
  const x0 = ancora === "start" ? x - 8 : ancora === "end" ? x - largura + 8 : x - largura / 2
  return <g role="button" tabIndex={0} aria-label={`${dica}: ${conteudo}`} style={{ cursor: "pointer" }}
    transform={giro ? `rotate(${giro} ${x} ${y})` : undefined}
    className="outline-none [&:focus-visible>rect]:[stroke-width:2.5] [&:hover>rect]:[stroke-width:2]"
    onClick={abrir} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); abrir() } }}>
    <title>{dica}</title>
    <rect x={x0} y={y - altura / 2} width={largura} height={altura} rx={altura / 2} fill="var(--panel)" /><rect x={x0} y={y - altura / 2} width={largura} height={altura} rx={altura / 2} fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth={1} />
    <Texto x={x} y={y + 0.5} conteudo={conteudo} tamanho={tamanho} cor={cor} peso={peso} ancora={ancora} />
  </g>
}

/** Um item do dicionário; o item estragado fica de fora, como em `desenho_de_dicionario`. */
function item(dado: unknown, chave: number, editavel?: (x: number, y: number, rotulo: string, tamanho: number,
  ancora: Ancora) => ReturnType<EditarRotulo>): ReactNode {
  if (!Array.isArray(dado)) return null
  const [tipo] = dado
  if (tipo === "p" && Array.isArray(dado[1])) {
    const pontos = dado[1].map(ponto)
    if (pontos.length < 2 || pontos.some((p) => p === null)) return null
    return <Poligono key={chave} pontos={pontos as Ponto[]} preenchimento={texto(dado[2], "none")}
      contorno={texto(dado[3], "none")} largura={numero(dado[4]) ?? 1} opacidade={numero(dado[5]) ?? 1} />
  }
  if (tipo === "l" || tipo === "s") {
    const a = ponto(dado[1])
    const b = ponto(dado[2])
    if (!a || !b) return null
    const cor = texto(dado[3], COR_TEXTO)
    if (tipo === "l") {
      return <Linha key={chave} a={a} b={b} cor={cor} largura={numero(dado[4]) ?? 1} tracejado={texto(dado[5])}
        opacidade={numero(dado[6]) ?? 1} />
    }
    if (dado[6] === true) return <SetaDeVento key={chave} a={a} b={b} cor={cor} />
    return <Seta key={chave} a={a} b={b} cor={cor} largura={numero(dado[4]) ?? 2} cabeca={numero(dado[5]) ?? 9} />
  }
  if (tipo === "e") {
    const x = numero(dado[1])
    const y = numero(dado[2])
    if (x === null || y === null) return null
    const comum = { x, y, conteudo: texto(dado[3]), cor: texto(dado[4], COR_TEXTO), tamanho: numero(dado[5]) ?? 10,
      peso: texto(dado[6], "normal"), ancora: ancoraDe(dado[8]) }
    const giro = numero(dado[9]) ?? 0
    const acao = editavel?.(x, y, comum.conteudo, comum.tamanho, giro ? 'middle' : comum.ancora)
    if (acao) return <RotuloEditavel key={chave} {...comum} {...acao} giro={giro} />
    if (dado[7] === true && !giro) return <Etiqueta key={chave} {...comum} />
    return <Texto key={chave} {...comum} giro={giro} />
  }
  return null
}

function Legenda({ x, y, itens }: { x: number; y: number; itens: [string, string][] }) {
  let posicao = x
  return <>{itens.map(([cor, rotulo], i) => {
    const inicio = posicao
    posicao += 34 + 6.1 * Array.from(rotulo).length
    return <g key={i}>
      <Linha a={[inicio, y]} b={[inicio + 20, y]} cor={cor} largura={3} />
      <Texto x={inicio + 26} y={y} conteudo={rotulo} tamanho={11} ancora="start" cor={COR_SUAVE} />
    </g>
  })}</>
}

export function Desenho2D({ dados, className, ampliar = false, caber = false, editar }: {
  dados: DadosDoDesenho2D; className?: string
  /** Ocupa toda a largura de quem o contém, em vez de parar no tamanho do quadro. */
  ampliar?: boolean
  /** Quem o contém dá a largura e a altura, e o desenho cabe nelas inteiro. */
  caber?: boolean
  editar?: EditarRotulo
}) {
  const largura = numero(dados.largura) ?? 640
  const altura = numero(dados.altura) ?? 360
  // Título vazio é desenho que já traz o seu escrito dentro: só o nome para o leitor de tela (`nome`).
  const titulo = texto(dados.titulo) || texto(dados.nome) || "Modelo em 3D"
  const subtitulo = texto(dados.subtitulo)
  const itens = Array.isArray(dados.itens) ? dados.itens : []
  const cores = (Array.isArray(dados.legenda_das_cores) ? dados.legenda_das_cores : [])
    .filter((par): par is [string, string] => Array.isArray(par) && typeof par[0] === "string" && typeof par[1] === "string")
  const editavel = editar && ((x: number, y: number, rotulo: string, tamanho: number, ancora: Ancora) => {
    const meia = larguraDoTexto(rotulo, tamanho) / 2
    const centro = ancora === "start" ? x + meia : ancora === "end" ? x - meia : x
    return editar(rotulo, centro / largura, y / altura)
  })
  // Com rótulos clicáveis o quadro é um grupo: os filhos de uma imagem somem para o leitor de tela.
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${largura} ${altura}`} role={editar ? "group" : "img"}
    aria-label={titulo} className={cx("[--cor:var(--blue)]", className)} style={caber ? undefined : { width: "100%", maxWidth: ampliar ? undefined : largura, height: "auto" }}>
    <title>{titulo}</title>
    {dados.titulo !== "" && <Texto x={22} y={24} conteudo={titulo} tamanho={15} ancora="start" peso="bold" />}
    {subtitulo && <Texto x={22} y={44} conteudo={subtitulo} tamanho={11} ancora="start" cor={COR_SUAVE} />}
    {itens.map((dado, i) => item(dado, i, editavel))}
    {cores.length > 0 && <Legenda x={130} y={altura - 18} itens={cores} />}
  </svg>
}
