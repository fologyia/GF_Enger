/**
 * Vigas de piso (EM-001): a página `app_pages/viga_de_piso.py` do original. A conta refaz a cada
 * mudança, como lá; com um projeto aberto, cada viga é um documento (gravar, registrar, Word).
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeftRight, Download, FileText, Plus, Save, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { DesenhoEditavel, type EdicaoNoDesenho } from "@/components/DesenhoEditavel"
import { Botao, cx, Dica } from "@/components/ui"
import { baixarArquivo } from "@/modules/documentacao/emissao"
import { campo, ErroProjeto, EsperaProjeto, PaginaProjeto } from "@/modules/plataforma/ProjetoUI"
import { PaginaDeCalculo } from "@/modules/plataforma/PaginaDeCalculo"
import { useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { api, baixarEmissao, baixarTrecho, dados, mensagemDoErro, registrarDocumento } from "@/services/api"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import {
  Bloco, CampoEscolha, CampoNumero, corDoStatus, Interruptor, Metrica, Opcoes, TabelaDeVerificacoes,
  TituloComAjuda, useFormato, useStatus,
} from "./comum"

type S = components["schemas"]
type Entrada = S["EntradaDaVigaDePiso"]
type Catalogo = S["CatalogoDaVigaDePiso"]
type Vigas = S["VigasDePisoDoProjeto"]
type Gravada = S["VigaDePisoGravada"]
type Atual = { id: string | null; nome: string; versao: number; registroId: string | null; entrada: Entrada }

const URL = "/api/v1/steel/floor-beams"

const daGravada = (viga: Gravada): Atual => ({
  id: viga.documento.id, nome: viga.documento.nome, versao: viga.documento.versao,
  registroId: viga.registro_id ?? null, entrada: viga.entrada,
})

export function CentroDaVigaDePiso() {
  const { t } = useTranslation()
  const projetoId = useEstacao((s) => s.projetoId)
  const catalogo = useQuery({
    queryKey: ["viga-de-piso", "catalogo"], staleTime: Infinity,
    queryFn: () => dados(api.GET("/api/v1/steel/floor-beams/catalog"), "project.readError"),
  })
  const vigas = useQuery({
    queryKey: ["vigas-de-piso", projetoId], enabled: !!projetoId,
    queryFn: () => dados(api.GET("/api/v1/steel/floor-beams/projects/{projeto_id}", {
      params: { path: { projeto_id: projetoId! } },
    }), "project.readError"),
  })
  const pronto = catalogo.data && (!projetoId || vigas.data)
  if (pronto) return <Tela key={projetoId ?? "sem-projeto"} projetoId={projetoId} catalogo={catalogo.data!} vigas={vigas.data} />
  return <PaginaProjeto titulo="steel.floorBeam.title">
    <p className="max-w-4xl text-muted">{t("steel.floorBeam.intro")}</p>
    <EsperaProjeto erro={catalogo.error ?? vigas.error} />
  </PaginaProjeto>
}

function Tela({ projetoId, catalogo, vigas }: { projetoId: string | null; catalogo: Catalogo; vigas: Vigas | undefined }) {
  const { t } = useTranslation()
  const status = useStatus()
  const cliente = useQueryClient()
  const pedido = useDocumentoPedido((s) => s.id)
  const pedir = useDocumentoPedido((s) => s.pedir)
  const lista = vigas?.vigas ?? []
  const nova = (padrao: Entrada, quantas: number): Atual => ({
    id: null, nome: t("steel.floorBeam.newName", { numero: quantas + 1 }), versao: 0, registroId: null, entrada: padrao,
  })
  const [atual, setAtual] = useState<Atual>(() => {
    const viga = lista.find((v) => v.documento.id === pedido) ?? lista[0]
    return viga ? daGravada(viga) : nova(vigas?.padrao ?? catalogo.padrao, lista.length)
  })
  const [sujo, setSujo] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const trocar = (proxima: Atual) => {
    setAtual(proxima)
    setSujo(false)
    setMensagem("")
  }
  const podeSair = () => !sujo || window.confirm(t("steel.floorBeam.discard", { nome: atual.nome }))

  // A viga que o explorador pediu com a tela já aberta. Um pedido de outro projeto fica para a
  // tela desse projeto, que monta em seguida.
  useEffect(() => {
    const viga = pedido ? lista.find((v) => v.documento.id === pedido) : undefined
    if (!viga) return
    pedir(null)
    if (viga.documento.id !== atual.id && podeSair()) trocar(daGravada(viga))
  }, [pedido])

  const mudar = (parte: Partial<Entrada>) => {
    setAtual((a) => ({ ...a, entrada: { ...a.entrada, ...parte } }))
    setSujo(true)
    setMensagem("")
  }
  const [calculada, setCalculada] = useState(atual.entrada)
  useEffect(() => {
    const espera = window.setTimeout(() => setCalculada(atual.entrada), 250)
    return () => window.clearTimeout(espera)
  }, [atual.entrada])
  const conta = useQuery({
    queryKey: ["viga-de-piso", "conta", calculada], placeholderData: keepPreviousData, retry: false, staleTime: Infinity,
    queryFn: () => dados(api.POST("/api/v1/steel/floor-beams/calculate", { body: calculada }), "project.readError"),
  })

  const atualizar = () => Promise.all([["vigas-de-piso", projetoId], ["projeto", projetoId], ["projetos"],
    ["registros", projetoId], ["painel-projeto", projetoId]].map((queryKey) => cliente.invalidateQueries({ queryKey })))
  const gravar = useMutation({
    mutationFn: () => {
      const corpo = { nome: atual.nome.trim(), entrada: atual.entrada, versao: atual.versao }
      return atual.id
        ? dados(api.PUT("/api/v1/steel/floor-beams/projects/{projeto_id}/{documento_id}", {
          params: { path: { projeto_id: projetoId!, documento_id: atual.id } }, body: corpo,
        }), "project.writeError")
        : dados(api.POST("/api/v1/steel/floor-beams/projects/{projeto_id}", {
          params: { path: { projeto_id: projetoId! } }, body: corpo,
        }), "project.writeError")
    },
    onSuccess: (viga) => {
      trocar(daGravada(viga))
      setMensagem(t("steel.floorBeam.saved", { versao: viga.documento.versao }))
      void atualizar()
    },
  })
  const apagar = useMutation({
    mutationFn: () => dados(api.DELETE("/api/v1/steel/floor-beams/projects/{projeto_id}/{documento_id}", {
      params: { path: { projeto_id: projetoId!, documento_id: atual.id! }, query: { versao: atual.versao } },
    }), "project.writeError"),
    onSuccess: (restantes) => {
      trocar(restantes.vigas[0] ? daGravada(restantes.vigas[0]) : nova(restantes.padrao, 0))
      setMensagem(t("steel.floorBeam.deleted"))
      void atualizar()
    },
  })
  const registrar = useMutation({
    mutationFn: () => registrarDocumento(atual.id!, atual.versao),
    onSuccess: (itens) => {
      setAtual((a) => ({ ...a, registroId: itens[0]?.id ?? null }))
      void atualizar()
    },
  })
  const word = useMutation({
    mutationFn: async () => {
      if (projetoId && atual.registroId) baixarArquivo(await baixarTrecho(projetoId, atual.registroId), "memorial-viga-de-piso.docx")
    },
  })
  const csv = useMutation({
    mutationFn: async () => baixarArquivo(await baixarEmissao(`${URL}/csv`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calculada),
    }), "viga_de_piso_verificacoes.csv"),
  })
  const ocupado = gravar.isPending || apagar.isPending || registrar.isPending
  const resultado = conta.isError ? undefined : conta.data
  const barra = <>
    {projetoId && <section aria-label={t("steel.floorBeam.beams")} className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1">
        <label htmlFor="viga-escolhida" className="text-muted">{t("steel.floorBeam.beam")}</label>
        <select id="viga-escolhida" className={cx(campo, "min-w-48")} value={atual.id ?? ""} disabled={ocupado}
          onChange={(e) => {
            const viga = lista.find((v) => v.documento.id === e.currentTarget.value)
            if (viga && podeSair()) trocar(daGravada(viga))
          }}>
          {!atual.id && <option value="">{t("steel.floorBeam.unsavedOption", { nome: atual.nome })}</option>}
          {lista.map((v) => <option key={v.documento.id} value={v.documento.id}>
            {v.documento.nome} — {v.resumo.perfil} · {status(v.resumo.status)}
          </option>)}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor="viga-nome" className="text-muted">{t("steel.floorBeam.name")}</label>
        <input id="viga-nome" className={cx(campo, "min-w-48")} value={atual.nome} maxLength={120} onChange={(e) => {
          const nome = e.currentTarget.value
          setAtual((a) => ({ ...a, nome }))
          setSujo(true)
        }} />
      </div>
      <Botao disabled={ocupado} onClick={() => { if (podeSair()) trocar(nova(vigas?.padrao ?? catalogo.padrao, lista.length)) }}>
        <Plus size={13} />{t("steel.floorBeam.newBeam")}
      </Botao>
      <Botao variante="primario" disabled={ocupado || !atual.nome.trim() || (!sujo && !!atual.id)} onClick={() => gravar.mutate()}>
        <Save size={13} />{t("steel.floorBeam.save")}
      </Botao>
      {atual.id && <Botao disabled={ocupado} onClick={() => {
        if (window.confirm(t("steel.floorBeam.deleteConfirm", { nome: atual.nome }))) apagar.mutate()
      }}><Trash2 size={13} />{t("steel.floorBeam.delete")}</Botao>}
      <p role="status" className="self-center text-muted">
        {mensagem || (atual.id
          ? t(sujo ? "steel.floorBeam.versionDirty" : "steel.floorBeam.version", { versao: atual.versao })
          : t("steel.floorBeam.notSaved"))}
      </p>
      <ErroProjeto erro={gravar.error ?? apagar.error} />
    </section>}
    {projetoId ? <LegendaDaBase base={vigas?.base ?? null} /> : <p className="text-muted">{t("steel.floorBeam.noProject")}</p>}
  </>
  return <PaginaDeCalculo titulo="steel.floorBeam.title" intro="steel.floorBeam.intro" barra={barra}
    dados={<Formulario entrada={atual.entrada} mudar={mudar} catalogo={catalogo} />}>
    {conta.isError && <div role="alert" className="space-y-1 rounded border border-err/50 p-3 whitespace-pre-line text-err">
      {mensagemDoErro(conta.error)}
    </div>}
    {resultado && <Resultados resultado={resultado} entrada={calculada} atual={atual.entrada} mudar={mudar}
      desatualizado={conta.isPlaceholderData} adotar={(perfil) => mudar({ perfil })} baixarCsv={() => csv.mutate()} baixandoCsv={csv.isPending} />}
    <ErroProjeto erro={csv.error} />

    {resultado && <Bloco titulo={t("steel.floorBeam.register")} ajuda={t("steel.floorBeam.help.reg_registrar")}>
      {projetoId ? <>
        <div className="flex flex-wrap gap-2">
          <Botao disabled={!atual.id || sujo || ocupado} onClick={() => registrar.mutate()}>
            {t("steel.floorBeam.registerButton")}
          </Botao>
          {atual.registroId && !sujo && <Botao disabled={word.isPending} onClick={() => word.mutate()}>
            <FileText size={13} />{t("steel.floorBeam.word")}
          </Botao>}
        </div>
        {(!atual.id || sujo) && <p className="text-muted">{t("steel.floorBeam.saveFirst")}</p>}
        {atual.id && !sujo && atual.registroId && <p role="status" className="text-ok">
          {t("steel.floorBeam.registeredVersion", { versao: atual.versao })}
        </p>}
        <ErroProjeto erro={registrar.error ?? word.error} />
      </> : <p className="text-muted">{t("steel.floorBeam.noProject")}</p>}
    </Bloco>}
  </PaginaDeCalculo>
}

function LegendaDaBase({ base }: { base: Vigas["base"] }) {
  const { t } = useTranslation()
  if (!base) return <p className="text-muted">{t("steel.floorBeam.noBasis")}</p>
  return <div className="space-y-1">
    <p className="text-muted">{t("steel.floorBeam.fromBasis", { cliente: base.cliente, vento: base.vento })}</p>
    {base.avisos.map((aviso, i) => <p key={i} role="note" className="rounded border border-warn/50 p-2 text-warn">{aviso}</p>)}
  </div>
}

function Formulario({ entrada: e, mudar, catalogo }: {
  entrada: Entrada; mudar: (parte: Partial<Entrada>) => void; catalogo: Catalogo
}) {
  const { t } = useTranslation()
  const ajuda = (chave: string) => t(`steel.floorBeam.help.${chave}`)
  const rotulo = (chave: string) => t(`steel.floorBeam.field.${chave}`)
  const familias = new Map<string, [string, string][]>()
  for (const perfil of catalogo.perfis) {
    familias.set(perfil.familia, [...(familias.get(perfil.familia) ?? []), [perfil.nome, perfil.nome]])
  }
  if (!catalogo.perfis.some((p) => p.nome === e.perfil)) familias.set("—", [[e.perfil, e.perfil]])
  const concentrada = e.concentrada_kN > 0
  return <div className="space-y-3">
    <Bloco titulo={t("steel.floorBeam.sec.perfil")} ajuda={ajuda("sec_perfil")}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <CampoEscolha rotulo={rotulo("perfil")} ajuda={ajuda("perfil")} valor={e.perfil} mudar={(perfil) => mudar({ perfil })}
            grupos={[...familias.entries()]} />
        </div>
        <CampoEscolha rotulo={rotulo("aco")} ajuda={ajuda("aco")} valor={e.aco} mudar={(aco) => mudar({ aco })}
          opcoes={catalogo.acos.map((a) => [a, a])} />
        <Opcoes rotulo={rotulo("tipo")} ajuda={ajuda("tipo")} valor={e.tipo} mudar={(tipo) => mudar({ tipo })} opcoes={catalogo.tipos} />
      </div>
    </Bloco>
    <Bloco titulo={t("steel.floorBeam.sec.geometria")} ajuda={ajuda("sec_geometria")}>
      <div className="grid grid-cols-2 gap-3">
        <CampoNumero rotulo={rotulo("vao")} ajuda={ajuda("vao")} valor={e.vao_m} minimo={0.3} maximo={30} passo={0.1}
          mudar={(vao_m) => mudar({ vao_m })} />
        <CampoNumero rotulo={rotulo("largura")} ajuda={ajuda("largura")} valor={e.largura_influencia_m} minimo={0.05} maximo={15}
          passo={0.05} mudar={(largura_influencia_m) => mudar({ largura_influencia_m })} />
        <Interruptor rotulo={rotulo("travada")} ajuda={ajuda("travada")} ligado={e.travada}
          mudar={(travada) => mudar(travada ? { travada, lb_m: Math.min(e.lb_m, e.vao_m) } : { travada })} />
      </div>
      {e.travada && <div className="grid grid-cols-2 gap-3">
        <CampoNumero rotulo={rotulo("lb")} ajuda={ajuda("lb")} valor={e.lb_m} minimo={0.05} maximo={e.vao_m} passo={0.05}
          mudar={(lb_m) => mudar({ lb_m })} />
      </div>}
    </Bloco>
    <Bloco titulo={t("steel.floorBeam.sec.cargas")} ajuda={ajuda("sec_cargas")}>
      <div className="grid grid-cols-2 gap-3">
        <CampoNumero rotulo={rotulo("pe")} ajuda={ajuda("pe")} valor={e.pe_kN_m2} minimo={0} maximo={50} passo={0.05}
          mudar={(pe_kN_m2) => mudar({ pe_kN_m2 })} />
        <CampoNumero rotulo={rotulo("sc")} ajuda={ajuda("sc")} valor={e.sc_kN_m2} minimo={0} maximo={100} passo={0.5}
          mudar={(sc_kN_m2) => mudar({ sc_kN_m2 })} />
        <CampoNumero rotulo={rotulo("linear")} ajuda={ajuda("linear")} valor={e.linear_extra_kN_m} minimo={0} maximo={100}
          passo={0.1} mudar={(linear_extra_kN_m) => mudar({ linear_extra_kN_m })} />
        <CampoNumero rotulo={rotulo("concentrada")} ajuda={ajuda("concentrada")} valor={e.concentrada_kN} minimo={0}
          maximo={1000} passo={1} mudar={(concentrada_kN) => mudar({ concentrada_kN })} />
      </div>
    </Bloco>
    <Bloco titulo={t("steel.floorBeam.sec.alma")} ajuda={ajuda("sec_alma")}>
      <div className="grid grid-cols-2 gap-3">
        <Interruptor rotulo={rotulo("apoio")} ajuda={ajuda("apoio_mesa")} ligado={e.apoio_na_mesa}
          mudar={(apoio_na_mesa) => mudar({ apoio_na_mesa })} />
        {e.apoio_na_mesa ? <CampoNumero rotulo={rotulo("comprimentoApoio")} ajuda={ajuda("comprimento_apoio")}
          valor={e.comprimento_apoio_mm} minimo={1} maximo={2000} passo={10}
          mudar={(comprimento_apoio_mm) => mudar({ comprimento_apoio_mm })} /> : <span />}
        {concentrada && <CampoNumero rotulo={rotulo("baseEquipamento")} ajuda={ajuda("base_equipamento")}
          valor={e.base_equipamento_mm} minimo={1} maximo={5000} passo={10}
          mudar={(base_equipamento_mm) => mudar({ base_equipamento_mm })} />}
        {concentrada && <Interruptor rotulo={rotulo("mesaSemGiro")} ajuda={ajuda("mesa_travada")} ligado={e.mesa_travada_contra_giro}
          mudar={(mesa_travada_contra_giro) => mudar({ mesa_travada_contra_giro })} />}
      </div>
      {!e.apoio_na_mesa && !concentrada && <p className="text-muted">{t("steel.floorBeam.noFlangeForce")}</p>}
    </Bloco>
    <Bloco titulo={t("steel.floorBeam.sec.criterio")} ajuda={ajuda("sec_criterio")}>
      <div className="grid grid-cols-2 gap-3">
        <Interruptor rotulo={rotulo("anglo")} ajuda={ajuda("anglo")} ligado={e.anglo} mudar={(anglo) => mudar({ anglo })} />
        <CampoEscolha rotulo={rotulo("norma")} ajuda={ajuda("norma")} valor={e.norma} mudar={(norma) => mudar({ norma })}
          opcoes={catalogo.normas.map((n) => [n.valor, n.rotulo])} />
      </div>
    </Bloco>
    <Bloco titulo={t("steel.floorBeam.sec.vibracao")} ajuda={ajuda("sec_vibracao")}>
      <div className="grid grid-cols-2 gap-3">
        <CampoEscolha rotulo={rotulo("uso")} ajuda={ajuda("uso_vibracao")} valor={e.uso_vibracao}
          mudar={(uso_vibracao) => mudar({ uso_vibracao })} opcoes={catalogo.usos.map((u) => [u.uso, u.uso])} />
        <CampoNumero rotulo={rotulo("flechaApoio")} ajuda={ajuda("flecha_apoio")} valor={e.flecha_apoio_mm} minimo={0}
          maximo={500} passo={0.5} mudar={(flecha_apoio_mm) => mudar({ flecha_apoio_mm })} />
      </div>
    </Bloco>
  </div>
}

/** Os dados que o desenho deixa mudar no próprio rótulo (os textos são os de `desenho_viga_de_piso`). */
function useEdicoes(e: Entrada, mudar: (parte: Partial<Entrada>) => void): EdicaoNoDesenho[] {
  const { t } = useTranslation()
  const campo = (chave: string, nome: keyof Entrada, minimo: number, maximo: number, passo: number) => ({
    rotulo: t(`steel.floorBeam.field.${chave}`), valor: e[nome] as number, minimo, maximo, passo,
    mudar: (v: number) => mudar({ [nome]: v }),
  })
  return [
    { titulo: t("steel.floorBeam.field.vao"), casa: (s) => s.startsWith("L = "), campos: [campo("vao", "vao_m", 0.3, 30, 0.1)] },
    { titulo: t("steel.floorBeam.sec.distribuida"), casa: (s) => s.startsWith("q = "), campos: [
      campo("pe", "pe_kN_m2", 0, 50, 0.05), campo("sc", "sc_kN_m2", 0, 100, 0.5),
      campo("largura", "largura_influencia_m", 0.05, 15, 0.05), campo("linear", "linear_extra_kN_m", 0, 100, 0.1),
    ] },
    { titulo: t("steel.floorBeam.field.concentrada"), casa: (s) => s.startsWith("P = "),
      campos: [campo("concentrada", "concentrada_kN", 0, 1000, 1)] },
  ]
}

function Resultados({ resultado: r, entrada, atual, mudar, desatualizado, adotar, baixarCsv, baixandoCsv }: {
  resultado: S["ResultadoDaVigaDePiso"]; entrada: Entrada; desatualizado: boolean
  atual: Entrada; mudar: (parte: Partial<Entrada>) => void
  adotar: (perfil: string) => void; baixarCsv: () => void; baixandoCsv: boolean
}) {
  const { t } = useTranslation()
  const formato = useFormato()
  const status = useStatus()
  const ajuda = (chave: string) => t(`steel.floorBeam.help.${chave}`)
  const numero = (valor: number | string | null | undefined, casas: number) =>
    valor == null ? "—" : typeof valor === "string" ? valor : formato(valor, casas)
  const leve = r.mais_leve
  const edicoes = useEdicoes(atual, mudar)
  return <section aria-label={t("steel.floorBeam.results")} aria-busy={desatualizado}
    className={cx("space-y-3 transition-opacity", desatualizado && "opacity-60")}>
    <h2 className="text-base font-semibold">{t("steel.floorBeam.results")}</h2>
    <div className="flex flex-wrap gap-2">
      <Metrica rotulo={t("steel.floorBeam.metric.status")} ajuda={ajuda("res_status")} valor={status(r.status)}
        className={corDoStatus(r.status)} />
      <Metrica rotulo={t("steel.floorBeam.metric.utilization")} ajuda={ajuda("res_aproveitamento")}
        valor={`${formato(100 * r.aproveitamento_maximo, 0)} %`} />
      <Metrica rotulo="M_Sd / M_Rd (kN·m)" ajuda={ajuda("res_momento")}
        valor={`${formato(r.momento_sd_kNm, 1)} / ${formato(r.momento_rd_kNm, 1)}`} />
      <Metrica rotulo={t("steel.floorBeam.metric.deflection")} ajuda={ajuda("res_flecha")}
        valor={`${formato(r.flecha_mm, 1)} mm (L/${numero(r.vao_por_flecha, 0)})`} />
      <Metrica rotulo={t("steel.floorBeam.metric.frequency")} ajuda={ajuda("res_frequencia")}
        valor={`${numero(r.frequencia_piso_Hz, 1)} Hz`} />
    </div>
    <div className="space-y-1.5">
      <TituloComAjuda titulo={t("steel.floorBeam.drawing")} ajuda={ajuda("res_desenho")} nivel={3} />
      <DesenhoEditavel dados={r.desenho} edicoes={edicoes} />
      <p className="text-muted">{t("steel.floorBeam.caption", {
        pp: formato(r.peso_proprio_kN_m, 3), combinacao: r.combinacao_momento, cb: formato(r.cb, 2), lb: formato(r.lb_m, 2),
      })}</p>
    </div>
    <div className="space-y-1.5">
      <TituloComAjuda titulo={t("steel.floorBeam.checks")} ajuda={ajuda("res_verificacoes")} nivel={3} />
      <TabelaDeVerificacoes linhas={r.verificacoes} />
    </div>
    <Bloco titulo={t("steel.floorBeam.lighter")} ajuda={ajuda("res_mais_leve")}>
      {leve ? <div className="flex flex-wrap items-center gap-3">
        <p><strong>{leve.perfil}</strong> — {t("steel.floorBeam.lighterText", {
          massa: formato(leve.massa_kg_m, 1), aproveitamento: formato(100 * leve.aproveitamento_maximo, 0),
        })}</p>
        {leve.perfil !== entrada.perfil && <Dica texto={ajuda("btn_adotar")}>
          <Botao onClick={() => adotar(leve.perfil)}>
            <ArrowLeftRight size={13} />{t("steel.floorBeam.adopt", { perfil: leve.perfil })}
          </Botao>
        </Dica>}
      </div> : <p role="note" className="rounded border border-warn/50 p-2 text-warn">{t("steel.floorBeam.noLighter")}</p>}
    </Bloco>
    <div><Dica texto={ajuda("btn_csv")}>
      <Botao disabled={baixandoCsv} onClick={baixarCsv}><Download size={13} />{t("steel.floorBeam.csv")}</Botao>
    </Dica></div>
  </section>
}
