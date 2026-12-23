import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Botao } from "@/components/ui"
import { RegistrarNoProjeto } from "@/modules/documentacao/RegistrarNoProjeto"
import { api, dados } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { MolduraDoProjeto } from "./MolduraDoProjeto"
import { Caixa, ErroProjeto, Escolha, EsperaProjeto, grade, TabelaProjeto, Texto, texto } from "./ProjetoUI"
import { parametros, useEdicaoProjeto, type Projetos } from "./projeto-consultas"

type Grandeza = NonNullable<Projetos["CapituloExterno"]["entradas"]>[number]

const novo: Projetos["CapituloExterno"] = {
  titulo: "", modelo: "Personalizado", preenchimento: "A preencher", resultado_tecnico: "Pendente",
  peca: "", componente_id: "", resumo: "", metodo: "", premissas: "", equacoes: "",
  referencias: "", conclusao: "", responsavel: "", documento: "",
}

export function CentroDosCalculosExternos() {
  const id = useEstacao((s) => s.projetoId)
  const consulta = useQuery({
    queryKey: ["calculos-externos", id], enabled: !!id,
    queryFn: () => dados(api.GET("/api/v1/projects/{projeto_id}/external-calculations", { params: parametros(id!) }), "project.readError"),
  })
  return <MolduraDoProjeto titulo="project.external" ajuda="projectPage.externalHelp">{() => <>
    {id && consulta.data ? <Editor key={id} id={id} dados={consulta.data} /> : <EsperaProjeto id={id} erro={consulta.error} />}
  </>}</MolduraDoProjeto>
}

function Editor({ id, dados }: { id: string; dados: Projetos["VisaoDosExternos"] }) {
  const { t } = useTranslation()
  const [alvo, setAlvo] = useState("")
  const [versao, setVersao] = useState(0)
  const [capitulo, setCapitulo] = useState(novo)
  const edicao = useEdicaoProjeto(id, "externos")
  const selecionar = (d?: Projetos["ExternoPublicado"]) => {
    setAlvo(d?.documento.id ?? ""); setVersao(d?.documento.versao ?? 0); setCapitulo(d?.capitulo ?? novo)
  }
  const base = alvo ? `external-calculations/${alvo}` : "external-calculations"
  const campos = ["titulo", "peca", "responsavel", "documento", "resumo", "metodo",
    "premissas", "equacoes", "referencias", "conclusao"] as const
  return <>
    <TabelaProjeto colunas={["project.name", "project.status", "project.actions"]}
      linhas={dados.documentos.map((d) => [
        d.capitulo.titulo, d.capitulo.preenchimento,
        <div className="flex flex-wrap gap-1">
          <Botao onClick={() => selecionar(d)}>{t("project.edit")}</Botao>
          <RegistrarNoProjeto projetoId={id} documentoId={d.documento.id} versao={d.documento.versao}
            motivo={d.capitulo.preenchimento === "A preencher" ? t("project.draft") : undefined} />
        </div>,
      ])} />
    <Caixa nome={alvo ? "project.editExternal" : "project.addExternal"}>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        edicao.mutate({ subrota: base, metodo: alvo ? "PUT" : "POST", corpo: { versao, capitulo } },
          { onSuccess: () => selecionar() })
      }}>
        <div className={grade}>
          <Escolha nome="project.template" valor={capitulo.modelo}
            opcoes={Object.keys(dados.modelos).map((m) => [m, m])} mudar={(modelo) =>
              setCapitulo({ ...capitulo, modelo,
                entradas: capitulo.entradas?.length ? capitulo.entradas : dados.modelos[modelo]?.entradas,
                resultados: capitulo.resultados?.length ? capitulo.resultados : dados.modelos[modelo]?.resultados })} />
          <Escolha nome="project.componentes" valor={capitulo.componente_id}
            opcoes={[["", "—"], ...dados.escopo.map((x): [string, string] => [texto(x.id), texto(x.descricao ?? x.tag)])]}
            mudar={(componente_id) => setCapitulo({ ...capitulo, componente_id })} />
          <Escolha nome="project.status" valor={capitulo.preenchimento} opcoes={[["A preencher", t("project.draft")], ["Informado", t("project.informed")]]}
            mudar={(preenchimento) => setCapitulo({ ...capitulo, preenchimento: preenchimento as typeof capitulo.preenchimento })} />
          <Escolha nome="project.result" valor={capitulo.resultado_tecnico}
            opcoes={["Pendente", "Atende", "Não atende", "Inconclusivo", "Atenção"].map((x) => [x, x])}
            mudar={(resultado_tecnico) => setCapitulo({ ...capitulo, resultado_tecnico: resultado_tecnico as typeof capitulo.resultado_tecnico })} />
          {campos.map((chave, i) => <Texto key={chave} nome={`project.external.${chave}`} valor={capitulo[chave]}
            longo={i >= 4} necessario={i === 0} mudar={(x) => setCapitulo({ ...capitulo, [chave]: x })} />)}
        </div>
        <Grandezas nome="project.inputs" dados={capitulo.entradas ?? []} mudar={(entradas) => setCapitulo({ ...capitulo, entradas })} />
        <Grandezas nome="project.outputs" dados={capitulo.resultados ?? []} mudar={(resultados) => setCapitulo({ ...capitulo, resultados })} />
        <div className="flex flex-wrap gap-2">
          <Botao type="submit" variante="primario" disabled={edicao.isPending}>{t("project.saveExternal")}</Botao>
          {alvo && <>
            <Botao onClick={() => selecionar()}>{t("project.cancel")}</Botao>
            <Botao disabled={edicao.isPending || !capitulo.titulo.trim()} onClick={() =>
              edicao.mutate({ subrota: `${base}/duplicate`, metodo: "POST", corpo: { versao, capitulo } },
                { onSuccess: () => selecionar() })}>{t("project.duplicate")}</Botao>
          </>}
        </div>
        <ErroProjeto erro={edicao.error} />
      </form>
    </Caixa>
  </>
}

function Grandezas({ nome, dados, mudar }: {
  nome: string; dados: Grandeza[]; mudar: (dados: Grandeza[]) => void
}) {
  const { t } = useTranslation()
  const chaves = ["grandeza", "valor", "unidade", "fonte"] as const
  return <Caixa nome={nome}>
    <div className="space-y-2">
      {dados.map((linha, i) => <div key={i} className="grid items-end gap-2 sm:grid-cols-5">
        {chaves.map((chave) => <Texto nome={`project.external.${chave}`} key={chave} valor={linha[chave]}
          mudar={(valor) => mudar(dados.map((x, j) => j === i ? { ...x, [chave]: valor } : x))} />)}
        <Botao onClick={() => mudar(dados.filter((_, j) => j !== i))}>{t("project.remove")}</Botao>
      </div>)}
      <Botao onClick={() => mudar([...dados, { grandeza: "", valor: "", unidade: "", fonte: "" }])}>{t("project.addQuantity")}</Botao>
    </div>
  </Caixa>
}
