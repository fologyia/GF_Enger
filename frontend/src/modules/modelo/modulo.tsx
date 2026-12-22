import { LugarDoInspetor, LugarInferior } from "@/modules/plataforma/TelaDeCalculo"
import type { TelaDaFerramenta } from "@/modules/registro"

import { CentroDoModelo, type FerramentaModelo } from "./CentroDoModelo"

function tela(ferramenta: FerramentaModelo): TelaDaFerramenta {
  return { centro: () => <CentroDoModelo ferramenta={ferramenta} /> }
}

/** As consultas têm resposta e tabelas: usam também o painel da direita e o de baixo. */
function consulta(ferramenta: FerramentaModelo): TelaDaFerramenta {
  return { ...tela(ferramenta), inspetor: LugarDoInspetor, inferior: LugarInferior }
}

export const telas = {
  origem_do_modelo: tela("origem_do_modelo"),
  enviar_do_robot: tela("enviar_do_robot"),
  rodar_no_solidworks: tela("rodar_no_solidworks"),
  esforcos_modelo: consulta("esforcos_modelo"),
  reacoes_nas_bases: consulta("reacoes_nas_bases"),
  nomes_das_barras: consulta("nomes_das_barras"),
  colunas_do_modelo: consulta("colunas_do_modelo"),
  sensores_do_modelo: consulta("sensores_do_modelo"),
  modelo_3d: consulta("modelo_3d"),
  lista_de_material: consulta("lista_de_material"),
} satisfies Record<string, TelaDaFerramenta>
