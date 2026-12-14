import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDoModelo, type FerramentaModelo } from "./CentroDoModelo"

function tela(ferramenta: FerramentaModelo): TelaDaFerramenta {
  return { centro: () => <CentroDoModelo ferramenta={ferramenta} /> }
}

export const telas = {
  origem_do_modelo: tela("origem_do_modelo"),
  enviar_do_robot: tela("enviar_do_robot"),
  esforcos_modelo: tela("esforcos_modelo"),
  reacoes_nas_bases: tela("reacoes_nas_bases"),
  nomes_das_barras: tela("nomes_das_barras"),
  colunas_do_modelo: tela("colunas_do_modelo"),
  sensores_do_modelo: tela("sensores_do_modelo"),
  modelo_3d: tela("modelo_3d"),
  lista_de_material: tela("lista_de_material"),
} satisfies Record<string, TelaDaFerramenta>
