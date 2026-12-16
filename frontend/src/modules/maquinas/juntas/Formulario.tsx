/** Os dados da junta, em grupos do painel: fixador, membros, pré-carga, rigidez, padrão, cargas, atrito, cisalhamento e fadiga. */
import { Plus, Trash2 } from "lucide-react"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { Grupo } from "@/modules/plataforma/TelaDeCalculo"
import { campo, ErroProjeto, Escolha, Numero, Texto } from "@/modules/plataforma/ProjetoUI"
import { useBiblioteca } from "@/modules/plataforma/bibliotecas/consultas"
import { pedido, type Projetos } from "@/modules/plataforma/projeto-consultas"

import { cargaNova, membroNovo, numero, origemVazia, rota, type Carga, type Catalogo, type Junta, type Membro } from "./modelo"

type Mudar = (junta: Junta) => void
const opc = (valores: string[], rotulo: (v: string) => string = (v) => v): [string, string][] => valores.map((v) => [v, rotulo(v)])
const n = (v: number | null | undefined) => v ?? null

function Caixa({ rotulo, valor, mudar }: { rotulo: string; valor: boolean; mudar: (v: boolean) => void }) {
  const { t } = useTranslation()
  return <label data-campo className="flex items-center gap-2 py-0.5">
    <input type="checkbox" checked={valor} onChange={(e) => mudar(e.currentTarget.checked)} /> <span>{t(rotulo)}</span>
  </label>
}

function Fixador({ junta, catalogo, mudar }: { junta: Junta; catalogo: Catalogo | undefined; mudar: Mudar }) {
  const { t } = useTranslation()
  const f = junta.fixador, r = f.rosca
  const roscas = (catalogo?.roscas ?? []).filter((x) => x.familia === r.familia)
  const classe = catalogo?.classes.find((c) => c.id === f.classe)
  const mf = (p: Partial<typeof f>) => mudar({ ...junta, fixador: { ...f, ...p } })
  return <Grupo titulo={t("joints.fastener")} resumo={`${r.designacao} · ${f.classe}`}>
    <Escolha nome="joints.threadFamily" valor={r.familia} mudar={(v) => mf({ rosca: { ...r, familia: v as typeof r.familia } })}
      opcoes={opc(["iso_grossa", "iso_fina", "unc", "unf", "personalizada"], (v) => t(`joints.family_${v}`))} />
    {r.familia === "personalizada"
      ? <>
        <Numero nome="joints.nominalDiameter" valor={n(r.d_mm)} mudar={(v) => mf({ rosca: { ...r, d_mm: v } })} minimo={0} />
        <Numero nome="joints.pitch" valor={n(r.p_mm)} mudar={(v) => mf({ rosca: { ...r, p_mm: v } })} minimo={0} />
      </>
      : <Escolha nome="joints.designation" valor={r.designacao} mudar={(v) => mf({ rosca: { ...r, designacao: v } })}
        opcoes={roscas.length ? roscas.map((x): [string, string] => [x.designacao, x.designacao]) : [[r.designacao, r.designacao]]} />}
    <Escolha nome="joints.strengthClass" valor={f.classe} mudar={(v) => mf({ classe: v })}
      opcoes={[...new Map((catalogo?.classes ?? []).map((c) => [c.id, c.id])).entries()]} />
    {classe && <p className="text-muted">{t("joints.classSummary", {
      sp: numero(classe.Sp_MPa, 0), sut: numero(classe.Sut_MPa, 0), sy: numero(classe.Sy_MPa, 0), fonte: classe.fonte,
    })}</p>}
    <Numero nome="joints.proofOverride" valor={n(f.Sp_MPa)} mudar={(v) => mf({ Sp_MPa: v })} minimo={0} />
    <Numero nome="joints.yieldOverride" valor={n(f.Sy_MPa)} mudar={(v) => mf({ Sy_MPa: v })} minimo={0} />
    <Numero nome="joints.ultimateOverride" valor={n(f.Sut_MPa)} mudar={(v) => mf({ Sut_MPa: v })} minimo={0} />
    <Numero nome="joints.enduranceOverride" valor={n(f.Se_MPa)} mudar={(v) => mf({ Se_MPa: v })} minimo={0} />
    <Numero nome="joints.modulus" valor={f.E_MPa} mudar={(v) => mf({ E_MPa: v ?? 207000 })} minimo={0} />
    <Numero nome="joints.length" valor={n(f.comprimento_mm)} mudar={(v) => mf({ comprimento_mm: v })} minimo={0} />
    <Numero nome="joints.threadedLength" valor={n(f.comprimento_roscado_mm)} mudar={(v) => mf({ comprimento_roscado_mm: v })} minimo={0} />
    <Numero nome="joints.headBearing" valor={n(f.apoio_cabeca_mm)} mudar={(v) => mf({ apoio_cabeca_mm: v })} minimo={0} />
    <Numero nome="joints.nutBearing" valor={n(f.apoio_porca_mm)} mudar={(v) => mf({ apoio_porca_mm: v })} minimo={0} />
    <Numero nome="joints.hole" valor={n(f.furo_mm)} mudar={(v) => mf({ furo_mm: v })} minimo={0} />
    <Escolha nome="joints.fixing" valor={junta.fixacao} mudar={(v) => mudar({ ...junta, fixacao: v as Junta["fixacao"] })}
      opcoes={opc(["passante", "furo_roscado"], (v) => t(`joints.fixing_${v}`))} />
  </Grupo>
}

function PorMembro({ m, i, junta, mudar, materiais }: {
  m: Membro; i: number; junta: Junta; mudar: Mudar; materiais: Projetos["CatalogoPublico"]["itens"]
}) {
  const { t } = useTranslation()
  const mm = (p: Partial<Membro>) => mudar({ ...junta, membros: junta.membros.map((x, j) => j === i ? { ...x, ...p } : x) })
  return <fieldset className="space-y-2 rounded border border-line p-2">
    <legend className="flex items-center gap-1 px-1 font-medium">
      {m.nome || `${t("joints.member")} ${i + 1}`}
      <Botao variante="fantasma" aria-label={t("joints.removeMember", { n: i + 1 })} disabled={junta.membros.length <= 1}
        onClick={() => mudar({ ...junta, membros: junta.membros.filter((_, j) => j !== i) })}><Trash2 size={12} /></Botao>
    </legend>
    <Texto nome="joints.memberName" valor={m.nome} mudar={(v) => mm({ nome: v })} />
    <Escolha nome="joints.memberType" valor={m.tipo ?? "chapa"} mudar={(v) => mm({ tipo: v as Membro["tipo"] })}
      opcoes={opc(["chapa", "arruela"], (v) => t(`joints.type_${v}`))} />
    {materiais.length > 0 && <label data-campo className="grid gap-1">
      <span className="text-muted">{t("joints.libraryMaterial")}</span>
      <select className={campo} value={materiais.some((x) => x.nome === m.material) ? m.material ?? "" : ""}
        onChange={(e) => {
          const novo = materiais.find((x) => x.nome === e.currentTarget.value)
          if (!novo) return mm({ material: "" })
          const v = (k: string) => { const x = Number(novo.dados[k]); return Number.isFinite(x) && x > 0 ? x : null }
          mm({ material: novo.nome, Sy_MPa: v("Sy_MPa") ?? m.Sy_MPa, Sut_MPa: v("Sut_MPa") ?? m.Sut_MPa, E_MPa: v("E_MPa") ?? m.E_MPa })
        }}>
        <option value="">{t("joints.manualMaterial")}</option>
        {materiais.map((x) => <option key={x.nome} value={x.nome}>{x.nome}</option>)}
      </select>
    </label>}
    <Numero nome="joints.thickness" valor={m.espessura_mm} mudar={(v) => mm({ espessura_mm: v ?? 1 })} minimo={0} />
    <Numero nome="joints.modulus" valor={m.E_MPa ?? 207000} mudar={(v) => mm({ E_MPa: v ?? 207000 })} minimo={0} />
    <Numero nome="joints.memberYield" valor={n(m.Sy_MPa)} mudar={(v) => mm({ Sy_MPa: v })} minimo={0} />
    <Numero nome="joints.memberUltimate" valor={n(m.Sut_MPa)} mudar={(v) => mm({ Sut_MPa: v })} minimo={0} />
    <Numero nome="joints.sectionWidth" valor={n(m.largura_mm)} mudar={(v) => mm({ largura_mm: v })} minimo={0} />
    <Numero nome="joints.edgeDistance" valor={n(m.borda_mm)} mudar={(v) => mm({ borda_mm: v })} minimo={0} />
    <Numero nome="joints.holesInSection" valor={m.n_furos_na_secao ?? 1} mudar={(v) => mm({ n_furos_na_secao: Math.max(0, Math.round(v ?? 0)) })} minimo={0} passo={1} />
    <Numero nome="joints.loadFraction" valor={m.fracao_da_carga ?? 1} mudar={(v) => mm({ fracao_da_carga: Math.min(1, Math.max(0, v ?? 1)) })} minimo={0} maximo={1} passo={0.05} />
  </fieldset>
}

function Membros({ junta, mudar }: { junta: Junta; mudar: Mudar }) {
  const { t } = useTranslation()
  const biblioteca = useBiblioteca<Projetos["CatalogoPublico"]>("catalogs/materials")
  const materiais = biblioteca.data?.itens ?? []
  return <Grupo titulo={t("joints.members")} resumo={t("joints.memberCount", { count: junta.membros.length })}>
    <p className="text-muted">{t("joints.membersHelp")}</p>
    {junta.membros.map((m, i) => <PorMembro key={i} m={m} i={i} junta={junta} mudar={mudar} materiais={materiais} />)}
    <Botao disabled={junta.membros.length >= 20} onClick={() => mudar({ ...junta, membros: [...junta.membros, membroNovo(junta.membros.length + 1)] })}>
      <Plus size={13} /> {t("joints.addMember")}
    </Botao>
    <Caixa rotulo="joints.rigidMembers" valor={junta.membros_rigidos} mudar={(v) => mudar({ ...junta, membros_rigidos: v })} />
  </Grupo>
}

function Contato({ junta, mudar }: { junta: Junta; mudar: Mudar }) {
  const { t } = useTranslation()
  const c = junta.contato
  const mc = (x: Partial<typeof c>) => mudar({ ...junta, contato: { ...c, ...x } })
  return <Grupo titulo={t("joints.contact")} resumo={c.ativo ? t("joints.contactOn") : t("joints.contactOff")}>
    <p className="text-muted">{t("joints.contactHelp")}</p>
    <Caixa rotulo="joints.contactActive" valor={c.ativo} mudar={(v) => mc({ ativo: v })} />
    {c.ativo && <>
      <Numero nome="joints.contactWidth" valor={n(c.largura_x_mm)} mudar={(v) => mc({ largura_x_mm: v })} minimo={0} />
      <Numero nome="joints.contactHeight" valor={n(c.altura_y_mm)} mudar={(v) => mc({ altura_y_mm: v })} minimo={0} />
      <Numero nome="joints.contactCx" valor={c.centro_x_mm ?? 0} mudar={(v) => mc({ centro_x_mm: v ?? 0 })} />
      <Numero nome="joints.contactCy" valor={c.centro_y_mm ?? 0} mudar={(v) => mc({ centro_y_mm: v ?? 0 })} />
    </>}
  </Grupo>
}

function PreCarga({ junta, mudar }: { junta: Junta; mudar: Mudar }) {
  const { t } = useTranslation()
  const p = junta.pretensao
  const mp = (x: Partial<typeof p>) => mudar({ ...junta, pretensao: { ...p, ...x } })
  return <Grupo titulo={t("joints.preload")} resumo={t(`joints.preload_${p.metodo}`)}>
    <Escolha nome="joints.preloadMethod" valor={p.metodo} mudar={(v) => mp({ metodo: v as typeof p.metodo })}
      opcoes={opc(["direta", "percentual_prova", "torque"], (v) => t(`joints.preload_${v}`))} />
    {p.metodo === "direta" && <Numero nome="joints.preloadForce" valor={n(p.Fi_N)} mudar={(v) => mp({ Fi_N: v })} minimo={0} />}
    {p.metodo === "percentual_prova" && <Numero nome="joints.proofFraction" valor={p.fracao_prova} mudar={(v) => mp({ fracao_prova: v ?? 0.75 })} minimo={0} maximo={1.5} passo={0.05} />}
    {p.metodo === "torque" && <>
      <Numero nome="joints.torque" valor={n(p.torque_Nmm)} mudar={(v) => mp({ torque_Nmm: v })} minimo={0} />
      <Escolha nome="joints.torqueModel" valor={p.modelo_torque ?? "simplificado"} mudar={(v) => mp({ modelo_torque: v as typeof p.modelo_torque })}
        opcoes={opc(["simplificado", "detalhado"], (v) => t(`joints.torque_${v}`))} />
    </>}
    <Numero nome="joints.nutFactor" valor={p.K ?? 0.2} mudar={(v) => mp({ K: v ?? 0.2 })} minimo={0} />
    {(p.metodo === "torque" || p.modelo_torque === "detalhado") && <>
      <Numero nome="joints.threadFriction" valor={p.mu_rosca ?? 0.15} mudar={(v) => mp({ mu_rosca: v ?? 0.15 })} minimo={0} />
      <Numero nome="joints.bearingFriction" valor={p.mu_apoio ?? 0.15} mudar={(v) => mp({ mu_apoio: v ?? 0.15 })} minimo={0} />
      <Numero nome="joints.bearingDiameter" valor={n(p.Db_mm)} mudar={(v) => mp({ Db_mm: v })} minimo={0} />
      <Numero nome="joints.flankAngle" valor={p.semiangulo_perfil_deg ?? 30} mudar={(v) => mp({ semiangulo_perfil_deg: v ?? 30 })} minimo={0} maximo={89} />
    </>}
    <Numero nome="joints.scatter" valor={p.dispersao_pct ?? 0} mudar={(v) => mp({ dispersao_pct: v ?? 0 })} minimo={0} maximo={99} />
    <Numero nome="joints.loss" valor={p.perda_pct ?? 0} mudar={(v) => mp({ perda_pct: v ?? 0 })} minimo={0} maximo={99} />
    <Texto nome="joints.dataSource" valor={p.origem_dos_dados ?? ""} mudar={(v) => mp({ origem_dos_dados: v })} />
  </Grupo>
}

function Rigidez({ junta, catalogo, mudar }: { junta: Junta; catalogo: Catalogo | undefined; mudar: Mudar }) {
  const { t } = useTranslation()
  const r = junta.rigidez
  const mr = (x: Partial<typeof r>) => mudar({ ...junta, rigidez: { ...r, ...x } })
  return <Grupo titulo={t("joints.stiffness")} resumo={t(`joints.stiff_${r.metodo}`)} fechado>
    <Escolha nome="joints.stiffnessMethod" valor={r.metodo} mudar={(v) => mr({ metodo: v as typeof r.metodo })}
      opcoes={opc(["cones", "cones_dh", "empirico", "fornecido"], (v) => t(`joints.stiff_${v}`))} />
    {(r.metodo === "cones" || r.metodo === "cones_dh") && <Numero nome="joints.coneAngle" valor={r.semiangulo_deg ?? 30} mudar={(v) => mr({ semiangulo_deg: v ?? 30 })} minimo={1} maximo={59} />}
    {r.metodo === "empirico" && <Escolha nome="joints.empiricalMaterial" valor={r.material_empirico ?? "aco"} mudar={(v) => mr({ material_empirico: v as typeof r.material_empirico })}
      opcoes={opc(Object.keys(catalogo?.materiais_empiricos ?? { aco: 1 }), (v) => t(`joints.empirical_${v}`))} />}
    {r.metodo === "fornecido" && <>
      <Numero nome="joints.suppliedKm" valor={n(r.km_fornecido_N_mm)} mudar={(v) => mr({ km_fornecido_N_mm: v })} minimo={0} />
      <Numero nome="joints.suppliedKb" valor={n(r.kb_fornecido_N_mm)} mudar={(v) => mr({ kb_fornecido_N_mm: v })} minimo={0} />
      <Texto nome="joints.suppliedSource" valor={r.fonte_fornecida ?? ""} mudar={(v) => mr({ fonte_fornecida: v })} />
    </>}
  </Grupo>
}

function Padrao({ junta, mudar }: { junta: Junta; mudar: Mudar }) {
  const { t } = useTranslation()
  const g = junta.grupo
  const mg = (x: Partial<typeof g>) => mudar({ ...junta, grupo: { ...g, ...x } })
  const inteiro = (v: number | null, min: number, max: number, ref: number) => Math.min(max, Math.max(min, Math.round(v ?? ref)))
  return <Grupo titulo={t("joints.pattern")} resumo={t(`joints.pattern_${g.tipo}`)}>
    <Escolha nome="joints.patternType" valor={g.tipo} mudar={(v) => mg({ tipo: v as typeof g.tipo })}
      opcoes={opc(["retangular", "circular", "linha", "livre"], (v) => t(`joints.pattern_${v}`))} />
    {g.tipo === "retangular" && <>
      <Numero nome="joints.columns" valor={g.nx} mudar={(v) => mg({ nx: inteiro(v, 1, 30, 2) })} minimo={1} maximo={30} passo={1} />
      <Numero nome="joints.rows" valor={g.ny} mudar={(v) => mg({ ny: inteiro(v, 1, 30, 2) })} minimo={1} maximo={30} passo={1} />
      <Numero nome="joints.spacingX" valor={g.sx_mm} mudar={(v) => mg({ sx_mm: v ?? 0 })} minimo={0} />
      <Numero nome="joints.spacingY" valor={g.sy_mm} mudar={(v) => mg({ sy_mm: v ?? 0 })} minimo={0} />
    </>}
    {g.tipo === "circular" && <>
      <Numero nome="joints.count" valor={g.n} mudar={(v) => mg({ n: inteiro(v, 1, 60, 6) })} minimo={1} maximo={60} passo={1} />
      <Numero nome="joints.radius" valor={g.raio_mm} mudar={(v) => mg({ raio_mm: v ?? 0 })} minimo={0} />
      <Numero nome="joints.startAngle" valor={g.angulo_inicial_deg} mudar={(v) => mg({ angulo_inicial_deg: v ?? 0 })} />
    </>}
    {g.tipo === "linha" && <>
      <Numero nome="joints.count" valor={g.n} mudar={(v) => mg({ n: inteiro(v, 1, 60, 6) })} minimo={1} maximo={60} passo={1} />
      <Numero nome="joints.pitchLine" valor={g.passo_mm} mudar={(v) => mg({ passo_mm: v ?? 0 })} minimo={0} />
      <Numero nome="joints.lineAngle" valor={g.angulo_da_linha_deg} mudar={(v) => mg({ angulo_da_linha_deg: v ?? 0 })} />
    </>}
    {g.tipo !== "livre" && <>
      <Numero nome="joints.centerX" valor={g.centro_x_mm} mudar={(v) => mg({ centro_x_mm: v ?? 0 })} />
      <Numero nome="joints.centerY" valor={g.centro_y_mm} mudar={(v) => mg({ centro_y_mm: v ?? 0 })} />
    </>}
    {g.tipo === "livre" && <div className="space-y-1">
      {g.parafusos.map((p, i) => <div key={i} className="grid grid-cols-[4rem_1fr_1fr_auto] items-center gap-1">
        <input className={campo} aria-label={t("joints.boltId")} value={p.id}
          onChange={(e) => mg({ parafusos: g.parafusos.map((q, j) => j === i ? { ...q, id: e.currentTarget.value } : q) })} />
        {(["x_mm", "y_mm"] as const).map((eixo) => <input key={eixo} type="number" step="any" className={campo} aria-label={`${eixo === "x_mm" ? "x" : "y"} (mm) · ${p.id}`}
          value={p[eixo]} onChange={(e) => mg({ parafusos: g.parafusos.map((q, j) => j === i ? { ...q, [eixo]: e.currentTarget.valueAsNumber || 0 } : q) })} />)}
        <Botao variante="fantasma" aria-label={t("joints.removeBolt", { id: p.id })} onClick={() => mg({ parafusos: g.parafusos.filter((_, j) => j !== i) })}><Trash2 size={12} /></Botao>
      </div>)}
      <Botao disabled={g.parafusos.length >= 200} onClick={() => mg({ parafusos: [...g.parafusos, { id: `P${g.parafusos.length + 1}`, x_mm: 0, y_mm: 0 }] })}>
        <Plus size={13} /> {t("joints.addBolt")}
      </Botao>
    </div>}
  </Grupo>
}

const EIXOS = ["Fx_N", "Fy_N", "Fz_N", "Mx_Nmm", "My_Nmm", "Mz_Nmm"] as const
const PONTOS = ["ponto_x_mm", "ponto_y_mm", "ponto_z_mm"] as const
const ORIGEM = ["modulo", "documento_id", "elemento", "combinacao", "sistema_de_eixos", "sinal", "ponto_de_referencia"] as const

/** Esforços de outro sistema de eixos: F_local = R·F_global; M_local = R·(M_global + r × F_global) (calculado no servidor). */
function TransformarEsforcos({ aplicar }: { aplicar: (c: Partial<Carga>) => void }) {
  const { t } = useTranslation()
  const [R, setR] = useState<number[][]>([[1, 0, 0], [0, 1, 0], [0, 0, 1]])
  const [F, setF] = useState([0, 0, 0]), [M, setM] = useState([0, 0, 0]), [r, setRr] = useState([0, 0, 0])
  const [rotulo, setRotulo] = useState("")
  const consulta = useMutation({
    mutationFn: () => pedido<Projetos["EsforcosLocais"]>(rota + "/loads/transform", "POST", { R, F_global_N: F, M_global_Nmm: M, r_mm: r }),
  })
  const v = (valor: number, mudar: (x: number) => void, nome: string) => <input type="number" step="any" className={campo} aria-label={nome}
    value={valor} onChange={(e) => mudar(e.currentTarget.valueAsNumber || 0)} />
  const linha = (rot: string, vetor: number[], mudar: (x: number[]) => void) => <div className="grid grid-cols-3 gap-1" role="group" aria-label={rot}>
    {vetor.map((x, i) => <span key={i}>{v(x, (y) => mudar(vetor.map((z, j) => j === i ? y : z)), `${rot} ${"xyz"[i]}`)}</span>)}
  </div>
  const local = consulta.data
  return <details className="rounded border border-line p-2">
    <summary className="cursor-pointer font-medium">{t("joints.transformLoads")}</summary>
    <div className="mt-2 space-y-2">
      <p className="text-muted">{t("joints.transformHelp")}</p>
      <div role="group" aria-label="R" className="space-y-1">
        <span className="text-muted">R ({t("joints.globalToLocal")})</span>
        {R.map((l, i) => <div key={i}>{linha(`R${i + 1}`, l, (x) => setR(R.map((q, j) => j === i ? x : q)))}</div>)}
      </div>
      <div><span className="text-muted">F<sub>global</sub> (N)</span>{linha("F global", F, setF)}</div>
      <div><span className="text-muted">M<sub>global</sub> (N·mm)</span>{linha("M global", M, setM)}</div>
      <div><span className="text-muted">r (mm) — {t("joints.referencePoint")}</span>{linha("r", r, setRr)}</div>
      <Texto nome="joints.axesDescription" valor={rotulo} mudar={setRotulo} />
      <Botao onClick={() => consulta.mutate()} disabled={consulta.isPending}>{t("joints.transform")}</Botao>
      <ErroProjeto erro={consulta.error} />
      {local && <div className="space-y-1">
        <p className="tabular-nums">F<sub>local</sub> = ({local.F_local_N.map((x) => numero(x, 2)).join("; ")}) N</p>
        <p className="tabular-nums">M<sub>local</sub> = ({local.M_local_Nmm.map((x) => numero(x, 2)).join("; ")}) N·mm</p>
        <Botao variante="primario" onClick={() => aplicar({
          Fx_N: local.F_local_N[0] ?? 0, Fy_N: local.F_local_N[1] ?? 0, Fz_N: local.F_local_N[2] ?? 0,
          Mx_Nmm: local.M_local_Nmm[0] ?? 0, My_Nmm: local.M_local_Nmm[1] ?? 0, Mz_Nmm: local.M_local_Nmm[2] ?? 0,
          origem: { ...origemVazia, modulo: "manual", sistema_de_eixos: rotulo || `R = ${JSON.stringify(R)}`, ponto_de_referencia: `r = ${JSON.stringify(r)} mm`,
            sinal: "F_local = R·F_global; M_local = R·(M_global + r × F_global)" },
        })}>{t("joints.applyToCase")}</Botao>
      </div>}
    </div>
  </details>
}

function Cargas({ junta, mudar }: { junta: Junta; mudar: Mudar }) {
  const { t } = useTranslation()
  const [aberto, abrir] = useState(0)
  const mc = (i: number, p: Partial<Carga>) => mudar({ ...junta, cargas: junta.cargas.map((c, j) => j === i ? { ...c, ...p } : c) })
  return <Grupo titulo={t("joints.loads")} resumo={t("joints.caseCount", { count: junta.cargas.length })}>
    <p className="text-muted">{t("joints.loadsHelp")}</p>
    {junta.cargas.map((c, i) => <fieldset key={i} className="space-y-2 rounded border border-line p-2">
      <legend className="flex items-center gap-1 px-1 font-medium">
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => abrir(aberto === i ? -1 : i)} aria-expanded={aberto === i}>{c.nome}</button>
        <Botao variante="fantasma" aria-label={t("joints.removeCase", { n: i + 1 })} disabled={junta.cargas.length <= 1}
          onClick={() => mudar({ ...junta, cargas: junta.cargas.filter((_, j) => j !== i) })}><Trash2 size={12} /></Botao>
      </legend>
      {aberto === i && <>
        <Texto nome="joints.caseName" valor={c.nome} mudar={(v) => mc(i, { nome: v || `Caso ${i + 1}` })} />
        {EIXOS.map((k) => <Numero key={k} nome={`joints.load_${k}`} valor={c[k] ?? 0} mudar={(v) => mc(i, { [k]: v ?? 0 })} />)}
        {PONTOS.map((k) => <Numero key={k} nome={`joints.${k}`} valor={c[k] ?? 0} mudar={(v) => mc(i, { [k]: v ?? 0 })} />)}
        <details className="rounded border border-line/70 p-1.5">
          <summary className="cursor-pointer">{t("joints.origin")}</summary>
          <div className="mt-1 space-y-1.5">
            {ORIGEM.map((k) => <Texto key={k} nome={`joints.origin_${k}`} valor={c.origem?.[k] ?? ""}
              mudar={(v) => mc(i, { origem: { ...origemVazia, ...c.origem, [k]: v } })} />)}
          </div>
        </details>
        <TransformarEsforcos aplicar={(p) => mc(i, p)} />
      </>}
    </fieldset>)}
    <Botao disabled={junta.cargas.length >= 40} onClick={() => { mudar({ ...junta, cargas: [...junta.cargas, cargaNova(junta.cargas.length + 1)] }); abrir(junta.cargas.length) }}>
      <Plus size={13} /> {t("joints.addCase")}
    </Botao>
  </Grupo>
}

function Verificacoes({ junta, mudar }: { junta: Junta; mudar: Mudar }) {
  const { t } = useTranslation()
  const { atrito: a, cisalhamento: c, fadiga: f } = junta
  const ma = (x: Partial<typeof a>) => mudar({ ...junta, atrito: { ...a, ...x } })
  const mc = (x: Partial<typeof c>) => mudar({ ...junta, cisalhamento: { ...c, ...x } })
  const mf = (x: Partial<typeof f>) => mudar({ ...junta, fadiga: { ...f, ...x } })
  return <>
    <Grupo titulo={t("joints.criteria")} resumo={`FS ≥ ${numero(junta.fs_requerido, 2)}`}>
      <Numero nome="joints.requiredFs" valor={junta.fs_requerido} mudar={(v) => mudar({ ...junta, fs_requerido: v && v > 0 ? v : 1.5 })} minimo={0} passo={0.1} />
    </Grupo>
    <Grupo titulo={t("joints.shear")} resumo={t("joints.planes", { count: c.planos ?? 1 })} fechado>
      <Numero nome="joints.shearPlanes" valor={c.planos ?? 1} mudar={(v) => mc({ planos: Math.min(4, Math.max(1, Math.round(v ?? 1))) })} minimo={1} maximo={4} passo={1} />
      <Escolha nome="joints.threadInPlane" valor={c.rosca_no_plano ?? "auto"} mudar={(v) => mc({ rosca_no_plano: v as typeof c.rosca_no_plano })}
        opcoes={opc(["auto", "sim", "nao"], (v) => t(`joints.thread_${v}`))} />
      <Numero nome="joints.planeAfterMember" valor={c.plano_apos_membro ?? 1} mudar={(v) => mc({ plano_apos_membro: Math.max(1, Math.round(v ?? 1)) })} minimo={1} passo={1} />
      <Escolha nome="joints.strengthBasis" valor={c.base_resistencia ?? "Sp"} mudar={(v) => mc({ base_resistencia: v as typeof c.base_resistencia })} opcoes={opc(["Sp", "Sy"])} />
      <Numero nome="joints.shearFactor" valor={c.fator_cisalhamento ?? 0.577} mudar={(v) => mc({ fator_cisalhamento: v && v > 0 && v <= 1 ? v : 0.577 })} minimo={0} maximo={1} passo={0.01} />
    </Grupo>
    <Grupo titulo={t("joints.friction")} resumo={a.considerar ? `μ = ${a.mu}` : t("joints.notConsidered")} fechado>
      <Caixa rotulo="joints.considerFriction" valor={a.considerar ?? false} mudar={(v) => ma({ considerar: v })} />
      {a.considerar && <>
        <Numero nome="joints.frictionCoefficient" valor={a.mu ?? 0.2} mudar={(v) => ma({ mu: v ?? 0 })} minimo={0} passo={0.05} />
        <Numero nome="joints.interfaces" valor={a.n_interfaces ?? 1} mudar={(v) => ma({ n_interfaces: Math.min(10, Math.max(1, Math.round(v ?? 1))) })} minimo={1} maximo={10} passo={1} />
      </>}
    </Grupo>
    <Grupo titulo={t("joints.fatigue")} resumo={f.ativa ? f.criterio : t("joints.off")} fechado>
      <Caixa rotulo="joints.enableFatigue" valor={f.ativa ?? false} mudar={(v) => mf({ ativa: v })} />
      {f.ativa && <>
        <Escolha nome="joints.fatigueCriterion" valor={f.criterio ?? "goodman"} mudar={(v) => mf({ criterio: v as typeof f.criterio })} opcoes={opc(["goodman", "gerber", "asme"])} />
        {f.criterio === "asme" && <Escolha nome="joints.asmeStrength" valor={f.asme_resistencia ?? "Sy"} mudar={(v) => mf({ asme_resistencia: v as typeof f.asme_resistencia })} opcoes={opc(["Sy", "Sp"])} />}
        <Numero nome="joints.pMin" valor={n(f.P_min_N)} mudar={(v) => mf({ P_min_N: v })} />
        <Numero nome="joints.pMax" valor={n(f.P_max_N)} mudar={(v) => mf({ P_max_N: v })} />
      </>}
    </Grupo>
  </>
}

export function Formulario({ junta, catalogo, mudar }: { junta: Junta; catalogo: Catalogo | undefined; mudar: Mudar }) {
  return <>
    <Fixador junta={junta} catalogo={catalogo} mudar={mudar} />
    <Membros junta={junta} mudar={mudar} />
    <PreCarga junta={junta} mudar={mudar} />
    <Rigidez junta={junta} catalogo={catalogo} mudar={mudar} />
    <Padrao junta={junta} mudar={mudar} />
    <Contato junta={junta} mudar={mudar} />
    <Cargas junta={junta} mudar={mudar} />
    <Verificacoes junta={junta} mudar={mudar} />
  </>
}
