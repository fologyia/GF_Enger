"""Contenção lateral (EM-010): a página ``app_pages/contencao_lateral.py`` no molde padrão."""

from typing import Any

from app.calculo.metalica import padrao
from core import contencao_lateral as cl
from core import desenho_contencao_lateral as desenho
from core import perfil_i as pi
from core.verificacao_modulo import com_desenhos

TIPO = "lateral_restraint"


def _opcoes() -> dict[str, list[str]]:
    return {
        "caso": list(cl.CASOS), "familia": list(pi.FAMILIAS), "trabalho": list(cl.TRABALHOS),
        "aco_br": list(pi.ACOS), "beta_tipo": list(cl.BETAS),
        **{f"perfil:{f}": pi.nomes(f) for f in pi.FAMILIAS if f != pi.FAMILIA_SOLDADO},
    }


def _normalizar(e: cl.EntradaContencao) -> cl.EntradaContencao:
    """O que a página monta com os campos: os que ela não mostra no caso escolhido ficam no
    padrão (``P``), mesmo que a sessão guarde outro valor; a bitola fora da lista da família é
    a primeira (o ``escolha`` da página)."""
    P = cl.EntradaContencao()
    m: dict[str, Any] = {}
    if e.familia == pi.FAMILIA_SOLDADO:
        m["perfil"] = P.perfil
    else:
        m.update(d=P.d, bf=P.bf, tf=P.tf, tw=P.tw)
        lista = pi.nomes(e.familia) if e.familia in pi.FAMILIAS else []
        if lista and e.perfil not in lista:
            m["perfil"] = P.perfil if P.perfil in lista else lista[0]
    pilar = e.caso == cl.PILAR
    torcao = e.caso in (cl.VIGA_TORCAO, cl.VIGA_TORCAO_CONTINUA)
    m["M_Sd" if pilar else "N_Sd"] = P.M_Sd if pilar else P.N_Sd
    if e.caso in (cl.VIGA_TORCAO_CONTINUA, cl.VIGA_TRANSLACAO):
        m["n"] = P.n
    if e.caso != cl.VIGA_TRANSLACAO:
        m["curvatura_reversa"] = P.curvatura_reversa
    if not torcao:
        m.update(L_vao=P.L_vao, Cb=P.Cb)
    if e.caso != cl.VIGA_TORCAO:
        m.update(t_st=P.t_st, b_st=P.b_st, par_de_enrijecedores=P.par_de_enrijecedores)
    if torcao:
        m.update(trabalho=P.trabalho, A_br=P.A_br, r_br=P.r_br, L_br=P.L_br, angulo=P.angulo, aco_br=P.aco_br,
                 k_ligacao=P.k_ligacao, gama_a1=P.gama_a1)
        beta_tipo = e.beta_tipo if e.caso == cl.VIGA_TORCAO else P.beta_tipo
        m["beta_tipo"] = beta_tipo
        if e.caso == cl.VIGA_TORCAO_CONTINUA or beta_tipo == cl.BETA_INFORMADO:
            m.update(I_transversal=P.I_transversal, S_transversal=P.S_transversal)
        else:
            m["beta"] = P.beta
    else:
        m.update(beta_tipo=P.beta_tipo, beta=P.beta, I_transversal=P.I_transversal, S_transversal=P.S_transversal,
                 M_Rd_ligacao=P.M_Rd_ligacao)
    return cl.com(e, **m)


def _conta(e: cl.EntradaContencao) -> padrao.Conta:
    erros = cl.validar(e)
    if erros:
        return padrao.Conta(erros=erros)
    r = cl.calcular(e)
    esquema = desenho.esquema(e)
    return padrao.Conta(grupos=r.grupos, avisos=r.avisos, desenhos=[esquema],
                        registro=com_desenhos(cl.registro(r), [esquema]))


FERRAMENTA = padrao.registrar_ferramenta(padrao.Ferramenta(
    ferramenta="contencao_lateral", tipo=TIPO, nome="Contenção lateral", entrada=cl.EntradaContencao,
    conta=_conta, opcoes=_opcoes, capacidade="metalica.contencao_lateral", arquivo="memorial_contencao_lateral",
    normalizar=_normalizar,
))


def conta(dados: dict[str, Any]) -> padrao.Conta:
    return _conta(padrao.entrada(FERRAMENTA, dados))
