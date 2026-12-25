/** Os modelos prontos do Montador de fluidos por assunto. Um modelo novo do motor que não esteja aqui aparece em "Outros". */
export const ASSUNTOS: Record<string, readonly string[]> = {
  pipes: ["Vazão num tubo por gravidade", "Diâmetro mínimo do tubo", "Velocidade no tubo", "Peças pelo Crane: vazão por gravidade",
    "Gás natural: diâmetro do tubo", "Lâmina num canal", "Golpe de aríete"],
  pumps: ["Ponto de operação da bomba", "Potência da bomba", "Altura da bomba", "Altura máxima de sucção"],
  meters: ["Medidor de orifício", "Placa de orifício pela ISO 5167", "Válvula de controle: K_v pedido"],
  forces: ["Pressão numa profundidade", "Força numa comporta", "Empuxo", "Arrasto numa peça"],
}
/** O modelo em branco: a conta é digitada. */
export const PROPRIA = "Fórmula própria"
