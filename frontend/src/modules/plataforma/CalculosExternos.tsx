/** Os cálculos feitos fora do programa: a lista à esquerda e, ao lado, o escolhido como vai ao memorial ou o cadastro dele. */
import { useQuery } from "@tanstack/react-query"
import { Copy, FileCheck2, Pencil, Plus, Trash2, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { api, dados, listarRegistros } from "@/services/api"
import { useEscolha } from "@/stores/escolhas"

import { ItemDaBiblioteca, ListaEFicha, Pilulas } from "./bibliotecas/Moldura"
import { usePreferenciasDaBiblioteca } from "./bibliotecas/preferencias"
import { CAMPOS, Marca, ParteDoFormulario, PeDoFormulario, useDescartar, type Cor } from "./FichaDoCadastro"
import { MolduraDoProjeto, TituloDaParte } from "./MolduraDoProjeto"
import { campo as CAMPO, ErroProjeto, Escolha, EsperaProjeto, Texto, texto } from "./ProjetoUI"
import { parametros, useAtenderPedido, useEdicaoProjeto, type Projetos } from "./projeto-consultas"

type Capitulo = Projetos["CapituloExterno"]
type Externo = Projetos["ExternoPublicado"]
type Grandeza = NonNullable<Capitulo["entradas"]>[number]

const novo: Capitulo = {
  titulo: "", modelo: "Personalizado", preenchimento: "A preencher", resultado_tecnico: "Pendente",
  peca: "", componente_id: "", resumo: "", metodo: "", premissas: "", equacoes: "",
  referencias: "", conclusao: "", responsavel: "", documento: "", entradas: [], resultados: [],
}
const RESULTADO: Record<string, Cor> = { Atende: "ok", "Não atende": "err", "Atenção": "warn", Inconclusivo: "warn" }
const TEXTOS = ["resumo", "metodo", "premissas", "equacoes", "referencias", "conclusao"] as const
const COLUNAS = ["grandeza", "valor", "unidade", "fonte"] as const

const emBranco = (linhas: readonly Grandeza[] = []) => linhas.every((l) => !l.valor && !l.unidade && !l.fonte)

export function CentroDosCalculosExternos() {
  return <MolduraDoProjeto solta titulo="project.external">{(id) => <Externos key={id} id={id} />}</MolduraDoProjeto>
}

function Externos({ id }: { id: string }) {
  const { t } = useTranslation()
  const consulta = useQuery({
    queryKey: ["calculos-externos", id],
    queryFn: () => dados(api.GET("/api/v1/projects/{projeto_id}/external-calculations", { params: parametros(id) }), "project.readError"),
  })
  return consulta.data ? <Editor id={id} dados={consulta.data} />
    : <div className="flex flex-col gap-4 px-6 py-5 text-[13px]"><TituloDaParte titulo={t("project.external")} ajuda={t("projectPage.externalHelp")} /><EsperaProjeto erro={consulta.error} /></div>
}

/** Os textos fechados vêm do motor em português. */
function useNomes() {
  const { t } = useTranslation()
  return (valor: string) => t(`record.external.${valor}`, { defaultValue: valor })
}

function Situacao({ c }: { c: Capitulo }) {
  const nome = useNomes()
  return c.preenchimento === "A preencher" ? <Marca cor="neutra">{nome("A preencher")}</Marca>
    : <Marca cor={RESULTADO[c.resultado_tecnico ?? ""] ?? "accent"}>{nome(c.resultado_tecnico === "Pendente" ? "Informado" : c.resultado_tecnico ?? "")}</Marca>
}

function Editor({ id, dados }: { id: string; dados: Projetos["VisaoDosExternos"] }) {
  const { t } = useTranslation()
  const nome = useNomes()
  const { nome: eu } = usePreferenciasDaBiblioteca()
  const [escolhido, escolher] = useEscolha(`externos:${id}`)
  const [edicao, setEdicao] = useState<{ alvo: string; versao: number; capitulo: Capitulo; inicial: string } | null>(null)
  const acao = useEdicaoProjeto(id, "externos")
  const registros = useQuery({ queryKey: ["registros", id], queryFn: () => listarRegistros(id) })
  const comNome = { ...novo, responsavel: eu }
  // Sem nenhum cálculo, a tela já abre no cadastro.
  const aberto = edicao ?? (dados.documentos.length ? null : { alvo: "", versao: 0, capitulo: comNome, inicial: JSON.stringify(comNome) })
  const descartar = useDescartar(!!aberto && JSON.stringify(aberto.capitulo) !== aberto.inicial)
  const ficha = dados.documentos.find((d) => d.documento.id === escolhido) ?? dados.documentos[0]
  const noMemorial = (d: Externo) => !!registros.data?.some((r) => r.documento_id === d.documento.id && r.situacao === "atual")

  const abrir = (alvo: string, versao: number, capitulo: Capitulo) => { acao.reset(); setEdicao({ alvo, versao, capitulo, inicial: JSON.stringify(capitulo) }) }
  const fechar = () => { acao.reset(); setEdicao(null) }
  const ver = (d: Externo) => { if (descartar()) { escolher(d.documento.id); fechar() } }
  useAtenderPedido(dados.documentos, ver)
  /** Depois de gravar ou duplicar, a ficha mostra o que acabou de entrar. */
  const mostrar = (alvo = "") => (resposta: unknown) => {
    const antes = new Set(dados.documentos.map((d) => d.documento.id))
    escolher(alvo || ((resposta as Projetos["VisaoDosExternos"]).documentos.find((d) => !antes.has(d.documento.id))?.documento.id ?? ""))
    setEdicao(null)
  }
  const componente = (qual?: string) => { const x = dados.escopo.find((e) => texto(e.id) === qual); return x ? texto(x.descricao ?? x.tag) : "" }

  return <div className="flex h-full flex-col gap-4 overflow-y-auto px-6 py-5 text-[13px] lg:overflow-hidden">
    <TituloDaParte titulo={t("project.external")} ajuda={t("projectPage.externalHelp")} acoes={
      <Botao variante="primario" className="h-9" onClick={() => descartar() && abrir("", 0, comNome)}><Plus size={14} aria-hidden />{t("record.newExternal")}</Botao>} />
    <ListaEFicha estreita lista={<div className="p-2">
      {!dados.documentos.length && <p className="p-2 text-muted">{t("record.noExternal")}</p>}
      {dados.documentos.map((d) => {
        const c = d.capitulo
        return <ItemDaBiblioteca key={d.documento.id} escolhido={d.documento.id === (aberto ? aberto.alvo : ficha?.documento.id)} escolher={() => ver(d)}>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.titulo}</span>
            <span className="block truncate text-[12px] text-muted">{[c.peca || componente(c.componente_id), c.modelo !== "Personalizado" && nome(c.modelo ?? "")].filter(Boolean).join(" · ") || nome("Personalizado")}</span></span>
          {noMemorial(d) && <FileCheck2 size={15} aria-label={t("record.inReport")} className="shrink-0 text-ok" />}
          <Situacao c={c} />
        </ItemDaBiblioteca>
      })}
    </div>} ficha={aberto ? <Formulario key={aberto.alvo} c={aberto.capitulo} novo={!aberto.alvo} dados={dados} componente={componente}
      mudar={(campos) => setEdicao({ ...aberto, capitulo: { ...aberto.capitulo, ...campos } })} gravando={acao.isPending} erro={acao.error}
      cancelar={dados.documentos.length ? () => descartar() && fechar() : undefined}
      gravar={() => acao.mutate({ subrota: `external-calculations${aberto.alvo && `/${aberto.alvo}`}`, metodo: aberto.alvo ? "PUT" : "POST",
        corpo: { versao: aberto.versao, capitulo: aberto.capitulo } }, { onSuccess: mostrar(aberto.alvo) })} />
      : ficha && <Ficha d={ficha} id={id} componente={componente(ficha.capitulo.componente_id)} erro={acao.error} ocupado={acao.isPending}
        editar={() => abrir(ficha.documento.id, ficha.documento.versao, { ...novo, ...ficha.capitulo })}
        duplicar={() => acao.mutate({ subrota: `external-calculations/${ficha.documento.id}/duplicate`, metodo: "POST",
          corpo: { versao: ficha.documento.versao, capitulo: { ...ficha.capitulo, titulo: t("library.copyName", { nome: ficha.capitulo.titulo }) } } }, { onSuccess: mostrar() })}
        remover={() => window.confirm(t(noMemorial(ficha) ? "record.removeFromReport" : "libraryPage.deleteAsk", { nome: ficha.capitulo.titulo })) &&
          acao.mutate({ subrota: `external-calculations/${ficha.documento.id}?versao=${ficha.documento.versao}`, metodo: "DELETE" }, { onSuccess: () => escolher("") })} />} />
  </div>
}

function Ficha({ d, id, componente, erro, ocupado, editar, duplicar, remover }: {
  d: Externo; id: string; componente: string; erro: unknown; ocupado: boolean; editar: () => void; duplicar: () => void; remover: () => void
}) {
  const { t } = useTranslation()
  const nome = useNomes()
  const c = d.capitulo
  const rascunho = c.preenchimento === "A preencher"
  const cheias = (linhas: Grandeza[] = []) => linhas.filter((l) => l.valor)
  const [resultados, entradas] = [cheias(c.resultados), cheias(c.entradas)]
  const textos = TEXTOS.filter((k) => c[k])
  return <article className="flex flex-col gap-4 p-6" aria-label={t("record.externalSheet")}>
    <header><p className="text-[12px] text-muted">{nome(c.modelo ?? "")}</p>
      <div className="flex flex-wrap items-center gap-2.5"><h2 className="text-[19px] leading-tight font-semibold">{c.titulo}</h2><Situacao c={c} /></div>
      <p className="mt-1 text-muted">{[c.peca, componente, c.documento, c.responsavel].filter(Boolean).join(" · ")}</p></header>
    <div className="flex flex-wrap gap-2">
      <RegistrarNoProjeto projetoId={id} documentoId={d.documento.id} versao={d.documento.versao} motivo={rascunho ? t("record.draftBlocks") : undefined} />
      <span aria-hidden className="mx-1 w-px self-stretch bg-line" />
      <Botao onClick={editar}><Pencil size={13} aria-hidden />{t("project.edit")}</Botao>
      <Botao disabled={ocupado} onClick={duplicar}><Copy size={13} aria-hidden />{t("project.duplicate")}</Botao>
      <Botao disabled={ocupado} onClick={remover}><Trash2 size={13} aria-hidden />{t("project.remove")}</Botao>
    </div>
    <ErroProjeto erro={erro} />
    {rascunho && <p className="rounded-md border border-warn/50 px-3 py-2 text-warn">{t("record.draftHelp")}</p>}
    <div className="grid items-start gap-x-10 gap-y-5 2xl:grid-cols-2">
      <div className="flex flex-col gap-5">
        {!!resultados.length && <Valores titulo={t("project.outputs")} linhas={resultados} />}
        {!!entradas.length && <Valores titulo={t("project.inputs")} linhas={entradas} />}
        {!resultados.length && !entradas.length && <p className="text-muted">{t("record.noValues")}</p>}
      </div>
      {!!textos.length && <div className="flex max-w-3xl flex-col gap-4 text-[13.5px] leading-relaxed">{textos.map((k) => <section key={k}>
        <h3 className="font-semibold">{t(`project.external.${k}`)}</h3><p className="whitespace-pre-line">{c[k]}</p></section>)}</div>}
    </div>
  </article>
}

function Valores({ titulo, linhas }: { titulo: string; linhas: Grandeza[] }) {
  const { t } = useTranslation()
  return <section aria-label={titulo}><h3 className="mb-1 font-semibold">{titulo}</h3>
    <table className="w-full text-left"><thead className="text-[12px] text-muted"><tr>{(["grandeza", "valor", "fonte"] as const).map((k) =>
      <th key={k} scope="col" className={cx("py-1 pr-3 font-medium", k === "valor" && "text-right")}>{t(`project.external.${k}`)}</th>)}</tr></thead>
      <tbody>{linhas.map((l, i) => <tr key={i} className="border-t border-line"><td className="py-1.5 pr-3">{l.grandeza || "—"}</td>
        <td className="py-1.5 pr-3 text-right font-semibold tabular-nums">{l.valor} <span className="font-normal text-muted">{/^[-—]?$/.test(l.unidade ?? "") ? "" : l.unidade}</span></td>
        <td className="py-1.5 pr-3 text-muted">{l.fonte}</td></tr>)}</tbody></table></section>
}

function Formulario({ c, novo: ehNovo, dados, componente, mudar, gravar, gravando, cancelar, erro }: {
  c: Capitulo; novo: boolean; dados: Projetos["VisaoDosExternos"]; componente: (id?: string) => string
  mudar: (campos: Partial<Capitulo>) => void; gravar: () => void; gravando: boolean; cancelar?: () => void; erro: unknown
}) {
  const { t } = useTranslation()
  const nome = useNomes()
  // Quem ainda não digitou valor nenhum recebe as linhas do modelo escolhido.
  const usarModelo = (modelo: string) => mudar({ modelo,
    ...(emBranco(c.entradas) && { entradas: dados.modelos[modelo]?.entradas ?? [] }),
    ...(emBranco(c.resultados) && { resultados: dados.modelos[modelo]?.resultados ?? [] }) })
  const semResultado = c.preenchimento === "Informado" && c.resultado_tecnico !== "Pendente" && !c.resultados?.some((r) => r.valor)
  return <form className="flex min-h-full flex-col" aria-label={t(ehNovo ? "project.addExternal" : "project.editExternal")} onSubmit={(e) => { e.preventDefault(); gravar() }}>
    <header className="flex flex-col gap-2.5 border-b border-line px-5 py-3.5"><h2 className="text-[16px] font-semibold">{t(ehNovo ? "project.addExternal" : "project.editExternal")}</h2>
      <Pilulas nome={t("project.template")} valor={c.modelo ?? ""} mudar={usarModelo} opcoes={Object.keys(dados.modelos).map((m) => [m, nome(m)])} />
      <p className="text-[12px] text-muted">{t("record.templateHelp")}</p></header>
    <div className="grid flex-1 content-start items-start 2xl:grid-cols-2 2xl:divide-x 2xl:divide-line">
      <div>
        <ParteDoFormulario titulo={t("record.part.identity")}><div className={CAMPOS}>
          <Texto nome="project.external.titulo" necessario valor={c.titulo} mudar={(titulo) => mudar({ titulo })} />
          <Texto nome="project.external.peca" valor={c.peca} mudar={(peca) => mudar({ peca })} />
          <Texto nome="project.external.documento" valor={c.documento} mudar={(documento) => mudar({ documento })} />
          <Texto nome="project.external.responsavel" valor={c.responsavel} mudar={(responsavel) => mudar({ responsavel })} />
          {!!dados.escopo.length && <Escolha nome="project.componentes" valor={c.componente_id} mudar={(componente_id) => mudar({ componente_id })}
            opcoes={[["", "—"], ...dados.escopo.map((x): [string, string] => [texto(x.id), componente(texto(x.id))])]} />}
        </div></ParteDoFormulario>
        <ParteDoFormulario titulo={t("record.part.values")} ajuda={t("record.part.valuesHelp")}><div className="flex flex-col gap-4">
          <Grandezas titulo={t("project.inputs")} linhas={c.entradas ?? []} mudar={(entradas) => mudar({ entradas })} />
          <Grandezas titulo={t("project.outputs")} linhas={c.resultados ?? []} mudar={(resultados) => mudar({ resultados })} />
        </div></ParteDoFormulario>
        <ParteDoFormulario titulo={t("record.part.outcome")} ajuda={t("record.part.outcomeHelp")}><div className={CAMPOS}>
          <Escolha nome="project.status" valor={c.preenchimento} opcoes={["A preencher", "Informado"].map((x) => [x, nome(x)])}
            mudar={(x) => mudar({ preenchimento: x as Capitulo["preenchimento"] })} />
          <Escolha nome="project.result" valor={c.resultado_tecnico} opcoes={["Pendente", "Atende", "Não atende", "Inconclusivo", "Atenção"].map((x) => [x, nome(x)])}
            mudar={(x) => mudar({ resultado_tecnico: x as Capitulo["resultado_tecnico"] })} />
        </div></ParteDoFormulario>
      </div>
      <ParteDoFormulario titulo={t("record.part.text")} ajuda={t("record.part.textHelp")}><div className="grid gap-3">
        {TEXTOS.map((k) => <Texto key={k} longo nome={`project.external.${k}`} valor={c[k]} mudar={(v) => mudar({ [k]: v })} />)}
      </div></ParteDoFormulario>
    </div>
    <PeDoFormulario gravar={t("project.saveExternal")} gravando={gravando} cancelar={cancelar} aviso={semResultado ? t("record.needsResult") : undefined}
      erro={!!erro && <ErroProjeto erro={erro} />} />
  </form>
}

function Grandezas({ titulo, linhas, mudar }: { titulo: string; linhas: Grandeza[]; mudar: (linhas: Grandeza[]) => void }) {
  const { t } = useTranslation()
  const trocar = (i: number, chave: (typeof COLUNAS)[number], valor: string) => mudar(linhas.map((x, j) => j === i ? { ...x, [chave]: valor } : x))
  return <fieldset className="min-w-0"><legend className="mb-1 font-medium">{titulo}</legend>
    {!!linhas.length && <table className="w-full table-fixed text-left"><thead className="text-[12px] text-muted"><tr>
      {COLUNAS.map((k) => <th key={k} scope="col" className={cx("pb-1 font-normal", k === "grandeza" ? "w-[36%]" : k === "unidade" ? "w-[16%]" : k === "valor" && "w-[20%]")}>{t(`project.external.${k}`)}</th>)}
      <th className="w-7"><span className="sr-only">{t("project.actions")}</span></th></tr></thead>
      <tbody>{linhas.map((linha, i) => <tr key={i}>{COLUNAS.map((k) => <td key={k} className="py-0.5 pr-1.5"><input className={CAMPO} value={linha[k] ?? ""}
        aria-label={`${titulo} ${i + 1}: ${t(`project.external.${k}`)}`} onChange={(e) => trocar(i, k, e.currentTarget.value)} /></td>)}
        <td><button type="button" aria-label={`${t("project.remove")}: ${titulo} ${i + 1}`} onClick={() => mudar(linhas.filter((_, j) => j !== i))}
          className="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-err"><X size={14} aria-hidden /></button></td></tr>)}</tbody></table>}
    <Botao className="mt-1.5" onClick={() => mudar([...linhas, { grandeza: "", valor: "", unidade: "", fonte: "" }])}><Plus size={13} aria-hidden />{t("project.addQuantity")}</Botao>
  </fieldset>
}
