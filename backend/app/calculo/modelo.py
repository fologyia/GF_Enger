"""Consultas da frente E sobre as revisões importadas e as fontes do projeto."""

import math
from base64 import b64encode
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field, replace
from typing import Any, cast

from app.calculo import cargas, cenas, quadros
from app.calculo.metalica.comum import linha_de_verificacao, numero
from app.calculo.registros import criar_registro_tecnico
from app.schemas.cargas import Tabela
from app.schemas.modelo import Consulta, ConsultaModelo, Opcoes
from core import apoios_do_modelo as am
from core import (
    base_tecnica,
    cargas_aplicadas,
    cena_escada,
    desenho_da_coluna,
    desenho_dos_sensores,
    desenho_eixos_fundacao,
    desenho_lista_material,
    desenho_reacoes,
    diagnostico_do_modelo,
    emenda_pilar,
    guarda_corpo_do_modelo,
    papel_pelo_nome,
    robot,
    robot_cargas,
    robot_deslocamentos,
    tratamento_do_modelo,
    vento_estrutura_aberta,
)
from core import (
    cena_3d as c3,
)
from core import (
    cena_do_modelo as cm,
)
from core import column_buckling as cbk
from core import (
    colunas_do_modelo as cdm,
)
from core import criterio_anglo as ca
from core import direcoes_da_secao as ds
from core import (
    emendas_do_modelo as edm,
)
from core import (
    esforcos_modelo as em,
)
from core import (
    figuras_do_modelo as fm,
)
from core import (
    leitura_do_modelo as ld,
)
from core import (
    lista_de_material as lm,
)
from core import (
    load_combinations as comb,
)
from core import memorial_modelo as mmod
from core import (
    nomes_das_barras as nb,
)
from core import (
    plano_de_cargas as pc,
)
from core import (
    quadro_fundacoes as qf,
)
from core import (
    reacoes_nas_bases as rb,
)
from core import robot_integracao as ri
from core import (
    sensores_do_modelo as sm,
)
from core import (
    verificacao_barras as vb,
)
from core.technical_records import criar_registro_tecnico as registro_do_nucleo


@dataclass
class CalculoModelo:
    resultado: ConsultaModelo = field(default_factory=ConsultaModelo)
    registro: dict[str, Any] | None = None
    #: Registros que o original grava em seções próprias da mesma página (o quadro das fundações e os
    #: deslocamentos em serviço). Vão com o principal, cada um com a sua chave.
    extras: dict[str, dict[str, Any]] = field(default_factory=dict)
    arquivos: dict[str, Callable[[], bytes]] = field(default_factory=dict)

    def tabela(self, titulo: str, colunas: Sequence[str], linhas: list[list[Any]]) -> None:
        self.resultado.tabelas.append(Tabela(titulo=titulo, colunas=list(colunas), linhas=linhas))

    def figura(self, imagem: Any) -> None:
        if imagem is not None:
            self.resultado.imagens_2d[imagem.titulo] = "data:image/png;base64," + b64encode(imagem.png).decode("ascii")


class Modelo:
    def __init__(self, projeto: Mapping[str, Any], opcoes: Opcoes):
        self.projeto = projeto
        self.opcoes = opcoes
        self.robot = robot.modelo_do_projeto(projeto) if robot.ativo(projeto) else {}
        self.tratado = tratamento_do_modelo.do_projeto(projeto) if not self.robot else None
        self.dados = self.tratado.dados if self.tratado is not None else robot.dados_do_modelo(self.robot)
        self.plano = pc.plano_do_projeto(projeto)
        self.geometria = ld.geometria_do_projeto(projeto)
        self.estados = opcoes.estados or [comb.ELU_NORMAL]
        if set(self.estados) - set(comb.TODOS_OS_ESTADOS):
            raise ValueError("Selecione estados-limite do catálogo.")
        self.eixo = self.dados.eixo_vertical
        self.saida = CalculoModelo()
        self.responsavel = str(projeto.get("responsavel") or "")

    def _guardar_registro(self, capacidade: str, registro: Mapping[str, Any]) -> None:
        self.saida.registro = {**registro, "capacidade_id": capacidade}

    def _guardar_extra(self, chave: str, capacidade: str, registro: Mapping[str, Any]) -> None:
        self.saida.extras[chave] = {**registro, "capacidade_id": capacidade}

    def _com_ressalva_dos_casos(self, registro: Mapping[str, Any], combina: bool = True) -> dict[str, Any]:
        """O cálculo com o aviso dos casos que ficaram de fora: sem ele, "ATENDE" no memorial pareceria valer
        para o plano de cargas inteiro."""
        if self.robot or not self.plano.codigos:
            return dict(registro)
        importados = [c for c in self.plano.codigos if c in self.dados.casos]
        faltam = [c for c in self.plano.codigos if c not in self.dados.casos]
        sobram = [c for c in self.dados.casos if c not in self.plano.codigos] if combina else []
        avisos = []
        if faltam:
            avisos.append(f"{cargas.FALTAM_CASOS}: {', '.join(faltam)}. "
                          + (f"As combinações usam só {', '.join(importados) or 'nenhum caso'}: refaça este cálculo com todos os casos."
                             if combina else "Este quadro só traz os casos importados."))
        if sobram:
            avisos.append(f"Com resultado do SolidWorks, mas fora do plano de cargas: {', '.join(sobram)}. "
                          "Não entra(m) nas combinações: inclua a ação no plano.")
        return {**registro, "alertas": [*(registro.get("alertas") or []), *avisos]}

    def _com_origem(self, registro: Mapping[str, Any], *, elemento: str, origem: Mapping[str, Any] | None = None,
                    ) -> dict[str, Any]:
        """O bloco "Origem dos esforços" do memorial, como as páginas do original gravam: a remessa do
        Robot (``robot_integracao``) ou os estudos do SolidWorks (``memorial_modelo``)."""
        if self.robot:
            return cast(dict[str, Any], ri.registrar(registro, origem if origem is not None else ri.fonte(self.projeto)))
        return cast(dict[str, Any], mmod.com_origem_solidworks(registro, self.projeto, elemento=elemento))

    def _governantes(self, barras: Sequence[Any], preparo: Any) -> list[dict[str, Any]]:
        """Os esforços simultâneos que governam cada barra, com o B₂ aplicado (robot_ui._verificacoes)."""
        saida = []
        for barra in barras:
            for nome, ponto, vetor in (preparo.resultados or {}).get(barra.membro, ()):
                if (nome, ponto) == (barra.combinacao, barra.ponto):
                    b2 = 1.0 if nome in preparo.segunda_ordem else self.dados.parametros_do_tipo(
                        self.dados.membros[barra.membro].tipo).b2
                    saida.append({"combinacao": nome, "posicao": f"Barra {barra.membro} · {ponto}", "b2": b2,
                                  "vetor": [b2 * v for v in vetor]})
                    break
        return saida

    def _cena(self, cena: Any) -> None:
        self.saida.resultado.cena = cenas.preparar(cena)

    def _preparo(self, estados: Sequence[str]) -> Any:
        if self.robot:
            return robot.preparar_combinacoes(self.robot, self.dados, self.plano, estados)
        return em.preparar_combinacoes(self.dados, self.plano, estados)

    def esforcos(self) -> None:
        if not self.dados.casos:
            return
        self.saida.tabela("model.importedCases", ["model.case", "model.file", "model.members", "model.elements"], [
            [c.codigo, c.arquivo, len(c.membros), c.elementos] for c in self.dados.casos.values()
        ])
        self.saida.resultado.edicao.update(self._edicao_das_barras())
        if self.robot:
            self.saida.resultado.edicao["robot"] = {
                "casos": [{"codigo": codigo, **caso} for codigo, caso in self.robot["casos"].items()],
                "origem": self.robot["origem_combinacoes"], "analises": list(robot.ANALISES),
            }
        lista = lm.resumir(lm.lista_do_projeto(self.projeto))
        conferencia = em.conferir_reacoes(
            self.dados, self.plano, peso_da_estrutura_kN=lm.peso_da_estrutura_kN(lista),
        )
        self.saida.tabela("model.reactionCheck", ["model.status", "model.details"], [
            [item.nivel, item.texto] for item in conferencia
        ])
        if (gerenciador := cargas_aplicadas.do_projeto(self.projeto)) and not self.robot:
            linhas = [l.como_linha() for l in cargas_aplicadas.conferir(gerenciador[1], self.dados, self.plano)]
            self.saida.tabela("model.appliedLoads", cargas_aplicadas.COLUNAS_DA_TABELA,
                              [list(l.values()) for l in linhas])
        caso = self.opcoes.caso or next(iter(self.dados.casos))
        importado = self.dados.casos.get(caso)
        if importado:
            self.saida.tabela("model.memberForces", ["model.member", "model.element", "model.point",
                              "N (kN)", "Vy (kN)", "Vz (kN)", "T (kN·m)", "My (kN·m)", "Mz (kN·m)"], [
                [nome, p.elemento, p.fim, p.n, p.v1, p.v2, p.t, p.m1, p.m2]
                for nome, pontos in importado.membros.items() for p in pontos
            ])
        self._geometria()
        leituras = ld.ler_barras(self.dados, self.geometria, self.plano)
        self.saida.tabela("model.modelReading", ld.COLUNAS_LEITURA, ld.linhas_da_leitura(leituras))
        if self.tratado:
            self._diagnostico(leituras, lm.peso_da_estrutura_kN(lista))
            self.saida.resultado.edicao["sugestoes"] = ld.aplicar_sugestoes(self.dados, leituras)[1]
        try:
            preparo = self._preparo(self.estados)
        except robot.ImportacaoRobotInvalida as erro:
            self.saida.resultado.avisos.append(str(erro))
            return
        envoltoria = em.envoltoria(self.dados, self.plano, self.estados, preparo=preparo)
        self.saida.resultado.avisos.extend(envoltoria.avisos)
        self.saida.tabela("model.envelope", em.COLUNAS_ENVOLTORIA, em.linhas_da_envoltoria(self.dados, envoltoria))
        self.saida.arquivos["envoltoria.csv"] = lambda: em.csv_da_envoltoria(self.dados, envoltoria)
        ultimos = [e for e in self.estados if e in comb.COMBINACOES_ULTIMAS]
        if ultimos:
            preparo_elu = preparo if ultimos == self.estados else self._preparo(ultimos)
            barras, avisos = vb.verificar_barras(self.dados, self.plano, ultimos, preparo=preparo_elu)
            self.saida.resultado.avisos.extend(avisos)
            self.saida.tabela("model.memberChecks", vb.COLUNAS, vb.linhas_da_tabela(barras))
            self.saida.tabela("model.pendingMembers", ["model.member", "model.field.tipo", "model.field.perfil",
                              "model.reason"], [[r.membro, r.tipo, r.perfil, r.motivo]
                                                for r in barras if r.status == vb.STATUS_PENDENTE])
            self.saida.resultado.edicao["verificacao"] = _sintese_da_verificacao(barras, self.opcoes.barra)
            self.saida.arquivos["verificacao-barras.csv"] = lambda: vb.csv_das_barras(barras)
            if barras:
                origem = None
                if self.robot:
                    origem = ri.fonte(self.projeto)
                    if origem:
                        origem["esforcos"] = self._governantes(barras, preparo_elu)
                self._guardar_registro("modelo.esforcos", self._com_origem(self._com_ressalva_dos_casos(
                    vb.registro_das_barras(barras, self.dados, ultimos, responsavel=self.responsavel, preparo=preparo_elu),
                ), elemento="Modelo inteiro", origem=origem))
        if self.robot:
            self._deslocamentos()
        else:
            self._fundacoes(leituras)
            self._emendas(leituras)

    def _edicao_das_barras(self) -> dict[str, Any]:
        """A tabela das barras e os parâmetros da verificação, com as escolhas que cada coluna aceita
        (seções 4 e 6 da página do original; no Robot, "Perfis e parâmetros de verificação")."""
        membros = []
        for nome, cfg in self.dados.membros.items():
            linha: dict[str, Any] = {"barra": nome, **asdict(cfg)}
            if self.robot:
                ficha = self.robot["barras"].get(nome, {})
                linha.pop("base")
                linha.update(aco=cfg.aco if cfg.aco in vb.ACOS else "", secao_robot=ficha.get("secao", ""),
                             material_robot=ficha.get("material", ""), l_m=comprimento_no_robot(self.robot, nome))
            membros.append(linha)
        extras = {"sugestoes": comprimentos_do_robot(self.dados, self.robot)[1]} if self.robot else {}
        return {**extras,
            "membros": membros,
            "parametros": [{"tipo": t, **asdict(self.dados.parametros_do_tipo(t))} for t in em.TIPOS_DE_BARRA],
            "norma": self.dados.norma,
            "normas": [{"id": n, "rotulo": cbk.NORMAS_ROTULOS.get(n, n)} for n in cbk.NORMAS],
            "acos": list(vb.ACOS), "tipos": list(em.TIPOS_DE_BARRA), "eixos": [em.EIXO_M1, em.EIXO_M2],
            "bases": [] if self.robot else list(em.BASES), "perfis": sorted(em._catalogo()),
        }

    def _diagnostico(self, leituras: Any, peso_kN: float | None) -> None:
        """"Antes de verificar: o que conferir" — os achados com os passos e as correções de um clique,
        e o que o programa tratou sozinho na leitura."""
        assert self.tratado is not None
        diagnostico = diagnosticar(self.projeto, self.tratado, self.plano, self.geometria, leituras, peso_kN)
        self.saida.tabela("model.diagnostics", ["model.status", "model.item", "model.details"], [
            [a.nivel, a.titulo, a.problema] for a in diagnostico.achados
        ])
        self.saida.resultado.edicao["diagnostico"] = {
            "achados": [{
                "nivel": a.nivel, "titulo": a.titulo, "problema": a.problema, "passos": list(a.passos),
                "acao": a.acao if a.acao in ACOES_DO_DIAGNOSTICO else "",
                "mapa": dict(a.detalhe.get("mapa", {})), "pilares": list(a.detalhe.get("pilares", [])),
            } for a in diagnostico.achados],
            "certos": list(diagnostico.certos), "erros": diagnostico.erros, "atencoes": diagnostico.atencoes,
            "tudo_certo": diagnostico.tudo_certo,
            "tratados": [{"titulo": t.titulo, "texto": t.texto} for t in self.tratado.certos],
        }

    def _deslocamentos(self) -> None:
        familias = robot_deslocamentos.familias_de_servico(self.robot)
        self.saida.tabela("model.serviceCases", ["model.case", "model.item"], [
            [codigo, rotulo] for codigo, rotulo in familias.items()
        ])
        linhas = [[codigo, no, *vetor] for codigo, deslocamentos in self.robot.get("deslocamentos", {}).items()
                  for no, vetor in deslocamentos.items()]
        self.saida.tabela("model.displacements", ["model.case", "model.node", "UX", "UY", "UZ"], linhas)
        if not familias:
            self.saida.resultado.avisos.append(
                "Envie a tabela de Deslocamentos dos nós (aba Valores) e, para a flecha das vigas, a de Deflexões "
                "das barras, com os casos simples e a definição das combinações.")
            return
        # Como o original: a família ELS (ou SLS) é a padrão; a primeira poderia ser uma ELU.
        padrao = next((f for f, n in familias.items() if n.casefold().startswith(("els", "sls"))), next(iter(familias)))
        familia = self.opcoes.familia_servico if self.opcoes.familia_servico in familias else padrao
        horizontal = self.opcoes.limite_horizontal or "Colunas ao nível das plataformas de equipamentos"
        vertical = self.opcoes.limite_vertical or "Vigas de piso principais"
        opcoes_h = _limites(ca.DESLOCAMENTOS_HORIZONTAIS)
        opcoes_v = _limites(ca.DESLOCAMENTOS_VERTICAIS)
        if horizontal not in opcoes_h or vertical not in opcoes_v:
            raise ValueError("Escolha limites de deslocamento do catálogo.")
        self.saida.resultado.edicao["servico"] = {
            "familias": familias, "horizontais": list(opcoes_h), "verticais": list(opcoes_v), "padrao": padrao,
        }
        vigas = [nome for nome, barra in self.dados.membros.items() if barra.tipo == "Viga"]
        lim_h, lim_v = opcoes_h[horizontal], opcoes_v[vertical]
        horizontais = robot_deslocamentos.horizontais(self.robot, familia, lim_h)
        verticais = robot_deslocamentos.flechas(self.robot, familia, lim_v, vigas)
        for titulo, resultados in (("model.horizontalDrift", horizontais), ("model.verticalDeflection", verticais)):
            self.saida.tabela(titulo, robot_deslocamentos.CABECALHOS, robot_deslocamentos.linhas_da_tabela(resultados))
        if not verticais and vigas:
            self.saida.resultado.avisos.append(
                "Para a flecha das vigas, envie a tabela Deflexões do Robot (Resultados → Deflexões, aba Valores, "
                "com as envoltórias ELS+ e ELS−): os deslocamentos dos nós não mostram o meio do vão.")
        tabelas = []
        if horizontais:
            tabelas.append({
                "legenda": f"Deslocamento horizontal dos nós ({familias[familia]}), limite "
                           f"{lim_h.texto} — {lim_h.descricao}.",
                "cabecalhos": robot_deslocamentos.CABECALHOS,
                "linhas": robot_deslocamentos.linhas_da_tabela(horizontais[:15]),
            })
        if verticais:
            tabelas.append({
                "legenda": f"Flecha das vigas ({familias[familia]}), limite {lim_v.texto} — "
                           f"{lim_v.descricao}. L é o comprimento da barra no modelo.",
                "cabecalhos": robot_deslocamentos.CABECALHOS,
                "linhas": robot_deslocamentos.linhas_da_tabela(verticais[:15]),
            })
        if not tabelas:
            return
        todas = [*horizontais, *verticais]
        reprovadas = [r for r in todas if r.status != robot_deslocamentos.OK]
        registro = registro_do_nucleo(
            modulo="Deslocamentos em serviço", modulo_id="deslocamentos_robot",
            titulo="Deslocamentos em serviço do modelo do Robot",
            status="Não atende" if reprovadas else "Atende",
            resumo=f"{len(todas)} elemento(s) verificados, {len(reprovadas)} acima do limite.",
            entradas={
                "combinacoes_servico": familias[familia],
                "limite_horizontal": f"{lim_h.descricao} · {lim_h.texto}",
                "limite_vertical": f"{lim_v.descricao} · {lim_v.texto}",
            },
            resultados={"tabelas_memorial": tabelas},
            metodo="Maior deslocamento entre as combinações de serviço do Robot; flecha relativa à "
                   "corda da barra; limites do critério Anglo (Tabelas 3 e 4).",
            responsavel=self.responsavel,
        )
        self._guardar_extra("deslocamentos", "modelo.deslocamentos",
                            ri.registrar(registro, ri.fonte(self.projeto, finalidade="deslocamentos")))

    def _direcoes_dos_pilares(self, quadro: Any, leituras: Any) -> dict[Any, Any]:
        """A força de cada pilar nos eixos do modelo (esforcos_modelo.py, seção 8): pela direção da
        seção no esqueleto e, com os apoios da macro, pela reação horizontal de cada pé."""
        no_modelo: dict[Any, Any] = {}
        direcoes = None
        g = self.geometria
        if quadro.pilares and g.corpos:
            try:
                direcoes = cm.direcoes_do_projeto(g, self.eixo, self.dados, cm.Nomes.do_projeto(g, self.dados),
                                                  quadro, self.plano)
                no_modelo = ds.na_fundacao_no_modelo(direcoes, quadro, self.eixo)
            except (ArithmeticError, ValueError, KeyError):
                direcoes = None
        apoios = self.tratado.apoios if self.tratado is not None else None
        if quadro.pilares and apoios is not None and apoios.casos:
            try:
                pela_macro = rb.montar(self.dados, apoios, plano=self.plano, geometria=g, leituras=leituras,
                                       direcoes=direcoes).direcoes
                direcoes = ds.com_as_direcoes(direcoes, pela_macro)
                no_modelo = ds.na_fundacao_no_modelo(direcoes, quadro, self.eixo)
            except (ArithmeticError, ValueError, KeyError):
                pass
        if direcoes is not None and direcoes.sabidas < len(direcoes.pilares):
            eixos = ds.eixos_horizontais(self.eixo)
            self.saida.resultado.avisos.append(
                f"{direcoes.sabidas} de {len(direcoes.pilares)} pilar(es) com a força nos eixos do modelo "
                f"({eixos[0]} e {eixos[1]}). " + " ".join(direcoes.avisos))
        return no_modelo

    def _fundacoes(self, leituras: Any) -> None:
        quadro = qf.montar_quadro(self.dados)
        if quadro.pilares:
            if quadro.conferencia:
                self.saida.tabela("model.foundationCheck", ["model.status", "model.details"],
                                  [[item.nivel, item.texto] for item in quadro.conferencia])
            no_modelo = self._direcoes_dos_pilares(quadro, leituras)
            eixos = ds.eixos_horizontais(self.eixo)
            self.saida.tabela("model.columnBases", qf.COLUNAS_DAS_BASES, qf.linhas_das_bases(quadro))
            if any(p.cargas for p in quadro.pilares):
                cabecalho, matriz = qf.matriz_de_compressao(quadro)
                self.saida.tabela("model.compressionByColumn", cabecalho, matriz)
            self.saida.tabela("model.foundationLoads", qf.colunas(no_modelo, eixos),
                              qf.linhas_do_quadro(quadro, self.plano, no_modelo))
            titulo = f"{self.projeto.get('nome', '')} ({self.projeto.get('codigo', '')})"
            self.saida.arquivos["quadro-fundacoes.xlsx"] = lambda: qf.xlsx_do_quadro(
                quadro, self.plano, titulo=titulo, no_modelo=no_modelo, eixos=eixos)
            self.saida.arquivos["quadro-fundacoes.csv"] = lambda: qf.csv_do_quadro(
                quadro, self.plano, no_modelo, eixos)
            if any(p.cargas for p in quadro.pilares):
                self._guardar_extra("fundacoes", "modelo.fundacoes", self._com_origem(self._com_ressalva_dos_casos(
                    qf.registro_do_quadro(quadro, self.plano, no_modelo=no_modelo, eixos=eixos, responsavel=self.responsavel),
                    combina=False), elemento="Bases dos pilares do modelo"))

    def _emendas(self, leituras: Any) -> None:
        if edm.achar_emendas(self.dados, leituras):
            verificadas, avisos = edm.verificar_emendas(
                self.dados, self.geometria, self.plano, self.estados, emenda_pilar.EntradaEmenda(),
                leituras=leituras,
            )
            self.saida.resultado.avisos.extend(avisos)
            self.saida.tabela("model.splices", edm.COLUNAS, edm.linhas_da_tabela(verificadas))

    def reacoes(self) -> None:
        reacoes = rb.do_projeto(self.projeto)
        if not reacoes.pes:
            return
        eixos = self.opcoes.eixos
        pendentes = self._pendencias_das_reacoes(reacoes)
        if pendentes:
            self.saida.resultado.avisos.append(
                "PRELIMINAR: corrija antes de mandar ao engenheiro civil (o Excel e o registro saem marcados) — "
                + "; ".join(a.titulo for a in pendentes) + ".")
        self.saida.resultado.avisos.extend([*reacoes.faltam, *reacoes.avisos, rb.convencao(reacoes, eixos)])
        self.saida.tabela("model.foundationSummary", rb.COLUNAS_RESUMO, rb.linhas_do_resumo(reacoes))
        self.saida.tabela("model.supportLocation", rb.COLUNAS_LOCACAO, rb.linhas_da_locacao(reacoes, eixos))
        self.saida.tabela("model.actionsOnBases", rb.colunas(reacoes, eixos), rb.linhas(reacoes, self.plano, eixos))
        self.saida.tabela("model.supportReactions", rb.colunas_da_reacao(reacoes, eixos),
                          rb.linhas_da_reacao(reacoes, self.plano, eixos))
        caso = self.opcoes.caso if self.opcoes.caso in reacoes.casos else next(iter(reacoes.casos), "")
        figura = desenho_reacoes.figura_das_reacoes(reacoes, caso) if caso else None
        self.saida.figura(figura)
        self.saida.figura(desenho_eixos_fundacao.figura_dos_eixos(
            reacoes.eixo_vertical, eixos, programa="Autodesk Robot" if self.robot else "SolidWorks",
        ))
        self.saida.arquivos["reacoes-nas-bases.xlsx"] = lambda: rb.xlsx(
            reacoes, self.plano, eixos=eixos, projeto=str(self.projeto.get("nome", "")),
            responsavel=self.responsavel, pendentes=pendentes,
            figuras=[(figura.legenda, figura.png)] if figura else [],
        )
        cena = self._geometria(caso=caso, reacoes=reacoes)
        # O memorial leva a cena do original: o modelo com o rótulo de cada pé nos eixos da fundação.
        try:
            do_memorial = (desenho_eixos_fundacao.cena_do_projeto_robot(self.robot, reacoes) if self.robot
                           else desenho_eixos_fundacao.cena_do_projeto(self.geometria, reacoes, tipos=self._tipos())
                           if self.geometria.corpos else None)
        except (ArithmeticError, ValueError, KeyError, TypeError):
            do_memorial = None
        origem = (ri.fonte(self.projeto, finalidade="apoios", origem="Casos simples do Robot", tipos=("Reações",))
                  if self.robot else None)
        self._guardar_registro("modelo.reacoes", self._com_origem(self._com_ressalva_dos_casos(rb.registro_das_reacoes(
            reacoes, self.plano, eixos=eixos, pendentes=pendentes,
            cena=c3.cena_para_dicionario(do_memorial or cena) if (do_memorial or cena) else None,
            legenda_da_cena=desenho_eixos_fundacao.legenda_do_projeto(reacoes),
        ), combina=False), elemento="Apoios do modelo", origem=origem))

    def _tipos(self) -> dict[str, str]:
        corpos = cm._corpos(self.geometria)
        nomes = cm.Nomes.do_projeto(self.geometria, self.dados)
        return {nomes.corpo_do_elemento(membro, corpos): cfg.tipo
                for membro, cfg in self.dados.membros.items() if cfg.tipo and cfg.tipo != "—"}

    def _pendencias_das_reacoes(self, reacoes: Any) -> list[Any]:
        """Os erros do diagnóstico que mudam as reações exportadas (reacoes_nas_bases.py)."""
        if self.tratado is None:
            return []
        lista = lm.resumir(lm.lista_do_projeto(self.projeto))
        diagnostico = diagnostico_do_modelo.diagnosticar(
            self.dados, self.plano, self.tratado.apoios, geometria=self.geometria,
            leituras=ld.ler_barras(self.dados, self.geometria, self.plano), ler_o_modelo=True,
            peso_da_estrutura_kN=lm.peso_da_estrutura_kN(lista),
        )
        return list(rb.pendencias(diagnostico, reacoes))

    def nomes(self) -> None:
        g = self.geometria
        if not g.corpos:
            return
        escolhas = nb.escolhas_do_projeto(self.projeto)
        plano = nb.sugerir(g, self.eixo, escolhidos=escolhas.papeis, a_mao=escolhas.a_mao,
                           sem_troca=escolhas.sem_troca, refazer=escolhas.refazer)
        itens = nb.perfis_dos_itens(g)
        perfis = nb.perfis_a_gravar(itens, escolhas)
        self.saida.resultado.avisos.extend([*plano.avisos, *nb.conferir(plano, g), *nb.conferir_perfis(perfis)])
        self.saida.tabela("model.namePlan", ["model.member", "model.role", "model.newName", "model.location"], [
            [s.corpo, s.papel.rotulo, s.nome, s.onde] for s in plano.sugestoes
        ])
        self.saida.resultado.edicao.update({
            "nomes": asdict(escolhas), "perfis": nb.perfis_do_catalogo(),
            "corpos": [{"corpo": s.corpo, "nome": s.nome, "papel": s.papel.prefixo} for s in plano.sugestoes],
            "papeis": [{"id": p.prefixo, "rotulo": p.rotulo} for p in papel_pelo_nome.PAPEIS],
            "itens": [{**asdict(i), "perfil": nb.perfil_escolhido(i, escolhas)} for i in itens],
            "niveis": list(plano.grade.niveis),
        })
        svg = nb.svg_da_planta(plano, g, self.opcoes.nivel)
        self.saida.resultado.imagens_2d["model.planView"] = "data:image/svg+xml;base64," + b64encode(svg.encode()).decode()
        self.saida.arquivos["renomear-corpos.csv"] = lambda: nb.arquivo_para_a_macro(plano, g, perfis=perfis)
        self.saida.arquivos["renomear_corpos.bas"] = nb.macro_de_renomear

    def colunas(self) -> None:
        if not self.geometria.corpos:
            return
        dados = em.esforcos_do_projeto(self.projeto)
        colunas, avisos = cdm.verificar_colunas(
            dados, self.geometria, self.plano, self.estados,
            base=self.opcoes.base_pilares, recomendado=self.opcoes.recomendar,
        )
        self.saida.resultado.avisos.extend(avisos)
        self.saida.tabela("model.columnChecks", cdm.COLUNAS, cdm.linhas_da_tabela(colunas))
        self.saida.arquivos["pilares.csv"] = lambda: cdm.csv_das_colunas(colunas)
        escolhida = next((c for c in colunas if c.barra == self.opcoes.caso), next(iter(colunas), None))
        if escolhida and (figura := cdm.coluna_em_pe(escolhida)):
            self.saida.figura(desenho_da_coluna.figura_da_coluna(figura))
        if colunas:
            self._guardar_registro("modelo.pilares", self._com_ressalva_dos_casos(cdm.registro_das_colunas(
                colunas, dados, self.estados, base=self.opcoes.base_pilares,
                recomendado=self.opcoes.recomendar, responsavel=self.responsavel,
            )))

    def sensores(self) -> None:
        quadro = sm.quadro_do_projeto(self.projeto)
        if quadro.vazio:
            return
        lista = lm.resumir(lm.lista_do_projeto(self.projeto))
        analise = sm.analisar(quadro, self.plano, massa_da_lista_kg=lista.massa_itens_kg or None)
        self.saida.tabela("model.sensorMinimums", sm.COLUNAS_MINIMOS, sm.linhas_dos_minimos(analise))
        self.saida.tabela("model.sensorSummary", sm.COLUNAS_RESUMO, sm.linhas_do_resumo(analise))
        self.saida.tabela("model.sensorResults", sm.colunas_do_quadro(analise), sm.linhas_do_quadro(analise))
        self.saida.resultado.edicao["sensores"] = sm.para_dicionario(quadro)
        paineis = desenho_dos_sensores.paineis_da_analise(analise)
        if paineis:
            desenho = desenho_dos_sensores.desenho_dos_sensores(paineis, titulo="Sensores do modelo")
            svg = cargas._svg_desenho(desenho)
            self.saida.resultado.imagens_2d["model.sensorChart"] = "data:image/svg+xml;base64," + b64encode(svg.encode()).decode()
        self.saida.arquivos["sensores.csv"] = lambda: sm.csv_do_quadro(analise)
        self._guardar_registro("modelo.sensores", sm.registro_sensores(analise, responsavel=self.responsavel))

    def material(self) -> None:
        if not (lista := lm.lista_do_projeto(self.projeto)).itens:
            return
        resumo = lm.resumir(lista)
        self.saida.tabela("model.materialItems", lm.COLUNAS, lm.linhas_da_tabela(resumo))
        self.saida.tabela("model.byProfile", lm.COLUNAS_PERFIS, lm.linhas_dos_perfis(resumo))
        self.saida.tabela("model.byThickness", lm.COLUNAS_CHAPAS, lm.linhas_das_chapas(resumo))
        self.saida.tabela("model.total", ["model.item", "model.value"], [list(r) for r in lm.totais(resumo)])
        conferencia = lm.conferir_com_o_modelo(resumo, em.esforcos_do_projeto(self.projeto))
        self.saida.tabela("model.reactionCheck", ["model.status", "model.details"], [
            [item.nivel, item.texto] for item in conferencia
        ])
        self.saida.resultado.edicao["itens"] = lm.tabela_editavel(lista)
        imagem = desenho_lista_material.figura_da_massa(resumo)
        self.saida.figura(imagem)
        self.saida.arquivos["lista-de-material.csv"] = lambda: lm.csv_da_lista(resumo)
        self.saida.arquivos["lista-de-material.xlsx"] = lambda: lm.xlsx_da_lista(resumo)
        totais = "; ".join(f"{nome}: {valor}" for nome, valor in lm.totais(resumo)) + "."
        self.saida.registro = criar_registro_tecnico(
            "modelo.materiais", modulo="modelo", titulo_do_modulo="Modelo estrutural",
            titulo="Lista de material", status="Calculado", resumo=totais, conclusao=totais,
            entradas={"arquivo": self.projeto.get("arquivo_lista_studio", ""), "Itens": len(resumo.linhas)},
            resultados={"tabelas_memorial": [
                *quadros.quadro("Itens da lista de material.", list(zip(lm.COLUNAS, (8, 9, 20, 7, 13, 10, 11, 12, 11, 10, 22), strict=True)), [
                    [x.item.marca, x.item.tipo, x.perfil.nome if x.perfil else x.item.descricao, x.item.quantidade,
                     *(quadros.numero(v or None, casas) for v, casas in (
                         (x.item.comprimento_m, 3), (x.item.largura_mm, 0), (x.item.espessura_mm, 1),
                         (x.massa_por_peca_kg, 1), (x.massa_kg, 1), (x.area_pintura_m2, 2))),
                     x.pendencia or x.item.observacao] for x in resumo.linhas
                ]),
                *quadros.quadro("Massa por perfil.", list(zip(lm.COLUNAS_PERFIS, (24, 10, 18, 12, 16, 18), strict=True)), [
                    [p.perfil, p.pecas, quadros.numero(p.comprimento_m), quadros.numero(p.massa_kg_m, 1), quadros.numero(p.massa_kg, 1), p.barras]
                    for p in resumo.perfis
                ]),
                *quadros.quadro("Chapas por espessura.", [(coluna, 1) for coluna in lm.COLUNAS_CHAPAS], [
                    [quadros.numero(c.espessura_mm, 1), c.pecas, quadros.numero(c.area_m2), quadros.numero(c.massa_kg, 1)] for c in resumo.chapas
                ]),
            ]},
        )

    def _geometria(self, caso: str = "", reacoes: Any = None) -> Any:
        if self.robot:
            cena = self._cena_robot(caso, reacoes)
        elif self.geometria.corpos:
            cena = self._cena_solidworks(caso, reacoes)
        else:
            return None
        if cena is not None:
            self._cena(cena)
        return cena

    def _cena_robot(self, caso: str, reacoes: Any) -> Any:
        estrutura = fm.da_estrutura_do_robot(self.robot)
        if not estrutura:
            return None
        apoios = fm._apoios(estrutura) if self.opcoes.reacoes else ()
        setas = ()
        if caso and reacoes and self.opcoes.reacoes:
            setas = tuple(c3.SetaCena(pe.ponto, tuple(-v for v in acao.forca_kN), pe.rotulo, reacao=True)
                          for pe in reacoes.pes
                          if pe.ponto is not None and (acao := reacoes.acao(pe.rotulo, caso)))
        self.saida.resultado.edicao["barras_cena"] = [b.numero for b in estrutura.barras]
        cargas = robot_cargas.cargas_nas_barras(self.robot, caso) if caso and self.opcoes.cargas else ()
        por_numero = {b.numero: b for b in estrutura.barras}
        distribuidas = tuple(c3.CargaDistribuidaCena(b.inicio, b.fim, vetor[:3], "")
                             for numero, vetor in cargas if (b := por_numero.get(numero)) is not None)
        return c3.Cena(
            barras=tuple(fm._barra_da_cena(b, cor="#3f6fb5", perfil_real=self.opcoes.perfis,
                                          rotulo=b.numero if self.opcoes.rotulos else "",
                                          destaque=b.numero == self.opcoes.barra) for b in estrutura.barras),
            distribuidas=distribuidas, apoios=apoios, setas=setas, titulo=str(self.robot["nome"]),
            eixo_vertical_do_modelo="Z",
        )

    def _cena_solidworks(self, caso: str, reacoes: Any) -> Any:
        g = self.geometria
        nomes = cm.Nomes.do_projeto(g, self.dados)
        cor, valores = cm.COR_POR_TIPO, None
        if self.opcoes.cor == "perfil":
            cor = cm.COR_POR_PERFIL
        if self.opcoes.cor == "unica":
            cor = cm.COR_UNICA
        if self.opcoes.cor == "vento":
            base = base_tecnica.base_do_projeto(self.projeto)
            vento = vento_estrutura_aberta.ParametrosVento(**cargas._na_base({}, base))
            cor, valores = cm.COR_POR_VENTO, cm.valores_do_vento(g, self.eixo, vento, self.opcoes.direcao_vento)
        if self.opcoes.cor == "normal" and caso in self.dados.casos:
            cor, valores = cm.COR_POR_NORMAL, cm.valores_do_normal(self.dados, caso, nomes)
        if self.opcoes.cor == "utilizacao" and self.dados.casos:
            cor = cm.COR_POR_APROVEITAMENTO
            valores, avisos = cm.valores_do_aproveitamento(self.dados, self.plano, nomes)
            self.saida.resultado.avisos.extend(avisos)
        corpos = cm._corpos(g)
        self.saida.resultado.edicao["barras_cena"] = list(corpos)
        rotulos = {nome: nome for nome in corpos} if self.opcoes.rotulos else {}
        tipos = {nomes.corpo_do_elemento(nome, corpos): cfg.tipo for nome, cfg in self.dados.membros.items()
                 if cfg.tipo and cfg.tipo != "—"}
        barras, legenda, escala = cm.barras_da_cena(
            g, self.eixo, cor_por=cor, valores=valores, rotulos=rotulos, tipos=tipos,
            ocultos=self.opcoes.grupos_ocultos, destaque=self.opcoes.barra,
        )
        modo = cena_escada.MODO_CASCA if self.opcoes.simplificar_escadas else cena_escada.MODO_DETALHADO
        degraus, paineis = cm.chapas_da_cena(g, self.eixo, modo) if self.opcoes.chapas else ([], [])
        gc_barras, gc_paineis = [], []
        if self.opcoes.guardas:
            escolha = guarda_corpo_do_modelo.escolha_do_projeto(self.projeto)
            bordas = guarda_corpo_do_modelo.bordas_do_projeto(g, self.eixo, escolha)
            gc_barras, gc_paineis = cm.guarda_corpos_da_cena(
                bordas.marcados(escolha.trocados), self.eixo, escolha.altura_m, modo,
            )
        acoes = (cm.cargas_do_caso(self.plano, caso, g, self.eixo, nomes)
                 if caso and self.opcoes.cargas else cm.CargasNaCena((), (), (), (0., 0., 0.)))
        apoios = (cm.apoios_e_reacoes(g, self.eixo, self.dados, nomes, caso, plano=self.plano,
                                      reacoes_nas_bases=reacoes)
                  if self.opcoes.reacoes else cm.ApoiosNaCena((), (), ()))
        self.saida.resultado.avisos.extend(apoios.avisos)
        if not self.opcoes.perfis:
            barras = [replace(b, secao=None, alma=None) for b in barras]
        return c3.Cena(
            barras=(*barras, *degraus, *gc_barras), paineis=(*paineis, *gc_paineis), apoios=apoios.apoios,
            setas=(*acoes.setas, *apoios.reacoes), distribuidas=acoes.distribuidas,
            titulo=g.arquivo or "Modelo em 3D", legenda=tuple(legenda), escala=escala, eixo_vertical_do_modelo=self.eixo,
        )

    def vista(self) -> None:
        caso = self.opcoes.caso
        reacoes = rb.do_projeto(self.projeto) if caso and self.opcoes.reacoes else None
        if (cena := self._geometria(caso, reacoes)) is None:
            return
        azimute, elevacao = c3.VISTAS[c3.VISTA_ISOMETRICA]
        registro = cm.registro_da_vista(
            cena, azimute=self.opcoes.azimute if self.opcoes.azimute is not None else azimute,
            elevacao=self.opcoes.elevacao if self.opcoes.elevacao is not None else elevacao,
            perfil_real=self.opcoes.perfis, descricao=cena.titulo,
        )
        if self.robot:
            # O registro da vista é do Studio (o original não registra o Modelo em 3D); o texto do núcleo
            # descreve o esqueleto do SolidWorks, então a vista do Robot diz de onde veio.
            registro = {**registro, "metodo": (
                "Cada barra do modelo do Autodesk Robot desenhada com a seção do perfil (catálogo) ao longo "
                "da linha que liga os nós dela; vista paralela.")}
        origem = None
        if self.robot and (origem := ri.fonte(self.projeto, finalidade="vista", tipos=("Nós", "Barras"))):
            # A vista não tem esforços: o bloco de origem diz só o modelo, a revisão e as tabelas da geometria.
            origem = {**origem, "contexto": {k: v for k, v in origem["contexto"].items() if k != "origem_combinacoes"}}
        self._guardar_registro("modelo.vista", self._com_origem(registro, elemento="Modelo inteiro", origem=origem))


#: Correções de um clique do diagnóstico que mexem só no modelo (tirar as cargas da grade mexe no
#: plano de cargas, que tem a sua própria página).
ACOES_DO_DIAGNOSTICO = (diagnostico_do_modelo.ACAO_TROCAR_NOMES, diagnostico_do_modelo.ACAO_BASES_AUTOMATICAS)
#: Barras com o cálculo detalhado na resposta: as de maior aproveitamento, mais a escolhida.
DETALHES = 200


def diagnosticar(projeto: Mapping[str, Any], tratado: Any, plano: Any, geometria: Any, leituras: Any,
                 peso_kN: float | None) -> Any:
    """O diagnóstico como a página do original: lendo o modelo, com o peso da lista de material e os
    tratamentos a conferir."""
    return diagnostico_do_modelo.diagnosticar(
        tratado.dados, plano, tratado.apoios, geometria=geometria, leituras=leituras, ler_o_modelo=True,
        peso_da_estrutura_kN=peso_kN, extras=tratamento_do_modelo.achados(tratado),
    )


def _sintese_da_verificacao(barras: Sequence[Any], escolhida: str) -> dict[str, Any]:
    """Os números da seção 7 do original (atendem, não atendem, sem dados, maior aproveitamento), a
    situação de cada barra para a tabela das barras e o cálculo de cada uma ("Ver o cálculo da barra")."""
    sintese = vb.resumo(barras)
    pior = sintese["pior"]
    verificadas = sorted((r for r in barras if r.linhas), key=lambda r: -(r.aproveitamento or 0.0))
    detalhadas = verificadas[:DETALHES] + [r for r in verificadas[DETALHES:] if r.membro == escolhida]
    return {
        **{k: sintese[k] for k in ("total", "atendem", "nao_atendem", "atencao", "pendentes")},
        "pior": pior.membro if pior else "", "maior": numero(pior.aproveitamento) if pior else None,
        "verificadas": len(verificadas),
        "situacao": {r.membro: [r.status, numero(r.aproveitamento), r.motivo] for r in barras},
        "detalhes": [{
            "barra": r.membro, "perfil": r.perfil, "tipo": r.tipo, "status": r.status,
            "aproveitamento": numero(r.aproveitamento), "combinacao": r.combinacao, "ponto": r.ponto,
            "n": r.n, "m_forte": r.m_forte, "m_fraco": r.m_fraco, "metodo": r.metodo,
            "linhas": [linha_de_verificacao(v).model_dump() for v in r.linhas],
        } for r in detalhadas],
    }


def _limites(limites: Sequence[Any]) -> dict[str, Any]:
    return {
        (limite.descricao if sum(l.descricao == limite.descricao for l in limites) == 1
         else f"{limite.descricao} — {limite.texto}"): limite
        for limite in limites
    }


def cena(projeto: Mapping[str, Any], opcoes: Opcoes) -> c3.Cena | None:
    """A cena que a tela Modelo em 3D mostra, ou ``None`` enquanto o projeto não tem a geometria."""
    return cast(c3.Cena | None, Modelo(projeto, opcoes)._geometria())


def consultar(projeto: Mapping[str, Any], consulta: Consulta, opcoes: Opcoes) -> CalculoModelo:
    modelo = Modelo(projeto, opcoes)
    ferramentas = {
        "esforcos_modelo": modelo.esforcos, "reacoes_nas_bases": modelo.reacoes,
        "nomes_das_barras": modelo.nomes, "colunas_do_modelo": modelo.colunas,
        "sensores_do_modelo": modelo.sensores, "modelo_3d": modelo.vista, "lista_de_material": modelo.material,
    }
    ferramentas[consulta]()
    modelo.saida.resultado.tem_registro = modelo.saida.registro is not None
    modelo.saida.resultado.exportacoes = list(modelo.saida.arquivos)
    return modelo.saida


@dataclass
class PlanilhasDeEntrega:
    """As planilhas que acompanham o memorial (só as que o projeto já tem dados para gerar) e as ressalvas delas."""

    planilhas: dict[str, Callable[[], bytes]] = field(default_factory=dict)
    #: Casos do plano de cargas sem resultado: faltam no quadro das fundações e nas reações.
    casos_sem_resultado: list[str] = field(default_factory=list)
    itens_sem_peso: int = 0
    reacoes_preliminares: bool = False


def planilhas_de_entrega(projeto: Mapping[str, Any], opcoes_das_reacoes: Opcoes) -> PlanilhasDeEntrega:
    """As mesmas planilhas das telas do modelo; cada uma só é gerada quando se pede."""
    saida = PlanilhasDeEntrega()
    modelo = Modelo(projeto, opcoes_das_reacoes)
    lista = lm.lista_do_projeto(projeto)
    if lista.itens:
        resumo = lm.resumir(lista)
        saida.planilhas["lista_de_material"] = lambda: lm.xlsx_da_lista(resumo)
        saida.itens_sem_peso = sum(1 for linha in resumo.linhas if linha.massa_kg is None)
    if not modelo.robot and any(p.cargas for p in qf.montar_quadro(modelo.dados).pilares):
        def fundacoes() -> bytes:
            modelo._fundacoes(ld.ler_barras(modelo.dados, modelo.geometria, modelo.plano))
            return modelo.saida.arquivos["quadro-fundacoes.xlsx"]()
        saida.planilhas["quadro_fundacoes"] = fundacoes
    reacoes = rb.do_projeto(projeto)
    if reacoes.pes:
        saida.planilhas["reacoes_nas_bases"] = lambda: consultar(
            projeto, "reacoes_nas_bases", opcoes_das_reacoes).arquivos["reacoes-nas-bases.xlsx"]()
        saida.reacoes_preliminares = bool(modelo._pendencias_das_reacoes(reacoes))
    if {"quadro_fundacoes", "reacoes_nas_bases"} & saida.planilhas.keys() and not modelo.robot:
        saida.casos_sem_resultado = [c for c in modelo.plano.codigos if c not in modelo.dados.casos]
    return saida


def estados() -> list[str]:
    return list(comb.TODOS_OS_ESTADOS)


def resumo(projeto: Mapping[str, Any]) -> dict[str, Any]:
    dados = em.esforcos_do_projeto(projeto)
    g = ld.geometria_do_projeto(projeto)
    remessa = robot.modelo_do_projeto(projeto)
    acoes = {a.codigo: a.nome for a in pc.plano_do_projeto(projeto).acoes}
    itens = lm.lista_do_projeto(projeto).itens
    return {
        "origem": robot.ROBOT if robot.ativo(projeto) else robot.SOLIDWORKS,
        "eixo": dados.eixo_vertical, "geometria": g.arquivo if g.corpos else "",
        "casos_solidworks": list(dados.casos), "barras_solidworks": len(dados.nomes_dos_membros),
        "robot": remessa.get("nome", ""), "revisao_robot": remessa.get("revisao", ""),
        "barras_robot": len(remessa.get("barras", {})), "casos_robot": len(remessa.get("casos", {})),
        "codigos_robot": list(remessa.get("casos", {})), "casos_plano": list(pc.plano_do_projeto(projeto).codigos),
        "sensores": not sm.quadro_do_projeto(projeto).vazio, "materiais": bool(itens),
        "corpos": len(g.corpos), "itens_da_lista": len(itens),
        "ensaios": [
            {"codigo": codigo, "nome": acoes.get(codigo, ""), "no_plano": codigo in acoes,
             "forcas": caso.arquivo if caso else "", "barras": len(caso.membros) if caso else 0,
             "reacoes": caso.arquivo_reacoes if caso and caso.reacoes is not None else ""}
            for codigo in dict.fromkeys([*acoes, *dados.casos]) for caso in [dados.casos.get(codigo)]
        ],
        "plano": bool(projeto.get("plano_de_cargas")), "avisos_do_plano": cargas.avisos_do_plano(projeto),
    }


def _com_os_membros(dados: em.EsforcosDoModelo, linhas: Sequence[Mapping[str, Any]],
                    robot_atual: Mapping[str, Any]) -> em.EsforcosDoModelo:
    """A tabela das barras gravada. No Robot, o aço vazio é o do material da barra no Robot."""
    serializado = em.para_dicionario(dados, preservar_precisao=True)
    membros = serializado["membros"]
    escolhas = {"tipo": em.TIPOS_DE_BARRA, "eixo_forte": ("", em.EIXO_M1, em.EIXO_M2), "base": em.BASES}
    for linha in linhas:
        chave = linha.get("barra")
        if chave not in membros:
            raise ValueError("A barra escolhida não existe no modelo.")
        mudancas = {k: v for k, v in linha.items() if k != "barra" and k in membros[chave]}
        for campo, validos in escolhas.items():
            if campo in mudancas and mudancas[campo] not in validos and mudancas[campo] != membros[chave][campo]:
                raise ValueError(f"Valor fora das opções da tabela das barras: {mudancas[campo]!r}.")
        if mudancas.get("aco") and mudancas["aco"] not in vb.ACOS and mudancas["aco"] != membros[chave]["aco"]:
            raise ValueError(f"Aço fora do catálogo: {mudancas['aco']!r}.")
        membros[chave].update(mudancas)
        if robot_atual and not membros[chave].get("aco"):
            membros[chave]["aco"] = robot.aco_do_robot(robot_atual["barras"][chave].get("material", ""))
    editado = em.de_dicionario(serializado)
    if not robot_atual:
        return editado
    # No Robot, eixo forte vazio é "a confirmar" (``eixos_pendentes``): a leitura do dicionário o trocaria
    # pelo Momento 2 sem ninguém escolher.
    return replace(editado, membros={
        barra: replace(cfg, eixo_forte="") if not membros[barra].get("eixo_forte") else cfg
        for barra, cfg in editado.membros.items()
    })


def _com_os_parametros(dados: em.EsforcosDoModelo, linhas: Sequence[Any], norma: str | None,
                       ) -> em.EsforcosDoModelo:
    """Os parâmetros por tipo e a norma (seção 6 do original)."""
    if norma and norma not in cbk.NORMAS:
        raise ValueError("Escolha uma norma do catálogo.")
    parametros = {}
    for linha in linhas:
        if linha.tipo not in em.TIPOS_DE_BARRA:
            raise ValueError(f"Tipo de barra fora do catálogo: {linha.tipo!r}.")
        if linha.aco and linha.aco not in vb.ACOS:
            raise ValueError(f"Aço fora do catálogo: {linha.aco!r}.")
        parametros[linha.tipo] = em.ParametrosDoTipo(
            aco=linha.aco or em.ACO_PADRAO, lx_m=linha.lx_m, ly_m=linha.ly_m, lb_m=linha.lb_m,
            cb=linha.cb, b2=linha.b2,
        )
    return em.com_parametros(dados, parametros, norma)


def comprimento_no_robot(modelo: Mapping[str, Any], barra: str) -> float | None:
    """A distância entre os nós da barra no modelo do Robot (m)."""
    pontas = [modelo.get("nos", {}).get(str(n)) for n in modelo["barras"].get(barra, {}).get("nos", ())]
    return round(math.dist(*pontas), 4) if len(pontas) == 2 and all(pontas) else None


def comprimentos_do_robot(dados: em.EsforcosDoModelo, modelo: Mapping[str, Any]) -> tuple[em.EsforcosDoModelo, int]:
    """A sugestão no Robot: o comprimento da barra (K = 1) nos L_x, L_y e L_b vazios — a mesma regra da
    leitura do SolidWorks quando não há travamentos (``leitura_do_modelo.aplicar_sugestoes``)."""
    novos = {}
    for barra, cfg in dados.membros.items():
        comprimento = comprimento_no_robot(modelo, barra)
        if comprimento:
            novo = replace(cfg, lx_m=cfg.lx_m or comprimento, ly_m=cfg.ly_m or comprimento,
                           lb_m=cfg.lb_m or comprimento)
            if novo != cfg:
                novos[barra] = novo
    return (em.com_membros(dados, novos) if novos else dados), len(novos)


def _com_as_sugestoes(projeto: Mapping[str, Any], dados: em.EsforcosDoModelo) -> em.EsforcosDoModelo:
    """"Aplicar as sugestões": tipo, perfil, eixo forte e comprimentos só onde a tabela está vazia."""
    tratado = tratamento_do_modelo.do_projeto(projeto)
    leituras = ld.ler_barras(tratado.dados, ld.geometria_do_projeto(projeto), pc.plano_do_projeto(projeto))
    sugerido, mudaram = ld.aplicar_sugestoes(tratado.dados, leituras)
    if not mudaram:
        raise ValueError("Nada a preencher: a tabela das barras já está completa.")
    return em.com_membros(dados, {
        barra: cfg for barra, cfg in sugerido.membros.items() if tratado.dados.membros.get(barra) != cfg
    })


def _corrigir_pelo_diagnostico(projeto: Mapping[str, Any], dados: em.EsforcosDoModelo, acao: str,
                               ) -> tuple[em.EsforcosDoModelo, Any]:
    """A correção de um clique do achado do diagnóstico, refeito aqui (o pedido diz só qual)."""
    if robot.ativo(projeto):
        raise ValueError("O diagnóstico confere o modelo do SolidWorks.")
    tratado = tratamento_do_modelo.do_projeto(projeto)
    plano = pc.plano_do_projeto(projeto)
    geometria = ld.geometria_do_projeto(projeto)
    peso = lm.peso_da_estrutura_kN(lm.resumir(lm.lista_do_projeto(projeto)))
    leituras = ld.ler_barras(tratado.dados, geometria, plano)
    achado = next((a for a in diagnosticar(projeto, tratado, plano, geometria, leituras, peso).achados
                   if a.acao == acao), None)
    if achado is None:
        raise ValueError("O diagnóstico atual não pede essa correção.")
    if acao == diagnostico_do_modelo.ACAO_TROCAR_NOMES:
        mapa = dict(achado.detalhe.get("mapa", {}))
        return cast(tuple[em.EsforcosDoModelo, Any], diagnostico_do_modelo.corrigir_nomes(tratado.dados, tratado.apoios, mapa))
    return diagnostico_do_modelo.bases_automaticas(dados, list(achado.detalhe.get("pilares", []))), None


def alterar(projeto: Mapping[str, Any], edicao: Any) -> dict[str, Any]:
    dados = em.esforcos_do_projeto(projeto)
    novos: dict[str, Any] = {}
    if edicao.origem:
        if edicao.origem == robot.ROBOT and not robot.modelo_do_projeto(projeto):
            raise ValueError("Envie as tabelas do Robot antes de selecionar essa origem.")
        novos[robot.CAMPO_ORIGEM] = edicao.origem
    if edicao.eixo:
        novos["eixo_modelo_studio"] = edicao.eixo
        dados = em.de_dicionario({**em.para_dicionario(dados, preservar_precisao=True), "eixo_vertical": edicao.eixo})
    if edicao.remover_caso:
        dados = em.sem_caso(dados, edicao.remover_caso)
    if edicao.acao_diagnostico:
        dados, apoios = _corrigir_pelo_diagnostico(projeto, dados, edicao.acao_diagnostico)
        if apoios is not None:
            novos["apoios_do_modelo"] = am.para_dicionario(apoios)
    if edicao.aplicar_sugestoes and not robot.ativo(projeto):
        dados = _com_as_sugestoes(projeto, dados)
    if edicao.membros is not None or edicao.parametros is not None or edicao.norma or edicao.aplicar_sugestoes:
        atual = robot.modelo_do_projeto(projeto) if robot.ativo(projeto) else {}
        editado = robot.dados_do_modelo(atual) if atual else dados
        if atual and edicao.aplicar_sugestoes:
            editado, mudaram = comprimentos_do_robot(editado, atual)
            if not mudaram:
                raise ValueError("Nada a preencher: todas as barras já têm os comprimentos de flambagem.")
        if edicao.membros is not None:
            editado = _com_os_membros(editado, edicao.membros, atual)
        if edicao.parametros is not None or edicao.norma:
            editado = _com_os_parametros(editado, edicao.parametros or [], edicao.norma)
        if atual:
            novos[robot.CAMPO] = robot.com_configuracao(atual, editado)
        else:
            dados = editado
    if edicao.nomes is not None:
        nomes = edicao.nomes
        escolhas = nb.Escolhas(
            eixo_vertical=dados.eixo_vertical, papeis=nomes.get("papeis", {}), a_mao=nomes.get("a_mao", {}),
            sem_troca=tuple(nomes.get("sem_troca", [])), perfis=nomes.get("perfis", {}), refazer=bool(nomes.get("refazer")),
        )
        novos.update(nb.campos_do_projeto(projeto, escolhas))
    if edicao.itens is not None:
        lista = lm.com_itens(lm.lista_do_projeto(projeto), lm.itens_da_tabela(edicao.itens))
        novos["lista_de_material"] = lm.para_dicionario(lista)
    if edicao.ajustes_sensores is not None:
        quadro = sm.para_dicionario(sm.quadro_do_projeto(projeto))
        ajustes = edicao.ajustes_sensores
        por_nome = {i["nome"]: i for i in ajustes.get("sensores", [])}
        for sensor in quadro["sensores"]:
            sensor.update({k: v for k, v in por_nome.get(sensor["nome"], {}).items() if k != "nome" and k in sensor})
        quadro["fy_MPa"] = ajustes.get("fy_MPa")
        novos[sm.CAMPO_DO_PROJETO] = sm.para_dicionario(sm.de_dicionario(quadro))
    if edicao.dados_robot is not None:
        anterior = novos.get(robot.CAMPO) or robot.modelo_do_projeto(projeto)
        if not anterior:
            raise ValueError("Envie as tabelas do Robot primeiro.")
        novos[robot.CAMPO] = robot.atualizar_casos(
            anterior, edicao.dados_robot.get("casos", {}), edicao.dados_robot.get("origem", robot.ROBOT),
        )
    novos["esforcos_do_modelo"] = cast(dict[str, Any], em.para_dicionario(dados, preservar_precisao=True))
    return novos
