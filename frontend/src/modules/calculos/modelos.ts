/**
 * Começos prontos, de assuntos bem diferentes: cada um é um caderno pequeno, com o estudo já escolhido.
 * As linhas estão na escrita guardada (ponto nos decimais), nas duas línguas do programa.
 */
import { calcular, type Resultado } from "@/lib/calculo/caderno"
import { emTexto } from "@/lib/calculo/escrever"
import { matrizDe, type Estudo, type Matriz } from "@/lib/calculo/estudo"
import type { Escrita } from "@/lib/calculo/ler"

import type { Conteudo } from "./dados"
import { montarConteudo } from "./resumo"

interface Modelo { id: string; pt: readonly string[]; en: readonly string[]; /** O resultado que se estuda, em cada língua. */ estudar: readonly [pt: string, en: string]; limite?: Estudo["limite"] }

const MODELOS: readonly Modelo[] = [
  {
    id: "beam", estudar: ["Flecha", "Deflection"], limite: { sentido: "max", valor: "L / 300" },
    pt: ["# Viga de madeira apoiada nas pontas", "L = 4 m", "b = 8 cm", "h = 20 cm", "q = 2.5 kN/m", "E = 12 GPa", "I = b * h^3 / 12 -> cm⁴", "Flecha = 5 * q * L^4 / (384 * E * I) -> mm", "Limite = L / 300 -> mm"],
    en: ["# Timber beam on two supports", "L = 4 m", "b = 8 cm", "h = 20 cm", "q = 2.5 kN/m", "E = 12 GPa", "I = b * h^3 / 12 -> cm⁴", "Deflection = 5 * q * L^4 / (384 * E * I) -> mm", "Limit = L / 300 -> mm"],
  },
  {
    id: "loan", estudar: ["Parcela", "Payment"],
    pt: ["# Financiamento", "Valor = R$ 90000", "Taxa = 1.2% a.m.", "Meses = 48", "Parcela = pgto(Taxa; Meses; -Valor)", "Total pago = Parcela * Meses", "Juros = Total_pago - Valor"],
    en: ["# Loan", "Amount = $ 90000", "Rate = 1.2%", "Months = 48", "Payment = pgto(Rate; Months; -Amount)", "Total paid = Payment * Months", "Interest = Total_paid - Amount"],
  },
  {
    id: "savings", estudar: ["Total", "Total"],
    pt: ["# Guardar todo mês", "Aporte = R$ 800", "Rendimento = 0.9% a.m.", "Meses = 120", "Total = vf(Rendimento; Meses; -Aporte)", "Guardado = Aporte * Meses", "Ganho = Total - Guardado"],
    en: ["# Saving every month", "Deposit = $ 800", "Return = 0.9%", "Months = 120", "Total = vf(Return; Months; -Deposit)", "Deposited = Deposit * Months", "Gain = Total - Deposited"],
  },
  {
    id: "price", estudar: ["Preço", "Price"],
    pt: ["# Preço de venda", "Custo = R$ 48", "Despesas = 12%", "Imposto = 9%", "Lucro = 20%", "Preço = Custo / (1 - Despesas - Imposto - Lucro)", "Ganho = Preço * Lucro"],
    en: ["# Selling price", "Cost = $ 48", "Expenses = 12%", "Tax = 9%", "Profit = 20%", "Price = Cost / (1 - Expenses - Tax - Profit)", "Earned = Price * Profit"],
  },
  {
    id: "trip", estudar: ["Cada um", "Each"],
    pt: ["# Viagem de carro", "Distância = 850 km", "Consumo = 11 km/L", "Gasolina = R$ 6.19/L", "Pedágio = R$ 96", "Pessoas = 4", "Custo = Distância / Consumo * Gasolina + Pedágio", "Cada um = Custo / Pessoas"],
    en: ["# Road trip", "Distance = 850 km", "Economy = 11 km/L", "Fuel = $ 1.10/L", "Tolls = $ 18", "People = 4", "Cost = Distance / Economy * Fuel + Tolls", "Each = Cost / People"],
  },
  {
    id: "energy", estudar: ["Conta", "Bill"],
    pt: ["# Ar-condicionado no mês", "Potência = 1.1 kW", "Horas por dia = 8 h", "Dias = 30", "Tarifa = R$ 0.92/kWh", "Consumo = Potência * Horas_por_dia * Dias -> kWh", "Conta = Consumo * Tarifa"],
    en: ["# Air conditioning in a month", "Power = 1.1 kW", "Hours a day = 8 h", "Days = 30", "Tariff = $ 0.17/kWh", "Use = Power * Hours_a_day * Days -> kWh", "Bill = Use * Tariff"],
  },
  {
    id: "paint", estudar: ["Tinta", "Paint"],
    pt: ["# Tinta para a parede", "Largura = 6 m", "Altura = 2.8 m", "Demãos = 2", "Rendimento = 12 m²/L", "Tinta = Largura * Altura * Demãos / Rendimento -> L"],
    en: ["# Paint for a wall", "Width = 6 m", "Height = 2.8 m", "Coats = 2", "Coverage = 12 m²/L", "Paint = Width * Height * Coats / Coverage -> L"],
  },
  {
    id: "run", estudar: ["Tempo", "Time"],
    pt: ["# Ritmo de corrida", "Distância = 10 km", "Ritmo = 5.5 min/km", "Tempo = Distância * Ritmo -> min", "Velocidade = 1 / Ritmo -> km/h"],
    en: ["# Running pace", "Distance = 10 km", "Pace = 5.5 min/km", "Time = Distance * Pace -> min", "Speed = 1 / Pace -> km/h"],
  },
]

export interface ModeloPronto { id: string; nome: string; conteudo: Conteudo; base: Resultado; matriz: Matriz | null; /** "Flecha", "13,02 mm" */ resultado: { nome: string; valor: string } | null }

export function modelosProntos(escrita: Escrita): ModeloPronto[] {
  return MODELOS.map((m) => {
    let n = 0
    const linhas = escrita === "en" ? m.en : m.pt, conteudo = montarConteudo(linhas, () => `${m.id}${n++}`, { resultado: m.estudar[escrita === "en" ? 1 : 0], ...(m.limite ? { limite: m.limite } : {}) })
    const base = calcular(conteudo.contas, [], { escrita }), estudo = conteudo.blocos.find((b): b is Estudo => b.tipo === "estudo"), alvo = estudo && base.contas.get(estudo.resultado)
    return { id: m.id, nome: linhas[0]!.replace(/^#\s*/, ""), conteudo, base, matriz: estudo ? matrizDe(estudo, { contas: conteudo.contas, tabelas: [], opcoes: { escrita }, base }) : null,
      resultado: alvo ? { nome: alvo.nome ?? "", valor: emTexto(alvo.valor, alvo.u, alvo.tipo, escrita) } : null }
  })
}
/** O mesmo caderno com identificadores novos, pronto para guardar. */
export function copiarConteudo(c: Conteudo, novoId: () => string): Conteudo {
  const ids = new Map([...c.contas.map((l) => l.id), ...c.blocos.map((b) => b.id)].map((id) => [id, novoId()]))
  return JSON.parse(JSON.stringify(c), (_, v: unknown) => (typeof v === "string" ? ids.get(v) ?? v : v)) as Conteudo
}
