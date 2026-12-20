/** A biblioteca de blocos no explorador: clique para inserir ou arraste para a prancheta. */
import { ChevronDown, ChevronRight, Search } from "lucide-react"
import { Fragment, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { cx, Dica } from "@/components/ui"
import type { BlocoDoCatalogo } from "@/types/montador"

import { useCatalogoDaParte, usePrancheta } from "./contexto"
import { TIPO_ARRASTADO } from "./lib/grafo"

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
}

export function BibliotecaDeBlocos({ habilitada }: { habilitada: boolean }) {
  const { data: catalogo, isLoading, error } = useCatalogoDaParte()
  const { t } = useTranslation()
  const api = usePrancheta((s) => s.api)
  const [busca, setBusca] = useState("")
  const [fechados, setFechados] = useState<Set<string>>(new Set())

  const grupos = useMemo(() => {
    const termo = normalizar(busca.trim())
    const porGrupo = new Map<string, BlocoDoCatalogo[]>()
    for (const b of catalogo?.blocos ?? []) {
      const letras = b.artigo ? `${b.artigo.assunto} ${b.artigo.fonte} ${b.artigo.letras.map((l) => l.nome).join(" ")}` : ""
      const texto = normalizar(`${b.nome} ${b.grupo} ${b.dica} ${b.formula} ${b.chave} ${letras}`)
      if (termo && !texto.includes(termo)) continue
      porGrupo.set(b.grupo, [...(porGrupo.get(b.grupo) ?? []), b])
    }
    // As fórmulas de artigos ficam juntas por assunto.
    for (const blocos of porGrupo.values()) {
      if (blocos[0]?.artigo) blocos.sort((a, b) =>
        a.artigo!.assunto.localeCompare(b.artigo!.assunto, "pt-BR") || a.nome.localeCompare(b.nome, "pt-BR"))
    }
    return [...porGrupo.entries()]
  }, [catalogo, busca])

  if (isLoading) return <div className="p-3 text-muted">Carregando a biblioteca…</div>
  if (error) return <div className="p-3 text-err">A biblioteca não carregou: {String(error.message)}</div>

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="mx-2 my-2 flex h-7 items-center gap-1.5 rounded border border-line bg-surface px-2">
        <Search size={13} className="text-muted" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar bloco, símbolo ou fórmula"
          aria-label="Buscar na biblioteca"
          className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted"
        />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2" role="tree" aria-label="Biblioteca de blocos">
        {grupos.map(([grupo, blocos]) => {
          const aberto = busca.trim() !== "" || !fechados.has(grupo)
          return (
            <div key={grupo} role="treeitem" aria-expanded={aberto}>
              <button
                type="button"
                onClick={() =>
                  setFechados((f) => {
                    const novo = new Set(f)
                    if (novo.has(grupo)) novo.delete(grupo)
                    else novo.add(grupo)
                    return novo
                  })
                }
                className="flex w-full items-center gap-1 px-2 py-1 text-left text-[11px] font-semibold text-muted hover:text-text"
              >
                {aberto ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                {grupo}
                <span className="ml-auto font-normal">{blocos.length}</span>
              </button>
              {aberto &&
                blocos.map((b, i) => (
                  <Fragment key={b.chave}>
                  {b.artigo && b.artigo.assunto !== blocos[i - 1]?.artigo?.assunto && (
                    <div className="flex py-1 pr-2 pl-5 text-[11.5px] font-semibold" data-testid="assunto">
                      {b.artigo.assunto}
                      <span className="ml-auto font-normal text-muted">{blocos.filter((x) => x.artigo?.assunto === b.artigo?.assunto).length}</span>
                    </div>
                  )}
                  <Dica
                    texto={
                      <span>
                        <strong>{b.nome}</strong>
                        <br />
                        {b.dica}
                        {b.formula && (
                          <>
                            <br />
                            <span className="font-mono">{b.formula}</span>
                          </>
                        )}
                      </span>
                    }
                  >
                    <button
                      type="button"
                      draggable={habilitada}
                      disabled={!habilitada}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(TIPO_ARRASTADO, b.chave)
                        e.dataTransfer.effectAllowed = "copy"
                      }}
                      onClick={() => api?.inserir(b.chave)}
                      className={cx(
                        "flex w-full items-baseline gap-2 py-[3px] pr-2 pl-6 text-left text-[12px] hover:bg-surface disabled:opacity-50",
                      )}
                      data-testid={`biblioteca-${b.chave}`}
                    >
                      <span className="truncate">{b.nome}</span>
                      {(b.artigo || b.formula) && (
                        <span className={cx("ml-auto max-w-[45%] truncate text-[10px] text-muted", !b.artigo && "font-mono")}>
                          {b.artigo ? b.artigo.fonte || t("sheet.noSource") : b.formula}
                        </span>
                      )}
                    </button>
                  </Dica>
                  </Fragment>
                ))}
            </div>
          )
        })}
        {grupos.length === 0 && <div className="p-3 text-muted">Nenhum bloco com “{busca}”.</div>}
      </div>
    </div>
  )
}
