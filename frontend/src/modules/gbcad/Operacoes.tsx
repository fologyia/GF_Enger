/** A coluna da peça: a árvore das operações, com o motivo de cada parada, e os dados da que está selecionada. */
import { ArrowUpFromLine, CircleAlert, CircleSlash2, FileBox, PencilRuler, Scissors, Trash2, TriangleAlert, Eye, EyeOff } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Botao, cx } from "@/components/ui"
import { CampoDeValor } from "@/modules/formula-studio/CampoDeValor"

import { nomeDaOperacao } from "./modelo"
import type { EstadoDaOperacao, Extrusao, Motivo, Operacao } from "./motor/tipos"

export const ICONE = (o: Operacao) => (o.tipo === "step" ? FileBox : o.corta ? Scissors : ArrowUpFromLine)
const CAMPO = "h-7 w-full min-w-0 rounded border border-line bg-surface px-2 text-[12px] outline-none focus:border-accent"

export function useMotivo() {
  const { t } = useTranslation()
  return (m: Motivo) => t(`gbcad.why.${m.codigo}`, m.dados ?? {})
}

export function Arvore({ operacoes, estados, selecionada, selecionar, editar }: {
  operacoes: readonly Operacao[]
  /** O que o motor respondeu de cada uma; vazio enquanto ele não responde. */
  estados: ReadonlyMap<string, EstadoDaOperacao>
  selecionada: string | null
  selecionar: (id: string | null) => void
  editar: (o: Extrusao) => void
}) {
  const { t } = useTranslation()
  const motivo = useMotivo()
  if (!operacoes.length) return <p className="px-3 py-2 text-[12.5px] text-muted">{t("gbcad.treeEmpty")}</p>
  return <ol aria-label={t("gbcad.tree")} data-testid="arvore" className="py-1">
    {operacoes.map((o) => {
      const Icone = ICONE(o), estado = estados.get(o.id), falha = estado?.falha, aviso = estado?.aviso, ativa = o.id === selecionada
      return <li key={o.id}>
        <button type="button" aria-pressed={ativa} data-operacao={o.id} data-situacao={o.suprimida ? "suprimida" : falha ? "falha" : aviso ? "aviso" : "ok"}
          onClick={() => selecionar(ativa ? null : o.id)} onDoubleClick={() => { if (o.tipo === "extrusao") editar(o) }}
          className={cx("flex w-full items-start gap-2 px-3 py-1.5 text-left text-[12.5px] outline-none hover:bg-surface focus-visible:bg-surface", ativa && "bg-accent-soft")}>
          <Icone size={15} aria-hidden className={cx("mt-px shrink-0", falha ? "text-err" : "text-muted")} />
          <span className="min-w-0 flex-1">
            <span className={cx("block truncate font-medium", o.suprimida && "text-muted line-through")}>{nomeDaOperacao(o)}</span>
            {o.suprimida ? <span className="block text-[11.5px] text-muted">{t("gbcad.suppressed")}</span>
              : falha ? <span className="block text-[11.5px] text-err">{motivo(falha)}</span>
              : aviso && <span className="block text-[11.5px] text-warn">{motivo(aviso)}</span>}
          </span>
          {o.suprimida ? <CircleSlash2 size={14} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            : falha ? <CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-err" />
            : aviso && <TriangleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-warn" />}
        </button>
      </li>
    })}
  </ol>
}

const Linha = ({ rotulo, children }: { rotulo: string; children: ReactNode }) =>
  <label className="grid gap-0.5"><span className="text-[11px] text-muted">{rotulo}</span>{children}</label>

export function DadosDaOperacao({ o, estado, planoEm, mudar, editar, trocarPlano, apagar, soltarReferencias, confirmarFace }: {
  o: Operacao
  estado: EstadoDaOperacao | undefined
  /** Onde o esboço está, por extenso. */
  planoEm: string
  mudar: (troca: Partial<Operacao>) => void
  editar: (o: Extrusao) => void
  trocarPlano: () => void
  apagar: () => void
  soltarReferencias: () => void
  confirmarFace: () => void
}) {
  const { t } = useTranslation()
  const extrusao = o.tipo === "extrusao" ? o : null
  const aviso = estado?.falha ? null : estado?.aviso?.codigo
  return <section aria-label={t("gbcad.operation")} data-testid="dados-da-operacao" className="grid gap-2.5 border-t border-line p-3 text-[12px]">
    <Linha rotulo={t("gbcad.name")}>
      <input key={`${o.id}:${o.nome}`} className={CAMPO} maxLength={120} defaultValue={nomeDaOperacao(o)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }}
        onBlur={(e) => { const nome = e.currentTarget.value.trim(); if (nome !== nomeDaOperacao(o)) mudar({ nome }) }} />
    </Linha>
    {extrusao && <>
      <div className="grid gap-0.5">
        <span className="text-[11px] text-muted">{t("gbcad.sketchOn")}</span>
        <span className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate font-medium" data-testid="plano-do-esboco">{planoEm}</b>
          <Botao onClick={trocarPlano}>{t("gbcad.changePlane")}</Botao></span>
      </div>
      {aviso === "referenciasPerdidas" && <Botao className="justify-self-start" onClick={soltarReferencias}>{t("gbcad.keepLines")}</Botao>}
      {aviso === "vizinhancaMudou" && <Botao className="justify-self-start" onClick={confirmarFace}>{t("gbcad.confirmFace")}</Botao>}
      <Linha rotulo={t("gbcad.end")}>
        <select className={CAMPO} value={extrusao.fim} onChange={(e) => mudar({ fim: e.currentTarget.value as Extrusao["fim"] })}>
          {(["distancia", "meio", ...(extrusao.corta ? ["tudo" as const] : [])] as const).map((f) => <option key={f} value={f}>{t(`gbcad.end.${f}`)}</option>)}
        </select>
      </Linha>
      {extrusao.fim !== "tudo" && <CampoDeValor rotulo={t("gbcad.distance")} unidade="mm" valor={extrusao.distancia} testId="distancia"
        aoConfirmar={(v) => { if (v !== null && v !== extrusao.distancia) mudar({ distancia: v }) }} />}
      <CampoDeValor rotulo={t("gbcad.offset")} unidade="mm" valor={extrusao.plano.afastamento} testId="afastamento"
        aoConfirmar={(v) => { if (v !== null && v !== extrusao.plano.afastamento) mudar({ plano: { ...extrusao.plano, afastamento: v } }) }} />
      {extrusao.fim !== "meio" && <label className="flex items-center gap-2">
        <input type="checkbox" checked={extrusao.inverter} onChange={(e) => mudar({ inverter: e.currentTarget.checked })} />{t("gbcad.flip")}</label>}
      <Botao variante="primario" className="justify-center" onClick={() => editar(extrusao)}><PencilRuler size={14} aria-hidden />{t("gbcad.editSketch")}</Botao>
    </>}
    {o.tipo === "step" && <p className="text-muted">{t("gbcad.stepHelp", { arquivo: o.nome_do_arquivo })}</p>}
    <div className="flex gap-2">
      <Botao className="flex-1 justify-center" onClick={() => mudar({ suprimida: !o.suprimida })}>
        {o.suprimida ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}{t(o.suprimida ? "gbcad.restore" : "gbcad.suppress")}</Botao>
      <Botao className="flex-1 justify-center text-err" onClick={apagar}><Trash2 size={14} aria-hidden />{t("gbcad.remove")}</Botao>
    </div>
  </section>
}
