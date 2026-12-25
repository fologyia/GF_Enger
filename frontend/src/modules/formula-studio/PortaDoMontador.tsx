/**
 * A entrada do Montador de fluidos, do térmico e do de processos (FL-001, TE-001, TE-002). No
 * original são páginas que abrem o mesmo Montador com outra parte (`core/montador_modelos.py`,
 * `PARTE_FLUIDOS`...); aqui a montagem é um documento `formula` que guarda a parte, e esta tela
 * lista as montagens da parte no projeto aberto e abre uma nova por qualquer modelo pronto.
 */
import { useQueries } from "@tanstack/react-query"
import { Droplet, Plus, Thermometer, Workflow } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { quando } from "@/lib/quando"
import { abrirModelo, projetoParaAbrir, useAbertura } from "@/modules/inicio/abrir"
import { AREAS } from "@/modules/inicio/areas"
import { CartaoComDesenho, ComIndice, corDaArea, Titulo } from "@/modules/inicio/pecas"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { criarDocumento, obterDocumento } from "@/services/api"
import { useCatalogo, useProjeto } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"
import type { ConteudoDeFormula } from "@/types/montador"

import { DesenhoDoModelo } from "./desenhosDosModelos"
import { ehFolha } from "./lib/folha"
import { ASSUNTOS, PROPRIA } from "./modelosPorAssunto"

const AREA = AREAS.find((a) => a.id === "fluidos_termica")!
const GRADE = "grid grid-cols-[repeat(auto-fill,minmax(12.25rem,1fr))] gap-3"

export function PortaDoMontador({ parte }: { parte: "fluidos" | "termico" | "processos" }) {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const abrirAba = useEstacao((s) => s.abrirAba)
  const catalogo = useCatalogo(true, parte)
  const projeto = useProjeto(projetoId)
  const { abrir, abrindo } = useAbertura()
  const montagens = (projeto.data?.documentos ?? []).filter((d) => d.tipo === "formula")
  // A parte está no conteúdo; a lista do projeto só traz o resumo de cada documento.
  const conteudos = useQueries({
    queries: montagens.map((d) => ({
      queryKey: ["parte-da-montagem", d.id, d.versao],
      queryFn: () => obterDocumento(d.id),
      staleTime: Infinity,
    })),
  })
  const daParte = montagens.filter((_, i) => {
    const conteudo = conteudos[i]?.data?.conteudo as Partial<ConteudoDeFormula> | undefined
    return conteudo !== undefined && !ehFolha(conteudo) && (conteudo.parte ?? "solidos") === parte
  })
  const titulo = catalogo.data?.titulo ?? ""
  const modelos = catalogo.data?.modelos ?? []
  // Os modelos por assunto; o que o motor ganhar e ainda não tiver assunto cai em "Outros", e o em branco fica por último.
  const conhecidos = parte === "fluidos" ? Object.entries(ASSUNTOS) : []
  const comAssunto = new Set(conhecidos.flatMap(([, nomes]) => nomes))
  const grupos = [
    ...conhecidos.map(([assunto, nomes]) => ({ titulo: t(`area.subject.${assunto}`), itens: nomes.flatMap((n) => modelos.find((m) => m.nome === n) ?? []) })),
    { titulo: t(conhecidos.length ? "area.subject.other" : "formulaParts.models"), itens: [
      ...modelos.filter((m) => !comAssunto.has(m.nome) && m.nome !== PROPRIA), ...modelos.filter((m) => m.nome === PROPRIA),
    ] },
  ].filter((g) => g.itens.length)

  const nova = () => abrir(async (cliente) => {
    const id = await projetoParaAbrir(cliente)
    const doc = await criarDocumento(id, "formula", t("formulaParts.newName", { titulo, numero: daParte.length + 1 }), { parte })
    await cliente.invalidateQueries({ queryKey: ["projeto", id] })
    abrirAba({ documentoId: doc.id, projetoId: id, tipo: "formula", nome: doc.nome })
  })

  return <div className="h-full overflow-y-auto" style={corDaArea(AREA)}>
    <div className="mx-auto max-w-[110rem] space-y-5 px-5 py-4 text-[12px]">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-[19px] leading-tight font-semibold tracking-tight">{t(`formulaParts.title.${parte}`)}</h1>
          {catalogo.data && <p className="text-[13px] text-muted">{catalogo.data.subtitulo}</p>}
        </div>
        <Botao variante="primario" disabled={abrindo || !titulo} onClick={() => void nova()}>
          <Plus size={13} />{t("formulaParts.new", { titulo: t(`formulaParts.title.${parte}`) })}
        </Botao>
      </header>
      <ErroProjeto erro={catalogo.error ?? projeto.error} />

      {projetoId && <section aria-label={t("formulaParts.list")}>
        <Titulo Icone={Workflow}>{t("formulaParts.list")}</Titulo>
        {conteudos.some((c) => c.isLoading) || projeto.isPending ? <p className="text-muted">{t("formulaParts.loading")}</p>
          : daParte.length === 0 ? <p className="text-muted">{t("formulaParts.empty")}</p>
            : <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">{daParte.map((d) => <li key={d.id}>
              <button type="button" onClick={() => abrirAba({ documentoId: d.id, projetoId, tipo: "formula", nome: d.nome })}
                aria-label={d.nome} className="flex h-[52px] w-full items-center gap-3 rounded-[7px] border border-line bg-panel px-3.5 text-left hover:border-(--cor) focus-visible:border-(--cor)">
                <Workflow size={18} aria-hidden className="shrink-0 text-(--cor)" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{d.nome}</span>
                  <span className="flex gap-2 text-muted"><span>{t("formulaParts.version", { versao: d.versao })}</span><span className="ml-auto">{quando(d.atualizado_em)}</span></span>
                </span>
              </button>
            </li>)}</ul>}
      </section>}

      <p className="!mb-3 text-muted">{t("formulaParts.modelsHelp")}</p>
      {grupos.map((g) => <section key={g.titulo} aria-label={g.titulo}>
        <Titulo Icone={parte === "fluidos" ? Droplet : Thermometer}>{g.titulo}</Titulo>
        <ul className={GRADE}>{g.itens.map((m) => <CartaoComDesenho key={m.nome} nome={<ComIndice texto={m.nome} />} resumo={m.dica}
          figura={<DesenhoDoModelo nome={m.nome} className="mx-auto max-h-[130px] w-full" />}
          motivo={abrindo ? t("sheet.loading") : null} abrir={() => void abrir((cliente) => abrirModelo(cliente, parte, m.nome))} />)}</ul>
      </section>)}
    </div>
  </div>
}
