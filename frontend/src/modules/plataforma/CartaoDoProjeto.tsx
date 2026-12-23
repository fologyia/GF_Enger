/** O projeto como cartão: a foto do trabalho dele, de quem é, em que pé está e quando mudou. */
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { quando } from "@/lib/quando"
import { Desenho } from "@/modules/inicio/desenhos"
import { CartaoComFoto } from "@/modules/inicio/pecas"
import { useEstacao } from "@/stores/workspace"

import { Situacao } from "./MolduraDoProjeto"
import { texto } from "./ProjetoUI"
import { desenhoDoTipo, type ProjetoNaLista } from "./projetos"

/** O que pede atenção no projeto; nada, quando está em dia. */
export function useAviso() {
  const { t } = useTranslation()
  return ({ linha }: ProjetoNaLista) => Number(linha.registros_nao_atendem) > 0 ? { cor: "border-err/50 text-err", texto: t("area.fails") }
    : linha.atrasado ? { cor: "border-err/50 text-err", texto: t("projectList.late") }
      : linha.prazo_situacao === "Vence hoje" || linha.prazo_situacao === "Próximo do prazo" ? { cor: "border-warn/60 text-warn", texto: t("projectList.dueSoon") } : null
}

export function CartaoDoProjeto({ p, abrir, children, ...li }: { p: ProjetoNaLista; abrir: () => void; children?: ReactNode } & Pick<React.LiHTMLAttributes<HTMLLIElement>, "onContextMenu">) {
  const { t } = useTranslation()
  const aberto = useEstacao((s) => s.projetoId === p.id)
  const aviso = useAviso()(p)
  const ultimo = p.trabalhos[0]
  return <CartaoComFoto {...li} nome={p.nome} dica={p.nome} abrir={abrir} foto={p.foto} selo={aviso} marca={aberto ? t("structures.isOpen") : undefined}
    semFoto={ultimo ? <Desenho nome={desenhoDoTipo(ultimo.tipo)} className="w-3/4" /> : <span className="text-[12px] text-muted">{t("projectList.empty")}</span>}
    detalhes={<>
      <span className="truncate text-[12px] text-muted">{[texto(p.linha.codigo), texto(p.linha.cliente)].filter(Boolean).join(" · ") || t("projectList.noClient")}</span>
      <span className="mt-1 flex items-center gap-2 text-[12px] text-muted"><Situacao nome={texto(p.linha.status)} />
        <span className="ml-auto truncate">{quando(p.atualizadoEm)}</span></span>
    </>}>{children}</CartaoComFoto>
}
