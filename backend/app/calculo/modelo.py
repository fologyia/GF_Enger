"""Consultas da frente E sobre as revisões importadas e as fontes do projeto."""

from base64 import b64encode
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field, replace
from typing import Any, cast

from app.calculo import cargas, cenas
from app.calculo.registros import criar_registro_tecnico
from app.schemas.cargas import Tabela
from app.schemas.modelo import Consulta, ConsultaModelo, Opcoes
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
from core import (
    colunas_do_modelo as cdm,
)
from core import criterio_anglo as ca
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
from core import (
    sensores_do_modelo as sm,
)
from core import (
    verificacao_barras as vb,
)


@dataclass
class CalculoModelo:
    resultado: ConsultaModelo = field(default_factory=ConsultaModelo)
    registro: dict[str, Any] | None = None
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
        self.saida.resultado.edicao["membros"] = [
            {"barra": nome, **asdict(cfg)} for nome, cfg in self.dados.membros.items()
        ]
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
            diagnostico = diagnostico_do_modelo.diagnosticar(
                self.dados, self.plano, self.tratado.apoios, geometria=self.geometria, leituras=leituras,
            )
            self.saida.tabela("model.diagnostics", ["model.status", "model.item", "model.details"], [
                [a.nivel, a.titulo, a.problema] for a in diagnostico.achados
            ])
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
            self.saida.arquivos["verificacao-barras.csv"] = lambda: vb.csv_das_barras(barras)
            if barras:
                self._guardar_registro("modelo.esforcos", vb.registro_das_barras(
                    barras, self.dados, ultimos, contexto={"origem": "Robot" if self.robot else "SolidWorks"},
                    responsavel=self.responsavel, preparo=preparo_elu,
                ))
        if self.robot:
            self._deslocamentos()
        else:
            self._fundacoes_e_emendas(leituras)

    def _deslocamentos(self) -> None:
        familias = robot_deslocamentos.familias_de_servico(self.robot)
        self.saida.tabela("model.serviceCases", ["model.case", "model.item"], [
            [codigo, rotulo] for codigo, rotulo in familias.items()
        ])
        linhas = [[codigo, no, *vetor] for codigo, deslocamentos in self.robot.get("deslocamentos", {}).items()
                  for no, vetor in deslocamentos.items()]
        self.saida.tabela("model.displacements", ["model.case", "model.node", "UX", "UY", "UZ"], linhas)
        if not familias:
            return
        familia = self.opcoes.familia_servico if self.opcoes.familia_servico in familias else next(iter(familias))
        horizontal = self.opcoes.limite_horizontal or "Colunas ao nível das plataformas de equipamentos"
        vertical = self.opcoes.limite_vertical or "Vigas de piso principais"
        opcoes_h = _limites(ca.DESLOCAMENTOS_HORIZONTAIS)
        opcoes_v = _limites(ca.DESLOCAMENTOS_VERTICAIS)
        if horizontal not in opcoes_h or vertical not in opcoes_v:
            raise ValueError("Escolha limites de deslocamento do catálogo.")
        self.saida.resultado.edicao["servico"] = {
            "familias": familias, "horizontais": list(opcoes_h), "verticais": list(opcoes_v),
        }
        vigas = [nome for nome, barra in self.dados.membros.items() if barra.tipo == "Viga"]
        for titulo, resultados in (
            ("model.horizontalDrift", robot_deslocamentos.horizontais(self.robot, familia, opcoes_h[horizontal])),
            ("model.verticalDeflection", robot_deslocamentos.flechas(self.robot, familia, opcoes_v[vertical], vigas)),
        ):
            self.saida.tabela(titulo, robot_deslocamentos.CABECALHOS, robot_deslocamentos.linhas_da_tabela(resultados))

    def _fundacoes_e_emendas(self, leituras: Any) -> None:
        quadro = qf.montar_quadro(self.dados)
        if quadro.pilares:
            self.saida.tabela("model.foundationLoads", qf.colunas(), qf.linhas_do_quadro(quadro, self.plano))
            self.saida.arquivos["quadro-fundacoes.xlsx"] = lambda: qf.xlsx_do_quadro(quadro, self.plano)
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
            responsavel=self.responsavel, figuras=[(figura.legenda, figura.png)] if figura else [],
        )
        cena = self._geometria(caso=caso, reacoes=reacoes)
        self._guardar_registro("modelo.reacoes", rb.registro_das_reacoes(
            reacoes, self.plano, eixos=eixos,
            cena=c3.cena_para_dicionario(cena) if cena else None,
            legenda_da_cena="Reações nas bases do modelo.",
        ))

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
            self._guardar_registro("modelo.pilares", cdm.registro_das_colunas(
                colunas, dados, self.estados, base=self.opcoes.base_pilares,
                recomendado=self.opcoes.recomendar, responsavel=self.responsavel,
            ))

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
        self.saida.registro = criar_registro_tecnico(
            "modelo.materiais", modulo="modelo", titulo_do_modulo="Modelo estrutural",
            titulo="Lista de material", status="Calculado", resumo="Quantitativos e massa da lista de material.",
            entradas={"arquivo": self.projeto.get("arquivo_lista_studio", "")},
            resultados={"tabelas_memorial": [
                {"legenda": legenda, "cabecalhos": list(colunas), "linhas": linhas}
                for legenda, colunas, linhas in (
                    ("Itens", lm.COLUNAS, lm.linhas_da_tabela(resumo)),
                    ("Massa por perfil", lm.COLUNAS_PERFIS, lm.linhas_dos_perfis(resumo)),
                    ("Chapas", lm.COLUNAS_CHAPAS, lm.linhas_das_chapas(resumo)),
                )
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
        self._guardar_registro("modelo.vista", cm.registro_da_vista(
            cena, azimute=self.opcoes.azimute if self.opcoes.azimute is not None else azimute,
            elevacao=self.opcoes.elevacao if self.opcoes.elevacao is not None else elevacao,
            perfil_real=self.opcoes.perfis, descricao=cena.titulo,
        ))


def _limites(limites: Sequence[Any]) -> dict[str, Any]:
    return {
        (limite.descricao if sum(l.descricao == limite.descricao for l in limites) == 1
         else f"{limite.descricao} — {limite.texto}"): limite
        for limite in limites
    }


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


def estados() -> list[str]:
    return list(comb.TODOS_OS_ESTADOS)


def resumo(projeto: Mapping[str, Any]) -> dict[str, Any]:
    dados = em.esforcos_do_projeto(projeto)
    g = ld.geometria_do_projeto(projeto)
    remessa = robot.modelo_do_projeto(projeto)
    return {
        "origem": robot.ROBOT if robot.ativo(projeto) else robot.SOLIDWORKS,
        "eixo": dados.eixo_vertical, "geometria": g.arquivo if g.corpos else "",
        "casos_solidworks": list(dados.casos), "barras_solidworks": len(dados.nomes_dos_membros),
        "robot": remessa.get("nome", ""), "revisao_robot": remessa.get("revisao", ""),
        "barras_robot": len(remessa.get("barras", {})), "casos_robot": len(remessa.get("casos", {})),
        "codigos_robot": list(remessa.get("casos", {})), "casos_plano": list(pc.plano_do_projeto(projeto).codigos),
        "sensores": not sm.quadro_do_projeto(projeto).vazio, "materiais": bool(lm.lista_do_projeto(projeto).itens),
        "plano": bool(projeto.get("plano_de_cargas")),
    }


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
    if edicao.membros is not None:
        atual = robot.modelo_do_projeto(projeto) if robot.ativo(projeto) else {}
        base = robot.dados_do_modelo(atual) if atual else dados
        serializado = em.para_dicionario(base, preservar_precisao=True)
        membros = serializado["membros"]
        for linha in edicao.membros:
            chave = linha.get("barra")
            if chave not in membros:
                raise ValueError("A barra escolhida não existe no modelo.")
            membros[chave].update({k: v for k, v in linha.items() if k != "barra" and k in membros[chave]})
        editado = em.de_dicionario(serializado)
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
