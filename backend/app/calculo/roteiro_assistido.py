"""Adapta as etapas e as entradas do Assistente do original aos documentos do Studio."""

from dataclasses import asdict
from math import isfinite

from app.schemas.bibliotecas import (
    CampoDoAssistente,
    OpcoesDoAssistente,
    PedidoDeRoteiro,
    RotaDoAssistente,
    RoteiroDoAssistente,
)
from core import elementos_catalogo, unit_converter
from core import project_assistant as assistente

CHECKLIST = (
    "Diagrama de corpo livre", "Geometria e ponto crítico", "Material confirmado",
    "Casos de carga", "Fator ou critério de projeto", "Norma aplicável",
)
REGIMES = ("Estático", "Variável/cíclico", "Ainda não sei")

_TENSAO = "Tensão e pressão"
_FORCA = "Força"
_MOMENTO = "Momento e torque"
_TENSOR = tuple((chave, rotulo, _TENSAO, "MPa", 0.) for chave, rotulo in (
    ("sigma_x", "σx"), ("sigma_y", "σy"), ("tau_xy", "τxy"),
))

CAMPOS: dict[str, tuple[tuple[str, str, str, str, str | float], ...]] = {
    "estatica": _TENSOR,
    "mohr": _TENSOR,
    "fadiga": (("minima", "σmín", _TENSAO, "MPa", 0.), ("maxima", "σmáx", _TENSAO, "MPa", 100.)),
    "parafusos": (
        ("rosca", "Rosca", "", "", "M10"), ("numero", "Parafusos", "", "", 4.),
        ("axial", "P", _FORCA, "kN", 0.), ("cortante", "V", _FORCA, "kN", 0.),
        ("momento", "M", _MOMENTO, "N·m", 0.), ("torque", "T", _MOMENTO, "N·m", 0.),
    ),
    "aco": (
        ("nd", "Nd", _FORCA, "kN", 0.), ("vd", "Vd", _FORCA, "kN", 0.),
        ("momento", "Mdx", _MOMENTO, "kN·m", 0.), ("comprimento", "L", "Comprimento", "m", 3.),
    ),
    "cargas": (("modelo", "Modelo inicial", "", "", elementos_catalogo.CASO_PADRAO),),
}


def opcoes() -> OpcoesDoAssistente:
    return OpcoesDoAssistente(
        objetivos=assistente.OBJETIVOS, dados_disponiveis=assistente.DADOS_DISPONIVEIS,
        componentes=assistente.COMPONENTES, regimes=list(REGIMES), checklist=list(CHECKLIST),
    )


def _normalizar(pedido: PedidoDeRoteiro, campo: CampoDoAssistente) -> float | str:
    valor = pedido.valores.get(campo.id, campo.padrao)
    if isinstance(campo.padrao, str):
        if not isinstance(valor, str) or not valor or len(valor) > 100:
            raise ValueError(f"Informe {campo.rotulo}.")
        if campo.id == "modelo":
            return str(elementos_catalogo.resolver(valor))
        return valor
    numero = float(valor)
    if campo.categoria:
        unidade = str(pedido.valores.get(f"{campo.id}_unidade", campo.unidade))
        numero = unit_converter.converter(numero, campo.categoria, unidade, campo.unidade)
    if not isfinite(numero):
        raise ValueError(f"{campo.rotulo} precisa ser finito.")
    if campo.id == "numero" and not (1 <= numero <= 1000 and numero.is_integer()):
        raise ValueError("Informe um número inteiro de parafusos entre 1 e 1000.")
    return numero


def avaliar(pedido: PedidoDeRoteiro) -> RoteiroDoAssistente:
    argumentos = (pedido.objetivo, pedido.dados_disponiveis, pedido.componente)
    rota = assistente.recomendar_rota(*argumentos)
    campos = [
        CampoDoAssistente(
            id=chave, rotulo=rotulo, categoria=categoria, unidade=unidade, padrao=padrao,
            opcoes=[(id_, elementos_catalogo.rotulo_do_modelo(id_)) for id_ in elementos_catalogo.CASOS]
            if chave == "modelo" else [],
        )
        for chave, rotulo, categoria, unidade, padrao in CAMPOS.get(rota.chave, ())
    ]
    normalizados = {campo.id: _normalizar(pedido, campo) for campo in campos}
    if rota.chave == "aco":
        normalizados = {chave: abs(float(valor)) for chave, valor in normalizados.items()}
    resumo = {
        f"{c.rotulo} ({c.unidade})" if c.unidade else c.rotulo: normalizados[c.id] for c in campos
    }
    if rota.chave == "fadiga":
        minimo, maximo = float(normalizados["minima"]), float(normalizados["maxima"])
        media, alternada = assistente.calcular_tensoes_ciclo(minimo, maximo)
        if not isfinite(media) or not isfinite(alternada):
            raise ValueError("As tensões calculadas precisam ser finitas.")
        normalizados.update(media=media, alternada=alternada, media_aplicada=max(0., media))
        resumo.update({"σm (MPa)": media, "σa (MPa)": alternada, "σm aplicada (MPa)": max(0., media)})
    return RoteiroDoAssistente(
        rota=RotaDoAssistente.model_validate(asdict(rota)),
        sequencia=[RotaDoAssistente.model_validate(asdict(assistente.ROTAS[chave]))
                   for chave in assistente.sequencia_recomendada(*argumentos)],
        campos=campos, normalizados=normalizados, resumo=resumo,
    )
