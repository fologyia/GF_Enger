import { CentroDaAdministracao } from "@/modules/contas/Administracao"
import { CentroDaConta } from "@/modules/contas/Conta"
import { DocumentacaoDoProjeto } from "@/modules/documentacao/Documentacao"
import { CentroDaVisaoGeral } from "@/modules/overview/VisaoGeral"
import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaSecao } from "@/modules/secao/CentroDaSecao"
import { CentroDeConfiguracoes } from "@/modules/settings/Configuracoes"
import { CentroDasVariaveis } from "@/modules/variaveis/CentroDasVariaveis"

import { CentroDaBaseTecnica } from "./BaseTecnica"
import { CentroDoChecklist, CentroDasRevisoes, CentroDasTarefas, CentroDoPlanejamento } from "./Acompanhamento"
import { CentroDosDados } from "./DadosDoProjeto"
import { MolduraDoProjeto } from "./MolduraDoProjeto"
import { CentroDoPainel } from "./ResumoDoProjeto"
import { CentroDosCalculosExternos } from "./CalculosExternos"
import { CentroDaValidacao, CentroDoRoteiro, CentroDosVinculos } from "./PainelDoProjeto"

import { CentroDosBlocos } from "./bibliotecas/Blocos"
import { InicioDasBibliotecas } from "./bibliotecas/InicioDasBibliotecas"
import { CentroDoAssistente } from "./bibliotecas/Assistente"
import { CentroDosMateriais, CentroDosPerfis } from "./bibliotecas/Catalogos"
import { CentroDoConversor } from "./bibliotecas/Conversor"
import { CentroDoGuia } from "./bibliotecas/Guia"
import { CentroDosMateriaisDoProjeto } from "./bibliotecas/MateriaisDoProjeto"
import { CentroDasNormas } from "./bibliotecas/Normas"

/** A tabela é um documento, com aba e menus dela, e aparece dentro da página do projeto. */
const VariaveisDoProjeto = () => <MolduraDoProjeto titulo="projectPage.variables" solta>{() => <CentroDasVariaveis />}</MolduraDoProjeto>

/** As bibliotecas usam a largura toda, com o menu delas ao lado. */
const PAGINA = { inteira: true, semTrilho: true } as const

export const telas = {
  catalogo_perfis: { centro: CentroDosPerfis, ...PAGINA },
  catalogo_materiais: { centro: CentroDosMateriais, ...PAGINA },
  materiais_tecnicos: { centro: CentroDosMateriaisDoProjeto, ...PAGINA },
  guia_geral: { centro: CentroDoGuia, ...PAGINA },
  assistente_projeto: { centro: CentroDoAssistente, ...PAGINA },
  normas_tecnicas: { centro: CentroDasNormas, ...PAGINA },
  conversor_unidades: { centro: CentroDoConversor, ...PAGINA },
  gestao_projetos: { centro: CentroDosDados, doProjeto: true },
  planejamento: { de: "gestao_projetos", centro: CentroDoPlanejamento, doProjeto: true },
  tarefas: { de: "gestao_projetos", centro: CentroDasTarefas, doProjeto: true },
  checklist: { de: "gestao_projetos", centro: CentroDoChecklist, doProjeto: true },
  revisoes: { de: "gestao_projetos", centro: CentroDasRevisoes, doProjeto: true },
  painel_industrial: { centro: CentroDoPainel, doProjeto: true },
  vinculos: { de: "painel_industrial", centro: CentroDosVinculos, doProjeto: true },
  roteiro_projeto: { centro: CentroDoRoteiro },
  base_tecnica: { centro: CentroDaBaseTecnica, doProjeto: true },
  central_validacao: { centro: CentroDaValidacao, doProjeto: true },
  calculos_manuais: { centro: CentroDosCalculosExternos, doProjeto: true },
  inicio: { vista: "overview", centro: CentroDaVisaoGeral, doProjeto: true },
  bibliotecas: { vista: "library", de: "biblioteca_de_blocos", centro: InicioDasBibliotecas, ...PAGINA },
  biblioteca_de_blocos: { centro: CentroDosBlocos, ...PAGINA },
  documentacao: { vista: "documentation", centro: DocumentacaoDoProjeto, doProjeto: true },
  central_relatorios: { centro: DocumentacaoDoProjeto, doProjeto: true },
  configuracoes: { vista: "settings", centro: CentroDeConfiguracoes },
  conta: { centro: CentroDaConta },
  administracao: { centro: CentroDaAdministracao },
  desenhar_secao: { vista: "section", centro: CentroDaSecao },
  variaveis: { vista: "variables", centro: VariaveisDoProjeto, doProjeto: true },
} satisfies Record<string, TelaDaFerramenta>
