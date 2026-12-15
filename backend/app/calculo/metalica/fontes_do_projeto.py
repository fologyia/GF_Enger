"""Vínculos de contraventamento e aberturas com dados revisáveis do projeto."""

from collections.abc import Mapping
from dataclasses import asdict, replace
from math import dist, isclose
from typing import Any, Literal, cast

from pydantic import BaseModel, TypeAdapter

from app.calculo import cargas
from app.schemas.verificacoes_metalicas import Repasse
from core import (
    aberturas_alma as ab,
)
from core import (
    base_tecnica as bt,
)
from core import (
    contraventamento_plataforma as cp,
)
from core import (
    contraventamento_vento_barras as cvb,
)
from core import (
    esforcos_modelo as em,
)
from core import (
    guarda_corpo_do_modelo as gm,
)
from core import (
    leitura_do_modelo as ld,
)
from core import (
    load_combinations as comb,
)
from core import (
    plano_de_cargas as pc,
)
from core import (
    robot,
)
from core import (
    robot_integracao as ri,
)
from core import (
    vento_por_barras as vpb,
)

ABERTURAS = "aberturas_alma"
CONTRAVENTAMENTO = "contraventamento_estrutura"
VINCULADAS = {ABERTURAS, CONTRAVENTAMENTO}


class VentoDoModelo(BaseModel):
    eixo_vertical: Literal["Y", "Z"] | None = None
    diagonais: bool = True
    protecao: bool = True
    cota_do_terreno_m: float | None = None


def repasses(ferramenta: str, projeto: Mapping[str, Any]) -> list[Repasse]:
    if ferramenta == CONTRAVENTAMENTO:
        base = bt.base_do_projeto(projeto)
        estrutura = projeto.get("cargas_do_esqueleto", {})
        tem_modelo = bool(estrutura.get("modelo") or ld.geometria_do_projeto(projeto).corpos)
        return [Repasse(chave=chave, titulo=titulo, campos={}) for chave, titulo, disponivel in (
            ("base", "steel.sourceDesignBasis", base is not None),
            ("esqueleto", "steel.sourceSkeletonWind", tem_modelo),
            ("base-esqueleto", "steel.sourceDesignBasisAndWind", base is not None and tem_modelo),
        ) if disponivel]

    modelo = robot.modelo_do_projeto(projeto)
    if not modelo:
        return []
    dados = robot.dados_do_modelo(modelo)
    return [
        Repasse(
            chave=f"{barra}/{no}/{estado}",
            titulo=f"Robot · {barra} · {ficha['secao']} · {estado} · x = 0 → nó {no}",
            campos={}, motivo=motivo,
        )
        for barra, ficha in modelo["barras"].items()
        for motivo in ["" if dados.membros[barra].eixo_forte in (em.EIXO_M1, em.EIXO_M2)
                       else "Confirme o eixo forte da barra em Enviar do Robot."]
        for no in ficha["nos"]
        for estado in comb.COMBINACOES_ULTIMAS
    ]


def _aberturas(
    projeto: Mapping[str, Any], chave: str, dados: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    if dados.get("confirmar_viga_robot") is not True:
        raise ValueError("Confirme que a barra é biapoiada e tem aberturas sem reforço e flexão no plano da alma.")
    barra, apoio, estado = chave.split("/", 2)
    modelo = robot.modelo_do_projeto(projeto)
    configuracao = robot.dados_do_modelo(modelo)
    n1, n2 = modelo["barras"][barra]["nos"]
    comprimento = 1000 * dist(modelo["nos"][str(n1)], modelo["nos"][str(n2)])
    entrada = TypeAdapter(ab.EntradaAberturas).validate_python(dados)
    if not isclose(entrada.L, comprimento, abs_tol=0.5):
        raise ValueError(f"Use L = {comprimento:.2f} mm para a barra {barra}.")
    if erros := ab.validar(replace(entrada, esforcos=None)):
        raise ValueError("\n".join(erros))
    iv, im = (2, 3) if configuracao.membros[barra].eixo_forte == em.EIXO_M1 else (1, 4)
    nomes, por_ponto = ri.solicitacoes_da_barra(modelo, configuracao, pc.plano_do_projeto(projeto), barra, estado)

    def linhas_na_posicao(rotulo: str) -> list[Any]:
        return [linha for ponto, linhas in por_ponto.items() if ponto.split(" (")[0] == rotulo for linha in linhas]

    centros = []
    for abertura in entrada.aberturas:
        x = abertura.x / comprimento
        posicao = robot._posicao(x if apoio == str(n1) else 1 - x, robot.POSICOES[0], robot.Unidades(), comprimento)
        rotulo = robot._rotulo_ponto((posicao, ""))
        linhas = linhas_na_posicao(rotulo)
        if not linhas or {s.combinacao for s in linhas} != set(nomes):
            raise ValueError(f"Inclua {abertura.nome}, {rotulo}, nas combinações exportadas.")
        centros.append(linhas)
    todos = [linha for linhas in por_ponto.values() for linha in linhas]
    apoios = [*linhas_na_posicao("x/L = 0"), *linhas_na_posicao("x/L = 1")]
    if not apoios:
        raise ValueError("Inclua as posições dos apoios nas combinações exportadas.")
    esforcos = ab.EsforcosImportados(
        tuple(tuple(ab.EsforcoNaAbertura(f"{s.combinacao} · {s.posicao}", s.vetor[im], s.vetor[iv])
                    for s in linhas) for linhas in centros),
        max(abs(s.vetor[im]) for s in todos), max(abs(s.vetor[iv]) for s in todos),
        max(abs(s.vetor[iv]) for s in apoios),
    )
    origem = ri.fonte(projeto, barra=barra, no=int(apoio), linhas=[s for linhas in centros for s in linhas])
    return {**dados, "esforcos": asdict(esforcos)}, origem


def _contraventamento(projeto: Mapping[str, Any], chave: str, dados: dict[str, Any]) -> dict[str, Any]:
    entrada = TypeAdapter(cp.EntradaContraventamento).validate_python(dados)
    if chave in {"base", "base-esqueleto"}:
        base = bt.base_do_projeto(projeto)
        entrada = replace(
            entrada, vento=replace(entrada.vento, **cargas._na_base({}, base)),
            cargas=replace(entrada.cargas, sobrecarga_kN_m2=base.sobrecarga_kN_m2),
            criterio_anglo=base.anglo, tipo_de_estrutura=base.tipo_de_estrutura,
        )
    if chave in {"esqueleto", "base-esqueleto"}:
        estrutura = projeto.get("cargas_do_esqueleto", {})
        g = ld.de_dicionario(estrutura["modelo"]) if estrutura.get("modelo") else ld.geometria_do_projeto(projeto)
        opcoes = VentoDoModelo.model_validate(dados.get("opcoes_vento_modelo", {}))
        eixo_gravado = estrutura.get("eixo_vertical")
        eixo = opcoes.eixo_vertical or (eixo_gravado if eixo_gravado in ("Y", "Z") else "Y")
        guardas = []
        if entrada.guarda_corpo:
            escolha, _, trechos = cargas._guardas(g, eixo, estrutura.get("guarda_do_modelo", {}))
            guardas = gm.elementos_ao_vento(trechos, eixo, altura_m=escolha.altura_m, phi=escolha.phi)
        pedido = cvb.entrada_pelo_esqueleto(
            g, eixo, entrada.vento, cotas_m=entrada.cotas_m, equipamentos=entrada.equipamentos, guarda_corpos=guardas,
            direcoes=vpb.DIRECOES_COM_DIAGONAIS if opcoes.diagonais else vpb.DIRECOES_PERPENDICULARES,
            protecao=opcoes.protecao, cota_do_terreno_m=opcoes.cota_do_terreno_m,
        )
        if erros := vpb.validar_entrada(pedido):
            raise ValueError("\n".join(erros))
        vento = cvb.vento_nos_niveis(vpb.calcular(pedido), entrada.cotas_m, eixo_vertical=eixo, arquivo=g.arquivo)
        entrada = replace(entrada, vento_do_esqueleto=vento)
    return asdict(entrada)


def registrar(registro: Mapping[str, Any], origem: Mapping[str, Any]) -> dict[str, Any]:
    """O registro com a remessa do Robot de onde vieram os esforços (``robot_integracao``)."""
    return cast(dict[str, Any], ri.registrar(registro, origem))


def aplicar(
    ferramenta: str, projeto: Mapping[str, Any], chave: str, dados: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    if ferramenta == ABERTURAS:
        return _aberturas(projeto, chave, dados)
    return _contraventamento(projeto, chave, dados), {}
