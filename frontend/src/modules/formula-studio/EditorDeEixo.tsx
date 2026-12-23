import { useState } from "react"

import { Botao } from "@/components/ui"
import type { Acao, EditorDeEixo, ElementoDeEixo, TrechoDeEixo } from "@/types/montador"

type Linha = Record<string, string | number | boolean>
type Coluna = { chave: string; rotulo: string } & (
  | { tipo: "texto" | "bool" }
  | { tipo: "escolha"; opcoes: string[] }
  | { tipo: "numero"; padrao: number }
)

const celula = "border-t border-line px-2 py-1 text-left"
const campo = "h-7 w-full rounded border border-line bg-surface px-1.5 text-[12px]"

function Tabela({
  titulo, colunas, linhas, mudar, nova, singular,
}: {
  titulo: string
  colunas: Coluna[]
  linhas: Linha[]
  mudar: (linhas: Linha[]) => void
  nova: Linha
  singular: string
}) {
  return (
    <div className="space-y-1">
      <h4 className="font-semibold">{titulo}</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr>
              {colunas.map((c) => <th key={c.chave} scope="col" className="px-2 text-left font-medium whitespace-nowrap">{c.rotulo}</th>)}
              <th scope="col" className="sr-only">Ações</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((linha, i) => (
              <tr key={i}>
                {colunas.map((c) => {
                  const rotulo = `${singular} ${i + 1}, ${c.rotulo}`
                  const valor = linha[c.chave]
                  const editar = (v: Linha[string]) =>
                    mudar(linhas.map((outra, k) => k === i ? { ...outra, [c.chave]: v } : outra))
                  return (
                    <td key={c.chave} className={celula}>
                      {c.tipo === "bool" ? (
                        <input type="checkbox" aria-label={rotulo} checked={!!valor} onChange={(e) => editar(e.target.checked)} />
                      ) : c.tipo === "escolha" ? (
                        <select aria-label={rotulo} className={campo} value={String(valor)} onChange={(e) => editar(e.target.value)}>
                          {c.opcoes.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      ) : (
                        <input
                          aria-label={rotulo}
                          className={`${campo} ${c.tipo === "texto" ? "min-w-32" : "min-w-20 font-mono"}`}
                          inputMode={c.tipo === "numero" ? "decimal" : undefined}
                          value={typeof valor === "number" ? String(valor).replace(".", ",") : String(valor)}
                          onChange={(e) => editar(e.target.value)}
                        />
                      )}
                    </td>
                  )
                })}
                <td className={celula}>
                  <Botao aria-label={`Remover ${singular.toLowerCase()} ${i + 1}`} onClick={() => mudar(linhas.filter((_, k) => k !== i))}>
                    Remover
                  </Botao>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Botao onClick={() => mudar([...linhas, { ...nova }])}>Adicionar {singular.toLowerCase()}</Botao>
    </div>
  )
}

function converter(linhas: Linha[], colunas: Coluna[], tabela: string): Linha[] {
  return linhas.map((linha, i) => {
    const nova = { ...linha }
    for (const c of colunas) {
      const valor = nova[c.chave]
      if (c.tipo !== "numero" || typeof valor !== "string") continue
      if (!valor.trim()) {
        nova[c.chave] = c.padrao
        continue
      }
      const texto = valor.trim().replace(",", ".")
      const numero = Number(texto)
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(texto) || !Number.isFinite(numero)) {
        throw new Error(`${tabela}, linha ${i + 1}, ${c.rotulo}. Digite um número finito.`)
      }
      nova[c.chave] = numero
    }
    return nova
  })
}

const mostrar = (v: number | string | null) => v === null ? "—" : typeof v === "number"
  ? v.toLocaleString("pt-BR", { maximumFractionDigits: 4 })
  : v

function Secoes({ dados }: { dados: EditorDeEixo }) {
  const { comprimento, medida, momento } = dados.unidades
  if (!dados.secoes.length) return null
  const titulos = ["Seção", "Trecho", `x (${comprimento})`, "Entalhe", "Kₜ flexão", `d (${medida})`, `M (${momento})`, `T (${momento})`, "Uso à fadiga (%)", "Uso ao escoamento (%)"]
  return (
    <div className="space-y-1">
      <h4 className="font-semibold">Seções conferidas</h4>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap">
          <thead><tr>{titulos.map((t) => <th key={t} scope="col" className="px-2 text-left font-medium">{t}</th>)}</tr></thead>
          <tbody>
            {dados.secoes.map((s) => (
              <tr key={s.secao}>
                {[s.secao, s.trecho, s.x, s.entalhe, s.kt, s.diametro, s.momento, s.torque, s.fadiga, s.escoamento]
                  .map((v, i) => <td key={titulos[i]} className={celula}>{mostrar(v)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function TabelasDoEixo({
  no, dados, ocupado, erroDoPedido, aplicar,
}: {
  no: string
  dados: EditorDeEixo
  ocupado: boolean
  erroDoPedido: string | null
  aplicar: (acao: Acao) => void
}) {
  const [trechos, mudarTrechos] = useState<Linha[]>(dados.trechos)
  const [elementos, mudarElementos] = useState<Linha[]>(dados.elementos)
  const [erro, definirErro] = useState("")
  const { comprimento, medida } = dados.unidades
  const { entalhes, funcoes, sentidos, torques, binarios } = dados.opcoes
  const mudouTrechos = JSON.stringify(trechos) !== JSON.stringify(dados.trechos)
  const mudouElementos = JSON.stringify(elementos) !== JSON.stringify(dados.elementos)
  const colunasTrechos: Coluna[] = [
    { chave: "nome", rotulo: "Nome", tipo: "texto" },
    { chave: "comprimento", rotulo: `Comprimento (${comprimento})`, tipo: "numero", padrao: 0 },
    { chave: "relacao", rotulo: "Diâmetro / d", tipo: "numero", padrao: 1 },
    { chave: "entalhe", rotulo: "Entalhe", tipo: "escolha", opcoes: entalhes },
    { chave: "raio", rotulo: "Raio do canto no fim / d", tipo: "numero", padrao: 0.02 },
  ]
  const colunasElementos: Coluna[] = [
    { chave: "nome", rotulo: "Nome", tipo: "texto" },
    { chave: "x", rotulo: `Posição x (${comprimento})`, tipo: "numero", padrao: 0 },
    { chave: "funcao", rotulo: "Função", tipo: "escolha", opcoes: funcoes },
    { chave: "vertical", rotulo: "Força vertical", tipo: "escolha", opcoes: sentidos },
    { chave: "horizontal", rotulo: "Força horizontal", tipo: "escolha", opcoes: sentidos },
    { chave: "torque", rotulo: "Torque", tipo: "escolha", opcoes: torques },
    { chave: "axial", rotulo: "Força axial", tipo: "bool" },
    { chave: "raio", rotulo: `Raio da axial (${medida})`, tipo: "numero", padrao: 0 },
    { chave: "binario", rotulo: "Binário da axial", tipo: "escolha", opcoes: binarios },
    { chave: "massa", rotulo: "Massa (kg)", tipo: "numero", padrao: 0 },
    { chave: "engrenagem", rotulo: "Conferir inclinação", tipo: "bool" },
  ]

  return (
    <section className="space-y-2 border-b border-line p-3 text-[12px]" aria-label={`Eixo com trechos · ${no}`}>
      <h3 className="text-[13px] font-semibold">Eixo com trechos · {no}</h3>
      {dados.problemas.length > 0 && (
        <ul className="list-disc pl-4 text-warn" aria-label="Problemas no arranjo do eixo">
          {dados.problemas.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <form onSubmit={(e) => {
        e.preventDefault()
        if (ocupado || (!mudouTrechos && !mudouElementos)) return
        try {
          const novosTrechos = mudouTrechos
            ? converter(trechos, colunasTrechos, "Trechos") as TrechoDeEixo[] : undefined
          const novosElementos = mudouElementos
            ? converter(elementos, colunasElementos, "Elementos") as ElementoDeEixo[] : undefined
          definirErro("")
          aplicar({ acao: "eixo", no, trechos: novosTrechos, elementos: novosElementos })
        } catch (falha) {
          definirErro(falha instanceof Error ? falha.message : String(falha))
        }
      }}>
        <fieldset disabled={ocupado} className="space-y-2">
          <Tabela titulo="Trechos, da esquerda para a direita" singular="Trecho" colunas={colunasTrechos}
            linhas={trechos} nova={dados.novo_trecho} mudar={mudarTrechos} />
          <Tabela titulo="Mancais, engrenagens, polias e acoplamentos" singular="Elemento" colunas={colunasElementos}
            linhas={elementos} nova={dados.novo_elemento} mudar={mudarElementos} />
          <Botao type="submit" variante="primario" disabled={!mudouTrechos && !mudouElementos}>Aplicar alterações do eixo</Botao>
        </fieldset>
        {(erro || erroDoPedido) && <p role="alert" className="mt-1 text-err">{erro || erroDoPedido}</p>}
      </form>
      <p className="text-muted">
        O diâmetro de cada trecho é {dados.chave_d} multiplicado pela relação da tabela.
        Alterar as forças e os torques pode remover portas e os fios ligados a elas.
      </p>
      {dados.figura && (
        <figure>
          <img className="desenho-no-tema mx-auto max-h-64 max-w-full object-contain" alt="Desenho do eixo com trechos" src={`data:image/png;base64,${dados.figura.png}`} />
          <figcaption className="text-muted">{dados.figura.legenda}</figcaption>
        </figure>
      )}
      {dados.manda && <p>Neste eixo, quem manda é {dados.manda}.</p>}
      <Secoes dados={dados} />
    </section>
  )
}
