import { BibliotecaDeBlocos } from "./Biblioteca"
import { EntradaDeFormulas } from "@/modules/formulas/formulas-de-artigos/Entrada"
import { useDocumentoAtivo, useFolha } from "./contexto"

export function ExploradorDoMontador() {
  const { doc } = useDocumentoAtivo()
  const folha = useFolha()
  if (folha) return <EntradaDeFormulas key={folha.id} />
  return <BibliotecaDeBlocos habilitada={!!doc?.estado} />
}
