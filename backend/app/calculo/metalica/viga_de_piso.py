"""Vigas de piso (EM-001): a página original sem a tela, sobre o motor ``core.viga_de_piso``.

Procedência: ``app_pages/viga_de_piso.py`` do commit 7d2e5b2 de ``fologyia/engenering``. Daqui
saem as listas que a página oferece, os valores iniciais (com a base técnica do projeto) e as
regras dos interruptores: o campo que a página esconde não entra na conta, como lá. A conta, a
figura, a tabela, o CSV e o registro técnico são do núcleo, sem mudança.
"""

import math
from collections.abc import Mapping
from dataclasses import asdict
from typing import Any, cast

from app.calculo.capacidades import REGISTRO
from app.schemas import metalica as s
from core import base_tecnica as bt
from core import cena_3d as c3
from core import column_buckling as cbk
from core import section_catalog as sc
from core import viga_de_piso as vp
from core.contraventamento_barras import ACOS
from core.technical_records import normalizar_registro_tecnico
from core.verificacao import csv_verificacoes

CAPACIDADE = "metalica.viga_de_piso"

# app_pages/viga_de_piso.py, linhas 33-39: as famílias que a página oferece.
FAMILIAS_DE_VIGA = (
    "W (mesa larga)",
    "U (canal laminado)",
    "I duplamente simétrico",
    "HP (perfil de estaca)",
)
ACO_PADRAO = "ASTM A572 Gr 50"
NORMA_PADRAO = "NBR8800_2024"


def _numero(valor: float | None) -> s.Numero:
    """Como a tabela do original: sem número, "—"; infinito, "∞" (o JSON não leva infinito)."""
    if valor is None or math.isnan(valor):
        return None
    if math.isinf(valor):
        return "∞" if valor > 0 else "−∞"
    return valor


def perfis() -> list[s.PerfilDaLista]:
    return [
        s.PerfilDaLista(nome=nome, familia=p.familia, massa_kg_m=p.massa_kg_m)
        for nome, p in sc.listar_perfis().items() if p.familia in FAMILIAS_DE_VIGA
    ]


def padrao(base: Mapping[str, Any] | None = None) -> s.EntradaDaVigaDePiso:
    """Os valores iniciais da página: a sobrecarga e o critério Anglo vêm da base técnica."""
    b = bt.de_dicionario(base)
    return s.EntradaDaVigaDePiso(
        perfil=vp.EntradaVigaDePiso().perfil, aco=ACO_PADRAO, tipo=vp.TIPOS[0], norma=NORMA_PADRAO,
        uso_vibracao=next(iter(vp.USOS_VIBRACAO)),
        sc_kN_m2=float(b.sobrecarga_kN_m2) if b else 5.0, anglo=bool(b and b.anglo),
    )


def catalogo() -> s.CatalogoDaVigaDePiso:
    return s.CatalogoDaVigaDePiso(
        perfis=perfis(), acos=list(ACOS), tipos=list(vp.TIPOS),
        normas=[s.NormaDeCalculo(valor=n, rotulo=cbk.NORMAS_ROTULOS.get(n, n)) for n in cbk.NORMAS],
        usos=[
            s.UsoDoPiso(uso=uso, frequencia_minima_Hz=f, flecha_maxima_mm=limite, item=item)
            for uso, (f, limite, item) in vp.USOS_VIBRACAO.items()
        ],
        padrao=padrao(),
    )


def base_do_projeto(base: Mapping[str, Any] | None, versao: int) -> s.LegendaDaBase | None:
    """A legenda da base técnica (``components/base_tecnica_ui.legenda_da_base`` do original)."""
    b = bt.de_dicionario(base)
    if b is None:
        return None
    return s.LegendaDaBase(
        versao=versao, cliente=b.rotulo_cliente, vento=bt.texto_do_vento(b), avisos=bt.avisos(b),
        sobrecarga_kN_m2=b.sobrecarga_kN_m2, anglo=b.anglo,
    )


def entrada_do_motor(e: s.EntradaDaVigaDePiso) -> vp.EntradaVigaDePiso:
    """A entrada que a página monta (linhas 97-109, 167-199 e 248-267).

    O espaçamento dos pontos travados só vale com a mesa travada pela grade; o comprimento de
    apoio, com a viga apoiada pela mesa; a base do equipamento e a mesa sem giro, com equipamento.
    """
    lb = e.lb_m if e.travada else None
    comprimento_apoio = e.comprimento_apoio_mm if e.apoio_na_mesa else 100.0
    base_equipamento, sem_giro = 150.0, False
    if e.concentrada_kN > 0:
        base_equipamento, sem_giro = e.base_equipamento_mm, e.mesa_travada_contra_giro
    return vp.EntradaVigaDePiso(
        perfil=e.perfil,
        aco=e.aco,
        vao_m=float(e.vao_m),
        largura_influencia_m=float(e.largura_influencia_m),
        lb_m=float(lb) if lb else None,
        pe_kN_m2=float(e.pe_kN_m2),
        sc_kN_m2=float(e.sc_kN_m2),
        linear_extra_kN_m=float(e.linear_extra_kN_m),
        concentrada_kN=float(e.concentrada_kN),
        tipo=e.tipo,
        norma=e.norma,
        anglo=e.anglo,
        uso_vibracao=e.uso_vibracao,
        flecha_apoio_mm=float(e.flecha_apoio_mm),
        apoio_na_mesa=bool(e.apoio_na_mesa),
        comprimento_apoio_mm=float(comprimento_apoio),
        base_equipamento_mm=float(base_equipamento),
        mesa_travada_contra_giro=bool(sem_giro),
    )


def _fora_dos_campos(e: vp.EntradaVigaDePiso) -> list[str]:
    """Os limites que os campos da página impõem (``st.number_input``) e o motor não confere."""
    erros = [
        f"{nome} não pode passar de {limite}."
        for nome, valor, maximo, limite in (
            ("A carga do piso", e.pe_kN_m2, 50.0, "50 kN/m²"),
            ("A sobrecarga", e.sc_kN_m2, 100.0, "100 kN/m²"),
            ("A carga linear extra", e.linear_extra_kN_m, 100.0, "100 kN/m"),
            ("A carga concentrada", e.concentrada_kN, 1000.0, "1000 kN"),
        )
        if valor > maximo
    ]
    if e.apoio_na_mesa and not 1.0 <= e.comprimento_apoio_mm <= 2000.0:
        erros.append("O comprimento de apoio precisa estar entre 1 e 2000 mm.")
    if e.concentrada_kN > 0 and not 1.0 <= e.base_equipamento_mm <= 5000.0:
        erros.append("A base do equipamento precisa estar entre 1 e 5000 mm.")
    if e.norma not in cbk.NORMAS:
        erros.append(f"Norma desconhecida: {e.norma!r}.")
    return erros


def _validada(e: s.EntradaDaVigaDePiso) -> vp.EntradaVigaDePiso:
    """A entrada da conta; os erros, um por linha, como a página os mostra (um ``st.error`` cada)."""
    entrada = entrada_do_motor(e)
    if erros := vp.validar(entrada) + _fora_dos_campos(entrada):
        raise ValueError("\n".join(erros))
    return entrada


def _linha(v: Any) -> s.LinhaDeVerificacao:
    return s.LinhaDeVerificacao(
        nome=v.nome, solicitante=_numero(v.solicitante), resistente=_numero(v.resistente),
        unidade=v.unidade, referencia=v.referencia, formula=v.formula, status=v.status,
        aproveitamento=_numero(v.aproveitamento), tipo=v.tipo, obrigatoria=v.obrigatoria,
    )


def calcular(e: s.EntradaDaVigaDePiso) -> s.ResultadoDaVigaDePiso:
    entrada = _validada(e)
    r = vp.calcular(entrada)
    leve = vp.perfil_mais_leve(entrada)
    return s.ResultadoDaVigaDePiso(
        status=r.status,
        aproveitamento_maximo=r.aproveitamento_maximo,
        peso_proprio_kN_m=r.peso_proprio_kN_m,
        cargas_kN_m=dict(r.cargas_kN_m),
        momento_sd_kNm=r.momento_sd_kNm,
        momento_rd_kNm=r.momento_rd_kNm,
        cortante_sd_kN=r.cortante_sd_kN,
        cortante_rd_kN=r.cortante_rd_kN,
        combinacao_momento=r.combinacao_momento,
        combinacao_cortante=r.combinacao_cortante,
        cb=r.cb,
        lb_m=r.lb_m,
        flecha_mm=r.flecha_mm,
        vao_por_flecha=_numero(entrada.vao_m * 1000 / r.flecha_mm if r.flecha_mm else math.inf),
        flecha_sobrecarga_mm=r.flecha_sobrecarga_mm,
        reacao_caracteristica_kN=r.reacao_caracteristica_kN,
        reacao_calculo_kN=r.reacao_calculo_kN,
        reacao_minima_ligacao_kN=r.reacao_minima_ligacao_kN,
        frequencia_Hz=_numero(r.frequencia_Hz),
        flecha_vibracao_mm=r.flecha_vibracao_mm,
        frequencia_piso_Hz=_numero(r.frequencia_piso_Hz),
        verificacoes=[_linha(v) for v in r.verificacoes],
        desenho=c3.desenho_para_dicionario(vp.esquema_da_viga(r)),
        mais_leve=None if leve is None else s.PerfilMaisLeve(
            perfil=leve[0], massa_kg_m=sc.obter_perfil(leve[0]).massa_kg_m,
            aproveitamento_maximo=leve[1].aproveitamento_maximo, status=leve[1].status,
        ),
    )


def resumo(e: s.EntradaDaVigaDePiso, r: s.ResultadoDaVigaDePiso) -> s.ResumoDaVigaDePiso:
    return s.ResumoDaVigaDePiso(perfil=e.perfil, vao_m=e.vao_m, status=r.status, aproveitamento_maximo=r.aproveitamento_maximo)


def csv(e: s.EntradaDaVigaDePiso) -> bytes:
    """O botão "Verificações (CSV)" da página: UTF-8 com BOM, as oito colunas."""
    return cast(bytes, csv_verificacoes(list(vp.calcular(_validada(e)).verificacoes)))


def registrar(dados: Mapping[str, Any]) -> dict[str, Any]:
    """O registro técnico do original (``vp.registro_viga``), com a capacidade que fez a conta."""
    r = vp.calcular(_validada(s.EntradaDaVigaDePiso.model_validate(dados)))
    registro = vp.registro_viga(r)
    capacidade = REGISTRO[CAPACIDADE]
    registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))


def entrada_em_dicionario(e: vp.EntradaVigaDePiso) -> dict[str, Any]:
    """A entrada do motor como o original a guarda (para comparar com o oráculo)."""
    return asdict(e)
