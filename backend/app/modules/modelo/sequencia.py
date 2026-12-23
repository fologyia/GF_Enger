"""A sequência da estrutura metálica, da base técnica ao memorial, com a situação de cada etapa.

A ordem é a do trabalho com o SolidWorks: a lista de corte e o esqueleto entram, as cargas saem para o
gerenciador de casos, os resultados voltam e o programa verifica. Com o modelo do Robot, que já traz os
casos resolvidos, a ida ao SolidWorks não existe e as cargas são opcionais.
"""

from collections.abc import Mapping, Sequence
from typing import Any

from sqlalchemy.orm import Session

from app.calculo import ligacoes_metalicas, modelo
from app.calculo.cargas import EIXOS_DO_PLANO, ELU_NORMAL, FALTAM_CASOS, situacao_do_plano
from app.calculo.registros import veredito
from app.models import tabelas as t
from app.modules import registros
from app.modules.plataforma import documentos_projeto as dp
from app.schemas import metalica
from app.schemas import modelo as s
from app.schemas import verificacoes_metalicas as vm

_LIGACOES = ("ligacoes_estruturais", "projeto_parafusos", "ligacao_contraventamento", "ligacao_rigida",
             "emenda_pilar", "nos_tubulares")
_OUTRAS = ("viga_de_piso", "flambagem_colunas", "contraventamento_estrutura", "contencao_lateral", "estruturas_aco",
           "degrau_escada", "escada_marinheiro", "monovia", "viga_mista", "forcas_localizadas", "aberturas_alma",
           "tercas", "fadiga_estrutural", "incendio")
_TIPOS_METALICOS = {**vm.TIPOS, "viga_de_piso": metalica.VIGA_DE_PISO, "flambagem_colunas": metalica.COLUNA,
                    "contencao_lateral": metalica.CONTENCAO}


def _detalhe(chave: str, **valores: str | int) -> s.DetalheDaEtapa:
    return s.DetalheDaEtapa(chave=chave, valores=valores)


class _Sequencia:
    def __init__(self, banco: Session, projeto: t.Projeto):
        self.projeto = projeto
        self.dados = dp.mapa(projeto, incluir_modelo=True)
        self.resumo = modelo.resumo(self.dados)
        self.robot = self.resumo["origem"] == "Robot"
        self.acoes, self.acoes_de_vento, self.erros_do_plano = situacao_do_plano(self.dados)
        self.recebido = bool(self.resumo["robot"] if self.robot else self.resumo["casos_solidworks"])
        self.gravados = registros.listar(banco, projeto.id)
        resumos = registros.resumir(self.gravados, projeto.documentos)
        self.atuais = [r for r in resumos if r.situacao == "atual"]
        self.registrados = {(r.documento_id, r.versao_documento) for r in self.atuais}
        self.reprovados = {(r.documento_id, r.versao_documento) for r in self.atuais
                           if r.status.casefold().startswith(("não atende", "não ok"))}

    def _etapa(self, id_: str, fase: s.FaseDaSequencia, modulo: str, ferramenta: str, estado: s.EstadoDaEtapa,
               *detalhes: s.DetalheDaEtapa, opcional: bool = False, desatualizada: bool = False,
               outras: Sequence[s.FerramentaDaEtapa] = ()) -> s.EtapaDaSequencia:
        return s.EtapaDaSequencia(id=id_, fase=fase, modulo=modulo, ferramenta=ferramenta, estado=estado,
                                  detalhes=list(detalhes), opcional=opcional, desatualizada=desatualizada,
                                  outras=list(outras))

    # --- Preparar -------------------------------------------------------------------------------
    def base(self) -> s.EtapaDaSequencia:
        feita = dp.do_tipo(self.projeto, dp.BASE) is not None
        return self._etapa("base", "preparar", "plataforma", "base_tecnica", "ok" if feita else "pendente",
                           _detalhe("baseDone" if feita else "baseMissing"))

    def modelo(self) -> s.EtapaDaSequencia:
        r = self.resumo
        if self.robot:
            return self._etapa(
                "modelo", "preparar", "modelo", "enviar_do_robot", "ok" if r["robot"] else "pendente",
                _detalhe("robotReceived", nome=r["robot"], barras=r["barras_robot"], casos=r["casos_robot"])
                if r["robot"] else _detalhe("robotMissing"))
        # A análise só depende do esqueleto; a lista de corte entra no peso, e o que falta fica escrito.
        geometria, lista = bool(r["geometria"]), bool(r["materiais"])
        return self._etapa("modelo", "preparar", "modelo", "origem_do_modelo", "ok" if geometria else "pendente",
                           _detalhe("skeletonReceived", arquivo=r["geometria"]) if geometria else _detalhe("skeletonMissing"),
                           _detalhe("cutListReceived") if lista else _detalhe("cutListMissing"))

    def nomes(self) -> s.EtapaDaSequencia:
        doc = dp.do_tipo(self.projeto, s.TIPO_MODELO)
        feita = bool(doc and doc.conteudo.get("arquivos", {}).get("renomeacao"))
        return self._etapa("nomes", "preparar", "modelo", "nomes_das_barras", "ok" if feita else "pendente",
                           _detalhe("namesApplied" if feita else "namesHint"), opcional=True)

    # --- Cargas ---------------------------------------------------------------------------------
    def _cargas(self, id_: str, ferramenta: str, tipo: str, codigos: Sequence[str]) -> s.EtapaDaSequencia:
        doc = dp.do_tipo(self.projeto, tipo)
        plano = dp.do_tipo(self.projeto, "load_plan")
        usadas = {f["versao"] for f in (plano.conteudo.get("fontes", {}) if plano else {}).values()
                  if doc and f["documento"] == doc.id}
        velha = bool(doc and (dp.fonte_de_carga_desatualizada(doc) or (usadas and usadas != {doc.versao})))
        estado: s.EstadoDaEtapa = "pendente"
        detalhe = _detalhe("loadsMissing")
        if velha:
            estado, detalhe = "atencao", _detalhe("loadsOutdated")
        elif codigos and doc and usadas and (doc.id, doc.versao) not in self.registrados:
            estado, detalhe = "atencao", _detalhe("notInReport")
        elif codigos:
            estado, detalhe = "ok", _detalhe("loadsInPlan", codigos=", ".join(codigos))
        elif doc:
            estado, detalhe = "atencao", _detalhe("loadsNotSent")
        return self._etapa(id_, "cargas", "cargas", ferramenta, estado, detalhe, opcional=self.robot, desatualizada=velha)

    def piso(self) -> s.EtapaDaSequencia:
        return self._cargas("piso", "cargas_esqueleto", "frame_loads", self.acoes)

    def vento(self) -> s.EtapaDaSequencia:
        etapa = self._cargas("vento", "vento_estrutura_aberta", "open_wind", self.acoes_de_vento)
        edificacao = dp.do_tipo(self.projeto, "building_wind")
        etapa.outras = [s.FerramentaDaEtapa(modulo="cargas", ferramenta="vento_nbr6123", quantidade=int(edificacao is not None))]
        return etapa

    def plano_de_cargas(self) -> s.EtapaDaSequencia:
        doc = dp.do_tipo(self.projeto, "load_plan")
        total = len(self.acoes) + len(self.acoes_de_vento)
        estado: s.EstadoDaEtapa = "ok"
        detalhes = [_detalhe("planActions", total=total)]
        velho = bool(doc and dp.fonte_de_carga_desatualizada(doc))
        eixos = doc.conteudo.get("entrada", {}).get("eixos") if doc else None
        if not total:
            estado, detalhes = "pendente", [_detalhe("planEmpty")]
        elif velho:
            estado = "atencao"
            detalhes.append(_detalhe("planOutdated"))
        elif self.erros_do_plano:
            estado = "erro"
            detalhes.append(_detalhe("planErrors", total=self.erros_do_plano))
        elif not self.robot and eixos and eixos != EIXOS_DO_PLANO[self.resumo["eixo"]]:
            estado = "atencao"
            detalhes.append(_detalhe("planAxis", eixo=self.resumo["eixo"]))
        elif not self.robot and "PP" not in self.acoes:
            estado = "atencao"
            detalhes.append(_detalhe("planNoSelfWeight"))
        elif self.recebido and doc and (doc.id, doc.versao) not in self.registrados:
            # Até os resultados chegarem o plano ainda muda; depois, é ele que o memorial tem de levar.
            estado = "atencao"
            detalhes.append(_detalhe("notInReport"))
        elif not self.robot:
            detalhes.append(_detalhe("planReady"))
        return self._etapa("plano", "cargas", "cargas", "plano_cargas", estado, *detalhes,
                           opcional=self.robot, desatualizada=velho)

    # --- SolidWorks -----------------------------------------------------------------------------
    def ensaio(self) -> s.EtapaDaSequencia:
        """O estudo não deixa rastro no projeto: o que conta são os casos que voltaram dele."""
        planejados = self.resumo["casos_plano"]
        faltam = [e["codigo"] for e in self.resumo["ensaios"]
                  if (e["no_plano"] or not planejados) and not (e["forcas"] and e["reacoes"])]
        if not self.recebido:
            estado: s.EstadoDaEtapa = "pendente"
            detalhe = _detalhe("runMissing")
        elif faltam:
            estado, detalhe = "atencao", _detalhe("runPartial", casos=", ".join(faltam))
        else:
            estado, detalhe = "ok", _detalhe("runReceived", total=len(self.resumo["casos_solidworks"]), barras=self.resumo["barras_solidworks"])
        return self._etapa("ensaio", "solidworks", "modelo", "rodar_no_solidworks", estado, detalhe)

    # --- Verificar ------------------------------------------------------------------------------
    def consulta(self, id_: str, ferramenta: str, *, opcional: bool = False, com_dados: bool | None = None) -> s.EtapaDaSequencia:
        doc = dp.do_tipo(self.projeto, s.TIPOS_RESULTADO[ferramenta])
        velha = bool(doc and dp.fonte_de_modelo_desatualizada(doc))
        estado: s.EstadoDaEtapa = "pendente"
        if not (self.recebido if com_dados is None else com_dados):
            detalhe = _detalhe("afterResults" if com_dados is None else "cutListMissing")
        elif doc is None:
            detalhe = _detalhe("notSaved")
        elif velha:
            estado, detalhe = "atencao", _detalhe("outdated")
        elif (doc.id, doc.versao) not in self.registrados:
            estado, detalhe = "atencao", _detalhe("notRecorded")
        elif (doc.id, doc.versao) in self.reprovados:
            estado, detalhe = "erro", _detalhe("fails")
        else:
            estado, detalhe = "ok", _detalhe("recorded")
        return self._etapa(id_, "verificar", "modelo", ferramenta, estado, detalhe, opcional=opcional, desatualizada=velha)

    def _metalicos(self, ferramentas: Sequence[str]) -> tuple[list[t.Documento], list[s.FerramentaDaEtapa]]:
        docs = [d for d in self.projeto.documentos if d.tipo in {_TIPOS_METALICOS[f] for f in ferramentas}]
        return docs, [s.FerramentaDaEtapa(modulo="metalica", ferramenta=f,
                                          quantidade=sum(d.tipo == _TIPOS_METALICOS[f] for d in docs)) for f in ferramentas]

    def _pendentes(self, docs: Sequence[t.Documento], prefixo: str) -> tuple[int, int, int, list[s.DetalheDaEtapa]]:
        """(desatualizados, atuais sem registro, reprovados) e o texto de cada um que houver."""
        velhos = [d for d in docs if dp.fonte_de_verificacao_metalica_desatualizada(d)]
        atuais = [(d.id, d.versao) for d in docs if d not in velhos]
        contas = (len(velhos), sum(a not in self.registrados for a in atuais), sum(a in self.reprovados for a in atuais))
        nomes = (f"{prefixo}Outdated", f"{prefixo}NotRecorded", f"{prefixo}Fail")
        return *contas, [_detalhe(nome, count=n) for nome, n in zip(nomes, contas, strict=True) if n]

    def bases(self) -> s.EtapaDaSequencia:
        """Cada pé do modelo coberto por uma placa gravada e atual: a dele ou a padronizada que o inclui."""
        placas, _ = self._metalicos(["placa_de_base"])
        repasses = ligacoes_metalicas.repasses_da_base(self.dados) if self.recebido else []
        normais = [r for r in repasses if r.detalhes.get("tipo") == "pe" and r.detalhes.get("estado") == ELU_NORMAL]
        pes = {str(r.detalhes.get("pe")) for r in normais if not r.motivo}
        sem_dados = len(normais) - len(pes)

        def cobertos(doc: t.Documento) -> set[str]:
            repasse = next((r for r in repasses if r.chave == doc.conteudo.get("repasse")), None)
            if repasse is None:
                return set()
            if repasse.detalhes.get("tipo") == "pe":
                return {str(repasse.detalhes.get("pe"))}
            return {str(p.get("pe")) for p in repasse.detalhes.get("pes", [])}

        velhos, sem_registro, reprovadas, pendencias = self._pendentes(placas, "bases")
        feitos = {pe for d in placas if not dp.fonte_de_verificacao_metalica_desatualizada(d) for pe in cobertos(d)} & pes
        detalhes = [_detalhe("basesCovered", feitos=len(feitos), total=len(pes)) if pes
                    else _detalhe("basesNoFeet" if self.recebido else "afterResults"), *pendencias]
        if sem_dados:
            detalhes.append(_detalhe("basesWithoutData", count=sem_dados))
        completo = bool(pes) and feitos == pes and not velhos and not sem_registro
        return self._etapa("bases", "verificar", "metalica", "placa_de_base",
                           "erro" if reprovadas else "ok" if completo else "atencao" if placas else "pendente",
                           *detalhes, desatualizada=bool(velhos))

    def complementares(self, id_: str, ferramentas: Sequence[str]) -> s.EtapaDaSequencia:
        docs, outras = self._metalicos(ferramentas)
        velhos, sem_registro, reprovados, pendencias = self._pendentes(docs, "checks")
        detalhes = [_detalhe("checksSaved", count=len(docs)) if docs else _detalhe("checksHint"), *pendencias]
        estado: s.EstadoDaEtapa = ("pendente" if not docs else "erro" if reprovados
                                   else "atencao" if velhos or sem_registro else "ok")
        return self._etapa(id_, "verificar", "metalica", ferramentas[0], estado, *detalhes, opcional=True,
                           desatualizada=bool(velhos), outras=outras)

    # --- Memorial -------------------------------------------------------------------------------
    def memorial(self) -> s.EtapaDaSequencia:
        # Emitir é a ação final: o projeto não guarda se o memorial já saiu, então nunca fica concluída.
        return self._etapa(
            "memorial", "memorial", "plataforma", "documentacao", "pendente",
            *([_detalhe("readyToIssue"), _detalhe("currentRecords", count=len(self.atuais))] if self.atuais
              else [_detalhe("recordFirst")]),
            outras=[s.FerramentaDaEtapa(modulo="plataforma", ferramenta="central_validacao")])

    def parecer(self) -> tuple[bool | None, float | None]:
        """O da verificação das barras. Com caso do plano ainda sem resultado, ela não diz que a estrutura atende."""
        atuais = {r.id for r in self.atuais}
        registro = next((r.conteudo for r in self.gravados
                         if r.id in atuais and r.componente == s.TIPOS_RESULTADO["esforcos_modelo"]), {})
        atende, uso = veredito(registro.get("status"), registro.get("resultados"))
        faltam = any(str(a).startswith(FALTAM_CASOS) for a in registro.get("alertas") or ())
        return (None, None) if atende and faltam else (atende, uso)

    def montar(self) -> s.SequenciaDaEstrutura:
        etapas = [self.base(), self.modelo()]
        if not self.robot:
            etapas.append(self.nomes())
        etapas += [self.piso(), self.vento(), self.plano_de_cargas()]
        if not self.robot:
            etapas.append(self.ensaio())
        barras = self.consulta("barras", "esforcos_modelo")
        barras.outras = [s.FerramentaDaEtapa(modulo="modelo", ferramenta=f, quantidade=int(
            dp.do_tipo(self.projeto, s.TIPOS_RESULTADO[f]) is not None))
            for f in (("modelo_3d",) if self.robot else ("modelo_3d", "sensores_do_modelo"))]
        etapas.append(barras)
        if not self.robot:
            etapas.append(self.consulta("pilares", "colunas_do_modelo"))
        etapas += [self.consulta("reacoes", "reacoes_nas_bases"), self.bases(),
                   self.complementares("ligacoes", _LIGACOES), self.complementares("outras", _OUTRAS)]
        if not self.robot:
            etapas.append(self.consulta("lista", "lista_de_material", opcional=True, com_dados=bool(self.resumo["materiais"])))
        etapas.append(self.memorial())
        contam = [e for e in etapas if not e.opcional]
        atende, uso = self.parecer()
        return s.SequenciaDaEstrutura(
            origem=self.resumo["origem"], etapas=etapas, proxima=proxima(etapas),
            concluidas=sum(e.estado == "ok" for e in contam), total=len(contam), atende=atende, uso=uso,
        )


def proxima(etapas: Sequence[s.EtapaDaSequencia]) -> str:
    """Onde continuar: o que ficou desatualizado ou incompleto; senão, a primeira a fazer depois da última concluída.

    Uma etapa que a pessoa pulou (um galpão sem vento lançado, por exemplo) segue à vista como "a fazer",
    mas não prende a sequência. O plano não conta como a última concluída: ele se enche com a primeira
    carga enviada, e o vento ainda ficaria por fazer."""
    contam = [e for e in etapas if not e.opcional]
    if velha := next((e for e in contam if e.desatualizada), None):
        return velha.id
    if aberta := next((e for e in contam if e.estado in ("atencao", "erro")), None):
        return aberta.id
    ultima = max((i for i, e in enumerate(contam) if e.estado == "ok" and e.id != "plano"), default=-1)
    return next((e.id for e in contam[ultima + 1:] if e.estado != "ok"), contam[-1].id)


def montar(banco: Session, projeto: t.Projeto) -> s.SequenciaDaEstrutura:
    return _Sequencia(banco, projeto).montar()


def eixos_do_plano(projeto: Mapping[str, Any]) -> str:
    """A convenção de um plano novo: a do modelo do projeto (o Robot tem Z para cima)."""
    resumo = modelo.resumo(projeto)
    return EIXOS_DO_PLANO["Z" if resumo["origem"] == "Robot" else resumo["eixo"]]


def esqueleto_do_projeto(projeto: Mapping[str, Any]) -> tuple[dict[str, Any] | None, str]:
    """A geometria importada em Modelo estrutural e o eixo vertical dela, para as telas de cargas."""
    geometria = projeto.get("geometria_do_modelo")
    eixo = str(modelo.resumo(projeto)["eixo"])
    return (dict(geometria), eixo) if isinstance(geometria, Mapping) and geometria.get("corpos") else (None, eixo)
