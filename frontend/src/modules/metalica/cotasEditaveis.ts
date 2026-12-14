import type { EdicaoNoDesenho } from "@/components/DesenhoEditavel"

import type { FerramentaAco } from "./CentroDaVerificacao"

type Campo = { nome: string; texto: string; outro?: string; minimo?: number }

type Dados = Record<string, unknown>

type FerramentaComCotas = FerramentaAco | "contencao_lateral"

const COTAS: Partial<Record<FerramentaComCotas, Campo[]>> = {
  contencao_lateral: [{ nome: "L_b", texto: "Distância entre contenções L_b =", minimo: 1 }],
  contraventamento_estrutura: [{ nome: "comprimento_x_m", texto: "L_x =" }, { nome: "largura_y_m", texto: "L_y =" }],
  escada_marinheiro: [{ nome: "altura_m", texto: "H =" }, { nome: "diametro_gaiola_mm", texto: "Ø " }],
  monovia: [{ nome: "n_roda", texto: "n =" }],
  viga_mista: [
    { nome: "tc", texto: "t_c =" }, { nome: "hF", texto: "h_F =", minimo: 0 },
    { nome: "diametro_conector", texto: "Conector Ø" },
  ],
  tercas: [
    { nome: "bw", texto: "b_w =" }, { nome: "bf", texto: "b_f =" },
    { nome: "D", texto: "D =" }, { nome: "t", texto: "Espessura t =" },
  ],
}

const LISTAS = {
  aberturas_alma: { nome: "aberturas", cotas: [
    { nome: "largura", texto: "largura =" }, { nome: "altura", texto: "altura =" },
    { nome: "x", outro: "e", texto: "Centro: x =" },
  ] },
  forcas_localizadas: { nome: "forcas", cotas: [
    { nome: "ln", texto: "ℓ_n =", minimo: 0 }, { nome: "F", texto: " · F =", minimo: 0 },
    { nome: "distancia", texto: "Distância informada à ponta:", minimo: 0 },
  ] },
} satisfies Partial<Record<FerramentaAco, { nome: string; cotas: Campo[] }>>

export function edicoesDaFigura({
  ferramenta, indice, entrada, rotular, mudar,
}: {
  ferramenta: FerramentaComCotas; indice: number; entrada: Dados
  rotular: (chave: string) => string
  mudar: (chave: string, valor: unknown) => void
}): EdicaoNoDesenho[] {
  const lista = ferramenta === "aberturas_alma" || ferramenta === "forcas_localizadas" ? LISTAS[ferramenta] : null
  const valores = lista && Array.isArray(entrada[lista.nome]) ? entrada[lista.nome] as Dados[] : null
  const item = valores?.[indice]
  const origem = item ?? entrada
  const cotas: Campo[] = lista ? (item ? lista.cotas : []) : (COTAS[ferramenta] ?? [])
  return cotas.flatMap(({ nome, texto, outro, minimo }) => {
    if (typeof origem[nome] !== "number") return []
    if (nome === "altura" && origem.forma === "Circular") return []
    if (ferramenta === "contraventamento_estrutura" && indice !== 0) return []
    if (nome === "altura_m" && indice !== 0) return []
    if (nome === "diametro_gaiola_mm" && (!entrada.gaiola || indice !== 1)) return []
    const campos = [nome, outro].flatMap((chave) => {
      if (!chave || typeof origem[chave] !== "number") return []
      return [{
        rotulo: rotular(chave), valor: origem[chave], minimo,
        mudar: (v: number) => {
          if (lista && valores) {
            mudar(lista.nome, valores.map((anterior, i) => i === indice ? { ...anterior, [chave]: v } : anterior))
          } else mudar(chave, v)
        },
      }]
    })
    return [{
      titulo: rotular(nome), campos,
      casa: (rotulo) => texto.startsWith(" ") ? rotulo.includes(texto) : rotulo.startsWith(texto),
    }]
  })
}
