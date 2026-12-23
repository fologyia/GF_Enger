/**
 * Comandos da estação de trabalho (menus, atalhos e barra de ferramentas).
 *
 * O módulo ativo registra o que sabe fazer; um comando sem dono aparece desabilitado no menu —
 * não existe item de menu sem efeito.
 */
import { create } from "zustand"

export type NomeDoComando =
  | "salvar"
  | "salvarRevisao"
  | "desfazer"
  | "refazer"
  | "excluir"
  | "copiar"
  | "colar"
  | "selecionarTudo"
  | "ajustar"
  | "organizar"
  | "importar"
  | "exportar"
  | "baixarWord"
  | "baixarExcel"
  | "rastrear"
  | "limpar"
  /** Ctrl+B, Ctrl+J e Ctrl+Shift+M numa tela com painéis próprios. */
  | "alternarDados"
  | "alternarResultados"
  | "maximizar"

export type Comandos = Partial<Record<NomeDoComando, () => void>>

interface EstadoDosComandos {
  comandos: Comandos
  registrar: (comandos: Comandos) => () => void
}

export const useComandos = create<EstadoDosComandos>()((set, get) => ({
  comandos: {},
  registrar(comandos) {
    set({ comandos: { ...get().comandos, ...comandos } })
    return () => {
      const atuais = { ...get().comandos }
      for (const nome of Object.keys(comandos) as NomeDoComando[]) {
        if (atuais[nome] === comandos[nome]) delete atuais[nome]
      }
      set({ comandos: atuais })
    }
  },
}))

export const executarComando = (nome: NomeDoComando): boolean => {
  const comando = useComandos.getState().comandos[nome]
  if (!comando) return false
  comando()
  return true
}
