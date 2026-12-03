import { BibliotecaDeBlocos } from "./Biblioteca"
import { useDocumentoAtivo } from "./contexto"

export function ExploradorDoMontador() {
  const { doc } = useDocumentoAtivo()
  return <BibliotecaDeBlocos habilitada={!!doc?.estado} />
}
