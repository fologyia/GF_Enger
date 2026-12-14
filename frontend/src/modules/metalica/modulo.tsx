import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaFlambagemDeColunas } from "./CentroDaFlambagemDeColunas"
import { CentroDaVigaDePiso } from "./CentroDaVigaDePiso"

import { CentroDaVerificacao, type FerramentaAco } from "./CentroDaVerificacao"

function tela(ferramenta: FerramentaAco): TelaDaFerramenta {
  return { centro: () => <CentroDaVerificacao ferramenta={ferramenta} /> }
}

export const telas = {
  contraventamento_estrutura: tela("contraventamento_estrutura"),
  degrau_escada: tela("degrau_escada"),
  forcas_localizadas: tela("forcas_localizadas"),
  monovia: tela("monovia"),
  viga_mista: tela("viga_mista"),
  contencao_lateral: tela("contencao_lateral"),
  aberturas_alma: tela("aberturas_alma"),
  tercas: tela("tercas"),
  escada_marinheiro: tela("escada_marinheiro"),
  viga_de_piso: { centro: CentroDaVigaDePiso },
  flambagem_colunas: { centro: CentroDaFlambagemDeColunas },
  ligacoes_estruturais: tela("ligacoes_estruturais"),
  projeto_parafusos: tela("projeto_parafusos"),
  emenda_pilar: tela("emenda_pilar"),
  ligacao_rigida: tela("ligacao_rigida"),
  nos_tubulares: tela("nos_tubulares"),
  ligacao_contraventamento: tela("ligacao_contraventamento"),
  placa_de_base: tela("placa_de_base"),
  fadiga_estrutural: tela("fadiga_estrutural"),
  incendio: tela("incendio"),
} satisfies Record<string, TelaDaFerramenta>
