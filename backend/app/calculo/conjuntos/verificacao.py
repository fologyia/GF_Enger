"""Do conjunto ao Montador: os esforços de uma peça ou de uma ligação viram uma conta preenchida.

Cada opção usa um modelo do Montador e troca só as letras que o conjunto conhece (M, V, N, L ou a força
no pino); o resto (material, coeficiente, medidas) fica com o padrão do modelo para o usuário ajustar.
"""

from __future__ import annotations

import math

from app.calculo.estrutura import preparar, resolver
from app.schemas import portico as p


def _br(valor: float) -> str:
    """Número com 3 algarismos e vírgula decimal, como na tela."""
    return f"{valor:.3g}".replace(".", ",")


def _modelo(
    nome: str, trocas: dict[str, float], rotulo: str, explicacao: str
) -> p.VerificacaoNoMontador | None:
    from core.montador_modelos import POR_NOME

    modelo = POR_NOME.get(nome)
    if modelo is None:
        return None
    valores = {k: float(v) for k, v in dict(modelo.valores).items()}
    valores.update(trocas)
    return p.VerificacaoNoMontador(
        modelo=nome, rotulo=rotulo, explicacao=explicacao, valores=valores, alvo=str(modelo.alvo)
    )


def opcoes(pedido: p.PedidoDeVerificacao) -> list[p.VerificacaoNoMontador]:
    resultado = resolver(pedido.portico)
    pedido = pedido.model_copy(update={"portico": preparar(pedido.portico)[0]})
    caso = next((c for c in resultado.casos if c.caso == pedido.caso), None)
    if caso is None:
        raise ValueError("Resolva o conjunto antes de verificar: " + resultado.estado + ".")
    saidas: list[p.VerificacaoNoMontador | None] = []
    if pedido.peca:
        r = next((x for x in caso.pecas if x.peca == pedido.peca), None)
        if r is None:
            raise ValueError(f"A peça {pedido.peca} não está no conjunto.")
        m, v = abs(r.M_max), abs(r.V_max)
        saidas += [
            _modelo(
                "Base conhecida: achar a altura",
                {"M_x": m, "V_y": v},
                "Barra retangular: achar a altura",
                f"M = {_br(m / 1e6)} kN·m e V = {_br(v / 1e3)} kN da peça; escolha a largura b e o material.",
            ),
            _modelo(
                "Eixo com flexão e torção",
                {"M_x": m, "T": 0.0},
                "Barra redonda (eixo): achar o diâmetro",
                f"M = {_br(m / 1e6)} kN·m da peça, sem torção.",
            ),
        ]
        compressao = min((pt.N for pt in r.pontos), default=0.0)
        if compressao < 0:
            saidas.append(
                _modelo(
                    "Coluna em compressão",
                    {"N": -compressao, "L": r.comprimento},
                    "Coluna: flambagem",
                    f"N = {_br(-compressao / 1e3)} kN de compressão em L = {_br(r.comprimento)} mm.",
                )
            )
    if pedido.no:
        forcas = [f for x in caso.pecas for f in x.forcas_nas_ligacoes if f.no == pedido.no]
        reacoes = [rc for rc in caso.reacoes if rc.no == pedido.no]
        # Força que o pino transmite: a maior entre as que ele faz sobre cada peça (e a reação do apoio)
        candidatas = [math.hypot(f.fx, f.fy) for f in forcas] + [
            math.hypot(rc.rx, rc.ry) for rc in reacoes
        ]
        if not candidatas:
            raise ValueError(f"O nó {pedido.no} não liga nada.")
        forca = max(candidatas)
        saidas += [
            _modelo(
                "Pino: diâmetro mínimo",
                {"F_lig": forca},
                "Pino da ligação: diâmetro mínimo",
                f"F = {_br(forca / 1e3)} kN, a maior força que passa pelo nó {pedido.no}.",
            ),
            _modelo(
                "Chapa com furo: espessura mínima",
                {"F_lig": forca},
                "Chapa furada da ligação: espessura",
                f"F = {_br(forca / 1e3)} kN no furo do nó {pedido.no}.",
            ),
        ]
    return [s for s in saidas if s is not None]
