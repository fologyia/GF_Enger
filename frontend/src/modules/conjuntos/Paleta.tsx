/** As ferramentas da prancheta, com atalho de teclado. */
import { useEffect } from "react"

import { cx } from "@/components/ui"

import type { Ferramenta } from "./Prancheta"

const GRUPOS: { titulo: string; itens: { f: Ferramenta; rotulo: string; tecla: string; dica: string }[] }[] = [
  { titulo: "Desenho", itens: [
    { f: "selecionar", rotulo: "Selecionar", tecla: "V", dica: "Clique para escolher; Shift soma ou tira. Arraste o fundo para uma janela (esquerda→direita pega o que está inteiro dentro; direita→esquerda, o que toca). Arraste um nó para mover; com vários escolhidos, move todos. Ctrl+A tudo, Ctrl+C/V/D copia, Delete apaga." },
    { f: "peca", rotulo: "Peça", tecla: "P", dica: "Clique no início e no fim. Ponta num nó ou no meio de outra peça liga as duas. Digite números para dar o comprimento e o ângulo (Tab troca de campo, Enter confirma). O: ortogonal. Continua da ponta; Esc para." },
    { f: "medir", rotulo: "Medir", tecla: "C", dica: "Clique em dois pontos: distância, Δx, Δy e ângulo. Pega nó, ponto médio e alinhamentos. As medidas ficam até limpar (barra do desenho); Esc desiste." },
    { f: "ligacao:pino", rotulo: "Pino entre peças", tecla: "J", dica: "Clique num nó: alterna rígida ↔ pino (cada peça gira livre ali). Para soltar só uma peça (escora), use a ponta articulada no painel da peça." },
  ] },
  { titulo: "Apoios", itens: [
    { f: "apoio:engaste", rotulo: "Engaste", tecla: "E", dica: "Trava x, y e giro." },
    { f: "apoio:pino", rotulo: "Pino", tecla: "A", dica: "Trava x e y; deixa girar." },
    { f: "apoio:rolete", rotulo: "Rolete", tecla: "R", dica: "Trava só a direção perpendicular ao chão." },
    { f: "apoio:deslizante", rotulo: "Deslizante", tecla: "S", dica: "Engaste que corre num trilho: trava o giro e a direção perpendicular ao trilho. Ângulo no painel (90 = desce livre)." },
    { f: "apoio:mola", rotulo: "Mola", tecla: "K", dica: "Segura com rigidez (N/mm)." },
  ] },
  { titulo: "Cargas", itens: [
    { f: "forca", rotulo: "Força", tecla: "F", dica: "1º clique: o ponto (nó ou peça). 2º: para onde ela aponta. Depois digite o valor." },
    { f: "momento", rotulo: "Momento", tecla: "M", dica: "1º clique: o ponto. Gire o mouse em volta para o sentido e clique de novo. Depois digite o valor." },
    { f: "distribuida", rotulo: "Distribuída", tecla: "D", dica: "1º clique: o início na peça; 2º: o fim na mesma peça (dois cliques no mesmo ponto = peça inteira). No painel: vertical, perpendicular ou ao longo da peça." },
    { f: "torque", rotulo: "Torque", tecla: "T", dica: "Um clique sobre a peça: torque no eixo dela. Vale numa barra reta (eixo); o detalhe da barra mostra o giro e a tensão." },
  ] },
]

export function Paleta({ ferramenta, definir, compacta }: { ferramenta: Ferramenta; definir: (f: Ferramenta) => void; compacta?: boolean }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest("input,select,textarea")) return
      const item = GRUPOS.flatMap((g) => g.itens).find((i) => i.tecla.toLowerCase() === e.key.toLowerCase())
      if (item) definir(item.f)
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [definir])
  return (
    <nav aria-label="Ferramentas da estrutura" className="min-h-0 overflow-y-auto border-r border-line bg-panel p-1.5 text-[12px]">
      {GRUPOS.map((g) => (
        <div key={g.titulo} className="mb-2">
          {compacta ? <div className="mx-1 mb-1 border-t border-line" /> : <div className="px-1 pb-0.5 text-[10.5px] tracking-wide text-muted uppercase">{g.titulo}</div>}
          {g.itens.map((i) => (
            <button key={i.f} type="button" title={compacta ? `${i.rotulo} (${i.tecla}): ${i.dica}` : i.dica} aria-label={i.rotulo} onClick={() => definir(i.f)} data-testid={`ferramenta-${i.f}`}
              aria-pressed={ferramenta === i.f}
              className={cx("flex h-7 w-full items-center rounded text-left", compacta ? "justify-center px-0" : "justify-between px-2",
                ferramenta === i.f ? "bg-accent-soft font-semibold text-accent" : "hover:bg-surface")}>
              {compacta ? <span className="font-mono text-[12px]">{i.tecla}</span> : <>{i.rotulo}<kbd className="text-[10px] text-muted">{i.tecla}</kbd></>}
            </button>
          ))}
        </div>
      ))}
    </nav>
  )
}
