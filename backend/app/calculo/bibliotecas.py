"""Fachada dos catálogos e das ferramentas de consulta do núcleo."""

import csv
from dataclasses import asdict
from io import StringIO
from math import isfinite
from typing import Any, cast

from app.schemas.bibliotecas import (
    CampoCatalogo,
    CatalogoPublico,
    CategoriaDeUnidade,
    ConversaoDeUnidade,
    DadosDeMaterial,
    ItemCatalogo,
    MaterialDoProjeto,
    PedidoDeConversao,
    ResultadoCatalogo,
    TipoCatalogo,
)
from core import (
    column_buckling,
    material_catalog,
    materials_registry,
    secao_desenhada,
    section_catalog,
    unit_converter,
)
from core.desenho_da_secao import figura_da_secao
from core.desenho_estatica import figura_das_partes

CAMPOS_PERFIL = [
    CampoCatalogo(id="nome", rotulo="Nome", obrigatorio=True),
    CampoCatalogo(id="familia", rotulo="Família", obrigatorio=True),
    CampoCatalogo(id="origem", rotulo="Origem"),
    CampoCatalogo(id="descricao", rotulo="Descrição"),
    CampoCatalogo(id="observacoes", rotulo="Observações", tipo="longo"),
    *(CampoCatalogo(id=chave, rotulo=rotulo, unidade=unidade, tipo="numero")
      for chave, rotulo, unidade in section_catalog.CAMPOS_NUMERICOS),
]

CAMPOS_MATERIAL = [
    CampoCatalogo(id="nome", rotulo="Designação", obrigatorio=True),
    CampoCatalogo(id="categoria", rotulo="Categoria", obrigatorio=True),
    CampoCatalogo(id="Sy_MPa", rotulo="Limite de escoamento Sy", unidade="MPa", tipo="numero", obrigatorio=True),
    CampoCatalogo(id="Sut_MPa", rotulo="Resistência à tração Sut", unidade="MPa", tipo="numero", obrigatorio=True),
    CampoCatalogo(id="alongamento_pct", rotulo="Alongamento", unidade="%", tipo="numero"),
    CampoCatalogo(id="origem", rotulo="Origem"),
    CampoCatalogo(id="origem_propriedades", rotulo="Fonte das propriedades"),
    CampoCatalogo(id="criterio", rotulo="Critério"),
    CampoCatalogo(id="aplicacoes", rotulo="Aplicações permitidas", tipo="lista"),
    CampoCatalogo(id="protecao", rotulo="Proteção"),
    CampoCatalogo(id="observacao", rotulo="Observações", tipo="longo"),
]

CAMPOS_RASTREABILIDADE = [
    CampoCatalogo(id=chave, rotulo=rotulo, unidade=unidade, tipo="numero")
    for chave, (rotulo, unidade) in materials_registry.PROPRIEDADES.items()
]


def catalogo(tipo: TipoCatalogo) -> CatalogoPublico:
    itens: list[ItemCatalogo] = []
    if tipo == "profiles":
        for entrada in section_catalog.listar_cadastrados().values():
            perfil = entrada.perfil
            itens.append(ItemCatalogo(
                nome=perfil.nome, grupo=perfil.familia, origem=entrada.origem,
                editavel=entrada.editavel, desenho=bool(entrada.desenho),
                dados={**asdict(perfil), "origem": entrada.origem, "observacoes": entrada.observacoes,
                       "atualizado_em": entrada.atualizado_em, "rx_mm": perfil.rx_mm, "ry_mm": perfil.ry_mm,
                       "sx_mm3": perfil.sx_mm3, "sy_mm3": perfil.sy_mm3},
            ))
        return CatalogoPublico(
            itens=itens, campos=CAMPOS_PERFIL, grupos=sorted({item.grupo for item in itens}),
        )
    for entrada in material_catalog.listar_cadastrados().values():
        itens.append(ItemCatalogo(
            nome=entrada.nome, grupo=entrada.categoria, origem=entrada.origem, editavel=entrada.editavel,
            dados={**entrada.como_dicionario(), "atualizado_em": entrada.atualizado_em,
                   "relacao_sy_sut": entrada.relacao_sy_sut},
        ))
    return CatalogoPublico(
        itens=itens, campos=CAMPOS_MATERIAL, criterios=material_catalog.criterios_carregados(),
        grupos=list(material_catalog.CATEGORIAS), aplicacoes=material_catalog.aplicacoes_disponiveis(),
        colisoes=material_catalog.colisoes_entre_catalogos(),
    )


def arquivo_catalogo(tipo: TipoCatalogo) -> bytes:
    tabela = section_catalog.catalogo_dataframe() if tipo == "profiles" else material_catalog.catalogo_dataframe()
    return cast(str, tabela.to_csv(index=False)).encode("utf-8-sig")


def desenho_de_perfil(nome: str) -> bytes:
    entrada = section_catalog.obter(nome)
    if entrada.desenho:
        analise = secao_desenhada.analisar(secao_desenhada.partes_de_lista(entrada.desenho))
        return cast(bytes, figura_das_partes(analise.partes, analise.prop).png)
    return cast(bytes, figura_da_secao(column_buckling.secao_de_perfil(entrada.perfil)).png)


def gravar_item(tipo: TipoCatalogo, dados: dict[str, Any]) -> ResultadoCatalogo:
    dados = dict(dados)
    nome = str(dados.get("nome") or "").strip()
    if len(nome) > 180:
        raise ValueError("O nome deve ter até 180 caracteres.")
    origem = str(dados.get("origem") or "").strip()
    if tipo == "profiles":
        anterior = section_catalog.listar_cadastrados().get(nome)
        if anterior and anterior.desenho:
            raise ValueError("Este perfil contém um esboço. Edite-o em Desenhar seção ou cadastre uma cópia com outro nome.")
        item = section_catalog.salvar_perfil(
            dados, origem=origem or section_catalog.ORIGEM_USUARIO,
            observacoes=str(dados.get("observacoes") or ""),
        )
        return ResultadoCatalogo(cadastrados=[item.perfil.nome], avisos=section_catalog.conferir_coerencia(item.perfil))
    item = material_catalog.salvar_material(dados, origem=origem or material_catalog.ORIGEM_USUARIO)
    return ResultadoCatalogo(cadastrados=[item.nome], avisos=material_catalog.conferir_coerencia(item))


def remover_item(tipo: TipoCatalogo, nome: str) -> None:
    if tipo == "profiles":
        if section_catalog.obter(nome).desenho:
            raise ValueError("Remova este perfil em Desenhar seção para manter a identificação do esboço.")
        section_catalog.remover_perfil(nome)
    else:
        material_catalog.remover_material(nome)


def gravar_lote(tipo: TipoCatalogo, tabela: str, origem: str) -> ResultadoCatalogo:
    try:
        dialeto = csv.Sniffer().sniff(tabela[:8192], delimiters="\t;,")
    except csv.Error:
        raise ValueError("Use uma tabela CSV ou TSV com cabeçalho e uma linha por registro.") from None
    leitor = csv.DictReader(StringIO(tabela.lstrip("\ufeff")), dialect=dialeto)
    if "nome" not in (leitor.fieldnames or []):
        raise ValueError("Inclua a coluna nome no cabeçalho.")
    boas: list[dict[str, str]] = []
    rejeitadas: list[tuple[str, str]] = []
    catalogados = section_catalog.listar_cadastrados() if tipo == "profiles" else {}
    numericas = {c.id for c in (CAMPOS_PERFIL if tipo == "profiles" else CAMPOS_MATERIAL) if c.tipo == "numero"}
    for linha in leitor:
        nome = (linha.get("nome") or "").strip()
        if None in linha or len(nome) > 180:
            rejeitadas.append((nome or str(leitor.line_num), "Verifique as colunas e o tamanho da designação."))
        elif nome in catalogados and catalogados[nome].desenho:
            rejeitadas.append((nome, "O perfil contém um esboço. Use uma nova designação."))
        else:
            boas.append({
                chave: (valor or "").replace(",", ".") if chave in numericas else (valor or "")
                for chave, valor in linha.items()
            })
    importar = section_catalog.importar_lote if tipo == "profiles" else material_catalog.importar_lote
    cadastradas, invalidas = importar(boas, origem=origem)
    return ResultadoCatalogo(cadastrados=cadastradas, rejeitados=[*rejeitadas, *invalidas])


def referencia_de_materiais() -> list[dict[str, Any]]:
    return [cast(dict[str, Any], materials_registry.material_com_avaliacao(item))
            for item in materials_registry.listar_catalogo_referencia()]


def material_rastreavel(dados: DadosDeMaterial, id_: str | None = None) -> MaterialDoProjeto:
    campos = dados.model_dump()
    material = materials_registry.criar_material_projeto(**campos)
    if id_ is not None:
        material["id"] = id_
    return MaterialDoProjeto.model_validate(material)


def categorias_de_unidade() -> list[CategoriaDeUnidade]:
    return [
        CategoriaDeUnidade(id=chave, unidades=unit_converter.listar_unidades(chave),
                           padrao=unit_converter.PARES_PADRAO[chave])
        for chave in unit_converter.listar_categorias()
    ]


def conversao(pedido: PedidoDeConversao) -> ConversaoDeUnidade:
    valores = unit_converter.conversoes_da_categoria(pedido.valor, pedido.categoria, pedido.origem)
    resultado = unit_converter.converter(pedido.valor, pedido.categoria, pedido.origem, pedido.destino)
    if not isfinite(resultado) or not all(isfinite(valor) for _, valor in valores):
        raise ValueError("O valor convertido precisa ser finito.")
    return ConversaoDeUnidade(resultado=resultado, equivalencias=valores)


def opcoes_de_material() -> list[str]:
    return list(materials_registry.TIPOS_ORIGEM)
