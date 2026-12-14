/**
 * Contenção lateral (EM-010): a página `app_pages/contencao_lateral.py` do original, no molde
 * padrão. Força e rigidez mínimas do travamento de pilares e vigas (NBR 8800:2025, 4.12): a barra
 * de contenção (translação) ou a contenção de torção. Os campos aparecem conforme o caso, como lá.
 */
import { useTranslation } from "react-i18next"

import { Bloco, CampoEscolha, CampoNumero, Interruptor, Opcoes } from "@/modules/metalica/comum"
import { PaginaPadrao, type CamposDaPagina } from "@/modules/metalica/PaginaPadrao"

const K = "steel.restraint"
const SOLDADO = "Soldado (informar)"
const [PILAR, TRANSLACAO, TORCAO, TORCAO_CONTINUA] = [
  "Pilar ou barra comprimida (translação)", "Viga — contenção de translação (mesa comprimida)",
  "Viga — contenção de torção (nodal)", "Viga — contenção de torção contínua",
] as const
const BETA_INFORMADO = "Rigidez à rotação informada"

const Campos: CamposDaPagina = ({ e, mudar, catalogo, x }) => {
  const num = (nome: string) => Number(e[nome])
  const texto = (nome: string) => String(e[nome])
  const numero = (rotulo: string, nome: string, opcoes: { minimo?: number; maximo?: number; passo?: number } = {}) =>
    <CampoNumero rotulo={rotulo} ajuda={x.ajuda(nome)} valor={num(nome)} mudar={(v) => mudar({ [nome]: v })}
      minimo={opcoes.minimo ?? 0} maximo={opcoes.maximo ?? 1e7} passo={opcoes.passo ?? 1} />
  const inteiro = (rotulo: string, nome: string, maximo: number) =>
    <CampoNumero rotulo={rotulo} ajuda={x.ajuda(nome)} valor={num(nome)} mudar={(v) => mudar({ [nome]: Math.round(v) })}
      minimo={1} maximo={maximo} passo={1} />
  const escolha = (rotulo: string, nome: string, lista: string, valor = texto(nome)) =>
    <CampoEscolha rotulo={rotulo} ajuda={x.ajuda(nome)} valor={valor} mudar={(v) => mudar({ [nome]: v })}
      opcoes={(catalogo.opcoes[lista] ?? []).map((o) => [o, x.opcao(lista, o)])} />

  const caso = texto("caso")
  const familia = texto("familia")
  const bitolas = catalogo.opcoes[`perfil:${familia}`] ?? []
  const padrao = String(catalogo.padrao.perfil)
  const bitola = bitolas.includes(texto("perfil")) ? texto("perfil") : bitolas.includes(padrao) ? padrao : bitolas[0] ?? ""
  const pilar = caso === PILAR
  const torcao = caso === TORCAO || caso === TORCAO_CONTINUA
  const betaTipo = caso === TORCAO ? texto("beta_tipo") : String(catalogo.padrao.beta_tipo)

  return <>
    <Bloco titulo={x.c("secCase")} ajuda={x.ajuda("sec_caso")}>
      <div className="grid gap-3 md:grid-cols-2">
        {escolha(x.c("field.caso"), "caso", "caso")}
        <Opcoes rotulo={x.c("field.familia")} ajuda={x.ajuda("familia")} valor={familia} mudar={(v) => mudar({ familia: v })}
          opcoes={catalogo.opcoes.familia ?? []} nomeDe={(o) => x.opcao("familia", o)} deLado />
      </div>
      {familia === SOLDADO
        ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {numero("d (mm)", "d", { minimo: 1 })}
          {numero("b_f (mm)", "bf", { minimo: 1 })}
          {numero("t_f (mm)", "tf", { minimo: 0.5, passo: 0.5 })}
          {numero("t_w (mm)", "tw", { minimo: 0.5, passo: 0.5 })}
        </div>
        : <CampoEscolha rotulo={x.c("field.perfil")} ajuda={x.ajuda("perfil")} valor={bitola} mudar={(v) => mudar({ perfil: v })}
          opcoes={bitolas.map((b) => [b, b])} />}
    </Bloco>

    <Bloco titulo={x.c("secForce")} ajuda={x.ajuda("sec_esforco")}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {pilar ? numero("N_Sd (kN)", "N_Sd", { minimo: 0.1, passo: 10 }) : numero("M_Sd (kN·m)", "M_Sd", { minimo: 0.1, passo: 5 })}
        {inteiro(x.c("field.barras"), "barras", 50)}
        {numero(x.c("field.L_b"), "L_b", { minimo: 1, passo: 100 })}
        {numero(x.c("field.L_q"), "L_q", { passo: 100 })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {caso !== TORCAO_CONTINUA && caso !== TRANSLACAO && inteiro(x.c("field.n"), "n", 50)}
        {caso === TRANSLACAO && <Interruptor rotulo={x.c("field.curvatura_reversa")} ajuda={x.ajuda("curvatura_reversa")}
          ligado={!!e.curvatura_reversa} mudar={(v) => mudar({ curvatura_reversa: v })} />}
        {torcao && numero(x.c("field.L_vao"), "L_vao", { minimo: 1, passo: 100 })}
        {torcao && numero("C_b", "Cb", { minimo: 1, maximo: 3, passo: 0.05 })}
      </div>
      {caso === TORCAO && <div className="grid gap-3 sm:grid-cols-3">
        {numero(x.c("field.t_st"), "t_st", { passo: 0.5 })}
        {numero(x.c("field.b_st"), "b_st", { passo: 5 })}
        <Interruptor rotulo={x.c("field.par_de_enrijecedores")} ajuda={x.ajuda("par_de_enrijecedores")}
          ligado={!!e.par_de_enrijecedores} mudar={(v) => mudar({ par_de_enrijecedores: v })} />
      </div>}
    </Bloco>

    {!torcao
      ? <Bloco titulo={x.c("secBar")} ajuda={x.ajuda("sec_barra")}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {escolha(x.c("field.trabalho"), "trabalho", "trabalho")}
          {escolha(x.c("field.aco_br"), "aco_br", "aco_br")}
          {numero(x.c("field.A_br"), "A_br", { minimo: 1, passo: 10 })}
          {numero(x.c("field.r_br"), "r_br", { minimo: 0.1, passo: 0.5 })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {numero(x.c("field.L_br"), "L_br", { minimo: 1, passo: 100 })}
          {numero(x.c("field.angulo"), "angulo", { maximo: 89, passo: 5 })}
          {numero(x.c("field.k_ligacao"), "k_ligacao")}
          {numero("γa1", "gama_a1", { minimo: 1, maximo: 2, passo: 0.05 })}
        </div>
      </Bloco>
      : <Bloco titulo={x.c("secTorsion")} ajuda={x.ajuda("sec_torcao")}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {caso === TORCAO && escolha(x.c("field.beta_tipo"), "beta_tipo", "beta_tipo", betaTipo)}
          {caso === TORCAO_CONTINUA || betaTipo === BETA_INFORMADO
            ? numero("β (kN·m/rad)", "beta", { minimo: 0.001, passo: 50 })
            : <>
              {numero(x.c("field.I_transversal"), "I_transversal", { minimo: 1, passo: 1e6 })}
              {numero(x.c("field.S_transversal"), "S_transversal", { minimo: 1, passo: 100 })}
            </>}
          {numero(x.c("field.M_Rd_ligacao"), "M_Rd_ligacao")}
        </div>
      </Bloco>}
  </>
}

export function CentroDaContencaoLateral() {
  const { t } = useTranslation()
  return <PaginaPadrao ferramenta="contencao_lateral" caminho="/steel/lateral-restraint" K={K}
    arquivo="memorial_contencao_lateral" Campos={Campos}
    figuraDoCaso={{ titulo: t(`${K}.figure`), ajuda: t(`${K}.help.figure`) }} />
}
