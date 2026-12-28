/**
 * As ferramentas da prancheta numa barra de ícones em cima do desenho, com atalho de teclado.
 * Cada ícone é o símbolo do que ele põe (apoios e cargas como aparecem no desenho); passar o mouse
 * mostra o nome, a tecla e como usar.
 */
import { MousePointer2 } from "lucide-react"
import { useEffect, type ReactNode } from "react"

import { cx } from "@/components/ui"

import type { Ferramenta } from "./Prancheta"

const T = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const

function Simbolo({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true" {...T}>{children}</svg>
}

/** O chão hachurado dos apoios. */
const Chao = ({ y = 16 }: { y?: number }) => (
  <>
    <line x1={3} y1={y} x2={17} y2={y} />
    {[5, 9, 13, 17].map((x) => <line key={x} x1={x} y1={y} x2={x - 2.5} y2={y + 2.5} strokeWidth={1} />)}
  </>
)

const ICONES: Record<string, ReactNode> = {
  selecionar: <MousePointer2 size={17} />,
  peca: <Simbolo><line x1={4} y1={15} x2={16} y2={5} strokeWidth={2.4} /><circle cx={4} cy={15} r={1.8} fill="currentColor" /><circle cx={16} cy={5} r={1.8} fill="currentColor" /></Simbolo>,
  "ligacao:pino": <Simbolo><line x1={2} y1={10} x2={8} y2={10} strokeWidth={2.2} /><line x1={12} y1={10} x2={17} y2={4} strokeWidth={2.2} /><circle cx={10} cy={10} r={2.4} /></Simbolo>,
  "apoio:engaste": <Simbolo><line x1={10} y1={3} x2={10} y2={13} strokeWidth={2.4} /><line x1={4} y1={13} x2={16} y2={13} strokeWidth={2} />{[6, 10, 14, 18].map((x) => <line key={x} x1={x} y1={13} x2={x - 3} y2={17} strokeWidth={1} />)}</Simbolo>,
  "apoio:pino": <Simbolo><circle cx={10} cy={5} r={1.6} fill="currentColor" /><path d="M10 5 L5 14 L15 14 Z" /><Chao y={14.5} /></Simbolo>,
  "apoio:rolete": <Simbolo><circle cx={10} cy={4} r={1.5} fill="currentColor" /><path d="M10 4 L5.5 11 L14.5 11 Z" /><circle cx={7} cy={13} r={1.4} /><circle cx={13} cy={13} r={1.4} /><Chao y={15.5} /></Simbolo>,
  "apoio:deslizante": <Simbolo><line x1={10} y1={2} x2={10} y2={7} strokeWidth={2.2} /><rect x={6} y={7} width={8} height={5} /><line x1={3} y1={13.5} x2={17} y2={13.5} /><line x1={3} y1={16} x2={17} y2={16} /></Simbolo>,
  "apoio:mola": <Simbolo><circle cx={10} cy={3} r={1.5} fill="currentColor" /><path d="M10 3 L10 5 L6.5 6.5 L13.5 8.5 L6.5 10.5 L13.5 12.5 L10 14 L10 15" /><Chao y={15.5} /></Simbolo>,
  "apoio-distribuido": <Simbolo><line x1={2} y1={4} x2={18} y2={4} strokeWidth={2.4} />{[5, 10, 15].map((x) => <path key={x} d={`M${x} 4.5 L${x - 1.8} 6.8 L${x + 1.8} 9.2 L${x - 1.8} 11.6 L${x} 13.5`} strokeWidth={1.2} />)}<Chao y={14} /></Simbolo>,
  forca: <Simbolo><line x1={10} y1={2} x2={10} y2={15} strokeWidth={2} /><path d="M6 11 L10 16 L14 11" strokeWidth={2} /></Simbolo>,
  momento: <Simbolo><path d="M15.5 12 A6 6 0 1 1 13 5" strokeWidth={1.9} /><path d="M10.5 3 L13.5 5 L11.5 8" strokeWidth={1.9} /><circle cx={10} cy={10} r={1.3} fill="currentColor" /></Simbolo>,
  distribuida: <Simbolo><line x1={3} y1={4} x2={17} y2={4} />{[4, 10, 16].map((x) => <g key={x}><line x1={x} y1={4} x2={x} y2={13} /><path d={`M${x - 2} 10.5 L${x} 13.5 L${x + 2} 10.5`} /></g>)}<line x1={2} y1={16} x2={18} y2={16} strokeWidth={2.2} /></Simbolo>,
  torque: <Simbolo><line x1={2} y1={14} x2={18} y2={14} strokeWidth={2.4} /><line x1={4} y1={7} x2={15} y2={7} /><path d="M10 4 L13 7 L10 10" /><path d="M13 4 L16 7 L13 10" /></Simbolo>,
}

const GRUPOS: { titulo: string; itens: { f: Ferramenta; rotulo: string; tecla: string; dica: string }[] }[] = [
  { titulo: "Desenho", itens: [
    { f: "selecionar", rotulo: "Selecionar", tecla: "V", dica: "Clique para escolher; Shift soma ou tira. Arraste uma peça ou um nó para mover; com vários escolhidos, move todos. Duplo clique numa peça escolhe a estrutura ligada a ela (aí é só arrastar). Arraste o fundo para uma janela (esquerda→direita pega o que está inteiro dentro; direita→esquerda, o que toca). Espaço + arrastar, botão do meio ou direito: move a vista. Clique numa cota para mudar a medida. Ctrl+A tudo, Ctrl+C/V/D copia, Delete apaga." },
    { f: "peca", rotulo: "Peça", tecla: "P", dica: "Clique no início e no fim. Ponta num nó ou no meio de outra peça liga as duas. Digite números para dar o comprimento e o ângulo (Tab troca de campo, Enter confirma). O: ortogonal. Continua da ponta; Esc para." },
    { f: "ligacao:pino", rotulo: "Pino entre peças", tecla: "J", dica: "Clique num nó: alterna rígida ↔ pino (cada peça gira livre ali). Para soltar só uma peça (escora), use a ponta articulada no painel da peça." },
  ] },
  { titulo: "Apoios", itens: [
    { f: "apoio:engaste", rotulo: "Engaste", tecla: "E", dica: "Trava x, y e giro." },
    { f: "apoio:pino", rotulo: "Pino", tecla: "A", dica: "Trava x e y; deixa girar." },
    { f: "apoio:rolete", rotulo: "Rolete", tecla: "R", dica: "Trava só a direção perpendicular ao chão." },
    { f: "apoio:deslizante", rotulo: "Deslizante", tecla: "S", dica: "Engaste que corre num trilho: trava o giro e a direção perpendicular ao trilho. Ângulo no painel (90 = desce livre)." },
    { f: "apoio:mola", rotulo: "Mola", tecla: "K", dica: "Segura com rigidez (N/mm)." },
    { f: "apoio-distribuido", rotulo: "Apoio distribuído", tecla: "B", dica: "A peça apoiada ao longo de um trecho (base, calço, solo). 1º clique: o início na peça; 2º: o fim na mesma peça (dois cliques no mesmo ponto = peça inteira). Depois digite a rigidez da base ou escolha Rígido." },
  ] },
  { titulo: "Cargas", itens: [
    { f: "forca", rotulo: "Força", tecla: "F", dica: "1º clique: o ponto (nó ou peça). 2º: para onde ela aponta. Depois digite o valor." },
    { f: "momento", rotulo: "Momento", tecla: "M", dica: "1º clique: o ponto. Gire o mouse em volta para o sentido e clique de novo. Depois digite o valor." },
    { f: "distribuida", rotulo: "Distribuída", tecla: "D", dica: "1º clique: o início na peça; 2º: o fim na mesma peça (dois cliques no mesmo ponto = peça inteira). No painel: vertical, perpendicular ou ao longo da peça." },
    { f: "torque", rotulo: "Torque", tecla: "T", dica: "Um clique sobre a peça: torque no eixo dela. Vale numa barra reta (eixo); o detalhe da barra mostra o giro e a tensão." },
  ] },
]

export function Paleta({ ferramenta, definir, children }: { ferramenta: Ferramenta; definir: (f: Ferramenta) => void; children?: ReactNode }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest("input,select,textarea")) return
      const item = GRUPOS.flatMap((g) => g.itens).find((i) => i.tecla.toLowerCase() === e.key.toLowerCase())
      if (item) definir(item.f)
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [definir])
  const atual = GRUPOS.flatMap((g) => g.itens).find((i) => i.f === ferramenta)
  return (
    <nav aria-label="Ferramentas da estrutura" role="toolbar"
      className="mb-1.5 flex shrink-0 flex-wrap items-center gap-x-1 gap-y-1 rounded border border-line bg-panel px-1.5 py-1 text-[12px]">
      {GRUPOS.map((g, k) => (
        <div key={g.titulo} role="group" aria-label={g.titulo} className="flex items-center gap-0.5">
          {k > 0 && <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />}
          {g.itens.map((i) => (
            <button key={i.f} type="button" title={`${i.rotulo} (${i.tecla}) · ${i.dica}`} aria-label={i.rotulo}
              onClick={() => definir(i.f)} data-testid={`ferramenta-${i.f}`} aria-pressed={ferramenta === i.f}
              className={cx("relative grid h-8 w-8 place-items-center rounded",
                ferramenta === i.f ? "bg-accent-soft text-accent ring-1 ring-accent/60" : "text-text hover:bg-surface")}>
              {ICONES[i.f]}
              {/* A letra do atalho no canto de cima, fora do chão dos apoios e da base das cargas. */}
              <kbd className="absolute top-px right-px font-mono text-[8px] leading-none text-muted/80">{i.tecla}</kbd>
            </button>
          ))}
        </div>
      ))}
      {/* O nome da ferramenta em uso: os ícones dizem o quê, aqui diz como. */}
      {atual && (
        <span className="ml-2 min-w-0 flex-1 line-clamp-2 leading-snug text-muted" data-testid="ferramenta-em-uso" title={atual.dica}>
          <b className="text-text">{atual.rotulo}</b> · {atual.dica}
        </span>
      )}
      {children}
    </nav>
  )
}
