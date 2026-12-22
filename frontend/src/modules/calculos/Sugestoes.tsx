/** Os nomes e as funções que cabem onde se está digitando. */
import { cx } from "@/components/ui"
import type { Resultado } from "@/lib/calculo/caderno"
import { emTexto } from "@/lib/calculo/escrever"
import { FUNCOES_DE_CADERNO, nomeDaFuncao } from "@/lib/calculo/funcoes"
import { nomeDeFormula, type Escrita } from "@/lib/calculo/ler"
import { semAcento } from "@/lib/calculo/texto"
import type { TabelaDoCaderno } from "@/lib/calculo/caderno"

import { NomeBonito, usoDaFuncao } from "./comum"

export interface Sugestao { chave: string; escrever: string; nome: string; detalhe: string; funcao?: boolean }

/** A palavra que se está digitando antes do cursor. Depois de um número, é unidade, e não nome. */
export function palavraNoCursor(texto: string, cursor: number): { de: number; palavra: string } | null {
  const antes = texto.slice(0, cursor), m = /(?:^|[^\p{L}\p{Nd}_.])([\p{L}_][\p{L}\p{Nd}_.]*)$/u.exec(antes)
  if (!m) return null
  const palavra = m[1]!, de = cursor - palavra.length, resto = antes.slice(0, de).trimEnd()
  if (/[\d)²³⁴%]$/.test(resto) || antes.trimStart().startsWith("#") || antes.trimStart().startsWith("//")) return null
  // Antes do "=", a pessoa está dando um nome novo.
  return texto.includes("=") || /[-+*/^(;<>×÷]/.test(resto) || de > 0 || palavra.length > 1 ? { de, palavra } : null
}

export function sugerir(palavra: string, resultado: Resultado, tabelas: readonly TabelaDoCaderno[], escrita: Escrita, menos?: string, dona?: TabelaDoCaderno): Sugestao[] {
  const busca = semAcento(palavra), combina = (nome: string) => semAcento(nome).startsWith(busca) || (busca.length > 1 && semAcento(nome).includes(`_${busca}`))
  const contas = [...resultado.contas.values()].filter((c) => c.nome && c.id !== menos).map((c): Sugestao => ({ chave: c.id, escrever: nomeDeFormula(c.nome!), nome: nomeDeFormula(c.nome!), detalhe: c.erro ? "" : emTexto(c.valor, c.u, c.tipo, escrita) }))
  // Dentro da própria tabela, a coluna se escreve só com o nome dela.
  const daqui = (dona?.colunas ?? []).map((c): Sugestao => ({ chave: c.id, escrever: nomeDeFormula(c.nome), nome: nomeDeFormula(c.nome), detalhe: c.unidade ?? "" }))
  const colunas = tabelas.flatMap((t) => t.colunas.map((c): Sugestao => { const nome = `${nomeDeFormula(t.nome)}.${nomeDeFormula(c.nome)}`; return { chave: `${t.id}.${c.id}`, escrever: nome, nome, detalhe: c.unidade ?? "" } }))
  const funcoes = FUNCOES_DE_CADERNO.map((f): Sugestao => { const nome = nomeDaFuncao(f.id, escrita === "en"); return { chave: `fn:${f.id}`, escrever: `${nome}(`, nome, detalhe: usoDaFuncao(f.uso), funcao: true } })
  const achadas = [...daqui.filter((s) => combina(s.nome)), ...contas.filter((s) => combina(s.nome)), ...colunas.filter((s) => combina(s.nome) || combina(s.nome.split(".")[1]!)), ...(busca.length > 1 ? funcoes.filter((s) => semAcento(s.nome).startsWith(busca)) : [])]
  // Já escreveu um nome inteiro: não há o que sugerir.
  return achadas.some((s) => !s.funcao && s.nome === palavra) || (achadas.length === 1 && semAcento(achadas[0]!.nome) === busca) ? [] : achadas.slice(0, 8)
}

export function ListaDeSugestoes({ itens, marcada, usar }: { itens: readonly Sugestao[]; marcada: number; usar: (s: Sugestao) => void }) {
  return <ul role="listbox" className="absolute top-full left-0 z-30 mt-1 min-w-64 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-xl">
    {itens.map((s, i) => <li key={s.chave} role="option" aria-selected={i === marcada} onMouseDown={(e) => { e.preventDefault(); usar(s) }}
      className={cx("flex cursor-pointer items-baseline gap-4 px-2.5 py-1 text-[13px]", i === marcada ? "bg-accent-soft" : "hover:bg-surface")}>
      <span className={s.funcao ? "text-purple" : "font-medium"}>{s.funcao ? s.nome : <NomeBonito nome={s.nome} />}</span><span className="ml-auto text-[12px] text-muted">{s.detalhe}</span>
    </li>)}
  </ul>
}
