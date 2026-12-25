import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import { FormulasRecebidas } from "@/modules/formulas/formulas-de-artigos/Recebidas"
import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaContencaoLateral } from "./CentroDaContencaoLateral"
import { CentroDaFlambagemDeColunas } from "./CentroDaFlambagemDeColunas"
import { CentroDaVigaDePiso } from "./CentroDaVigaDePiso"

import { CentroDaVerificacao, type FerramentaAco } from "./CentroDaVerificacao"

function tela(ferramenta: FerramentaAco): TelaDaFerramenta {
  return { centro: () => <CentroDaVerificacao ferramenta={ferramenta} />, inspetor: LugarDoInspetor, inferior: LugarInferior }
}

export const telas = {
  contraventamento_estrutura: tela("contraventamento_estrutura"),
  degrau_escada: tela("degrau_escada"),
  escada_marinheiro: tela("escada_marinheiro"),
  estruturas_aco: tela("estruturas_aco"),
  forcas_localizadas: tela("forcas_localizadas"),
  monovia: tela("monovia"),
  viga_mista: tela("viga_mista"),
  aberturas_alma: tela("aberturas_alma"),
  tercas: tela("tercas"),
  contencao_lateral: { centro: CentroDaContencaoLateral, inspetor: LugarDoInspetor, inferior: LugarInferior },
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
  formulas_recebidas_metalica: { centro: () => <FormulasRecebidas area="metalica" /> },
} satisfies Record<string, TelaDaFerramenta>
