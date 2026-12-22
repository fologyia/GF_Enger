/** Resultados do SolidWorks: a peça colorida no centro, os dados e a resposta à direita, as abas embaixo. */
import { useCallback, useState } from "react"
import { useTranslation } from "react-i18next"

import type { Foco } from "@/components/cena-3d/CampoNaPeca"
import { ErroProjeto } from "@/modules/plataforma/ProjetoUI"
import { TelaDeCalculo } from "@/modules/plataforma/TelaDeCalculo"

import { abasDoEstudo, Cartao, type Focar } from "./Abas"
import { Dados } from "./Dados"
import { BarraDoDocumento } from "./Documento"
import { aEstudo, DA_FADIGA, DOS_CICLOS, estudoInicial, useCampo, usePrevia, type Estudo, type Grandeza, type Referencia } from "./modelo"
import { Peca } from "./Peca"

export function Resultados() {
  const { t } = useTranslation()
  const [estudo, mudar] = useState<Estudo>(estudoInicial)
  const [escolha, escolher] = useState<{ rodada: string; grandeza: Grandeza; etapa: number | null } | null>(null)
  const [descontada, descontar] = useState<Referencia | null>(null)
  const [vista, ver] = useState("")
  /** Peças no 3D: vazio mostra a montagem inteira. */
  const [visiveis, mostrar] = useState<string[]>([])
  const [completar, completarPeloFos] = useState(true)
  const [foco, focarEm] = useState<Foco | null>(null)
  const [deformada, deformar] = useState(false)
  const { previa, erro, pendente } = usePrevia(estudo)
  const resultado = previa?.resultado
  const chave = [vista, resultado?.principal].find((c) => c && estudo.rodadas.some((r) => r.chave === c)) ?? estudo.rodadas[0]?.chave ?? ""
  const r = resultado?.rodadas.find((x) => x.chave === chave)

  // A escolha vale enquanto o campo existir; senão, a tensão da etapa avaliada.
  const campos = r?.campos ?? []
  const padrao = campos.find((c) => c.grandeza === "tensao_vm" && c.etapa === r?.etapa_avaliada) ?? campos.find((c) => c.grandeza === "tensao_vm") ?? campos[0]
  const atual = escolha?.rodada === chave ? campos.find((c) => c.grandeza === escolha.grandeza && (c.etapa ?? null) === escolha.etapa) : undefined
  const ativo = atual ?? padrao
  const grandeza = ativo?.grandeza ?? "tensao_vm", etapa = ativo?.etapa ?? null
  // Só entra na diferença quem tem o mesmo campo: outra rodada ou outra etapa.
  const referencias = (resultado?.rodadas ?? []).flatMap((x) => (x.campos ?? []).filter((c) => c.grandeza === grandeza && c.local === ativo?.local)
    .map((c) => ({ rodada: x.chave, etapa: c.etapa ?? null, nome: [x.nome, c.etapa != null && `${t("fea.step").toLowerCase()} ${c.etapa}`].filter(Boolean).join(", ") })))
    .filter((x) => !DOS_CICLOS.includes(grandeza) && !DA_FADIGA.includes(grandeza) && (x.rodada !== chave || x.etapa !== etapa))
  const comparar = referencias.find((x) => x.rodada === descontada?.rodada && x.etapa === descontada.etapa)
  const conhecidas = new Set(r?.pecas?.map((p) => p.nome))
  const pecas = visiveis.filter((p) => conhecidas.has(p))
  const cena = useCampo(estudo, r && ativo ? chave : "", grandeza, etapa, completar && grandeza === "tensao_vm" && !!r?.nos_so_no_fos,
    comparar ? { rodada: comparar.rodada, etapa: comparar.etapa } : null, pecas, deformada)
  const pico = cena.campo?.bruto.pico

  const focar = useCallback<Focar>((ponto, alcance = 12) =>
    focarEm((antes) => ({ ponto, alcance: Math.max(alcance, 4), chave: (antes?.chave ?? 0) + 1 })), [])
  const abrir = (novo: Estudo | null) => { mudar(novo ?? estudoInicial()); escolher(null); descontar(null); ver(""); mostrar([]); focarEm(null) }
  // O nó vai para o último par; se ele já tem esse lado, abre um par novo. Ligar os critérios é o que se espera ao escolher a boca.
  const usarNo = (lado: "e" | "d", no: number) => mudar((e) => {
    const pares = [...(e.projeto.pares ?? [])]
    const ultimo = pares.at(-1)
    if (ultimo && !ultimo[lado]) pares[pares.length - 1] = { ...ultimo, [lado]: no }
    else if (pares.length < 8) pares.push({ nome: "", e: lado === "e" ? no : 0, d: lado === "d" ? no : 0 })
    return { ...e, projeto: { ...e.projeto, usar: true, pares } }
  })
  const usarNaLinha = (ponta: "inicio" | "fim", no: number) => mudar((e) => {
    const linhas = [...e.linhas]
    const ultima = linhas.at(-1)
    if (ultima && !ultima[ponta]) linhas[linhas.length - 1] = { ...ultima, [ponta]: no }
    else if (linhas.length < 6) linhas.push({ nome: "", inicio: ponta === "inicio" ? no : 0, fim: ponta === "fim" ? no : 0, etapa: null })
    return { ...e, linhas }
  })
  // O ponto clicado vira o centro da última região sem ponto, ou de uma região nova.
  const usarNaRegiao = (ponto: [number, number, number]) => mudar((e) => {
    const regioes = [...(e.regioes_de_malha ?? [])]
    const livre = regioes.findIndex((x) => !x.ponto)
    if (livre >= 0) regioes[livre] = { ...regioes[livre]!, ponto }
    else if (regioes.length < 6) regioes.push({ nome: "", ponto, raio_mm: e.criterios?.raio_do_pico_mm ?? 5 })
    return { ...e, regioes_de_malha: regioes }
  })
  const renomear = (face: string, nome: string) => mudar((e) => {
    const nomes = { ...e.nomes_das_faces }
    if (nome) nomes[face] = nome
    else delete nomes[face]
    return { ...e, nomes_das_faces: nomes }
  })

  return <TelaDeCalculo titulo={<h1>{t("fea.title")}</h1>}
    barra={<BarraDoDocumento estudo={estudo} pronto={!!r && !pendente && !erro} abrir={abrir} />}
    resposta={r && <Cartao r={r} pendente={pendente} />}
    dados={<Dados estudo={estudo} resultados={resultado?.rodadas ?? []} mudancas={resultado?.mudancas_do_modelo ?? []} arquivos={previa?.arquivos ?? []} fyDeduzido={r?.fy_deduzido_MPa ?? null} mudar={mudar}
      receber={(x) => mudar(aEstudo(x.estudo))} />}
    abas={r && resultado ? abasDoEstudo({ r, resultado, estudo, arquivos: previa.arquivos, campo: cena.campo, focar, renomear, t,
      verFadiga: (qual) => escolher({ rodada: chave, grandeza: qual, etapa: null }),
      verRegime: () => escolher({ rodada: chave, grandeza: "regime", etapa: r.regime?.alivios[1] ?? null }) }) : []}>
    <div className="flex h-full min-h-[26rem] flex-col gap-2">
      <ErroProjeto erro={erro ?? cena.erro} />
      {!estudo.rodadas.length && <section className="mx-auto mt-6 max-w-2xl space-y-3 text-[13px]">
        <h2 className="text-base font-semibold">{t("fea.start")}</h2>
        <ol className="list-decimal space-y-2 pl-5">{[1, 2, 3, 4].map((n) => <li key={n}>{t(`fea.start.${n}`)}</li>)}</ol>
        <p className="text-muted">{t("fea.startTip")}</p>
      </section>}
      {!!estudo.rodadas.length && !r && !erro && <p role="status" className="text-muted">{t("fea.updating")}</p>}
      {r && ativo && cena.campo && <Peca campo={cena.campo} r={r}
        rodadas={estudo.rodadas.map((x) => ({ chave: x.chave, nome: x.nome || x.modelo || x.chave }))}
        grandeza={grandeza} etapa={etapa} completar={completar} pendente={pendente || cena.pendente} foco={foco} apelidos={estudo.nomes_das_faces}
        referencias={referencias} comparar={comparar ?? null} descontar={descontar} pecas={pecas} mostrarPecas={mostrar}
        escolher={(g, e) => escolher({ rodada: chave, grandeza: g, etapa: e })} trocarRodada={ver} mudarCompletar={completarPeloFos}
        deformada={deformada} deformar={deformar} usarNo={usarNo} usarNaLinha={usarNaLinha} usarNaRegiao={usarNaRegiao}
        irAoPico={() => pico && focar(pico.ponto, 0.15 * Math.hypot(...[0, 1, 2].map((k) => cena.campo!.bruto.caixa_max[k]! - cena.campo!.bruto.caixa_min[k]!)))} />}
      {r && !campos.length && <p className="text-muted">{t("fea.noFields")}</p>}
    </div>
  </TelaDeCalculo>
}
