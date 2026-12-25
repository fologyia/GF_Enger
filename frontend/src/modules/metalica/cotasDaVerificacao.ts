/**
 * Que campo da entrada cada cota dos desenhos de verificação edita. Os textos das cotas são os dos
 * desenhos do núcleo (`core/desenho_*.py`); o desenho sem cota reconhecida fica só para ver.
 */
import type { TFunction } from "i18next"

import type { EdicaoNoDesenho } from "@/components/DesenhoEditavel"

type Entrada = Record<string, unknown>
/** `inicio` é o começo do texto da cota; `titulo`, a chave do nome quando ela abre mais de um campo. */
type Cota = { inicio: string | RegExp; campos: string[]; titulo?: string }

const K = "steel.dimension."
const INTEIROS = ["fileiras", "por_fileira"]
/** Cotas em milímetros cujo nome não diz a unidade. */
const EM_MM = ["g", "s", "ec", "ep", "sh", "sv", "ewc", "ewv", "bp", "tp", "bw", "twp", "pfo", "pfi", "de"]

const rigida = (p = ""): Cota[] => [
  { inicio: "g = ", campos: [p + "g"] },
  { inicio: "pfo = ", campos: [p + "pfo", p + "de"], titulo: K + "outerRows" },
  { inicio: "pfi = ", campos: [p + "pfi"] },
  { inicio: "Chapa ", campos: [p + "bp", p + "tp"], titulo: K + "endPlate" },
]

const COTAS: Record<string, Cota[]> = {
  "emenda_pilar/verificar": [
    { inicio: "g = ", campos: ["g"] }, { inicio: "s = ", campos: ["s"] },
    { inicio: "e_c = ", campos: ["ec"] }, { inicio: "e_p = ", campos: ["ep"] },
    { inicio: "s_h = ", campos: ["sh"] }, { inicio: "s_v = ", campos: ["sv"] },
    { inicio: "e_wc = ", campos: ["ewc"] }, { inicio: "e_wv = ", campos: ["ewv"] },
    { inicio: "tala da mesa:", campos: ["bp", "tp"], titulo: K + "flangePlate" },
    { inicio: "tala da alma:", campos: ["bw", "twp"], titulo: K + "webPlate" },
  ],
  "ligacao_rigida/verificar": rigida(),
  "ligacao_rigida/enrijecida": [
    ...rigida("ligacao."),
    { inicio: "h_st = ", campos: ["ligacao.pfo", "ligacao.de"], titulo: K + "outerRows" },
    { inicio: "L_st = ", campos: ["comprimento_enrijecedor_mm", "espessura_enrijecedor_mm"], titulo: K + "stiffener" },
  ],
  "nos_tubulares/verificar": [
    { inicio: "g = ", campos: ["g"] },
    { inicio: "θ₁ = ", campos: ["theta1", "theta2"], titulo: K + "angles" },
  ],
  "ligacao_contraventamento/verificar": [
    { inicio: "l_h = ", campos: ["lh_mm"] }, { inicio: "l_v = ", campos: ["lv_mm"] },
    { inicio: "P = ", campos: ["P_tracao_kN", "P_compressao_kN", "theta_graus"], titulo: K + "load" },
    { inicio: "chapa t = ", campos: ["t_chapa_mm"] },
    { inicio: "solda ", campos: ["perna_na_viga_mm", "perna_na_coluna_mm"], titulo: K + "weld" },
    { inicio: /parafusos /, campos: ["fileiras", "por_fileira", "passo_mm", "gabarito_mm"], titulo: K + "bolts" },
  ],
  // Ao dimensionar, a chapa e os parafusos são escolhidos pelo programa: só a força é dado.
  "ligacao_contraventamento/dimensionar": [
    { inicio: "P = ", campos: ["P_tracao_kN", "P_compressao_kN", "theta_graus"], titulo: K + "load" },
  ],
}

/** Onde o desenho é imagem: as medidas que ele mostra, para mudar em etiquetas em cima dele. */
export function medidasDaImagem(ferramenta: string, entrada: Entrada): string[] {
  if (ferramenta === "placa_de_base") {
    return ["n_chumbadores", "a1_mm", "a2_mm", "t_placa_mm", "d_b_mm", "h_ef_mm", "bloco_x_mm", "bloco_y_mm",
      "bloco_z_mm"].filter((k) => Number(entrada[k]) > 0) // zero é o que o programa decide
  }
  if (ferramenta === "projeto_parafusos") {
    const digitadas = ["coordenadas_mm", "coordenadas"].some((k) => Array.isArray(entrada[k]) && entrada[k].length)
    return [...digitadas ? [] : ["numero_parafusos", "diametro_circulo_mm", "n_lin", "n_col", "s", "g"], "espessura_chapa_mm", "diametro_furo_mm",
      "distancia_centro_borda_mm", "t", "e", "e_v"].filter((k) => typeof entrada[k] === "number")
  }
  if (ferramenta !== "ligacoes_estruturais") return []
  // Nas ligações, o que tem medida (_mm) ou é contagem (n_), sem os esforços.
  return Object.keys(entrada).filter((k) => typeof entrada[k] === "number" && (k.endsWith("_mm") || k.startsWith("n_"))
    && !k.includes("_sd") && !k.includes("arredondamento"))
}

const ler = (entrada: Entrada, caminho: string): unknown =>
  caminho.split(".").reduce<unknown>((v, chave) => (v as Entrada | undefined)?.[chave], entrada)

/** A entrada com o campo de `caminho` ("g" ou "ligacao.g") trocado. */
export function comValor(entrada: Entrada, caminho: string, valor: number): Entrada {
  const [chave = "", ...resto] = caminho.split(".")
  return { ...entrada, [chave]: resto.length ? comValor((entrada[chave] ?? {}) as Entrada, resto.join("."), valor) : valor }
}

export function edicoesDoDesenho({ chave, rotulos, entrada, bloqueados, mudar, nomeDoCampo, t }: {
  /** `ferramenta/modo`. */
  chave: string
  /** Os rótulos deste desenho: só entram as cotas que aparecem nele. */
  rotulos: string[]
  entrada: Entrada; bloqueados: string[]; mudar: (caminho: string, v: number) => void
  nomeDoCampo: (campo: string) => string; t: TFunction
}): EdicaoNoDesenho[] {
  return (COTAS[chave] ?? []).flatMap((cota) => {
    const casa = (rotulo: string) => typeof cota.inicio === "string"
      ? rotulo.trimStart().startsWith(cota.inicio) : cota.inicio.test(rotulo)
    if (!rotulos.some(casa)) return []
    const campos = cota.campos.flatMap((caminho) => {
      const valor = ler(entrada, caminho)
      if (typeof valor !== "number" || bloqueados.includes(caminho.split(".")[0]!)) return []
      const nome = caminho.split(".").at(-1)!
      const inteiro = INTEIROS.includes(nome)
      return [{
        rotulo: nomeDoCampo(nome) + (EM_MM.includes(nome) ? " (mm)" : ""), valor,
        minimo: inteiro ? 1 : 0, passo: inteiro ? 1 : undefined, mudar: (v: number) => mudar(caminho, v),
      }]
    })
    if (!campos.length) return []
    return [{ titulo: cota.titulo ? t(cota.titulo) : campos[0]!.rotulo, casa, campos }]
  })
}
