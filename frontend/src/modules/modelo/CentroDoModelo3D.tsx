import { useTranslation } from "react-i18next"
import { lazy, Suspense, useCallback, useRef } from "react"
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileUp, RotateCcw } from "lucide-react"

import { idiomaAtual } from "@/idioma"
import type { Orientacao } from "@/components/cena-3d/Cena3D"
import { Botao } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { baixarWordDaCena, exemploDeCena, prepararCena, mensagemDoErro, type CenaEmJson } from "@/services/api"

const Cena3D = lazy(() => import("@/components/cena-3d/Cena3D").then(({ Cena3D }) => ({ default: Cena3D })))
const CHAVE_EXEMPLO = ["cena-3d", "exemplo"]
const CHAVE_ABERTA = ["cena-3d", "aberta"]

export function CentroDoModelo3D() {
  const { t } = useTranslation()
  const entrada = useRef<HTMLInputElement>(null)
  const orientacao = useRef<Orientacao>(null)
  const aoOrientar = useCallback((vista: Orientacao) => { orientacao.current = vista }, [])
  const consultas = useQueryClient()
  const exemplo = useQuery({ queryKey: CHAVE_EXEMPLO, queryFn: exemploDeCena, staleTime: Infinity })
  const aberta = useQuery<Awaited<ReturnType<typeof exemploDeCena>>>({ queryKey: CHAVE_ABERTA, queryFn: skipToken })
  const cena = aberta.data ?? exemplo.data
  const importar = useMutation({
    mutationFn: async (arquivo: File) => {
      let dados: unknown
      try {
        dados = JSON.parse(await arquivo.text())
      } catch {
        throw new Error(t("scene.invalidJson"))
      }
      if (!dados || typeof dados !== "object" || Array.isArray(dados) || !("barras" in dados)) {
        throw new Error(t("scene.invalidScene"))
      }
      return prepararCena(dados as CenaEmJson)
    },
    onSuccess: (modelo) => { orientacao.current = null; consultas.setQueryData(CHAVE_ABERTA, modelo) },
  })
  const word = useMutation({
    mutationFn: () => baixarWordDaCena({ cena: cena!.cena, ...orientacao.current }),
    onSuccess: (blob) => baixarArquivo(blob, "modelo-3d.docx"),
  })
  const erro = importar.error ?? word.error ?? exemplo.error

  return (
    <main aria-label={t("scene.title")} className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-[15px] font-semibold">{cena?.cena.titulo || t("scene.title")}</h1>
          {cena?.cena.subtitulo && <p className="text-[12px] text-muted">{cena.cena.subtitulo}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <input ref={entrada} type="file" accept=".json,application/json" hidden data-testid="arquivo-cena-3d"
            onChange={(event) => {
              const arquivo = event.target.files?.[0]
              event.target.value = ""
              if (arquivo) importar.mutate(arquivo)
            }} />
          <Botao disabled={importar.isPending} onClick={() => entrada.current?.click()}><FileUp size={14} /> {t("scene.open")}</Botao>
          <Botao disabled={!aberta.data || importar.isPending} onClick={() => {
            consultas.resetQueries({ queryKey: CHAVE_ABERTA })
            importar.reset()
            orientacao.current = null
          }}><RotateCcw size={14} /> {t("scene.reset")}</Botao>
          <Botao disabled={!cena || word.isPending} onClick={() => word.mutate()}>
            <Download size={14} /> {word.isPending ? t("docs.generating") : t("scene.word")}
          </Botao>
        </div>
      </header>
      {erro && <p role="alert" className="text-[12px] text-err">{mensagemDoErro(erro)}</p>}
      {importar.isPending && <p role="status" className="text-[12px] text-muted">{t("scene.fileLoading")}</p>}
      {cena && <div className="min-h-[20rem] flex-1">
        <Suspense fallback={<p role="status" className="text-[12px] text-muted">{t("scene.widgetLoading")}</p>}>
          <Cena3D dados={cena} aoOrientar={aoOrientar} />
        </Suspense>
      </div>}
      {cena && (cena.cena.legenda.length > 0 || cena.cena.escala) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted" aria-label={t("scene.legend")}>
          {cena.cena.legenda.map(([cor, texto]) => <span className="inline-flex items-center gap-1.5" key={texto}>
            <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: cor }} />{texto}
          </span>)}
          {cena.cena.escala && <span className="inline-flex items-center gap-1.5">
            {cena.cena.escala[3]} {cena.cena.escala[0].toLocaleString(idiomaAtual())}
            <span aria-hidden className="h-2 w-20 rounded-sm"
              style={{ background: `linear-gradient(90deg, ${cena.cena.escala[4].join(",")})` }} />
            {cena.cena.escala[1].toLocaleString(idiomaAtual())} {cena.cena.escala[2]}
          </span>}
        </div>
      )}
      {cena?.avisos.length ? <ul className="text-[12px] text-warn">{cena.avisos.map((aviso) => <li key={aviso}>{aviso}</li>)}</ul> : null}
      {exemplo.isPending && !cena && <p role="status" className="text-[12px] text-muted">{t("scene.exampleLoading")}</p>}
    </main>
  )
}
