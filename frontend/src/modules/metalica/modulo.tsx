import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaFlambagemDeColunas } from "./CentroDaFlambagemDeColunas"
import { CentroDaVigaDePiso } from "./CentroDaVigaDePiso"

import { CentroDaVerificacao, type FerramentaAco } from "./CentroDaVerificacao"

function tela(ferramenta: FerramentaAco): TelaDaFerramenta {
  return { centro: () => <CentroDaVerificacao ferramenta={ferramenta} />, inspetor: LugarDoInspetor, inferior: LugarInferior }
}

export const telas = {
  viga_de_piso: { centro: CentroDaVigaDePiso, inspetor: LugarDoInspetor, inferior: LugarInferior },
  flambagem_colunas: { centro: CentroDaFlambagemDeColunas, inspetor: LugarDoInspetor, inferior: LugarInferior },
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
