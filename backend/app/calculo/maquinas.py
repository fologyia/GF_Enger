"""Adaptação do catálogo de peças, ajustes e cadeias do GBEnger original."""

import csv as planilha
from base64 import b64encode
from dataclasses import asdict, dataclass
from io import StringIO
from math import isfinite
from typing import Any

from app.calculo import memoriais
from app.schemas import maquinas as s
from core import ajustes_e_tolerancias as at
from core import cadeia_de_cotas as cc
from core import cotas_dos_desenhos as cd
from core import elementos_base as eb
from core import elementos_catalogo as cat
from core import elementos_parafusos as ep
from core import elementos_vigas as ev
from core import estudo_da_medida as em
from core.elementos_word import gerar_word_do_caso
from core.technical_records import criar_registro_tecnico
from core.verificacao import tabela_verificacoes


def _json(valor: Any) -> Any:
    if isinstance(valor, dict):
        return {k: _json(v) for k, v in valor.items()}
    if isinstance(valor, (tuple, list)):
        return [_json(v) for v in valor]
    if isinstance(valor, float) and not isfinite(valor):
        return "∞" if valor > 0 else "−∞" if valor < 0 else None
    return valor


def _campo(campo: eb.Campo) -> s.CampoMaquina:
    dados = asdict(campo)
    del dados["opcoes_de"]
    dados["opcoes"] = list(campo.lista_de_opcoes)
    return s.CampoMaquina.model_validate(_json(dados))


def catalogo() -> s.CatalogoMaquinas:
    return s.CatalogoMaquinas(
        casos=[s.CasoMaquina(
            id=c.id, titulo=c.titulo, grupo=c.grupo, resumo=c.resumo,
            busca=" ".join((c.id, c.titulo, c.grupo, c.resumo, *cat.APELIDOS.get(c.id, ()))),
        ) for c in cat.CASOS.values()],
        painel={area: {grupo: list(ids) for grupo, ids in grupos.items()} for area, grupos in cat.PAINEL.items()},
        mais_usados=list(cat.MAIS_USADOS), furo=list(at.LETRAS_DE_FURO), eixo=list(at.LETRAS_DE_EIXO),
        graus=list(at.GRAUS), recomendados={a.nome: a.uso for a in at.RECOMENDADOS},
        aperto=[_campo(c) for c in at.CAMPOS_DO_APERTO],
        cadeia=[dict(linha) for linha in cc.EXEMPLO], sentidos=list(cc.SENTIDOS),
    )


def _caso(id_: str) -> eb.Caso:
    caso = cat.CASOS.get(id_)
    if caso is None:
        raise ValueError("Caso de cálculo desconhecido.")
    return caso


def modelo(id_: str) -> s.ModeloMaquina:
    caso = _caso(id_)
    return s.ModeloMaquina(titulo=caso.titulo, descricao=caso.descricao, formula=caso.formula,
                          campos=[_campo(c) for c in caso.campos])


def _validar_formato(campos: tuple[eb.Campo, ...], entrada: dict[str, Any]) -> dict[str, Any]:
    """Protege as conversões do núcleo sem mudar o significado dos campos originais."""
    valores = {}
    for campo in campos:
        if campo.chave not in entrada:
            continue
        valor = entrada[campo.chave]
        if campo.e_tabela:
            if not isinstance(valor, list) or len(valor) > 500 or any(not isinstance(l, dict) for l in valor):
                raise ValueError(f"{campo.rotulo}: informe até 500 linhas de dados.")
        elif isinstance(campo.padrao, bool):
            if not isinstance(valor, bool):
                raise ValueError(f"{campo.rotulo}: escolha sim ou não.")
        elif isinstance(campo.padrao, (float, int)):
            if isinstance(valor, bool) or not isinstance(valor, (float, int)) or not isfinite(valor):
                raise ValueError(f"{campo.rotulo}: informe um número finito.")
        elif not isinstance(valor, str):
            raise ValueError(f"{campo.rotulo}: escolha uma opção.")
        valores[campo.chave] = valor
    return valores


def _geometria_do_croqui(id_: str, valores: dict[str, Any]) -> s.GeometriaDoCroqui | None:
    """Os furos do grupo e a seção escolhida, em mm. Edição incompleta fica sem geometria, e a tela
    desenha o esquema enquanto a prévia sinaliza o erro."""
    try:
        if id_ == "grupo_parafusos":
            return s.GeometriaDoCroqui(furos=ep.coordenadas_do_grupo(valores))
        if id_ == "perfil_nbr8800":
            valores = {**valores, "tipo_secao": ev.CATALOGO}
        if "tipo_secao" not in valores:
            return None
        secao = ev.secao_do_caso(valores)
        forma = ev.geometria_do_caso(valores, secao)
        if forma is None:
            return None
        tensoes: tuple[float, float] | None = None
        if id_ == "flexao_secao":
            media = float(valores["n_kN"]) * 1000.0 / secao.viga.area_mm2
            momento = float(valores["m_kNm"]) * 1e6
            tensoes = (media - momento / secao.viga.modulo_resistencia_superior_mm3,
                       media + momento / secao.viga.modulo_resistencia_inferior_mm3)
        return s.GeometriaDoCroqui.model_validate(
            {"cheios": forma.cheios, "vazados": forma.vazados, "aneis": forma.aneis, "tensoes": tensoes})
    except (ValueError, ArithmeticError, KeyError, TypeError):
        return None


def croqui(pedido: s.PedidoMaquina) -> s.CroquiMaquina:
    """As medidas que o desenho mostra, com o valor de agora. O traço é da tela (modules/maquinas/croquis)."""
    caso = _caso(pedido.modo)
    valores = {**caso.padroes(), **_validar_formato(caso.campos, pedido.entrada)}
    saida = []
    for cota in cd.medidas_do_caso(caso, valores):
        alvo = cota.alvo
        campo = alvo if isinstance(alvo, str) else alvo.campo
        saida.append(s.CotaMaquina(
            nome=cota.nome, campo=campo,
            linha=alvo.linha if isinstance(alvo, cd.Celula) else None,
            coluna=alvo.coluna if isinstance(alvo, cd.Celula) else None,
            valor=cota.valor, unidade=cota.unidade, passo=cota.passo if not cota.inteiro else 1,
            minimo=cota.minimo, maximo=cota.maximo,
            comerciais=list(cota.serie.valores) if cota.serie else [], inteiro=cota.inteiro,
        ))
    return s.CroquiMaquina(cotas=saida, geometria=_geometria_do_croqui(caso.id, valores))


def estudo(pedido: s.PedidoEstudoMaquina) -> s.EstudoMaquina:
    caso = _caso(pedido.modo)
    valores = {**caso.padroes(), **_validar_formato(caso.campos, pedido.entrada)}
    identidade = pedido.campo if pedido.linha is None else f"{pedido.campo}|{pedido.linha}|{pedido.coluna}"
    medida = next((c for c in cd.medidas_do_caso(caso, valores) if c.identidade == identidade), None)
    if medida is None:
        raise ValueError("A medida precisa estar disponível no caso atual.")
    return s.EstudoMaquina.model_validate(em.estudar(caso, valores, medida).para_a_caixinha())


def _tabela(titulo: str, linhas: Any, legenda: str = "") -> s.TabelaMaquina:
    return s.TabelaMaquina(titulo=titulo, linhas=_json(linhas), legenda=legenda)


def _resultado(titulo: str, r: eb.Resultado) -> s.ResultadoMaquina:
    tabelas = []
    if r.verificacoes:
        tabelas.append(_tabela("Verificações", tabela_verificacoes(eb.ordenar_por_severidade(r.verificacoes))))
    if r.pontos:
        tabelas.append(_tabela("Tensões nos pontos (MPa)", [
            {"Ponto": p.nome, "σx": p.sigma_x, "σy": p.sigma_y, "σz": p.sigma_z, "τxy": p.tau_xy,
             "σ1": p.principais[0], "σ2": p.principais[1], "σ3": p.principais[2],
             "Von Mises": p.von_mises, "Tresca": p.tresca} for p in r.pontos
        ]))
    tabelas.extend(_tabela(t.titulo, t.linhas, t.legenda) for t in r.tabelas)
    return s.ResultadoMaquina(
        titulo=titulo, resumo=r.resumo, status=r.status if r.verificacoes else "Calculado",
        metricas=[s.MetricaMaquina.model_validate(_json(asdict(m))) for m in r.metricas],
        tabelas=tabelas,
        graficos=[s.GraficoMaquina.model_validate(asdict(g)) for g in r.graficos],
        figuras=[(f.titulo, b64encode(f.png).decode("ascii"), f.legenda) for f in r.figuras],
        alertas=list(r.alertas), hipoteses=list(r.hipoteses), referencias=list(r.referencias),
        dados={"pontos": [_json(asdict(p)) for p in r.pontos], "fadiga": _json(r.fadiga)},
        envios=[s.EnvioMaquina.model_validate(asdict(e)) for e in r.envios],
    )


@dataclass
class Calculo:
    resultado: s.ResultadoMaquina
    registro: dict[str, Any]
    word_do_caso: tuple[eb.Caso, dict[str, Any], eb.Resultado] | None = None


def _peca(pedido: s.PedidoMaquina) -> Calculo:
    caso = _caso(pedido.modo)
    dados = _validar_formato(caso.campos, pedido.entrada)
    try:
        valores = eb._conferir_valores(caso, dados)
        resultado = caso.calcular(valores)
    except (TypeError, ArithmeticError) as erro:
        raise ValueError("Confira os valores e as unidades dos dados de entrada.") from erro
    registro = criar_registro_tecnico(**eb.dados_do_registro(
        caso, valores, resultado, modulo=s.NOMES["machine_part"], modulo_id="assistente_cargas",
    ))
    registro["capacidade_id"] = "maquinas.calcular_peca"
    return Calculo(_resultado(caso.titulo, resultado), registro, (caso, valores, resultado))


def _ajuste(pedido: s.PedidoMaquina) -> Calculo:
    dados = s.PedidoAjuste.model_validate(pedido.entrada)
    a = at.ajuste(dados.diametro, dados.furo, dados.eixo)
    valores = {**at.PADROES_DO_APERTO, **_validar_formato(at.CAMPOS_DO_APERTO, dados.aperto)}
    aperto = at.aperto(a, valores) if pedido.modo == "aperto" else None
    titulo = f"Ø{a.d:g} {a.nome}"
    resultado = _resultado(titulo, aperto) if aperto else s.ResultadoMaquina(
        titulo=titulo, resumo=at.resumo(a), status=a.tipo,
    )
    resultado.zonas = [s.ZonaMaquina(classe=z.classe.nome, inferior=z.inferior, superior=z.superior)
                       for z in (a.furo, a.eixo)]
    resultado.metricas[0:0] = [
        s.MetricaMaquina(rotulo="Folga mínima", valor=a.folga_minima, unidade="µm", casas=3),
        s.MetricaMaquina(rotulo="Folga máxima", valor=a.folga_maxima, unidade="µm", casas=3),
    ]
    resultado.tabelas.insert(0, _tabela("Limites do furo e do eixo", at.linhas_das_zonas(a)))
    inferior, superior = at.faixa(a.d)
    resultado.dados.update(sistema=a.sistema, tipo=a.tipo, faixa_inferior=inferior, faixa_superior=superior)
    if pedido.modo == "escolher":
        escolhas = at.escolher(a.d, valores if dados.avaliar_aperto else None)
        melhor = at.melhor_que_segura(escolhas)
        resultado.dados["melhor"] = melhor.ajuste.nome if melhor else None
        resultado.tabelas.append(_tabela("Ajustes recomendados", [
            {"Ajuste": e.ajuste.nome, "Tipo": e.ajuste.tipo, "Uso": e.uso,
             "Folga mínima (µm)": e.ajuste.folga_minima, "Folga máxima (µm)": e.ajuste.folga_maxima,
             **({"Transmite": e.transmite, "Escoa": e.escoa, "Aquecimento (°C)": e.aquecimento}
                if dados.avaliar_aperto else {})}
            for e in escolhas
        ]))
    resultado.referencias.append("ABNT NBR 6158 / ISO 286")
    registro = at.registro(a, aperto, valores)
    registro["capacidade_id"] = "maquinas.aperto" if aperto else "maquinas.ajuste"
    return Calculo(resultado, registro)


def _cadeia(pedido: s.PedidoMaquina) -> Calculo:
    dados = s.PedidoCadeia.model_validate(pedido.entrada)
    c = cc.montar([e.model_dump() for e in dados.elos], dados.minima, dados.maxima)
    registro = cc.registro(c)
    registro["capacidade_id"] = "maquinas.cadeia_de_cotas"
    metricas = [s.MetricaMaquina(rotulo=rotulo, valor=v, unidade="mm", casas=4) for rotulo, v in (
        ("Folga nominal", c.nominal), ("Pior caso mínimo", c.pior_minima), ("Pior caso máximo", c.pior_maxima),
        ("Estatístico mínimo", c.estatistica_minima), ("Estatístico máximo", c.estatistica_maxima),
        ("Média", c.media), ("Desvio padrão", c.sigma),
    )]
    return Calculo(s.ResultadoMaquina(
        titulo="Cadeia de cotas", resumo=registro["resumo"], status=registro["status"], metricas=metricas,
        tabelas=[_tabela("Contribuição dos elos", [
            {"Elo": v.elo.nome, "Sentido": v.elo.sentido, "Nominal (mm)": v.elo.nominal,
             "Classe ISO": v.elo.classe, "Inferior (mm)": v.elo.inferior, "Superior (mm)": v.elo.superior,
             "Pior caso (%)": 100 * v.no_pior_caso, "Variância (%)": 100 * v.na_variancia}
            for v in c.contribuicoes
        ])],
        dados={"pior_atende": c.pior_caso_atende, "estatistico_atende": c.estatistico_atende,
               "fora_abaixo": c.fora_abaixo(), "fora_acima": c.fora_acima()},
        hipoteses=["Modelo estatístico com elos independentes e tolerâncias de ±3σ."],
    ), registro)


def executar(ferramenta: s.FerramentaMaquina, pedido: s.PedidoMaquina) -> Calculo:
    if ferramenta == "assistente_cargas":
        return _peca(pedido)
    if pedido.modo == "cadeia":
        return _cadeia(pedido)
    if pedido.modo in {"ajuste", "aperto", "escolher"}:
        return _ajuste(pedido)
    raise ValueError("Modo de ajuste desconhecido.")


def word(c: Calculo) -> bytes:
    return gerar_word_do_caso(*c.word_do_caso) if c.word_do_caso else memoriais.trecho(c.registro)


def csv(c: Calculo) -> bytes:
    buffer = StringIO(newline="")
    writer = planilha.writer(buffer, delimiter=";")
    writer.writerow([c.resultado.titulo, c.resultado.status])
    writer.writerow([c.resultado.resumo])
    writer.writerow(["Grandeza", "Valor", "Unidade"])
    writer.writerows((m.rotulo, m.valor, m.unidade) for m in c.resultado.metricas)
    for t in c.resultado.tabelas:
        if not t.linhas:
            continue
        writer.writerow([])
        writer.writerow([t.titulo])
        chaves = list(dict.fromkeys(k for linha in t.linhas for k in linha))
        writer.writerow(chaves)
        writer.writerows([linha.get(k) for k in chaves] for linha in t.linhas)
    return buffer.getvalue().encode("utf-8-sig")
