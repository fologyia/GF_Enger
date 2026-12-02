# Derivado de tests/test_envio_ao_plano.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 6 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Cargas do esqueleto → Plano de cargas: o envio se confirma e o plano não perde nada.

Queixa de 17/11/2026 ("não está gravando no plano"): o envio gravava, mas a página recarregava
sem aviso, a troca de nomes não se explicava, T± apagadas voltavam, o plano avisava "duas vezes"
em piso + guarda-corpo e o "Editar" do plano apagava o trecho das cargas.
"""

from __future__ import annotations

from pathlib import Path


from core import plano_de_cargas as pc
from core.project_store import obter_projeto_ativo, salvar_projeto

RAIZ = Path(__file__).resolve().parent.parent

PISO = "Piso do modelo: 3,00 kN de C1; uniforme na viga de 6,00 m"
GC = "Guarda-corpo nas bordas: 0,360 kN/m × 6,00 m (B1) = 2,160 kN, uniforme"




# ------------------------------------------------------------------ núcleo
def test_piso_e_guarda_corpo_na_mesma_viga_nao_e_repeticao():
    def plano(*obs: str, inicio: tuple[float, ...] = (0.0, 0.0)) -> pc.PlanoDeCargas:
        return pc.com_acao(
            pc.PlanoDeCargas(),
            pc.nova_acao(
                "PE",
                cargas=[
                    pc.CargaDoModelo("V1", 0.5, "kN/m", "Z (vertical)", o, 1, 6.0, i)
                    for o, i in zip(obs, inicio, strict=True)
                ],
            ),
        )

    def repete(p: pc.PlanoDeCargas) -> bool:
        return any("duas vezes" in i.texto for i in pc.conferir_plano(p))

    assert not repete(plano(PISO, GC))  # origens diferentes
    assert not repete(plano(PISO, PISO, inicio=(0.0, 2.0)))  # trechos diferentes
    assert repete(plano(PISO, PISO))  # a mesma linha duas vezes continua suspeita
    assert repete(plano("", ""))








# ------------------------------------------------------------------ páginas




