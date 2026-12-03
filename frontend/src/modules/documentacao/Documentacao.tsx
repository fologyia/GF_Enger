import { Botao, Secao, Vazio } from "@/components/ui"
import { useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

export function DocumentacaoDoProjeto() {
  const { projetoId, irPara, abrirAba, definirModo } = useEstacao()
  const projeto = useProjeto(projetoId)
  if (!projetoId) return <Vazio titulo="Nenhum projeto aberto">
    <Botao onClick={() => irPara("overview")}>Abrir projeto</Botao>
  </Vazio>
  if (!projeto.data) return <Vazio titulo={projeto.isError ? "O projeto não abriu" : "Abrindo o projeto…"}>
    {projeto.error?.message}
  </Vazio>

  const { id, nome, documentos } = projeto.data
  return <div className="h-full overflow-y-auto p-3">
    <Secao titulo={nome}>
      {documentos.length === 0 && <p className="text-[12px] text-muted">O projeto ainda não tem documentos.</p>}
      <ul className="divide-y divide-line">
        {documentos.map((doc) => <li key={doc.id} className="flex items-center justify-between gap-3 py-2">
          <div className="text-[12px]">
            <p className="font-medium">{doc.nome}</p>
            <p className="text-muted">Versão {doc.versao}</p>
          </div>
          <Botao aria-label={`Abrir ${doc.nome}`} onClick={() => {
            if (doc.tipo === "formula") definirModo(doc.id, "Memorial")
            abrirAba({ documentoId: doc.id, projetoId: id, nome: doc.nome, tipo: doc.tipo })
          }}>Abrir</Botao>
        </li>)}
      </ul>
    </Secao>
  </div>
}
