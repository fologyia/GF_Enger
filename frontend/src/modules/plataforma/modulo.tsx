import { CentroDaAdministracao } from "@/modules/contas/Administracao"
import { CentroDaConta } from "@/modules/contas/Conta"
import { DocumentacaoDoProjeto } from "@/modules/documentacao/Documentacao"
import { CentroDaBiblioteca } from "@/modules/library/Biblioteca"
import { CentroDaVisaoGeral } from "@/modules/overview/VisaoGeral"
import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaSecao } from "@/modules/secao/CentroDaSecao"
import { CentroDeConfiguracoes } from "@/modules/settings/Configuracoes"
import { CentroDasVariaveis } from "@/modules/variaveis/CentroDasVariaveis"

import { CentroDaBaseTecnica } from "./BaseTecnica"
import { CentroDaCarteira } from "./Carteira"
import { CentroDosCalculosExternos } from "./CalculosExternos"
import { CentroDaValidacao, CentroDoPainel, CentroDoRoteiro } from "./PainelDoProjeto"

import { CentroDoAssistente } from "./bibliotecas/Assistente"
import { CentroDosMateriais, CentroDosPerfis } from "./bibliotecas/Catalogos"
import { CentroDoConversor } from "./bibliotecas/Conversor"
import { CentroDoGuia } from "./bibliotecas/Guia"
import { CentroDosMateriaisDoProjeto } from "./bibliotecas/MateriaisDoProjeto"
import { CentroDasNormas } from "./bibliotecas/Normas"

export const telas = {
  catalogo_perfis: { centro: CentroDosPerfis },
  catalogo_materiais: { centro: CentroDosMateriais },
  materiais_tecnicos: { centro: CentroDosMateriaisDoProjeto },
  guia_geral: { centro: CentroDoGuia },
  assistente_projeto: { centro: CentroDoAssistente },
  normas_tecnicas: { centro: CentroDasNormas },
  conversor_unidades: { centro: CentroDoConversor },
  gestao_projetos: { centro: CentroDaCarteira },
  painel_industrial: { centro: CentroDoPainel },
  roteiro_projeto: { centro: CentroDoRoteiro },
  base_tecnica: { centro: CentroDaBaseTecnica },
  central_validacao: { centro: CentroDaValidacao },
  calculos_manuais: { centro: CentroDosCalculosExternos },
  inicio: { vista: "overview", centro: CentroDaVisaoGeral },
  biblioteca_de_blocos: { vista: "library", centro: CentroDaBiblioteca },
  documentacao: { vista: "documentation", centro: DocumentacaoDoProjeto },
  central_relatorios: { centro: DocumentacaoDoProjeto },
  configuracoes: { vista: "settings", centro: CentroDeConfiguracoes },
  conta: { centro: CentroDaConta },
  administracao: { centro: CentroDaAdministracao },
  desenhar_secao: { vista: "section", centro: CentroDaSecao },
  variaveis: { vista: "variables", centro: CentroDasVariaveis },
} satisfies Record<string, TelaDaFerramenta>
