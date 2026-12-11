import type { ModuloDoCatalogo } from "./api"
import { useModulos } from "./consultas"

export function motivoDeBloqueio(modulo: ModuloDoCatalogo): string | null {
  return modulo.liberado ? null : modulo.motivo_bloqueio ?? "Módulo não liberado para esta conta"
}

export function motivoDoModulo(catalogo: readonly ModuloDoCatalogo[] | undefined, id: string): string | null {
  if (id === "plataforma") return null
  const modulo = catalogo?.find((m) => m.id === id)
  return modulo ? motivoDeBloqueio(modulo) : "Liberação do módulo ainda não confirmada."
}

export function useMotivoDoModulo(id: string): string | null {
  return motivoDoModulo(useModulos().data, id)
}

export function motivoDoDocumento(catalogo: readonly ModuloDoCatalogo[], tipo: string): string | null {
  const modulo = catalogo.find((m) => m.ferramentas.some((f) => f.tipos_documento.includes(tipo)))
  return modulo ? motivoDeBloqueio(modulo) : null
}
