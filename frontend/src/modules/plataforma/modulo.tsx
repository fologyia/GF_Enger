import { CentroDaAdministracao } from "@/modules/contas/Administracao"
import { CentroDaConta } from "@/modules/contas/Conta"
import { DocumentacaoDoProjeto } from "@/modules/documentacao/Documentacao"
import { CentroDaBiblioteca } from "@/modules/library/Biblioteca"
import { CentroDaVisaoGeral } from "@/modules/overview/VisaoGeral"
import type { TelaDaFerramenta } from "@/modules/registro"
import { CentroDaSecao } from "@/modules/secao/CentroDaSecao"
import { CentroDeConfiguracoes } from "@/modules/settings/Configuracoes"
import { CentroDasVariaveis } from "@/modules/variaveis/CentroDasVariaveis"

export const telas = {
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
