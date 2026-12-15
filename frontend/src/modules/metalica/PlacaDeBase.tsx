import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { useFormato } from "@/modules/metalica/comum"
import { Caixa, campo, ErroProjeto, Escolha, objeto, TabelaProjeto, texto } from "@/modules/plataforma/ProjetoUI"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"
import { Grupo } from "@/modules/plataforma/TelaDeCalculo"

type Repasse = Projetos["Repasse"]
type Leve = Projetos["BaseMaisLeve"]
type Modo = "manual" | "pe" | "padronizada"
export type Dispensa = [string, string]

const ELU_NORMAL = "ELU normal"

/** Um pé do modelo, como o backend o descreve em ``detalhes`` do repasse. */
type Pe = { pe: string; nome: string; pilar: string; perfil: string; combinacoes: number
  n_max_kN?: number | null; n_min_kN?: number | null; motivo?: string }

function comoPe(valor: unknown): Pe {
  const d = objeto(valor)
  return {
    pe: texto(d.pe), nome: texto(d.nome), pilar: texto(d.pilar), perfil: texto(d.perfil),
    combinacoes: Number(d.combinacoes ?? 0), motivo: texto(d.motivo),
    n_max_kN: typeof d.n_max_kN === "number" ? d.n_max_kN : null,
    n_min_kN: typeof d.n_min_kN === "number" ? d.n_min_kN : null,
  }
}

const tipo = (r?: Repasse) => texto(objeto(r?.detalhes).tipo)
const estadoDe = (r?: Repasse) => texto(objeto(r?.detalhes).estado) || ELU_NORMAL

export function pesDoRepasse(r?: Repasse): Pe[] {
  const d = objeto(r?.detalhes)
  if (d.tipo === "padronizada") return Array.isArray(d.pes) ? d.pes.map(comoPe) : []
  return d.tipo === "pe" ? [comoPe(d)] : []
}

/** A placa padronizada mais útil para abrir a página: a do ELU normal com mais pés. */
export function padronizadaInicial(repasses: Repasse[]): string {
  const grupos = repasses.filter((r) => tipo(r) === "padronizada" && !r.motivo && estadoDe(r) === ELU_NORMAL)
  return [...grupos].sort((a, b) => pesDoRepasse(b).length - pesDoRepasse(a).length)[0]?.chave ?? ""
}

export function lerDispensas(valor: unknown): Dispensa[] {
  return Array.isArray(valor)
    ? valor.filter(Array.isArray).map((par: unknown[]) => [texto(par[0]), texto(par[1])] as Dispensa).filter(([n]) => n)
    : []
}

const fora = (r?: Repasse, repasses: Repasse[] = []): Pe[] => {
  if (tipo(r) === "padronizada") {
    const lista = objeto(r?.detalhes).fora
    return Array.isArray(lista) ? lista.map(comoPe) : []
  }
  return tipo(r) === "pe"
    ? repasses.filter((x) => tipo(x) === "pe" && estadoDe(x) === estadoDe(r) && x.motivo)
      .map((x) => ({ ...comoPe(x.detalhes), motivo: x.motivo }))
    : []
}

/** De onde vêm o perfil e as combinações: à mão, um pé do modelo ou a placa padronizada (a mesma
 *  placa em todos os pés com o mesmo perfil de pilar, como no original). Fica nos dados da tela. */
export function OrigemDaBase({ repasses, repasse, selecionar }: {
  repasses: Repasse[]; repasse: string; selecionar: (chave: string) => void
}) {
  const { t } = useTranslation()
  const doModelo = repasses.filter((r) => tipo(r))
  const atual = doModelo.find((r) => r.chave === repasse)
  const [modoLivre, escolherModo] = useState<Modo>("manual")
  const [estadoLivre, escolherEstado] = useState(ELU_NORMAL)
  if (!doModelo.length) return null
  const modo: Modo = atual ? (tipo(atual) as Modo) : modoLivre
  const estado = atual ? estadoDe(atual) : estadoLivre
  const estados = [...new Set(doModelo.map(estadoDe))]
  const opcoes = (m: Modo, e: string) => doModelo.filter((r) => tipo(r) === m && estadoDe(r) === e && !r.motivo)
  function trocar(m: Modo, e: string) {
    escolherModo(m)
    escolherEstado(e)
    selecionar(m === "manual" ? "" : opcoes(m, e)[0]?.chave ?? "")
  }
  const grupo = (r: Repasse) => {
    const lista = pesDoRepasse(r)
    return t("steel.feetGroup", { perfil: texto(objeto(r.detalhes).perfil), count: lista.length, pes: lista.map((p) => p.pe).join(", ") })
  }
  return <div className="grid gap-2">
    <Escolha nome="steel.feetMode" valor={modo} mudar={(v) => trocar(v as Modo, estado)}
      opcoes={[["manual", t("steel.manual")], ["pe", t("steel.feetOne")], ["padronizada", t("steel.feetStandard")]]} />
    {modo !== "manual" && estados.length > 1 && <Escolha nome="steel.feetFamily" valor={estado}
      mudar={(v) => trocar(modo, v)} opcoes={estados.map((e): [string, string] => [e, e])} />}
    {modo === "pe" && <Escolha nome="steel.foot" valor={repasse} mudar={selecionar}
      opcoes={opcoes("pe", estado).map((r): [string, string] => [r.chave, r.titulo])} />}
    {modo === "padronizada" && !!opcoes("padronizada", estado).length && <Escolha nome="steel.standardGroup"
      valor={repasse} mudar={selecionar} opcoes={opcoes("padronizada", estado).map((r): [string, string] => [r.chave, grupo(r)])} />}
    {modo === "padronizada" && !opcoes("padronizada", estado).length && <p className="text-warn">{t("steel.feetNoStandard")}</p>}
  </div>
}

/** O quadro dos pés que entram na placa escolhida (e dos que ficaram de fora), no centro da tela. */
export function QuadroDosPes({ repasses, repasse }: { repasses: Repasse[]; repasse: string }) {
  const { t } = useTranslation()
  const formato = useFormato()
  const atual = repasses.find((r) => r.chave === repasse && tipo(r))
  if (!atual) return null
  const pes = pesDoRepasse(atual)
  const deFora = fora(atual, repasses)
  const n = (valor?: number | null) => typeof valor === "number" ? formato(valor, 1) : "—"
  return <Caixa nome="steel.modelFeet"><div data-testid="pes-do-modelo" className="space-y-2">
    <p className="text-muted">{t(tipo(atual) === "padronizada" ? "steel.feetStandardHelp" : "steel.feetOneHelp")}</p>
    <TabelaProjeto
      colunas={["steel.footName", "steel.footColumn", "steel.footProfile", "steel.footCombinations", "steel.footNmax", "steel.footNmin"]}
      linhas={pes.map((p) => [p.pe, p.pilar || "—", p.perfil, p.combinacoes, n(p.n_max_kN), n(p.n_min_kN)])} />
    {!!deFora.length && <p className="text-warn">
      {t("steel.feetOut", { lista: deFora.map((p) => `${p.pe || p.nome} (${p.motivo})`).join("; ") })}
    </p>}
  </div></Caixa>
}

/** As regras de detalhamento e de método que reprovam: o responsável técnico pode dispensá-las
 *  com a justificativa escrita, que vai para o memorial (resistência e equilíbrio, nunca). */
export function DispensasDaBase({ candidatas, dispensas, mudar }: {
  candidatas: string[]; dispensas: Dispensa[]; mudar: (dispensas: Dispensa[]) => void
}) {
  const { t } = useTranslation()
  const nomes = [...new Set([...candidatas, ...dispensas.map(([nome]) => nome)])]
  if (!nomes.length) return null
  return <Grupo titulo={t("steel.waivers")}><div className="grid gap-2" data-testid="dispensas-da-base">
    <p className="text-muted">{t("steel.waiversHelp")}</p>
    {nomes.map((nome) => {
      const marcada = dispensas.find(([n]) => n === nome)
      return <div key={nome} className="grid gap-1">
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={!!marcada} onChange={(e) => mudar(e.currentTarget.checked
            ? [...dispensas, [nome, ""]] : dispensas.filter(([n]) => n !== nome))} />
          {t("steel.waiveLine", { nome })}
        </label>
        {marcada && <>
          <textarea className={campo} rows={2} value={marcada[1]} aria-label={t("steel.waiverReason", { nome })}
            placeholder={t("steel.waiverPlaceholder")}
            onChange={(e) => {
              const valor = e.currentTarget.value
              mudar(dispensas.map(([n, texto]): Dispensa => n === nome ? [n, valor] : [n, texto]))
            }} />
          {!marcada[1].trim() && <p className="text-warn">{t("steel.waiverNeedsText")}</p>}
        </>}
      </div>
    })}
  </div></Grupo>
}

/** A busca do original: para cada chumbador, a primeira espessura comercial que passa em todas as
 *  combinações (e todos os pés da placa padronizada); fica a de menor massa. */
export function BuscaDaBaseMaisLeve({ buscar, adotar }: {
  buscar: () => Promise<Leve>; adotar: (campos: Record<string, unknown>) => void
}) {
  const { t } = useTranslation()
  const formato = useFormato()
  const busca = useMutation({ mutationFn: buscar })
  const r = busca.data
  return <Caixa nome="steel.lightest">
    <div className="grid gap-2" data-testid="base-mais-leve">
      <p className="text-muted">{t("steel.lightestHelp")}</p>
      <div><Botao onClick={() => busca.mutate()} disabled={busca.isPending}>
        {t(busca.isPending ? "steel.lightestSearching" : "steel.lightestSearch")}
      </Botao></div>
      <ErroProjeto erro={busca.error} />
      {r && !r.encontrada && <p className="text-warn">{t("steel.lightestNone")}</p>}
      {r?.encontrada && <div className="flex flex-wrap items-center gap-2">
        <strong>{t("steel.lightestFound", {
          chumbador: r.chumbador, comprimento: formato(r.comprimento_mm ?? 0, 0), largura: formato(r.largura_mm ?? 0, 0),
          espessura: formato(r.espessura_mm ?? 0, 1), massa: formato(r.massa_kg ?? 0, 1),
          atual: formato(r.massa_atual_kg ?? 0, 1), aproveitamento: formato(100 * (r.aproveitamento ?? 0), 0),
        })}</strong>
        {Object.keys(r.adotar ?? {}).length
          ? <Botao variante="primario" onClick={() => adotar(r.adotar ?? {})}>{t("steel.lightestAdopt")}</Botao>
          : <span className="text-ok">{t("steel.lightestIsCurrent")}</span>}
      </div>}
      {!!r?.tentativas?.length && <details>
        <summary className="cursor-pointer">{t("steel.lightestAttempts", { count: r.tentativas.length })}</summary>
        <p className="my-1 text-muted">{t("steel.lightestAttemptsHelp")}</p>
        <TabelaProjeto colunas={["steel.attemptBolt", "steel.attemptThickness", "steel.attemptResult",
          "steel.attemptUtilization", "steel.attemptPending"]}
          linhas={r.tentativas.map((c) => [c.chumbador, formato(c.espessura_mm, 1), c.status,
            typeof c.aproveitamento === "number" ? `${formato(100 * c.aproveitamento, 0)} %` : "—",
            (c.pendencias ?? []).join("; ") || "—"])} />
      </details>}
    </div>
  </Caixa>
}
