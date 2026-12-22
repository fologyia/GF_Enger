/** O envio dos arquivos do modelo e as peças das telas que recebem o que vem do SolidWorks. */
import { useMutation } from "@tanstack/react-query"
import { Check, Download, FileUp } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx, EntradaDeArquivo } from "@/components/ui"
import { idiomaAtual } from "@/idioma"
import { ErroProjeto, Escolha, grade, TabelaProjeto, Texto, texto } from "@/modules/plataforma/ProjetoUI"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"

export type Vista = Required<Projetos["VistaModelo"]>
type Robot = Projetos["ConferenciaRobot"]

export function celula(valor: unknown): ReactNode {
  if (typeof valor === "number") return valor.toLocaleString(idiomaAtual(), { maximumFractionDigits: 6 })
  if (typeof valor === "boolean") return String(valor)
  return texto(valor)
}

export function Marcacao({ nome, valor, mudar }: { nome: string; valor: boolean; mudar: (v: boolean) => void }) {
  const { t } = useTranslation()
  return <label className="flex items-center gap-2">
    <input type="checkbox" checked={valor} onChange={(e) => mudar(e.currentTarget.checked)} />{t(nome)}
  </label>
}

/** Um passo numerado dentro da tela. */
export function Cartao({ numero, titulo, children }: { numero?: number; titulo: string; children: ReactNode }) {
  return <section aria-label={titulo} className="min-w-0 space-y-2.5 rounded-lg border border-line bg-panel p-4">
    <h2 className="flex items-center gap-2 text-[13px] font-semibold">
      {numero && <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] text-accent">{numero}</span>}
      {titulo}
    </h2>
    {children}
  </section>
}

export function Situacao({ pronto, nome, children }: { pronto: boolean; nome: string; children: ReactNode }) {
  return <div className="flex items-start gap-2">
    <span aria-hidden className={cx("mt-px inline-flex size-4 shrink-0 items-center justify-center rounded-full border",
      pronto ? "border-ok/50 bg-ok/15 text-ok" : "border-line")}>{pronto && <Check size={10} strokeWidth={3} />}</span>
    <div className="min-w-0"><p className="font-medium">{nome}</p><p className="break-words text-muted">{children}</p></div>
  </div>
}

export function BaixarMacro({ tipo, children }: { tipo: "casos" | "lista"; children: ReactNode }) {
  return <a className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-surface px-2.5 font-medium hover:bg-surface-2"
    href={`/api/v1/modelo/macros/${tipo}`}><Download size={13} aria-hidden />{children}</a>
}

export type TipoDeEnvio = "solidworks" | "robot" | "sensores" | "lista" | "renomeacao"

export function Envio({ rota, versao, tipo, atualizar, semCaso = false }: {
  rota: string; versao: number; tipo: TipoDeEnvio; atualizar: (vista: Vista) => void
  /** Sem o campo do código do caso: aqui se espera o esqueleto e a lista de corte. */
  semCaso?: boolean
}) {
  const { t } = useTranslation()
  const [arquivos, setArquivos] = useState<File[]>([])
  const [caso, setCaso] = useState("")
  const [nome, setNome] = useState("")
  const [revisao, setRevisao] = useState("")
  const [unidade, setUnidade] = useState("mm")
  const [config, setConfig] = useState<Record<string, string | boolean>>({})
  const [tabelas, setTabelas] = useState<Record<string, string>>({})
  const [conferencia, conferida] = useState<Robot>()
  const [sobre, setSobre] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const robo = tipo === "robot"
  const varios = robo || tipo === "solidworks"
  const envio = useMutation({
    mutationFn: (prever: boolean) => {
      const corpo = new FormData()
      arquivos.forEach((f) => corpo.append("arquivos", f))
      corpo.append("versao", String(versao))
      corpo.append("prever", String(prever))
      corpo.append("opcoes_robot", JSON.stringify({ unidades: config, tabelas }))
      Object.entries({ caso, nome, revisao, unidade }).forEach(([k, v]) => corpo.append(k, v))
      return pedido<Vista | Robot>(rota + "/import/" + tipo, "POST", corpo)
    },
    onSuccess: (resposta) => {
      if ("completa" in resposta) conferida(resposta)
      else {
        atualizar(resposta)
        conferida(undefined)
        setArquivos([])
      }
    },
  })
  /** Os arquivos soltos entram pelo próprio campo: valem as mesmas regras de quem clica para escolher. */
  function soltar(e: React.DragEvent) {
    e.preventDefault()
    setSobre(false)
    const entrada = area.current?.querySelector<HTMLInputElement>("input[type=file]")
    if (!entrada || !e.dataTransfer.files.length || (!varios && e.dataTransfer.files.length > 1)) return
    entrada.files = e.dataTransfer.files
    entrada.dispatchEvent(new Event("change", { bubbles: true }))
  }
  return <div className="space-y-2.5">
    <div ref={area} onDragOver={(e) => { e.preventDefault(); setSobre(true) }} onDragLeave={() => setSobre(false)} onDrop={soltar}
      className={cx("grid gap-1.5 rounded-md border border-dashed px-3 py-3", sobre ? "border-accent bg-accent-soft" : "border-line bg-bg")}>
      <EntradaDeArquivo rotulo={t("model.files")} multiple={varios}
        accept={robo ? ".xlsx,.csv,.txt,.htm,.html,.rtf" : ".csv,.json,.txt"}
        key={versao} onChange={(e) => { setArquivos(Array.from(e.currentTarget.files ?? [])); conferida(undefined) }} />
      <p className="text-[11px] text-muted">{t(varios ? "model.dropMany" : "model.dropOne")}</p>
    </div>
    {((tipo === "solidworks" && !semCaso) || tipo === "lista" || robo) && <div className={grade}>
      {tipo === "solidworks" && <Texto nome="model.caseOverride" valor={caso} mudar={setCaso} />}
      {tipo === "lista" && <Escolha nome="model.lengthUnit" valor={unidade}
        opcoes={["mm", "cm", "m", "in"].map((u) => [u, u])} mudar={setUnidade} />}
      {robo && <>
        <Texto nome="model.modelName" valor={nome} mudar={setNome} />
        <Texto nome="model.revision" valor={revisao} mudar={setRevisao} />
      </>}
    </div>}
    {robo && conferencia && <div className="space-y-2">
      <TabelaProjeto colunas={["model.item", "model.status", "model.file", "model.details"]}
        linhas={conferencia.tabelas.map((linha) => [linha.rotulo, linha.estado, linha.fonte, linha.mensagem].map(celula))} />
      <div className={grade}>
        {Object.entries(conferencia.unidades).map(([chave, valores]) => (
          <Escolha key={chave} nome={"model.robotUnit." + chave} valor={String(config[chave] ?? valores[0])}
            opcoes={valores.map((u): [string, string] => [u, u])} mudar={(v) => setConfig((c) => ({ ...c, [chave]: v }))} />
        ))}
        <Marcacao nome="model.decimalComma" valor={Boolean(config.decimal_virgula ?? conferencia.decimal_virgula)}
          mudar={(v) => setConfig((c) => ({ ...c, decimal_virgula: v }))} />
        {Object.entries(conferencia.alternativas).filter(([, opcoes]) => opcoes.length > 0).map(([tabela, opcoes]) => (
          <Escolha key={tabela} nome={tabela} valor={tabelas[tabela] ?? ""}
            opcoes={[["", t("model.defaultCase")], ...opcoes.map((o): [string, string] => [o, o])]}
            mudar={(v) => setTabelas((antes) => ({ ...antes, [tabela]: v }))} />
        ))}
      </div>
      <ul className="text-warn">{conferencia.avisos.map((aviso, i) => <li key={i}>{aviso}</li>)}</ul>
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      {robo && <Botao disabled={!arquivos.length || envio.isPending} onClick={() => envio.mutate(true)}>{t("model.checkFiles")}</Botao>}
      <Botao variante="primario" disabled={!arquivos.length || envio.isPending || (robo && !conferencia?.completa)}
        onClick={() => envio.mutate(false)}>
        <FileUp size={14} /> {envio.isPending ? t("model.uploading") : t("model.import")}
      </Botao>
    </div>
    <ErroProjeto erro={envio.error} />
  </div>
}
