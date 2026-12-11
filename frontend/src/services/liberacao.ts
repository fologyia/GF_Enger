import { useTranslation } from "react-i18next"

import { tituloNoIdioma, traduzir } from "@/idioma"

import type { ModuloDoCatalogo } from "./api"
import { useModulos } from "./consultas"

export function motivoDeBloqueio(modulo: ModuloDoCatalogo): string | null {
  return modulo.liberado ? null : traduzir("api.modulo_bloqueado", { modulo: tituloNoIdioma(modulo.titulo) })
}

export function motivoDoModulo(catalogo: readonly ModuloDoCatalogo[] | undefined, id: string): string | null {
  if (id === "plataforma") return null
  const modulo = catalogo?.find((m) => m.id === id)
  return modulo ? motivoDeBloqueio(modulo) : traduzir("liberacao.pendente")
}

export function useMotivoDoModulo(id: string): string | null {
  useTranslation()
  return motivoDoModulo(useModulos().data, id)
}

export function motivoDoDocumento(catalogo: readonly ModuloDoCatalogo[], tipo: string): string | null {
  const modulo = catalogo.find((m) => m.ferramentas.some((f) => f.tipos_documento.includes(tipo)))
  return modulo ? motivoDeBloqueio(modulo) : null
}
