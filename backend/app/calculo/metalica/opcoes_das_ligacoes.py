"""As listas fechadas das ligações, bases e emendas, tiradas das mesmas constantes do núcleo que as
páginas originais usam nas caixas de escolha.

Cada ferramenta e modo recebe só as listas dos campos que ela tem. Uma lista que depende de outro
campo (o perfil conforme a forma ou a família) vai na chave ``campo:valor do outro campo``.
"""

from core import base_de_pilar as bp
from core import bolted_connection as bc
from core import bolted_joint_check as chk
from core import cantoneiras as ct
from core import contraventamento_chapa as ch
from core import contraventamento_ligacao as cl
from core import contraventamento_ufm as ufm
from core import emenda_pilar as ep
from core import ligacao_chapa_de_cabeca as lcc
from core import ligacao_contorno as lc
from core import ligacao_rigida as lr
from core import ligacoes as lg
from core import ligacoes_soldadas as ls
from core import perfil_i as pi
from core import section_catalog as sc
from core import soldas as sd

Opcoes = dict[str, list[str]]

_FAMILIAS_DE_VIGA = ("W (mesa larga)", "I duplamente simétrico", "U (canal laminado)")


def _perfis_de_viga() -> list[str]:
    return [n for n, p in sc.listar_perfis().items() if p.familia in _FAMILIAS_DE_VIGA]


def _perfis_frios() -> list[str]:
    return [*(n for n, p in sc.listar_perfis().items() if p.familia.startswith("C enrijecido")), lg.PERFIL_A_MAO]


def _parafusos() -> Opcoes:
    return {"parafuso": list(bc.PARAFUSOS), "grau": list(bc.GRAUS), "eletrodo": list(lg.ELETRODOS)}


def _apoio_da_solda() -> Opcoes:
    return {"apoio": list(ls.APOIOS), "aco_apoio": list(lg.ACOS), "perfil_apoio": ls.perfis_de_apoio(),
            "orientacao": list(ls.ORIENTACOES)}


def _ligacoes_estruturais() -> dict[str, Opcoes]:
    acos = list(lg.ACOS)
    viga = {"perfil": _perfis_de_viga(), "aco_viga": acos, "aco_apoio": acos, "apoio": list(lg.APOIOS),
            "aco_chapa": acos, **_parafusos()}
    solda = {"norma": list(sd.NORMAS), "combinacao": list(sd.COMBINACOES), "eletrodo": list(lg.ELETRODOS)}
    # As ligações parafusadas da barra e da chapa de cabeça só aceitam os aços da tabela dos parafusos.
    acos_parafusados = list(bc.ACOS)
    barra = {"peca": list(ls.PECAS), "cantoneira": list(ct.CATALOGO_CANTONEIRAS)}
    barra_parafusada = {**barra, "aco_peca": acos_parafusados, "aco_no": acos_parafusados}
    return {
        "chapa_simples": viga,
        "cantoneira_dupla": {**viga, "cantoneira": list(ct.CATALOGO_CANTONEIRAS), "aco_cantoneira": acos},
        "barra_parafusada": {**_parafusos(), **barra_parafusada},
        "chapa_cabeca": {**viga, "aco_viga": acos_parafusados, "aco_apoio": acos_parafusados,
                         "aco_chapa": acos_parafusados, "cobertura": list(lcc.COBERTURAS), "tamanho": list(lcc.TAMANHOS),
                         "arranjo_u": list(lcc.ARRANJOS_U)},
        "perfil_frio": {"perfil": _perfis_frios(), "aco_perfil": acos, "aco_chapa": acos,
                        "parafuso": list(bc.PARAFUSOS), "especificacao": list(lg.PARAFUSOS_FRIO)},
        "solda": {**solda, "metodo": list(lg.METODOS_SOLDA), "arranjo": list(lg.ARRANJOS), "aco": acos},
        "barra_soldada": {**solda, **barra, "aco_peca": acos, "aco_no": acos, **_apoio_da_solda(), "modo": list(ls.MODOS),
                          "distribuicao": list(ls.DISTRIBUICOES)},
        "chapa_apoio": {**solda, **_apoio_da_solda(), "modo": list(ls.MODOS), "tipo_solda": list(ls.TIPOS_DE_SOLDA),
                        "aco_chapa": acos},
        "contorno": {**solda, "forma": list(lc.FORMAS), "aco_perfil": acos, "aco_chapa": acos,
                     **{f"perfil:{forma}": list(lc.perfis_da_forma(forma)) for forma in lc.FORMAS}},
    }


def _projeto_parafusos() -> dict[str, Opcoes]:
    return {"estrutural": {
        "norma": list(bc.NORMAS), "designacao": sorted(bc.PARAFUSOS, key=lambda nome: bc.PARAFUSOS[nome][0]),
        "grau": list(bc.GRAUS), "aco": [*bc.ACOS, chk.ACO_INFORMADO], "superficie": list(bc.SUPERFICIES),
        "revestimento": ["galvanizado_fogo", "zinco_aluminio", "outro"], "tipo_furo": list(bc.TIPOS_DE_FURO),
        "metodo_grupo": list(chk.METODOS_DO_GRUPO),
    }}


def _rigida() -> Opcoes:
    familias = [pi.FAMILIA_W, pi.FAMILIA_I]
    return {"familia": familias, **{f"nome:{f}": pi.nomes(f) for f in familias},
            "diametro": list(lr.DIAMETROS), "grau": list(lr.GRAUS), "solda_mesa": list(lr.SOLDAS_DA_MESA),
            "eletrodo": list(lr.ELETRODOS)}


def _placa_de_base() -> Opcoes:
    return {"perfil": bp.perfis_do_pilar(), "chumbador": list(bp.TABELA_18), "aco_placa": list(bp.ACOS_DA_PLACA),
            "aco_pilar": list(bp.ACOS_DA_PLACA), "aco_chumbador": list(bp.ACOS_CHUMBADOR),
            "combinacao": list(sd.COMBINACOES), "eletrodo": list(sd.ELETRODOS), "distribuicao": list(bp.DISTRIBUICOES),
            "modo_bloco": ["pre_dimensionamento", "verificacao"]}


def opcoes_das_ligacoes() -> dict[str, dict[str, Opcoes]]:
    """As listas de cada ferramenta e modo, por cima das listas gerais do catálogo."""
    contraventamento = {"metodo": list(ch.METODOS), "caso": list(ufm.CASOS), "ajuste": list(ufm.AJUSTES),
                        "designacao_do_parafuso": list(bc.PARAFUSOS), "grau_do_parafuso": list(cl.GRAUS_DE_PARAFUSO)}
    return {
        "ligacoes_estruturais": _ligacoes_estruturais(),
        "projeto_parafusos": _projeto_parafusos(),
        "emenda_pilar": {"verificar": {
            "perfil_superior": list(ep.PERFIS), "perfil_inferior": list(ep.PERFIS), "aco_perfis": list(ep.ACOS),
            "aco_talas": list(ep.ACOS), "diametro": list(ep.DIAMETROS), "grau": list(ep.GRAUS),
            "superficie": list(ep.SUPERFICIES), "criterio_minimo": list(ep.CRITERIOS_MINIMO),
            "distribuicao": list(ep.DISTRIBUICOES),
        }},
        "ligacao_rigida": {"verificar": _rigida(), "enrijecida": _rigida()},
        "ligacao_contraventamento": {"verificar": contraventamento, "dimensionar": contraventamento},
        "placa_de_base": {"verificar": _placa_de_base(), "flexivel": _placa_de_base()},
        "estruturas_aco": {"barra": {"axial": ["Tração", "Compressão"]}},
    }
