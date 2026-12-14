"""Composição dos resultados, registros técnicos e memoriais das análises."""

from csv import writer
from dataclasses import dataclass
from io import StringIO
from math import isfinite
from typing import Any, cast

from app.calculo import memoriais
from app.calculo.analises import fadiga, sensibilidade, tensoes
from app.schemas import analises as s
from app.schemas.maquinas import MetricaMaquina, TabelaMaquina
from core import fatigue_report, memorial_word
from core.technical_records import criar_registro_tecnico


def _json(valor: Any) -> Any:
    if isinstance(valor, dict):
        return {k: _json(v) for k, v in valor.items()}
    if isinstance(valor, (tuple, list)):
        return [_json(v) for v in valor]
    if isinstance(valor, float) and not isfinite(valor):
        return "∞" if valor > 0 else "−∞" if valor < 0 else None
    return valor


@dataclass
class Calculo:
    resultado: s.ResultadoAnalise
    registro: dict[str, Any]
    dados: dict[str, Any]


def _metricas(ferramenta: s.FerramentaAnalise, dados: dict[str, Any]) -> list[tuple[str, Any, str]]:
    if ferramenta == "analise_estatica":
        return [("Von Mises", dados["von_mises_MPa"], "MPa"),
                ("σ1", dados["sigma_1_MPa"], "MPa"), ("σ2", dados["sigma_2_MPa"], "MPa"),
                ("Fator ao escoamento", dados["fator_escoamento"], ""), ("Fator à ruptura", dados["fator_ruptura"], ""),
                ("Utilização ao escoamento", dados["utilizacao_escoamento_pct"], "%"),
                ("Utilização à ruptura", dados["utilizacao_ruptura_pct"], "%")]
    if ferramenta == "circulo_mohr":
        valores = [(f"σ{i}", v, "MPa") for i, v in enumerate(dados["principais"], 1)]
        valores += [("Von Mises", dados["von_mises_MPa"], "MPa"), ("Tresca", dados["tresca_MPa"], "MPa"),
                    ("Cisalhamento máximo absoluto", dados["tau_max_absoluta"], "MPa")]
        if "transformacao" in dados:
            t = dados["transformacao"]
            valores.extend((("Direção principal", dados["theta_p1_graus"], "°"),
                            ("σx′", t["sigma_x_linha"], "MPa"), ("σy′", t["sigma_y_linha"], "MPa"),
                            ("τx′y′", t["tau_x_linha_y_linha"], "MPa")))
        else:
            valores.extend((("σ normal", dados["sigma_normal"], "MPa"), ("τ resultante", dados["tau_resultante"], "MPa"),
                            *((k, dados[k], u) for k, u in (
                                ("I1", "MPa"), ("I2", "MPa²"), ("I3", "MPa³"), ("J2", "MPa²"), ("J3", "MPa³"),
                                ("tau_octaedrica", "MPa"),
                            ))))
        return valores
    if ferramenta == "analise_fadiga":
        return [("Se corrigido", dados["Se"], "MPa"), ("Se de referência", dados["Se_linha"], "MPa"),
                ("Diâmetro equivalente", dados["diametro_mm"], "mm"), ("Kf", dados["Kf"], ""),
                ("Amplitude efetiva", dados["sigma_a"], "MPa"), ("Amplitude equivalente", dados["sigma_a_eq"], "MPa"),
                ("Goodman", dados["n_goodman"], ""), ("Soderberg", dados["n_soderberg"], ""),
                ("Escoamento no primeiro ciclo", dados["n_escoamento"], ""), ("Vida estimada", dados["resultado_vida"], "")]
    return [(rotulo, dados[chave], unidade) for rotulo, chave, unidade in (
        ("Nominal", "nominal", dados["unidade"]), ("Média", "media", dados["unidade"]),
        ("Desvio padrão", "desvio_padrao", dados["unidade"]), ("P05", "p05", dados["unidade"]),
        ("P50", "p50", dados["unidade"]), ("P95", "p95", dados["unidade"]),
        ("Amostras válidas", "amostras_validas", ""), ("Não atendimento", "probabilidade_nao_atendimento_pct", "%"),
    )]


def executar(ferramenta: s.FerramentaAnalise, pedido: s.PedidoAnalise) -> Calculo:
    entrada: s.EntradaAnalise
    match ferramenta:
        case "analise_estatica":
            entrada = e = s.Estatica.model_validate(pedido.entrada)
            resultado, dados = tensoes.estatica(e)
        case "circulo_mohr":
            entrada = m = s.Mohr.model_validate(pedido.entrada)
            resultado, dados = tensoes.circulo(m)
        case "analise_fadiga":
            entrada = f = s.Fadiga.model_validate(pedido.entrada)
            resultado, dados = fadiga.calcular(f)
        case "analise_sensibilidade":
            entrada = n = s.Sensibilidade.model_validate(pedido.entrada)
            resultado, dados = sensibilidade.calcular(n)
    parametros = entrada.model_dump(exclude_none=True)
    if isinstance(entrada, s.Mohr) and entrada.estado == "plano":
        parametros = {k: v for k, v in parametros.items() if k not in {"sigma_z_MPa", "tau_xz_MPa", "tau_yz_MPa", "normal"}}
    resultado.dados = _json(dados)
    resultado.metricas = [MetricaMaquina(rotulo=n, valor=_json(v), unidade=u, casas=4)
                          for n, v, u in _metricas(ferramenta, dados)]
    if dados.get("criterios"):
        resultado.tabelas.append(TabelaMaquina(titulo="Critérios de falha", linhas=_json(dados["criterios"])))
    if dados.get("fatores"):
        resultado.tabelas.append(TabelaMaquina(titulo="Fatores de Marin", linhas=[
            {"Fator": k, "Valor": v} for k, v in dados["fatores"].items()
        ]))
    tabelas = []
    for t in resultado.tabelas:
        if t.linhas:
            colunas = list(dict.fromkeys(k for linha in t.linhas for k in linha))
            tabelas.append({"legenda": t.titulo, "cabecalhos": colunas,
                            "linhas": [[linha.get(k) for k in colunas] for linha in t.linhas], "fonte": 8})
    registro = criar_registro_tecnico(
        modulo=s.NOMES[s.TIPOS[ferramenta]], modulo_id=ferramenta, titulo=resultado.titulo,
        status=resultado.status, resumo=resultado.resumo,
        entradas=_json({**parametros, "registro_origem": pedido.origem}),
        resultados={**resultado.dados, "tabelas_memorial": tabelas},
        alertas=resultado.alertas, premissas=resultado.hipoteses, referencias=resultado.referencias,
        conclusao=resultado.resumo,
    )
    registro["capacidade_id"] = "analises." + ferramenta
    if resultado.figuras:
        registro["figura_studio"] = resultado.figuras[0][1]
        registro["figura_studio_legenda"] = resultado.figuras[0][2]
    return Calculo(resultado, registro, dados)


def _linhas(c: Calculo) -> list[dict[str, Any]]:
    return [{"Grupo": "Resultados", "Grandeza": m.rotulo, "Valor": m.valor, "Unidade": m.unidade}
            for m in c.resultado.metricas]


def word(ferramenta: s.FerramentaAnalise, c: Calculo) -> bytes:
    if ferramenta == "analise_fadiga":
        return cast(bytes, memorial_word.gerar_memorial_fadiga_word(c.dados, _linhas(c)))
    return memoriais.trecho(c.registro)


def pdf(c: Calculo) -> bytes:
    return cast(bytes, fatigue_report.gerar_memorial_fadiga_pdf(c.dados, _linhas(c)))



def csv(c: Calculo) -> bytes:
    arquivo = StringIO(newline="")
    linhas = writer(arquivo)
    linhas.writerow(["Grandeza", "Valor", "Unidade"])
    linhas.writerows((m.rotulo, m.valor, m.unidade) for m in c.resultado.metricas)
    for tabela in c.resultado.tabelas:
        colunas = list(dict.fromkeys(k for linha in tabela.linhas for k in linha))
        linhas.writerow([])
        linhas.writerow([tabela.titulo])
        linhas.writerow(colunas)
        linhas.writerows([linha.get(k) for k in colunas] for linha in tabela.linhas)
    return arquivo.getvalue().encode("utf-8-sig")
