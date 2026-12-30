"""Tradutor do CalculiX: grava a entrada, roda o programa e lê o resultado. A troca é só por arquivo.

A numeração do CalculiX começa em 1 e não sai deste arquivo.
"""

from __future__ import annotations

import os
import subprocess
import time
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from app.calculo.gbcad.malha import Inteiros, Malha, Parou, Travas, Vetor
from app.schemas.gbcad import MaterialDaPeca

#: Com mais de um núcleo, o solucionador direto do executável oficial às vezes erra calado (ver ``conferencia.py``).
UM_NUCLEO = {"OMP_NUM_THREADS": "1", "CCX_NPROC_EQUATION_SOLVER": "1", "CCX_NPROC_RESULTS": "1", "CCX_NPROC_STIFFNESS": "1"}


@dataclass(slots=True)
class Resposta:
    #: Deslocamento, em mm, e as tensões xx, yy, zz, xy, yz e zx, em MPa, de cada nó.
    u: Vetor
    s: Vetor
    #: Nós presos e a reação em cada um, em N.
    presos: Inteiros
    reacao: Vetor
    tempo_s: float


def _em_linhas(valores: Iterable[object], por_linha: int = 8) -> str:
    v = [str(x) for x in valores]
    return "".join(", ".join(v[i:i + por_linha]) + ",\n" for i in range(0, len(v), por_linha))


def _condicoes(presas: Travas) -> str:
    """Direção que cai num eixo vira apoio comum; inclinada, vira uma equação entre as três direções do nó."""
    apoios, equacoes = [], []
    for no, linhas in sorted(presas.items()):
        for linha in linhas:
            usadas = np.flatnonzero(linha)
            if len(usadas) == 1:
                apoios.append(f"{no + 1}, {usadas[0] + 1}, {usadas[0] + 1}\n")
            else:
                # O primeiro termo é o que o CalculiX elimina: tem de ser o pivô, que nenhuma outra equação do nó usa.
                pivo = next(int(c) for c in usadas if linha[c] == 1 and np.count_nonzero(linhas[:, c]) == 1)
                ordem = [pivo, *(int(c) for c in usadas if c != pivo)]
                equacoes.append(f"{len(ordem)}\n" + ", ".join(f"{no + 1}, {c + 1}, {linha[c]:.12g}" for c in ordem) + "\n")
    return ("*BOUNDARY\n" + "".join(apoios) if apoios else "") + ("*EQUATION\n" + "".join(equacoes) if equacoes else "")


def gravar(arquivo: Path, m: Malha, material: MaterialDaPeca, presas: Travas, forcas: Vetor) -> None:
    with arquivo.open("w", encoding="ascii", newline="\n") as a:
        a.write("*NODE, NSET=TODOS\n")
        a.writelines(f"{i}, {x:.10g}, {y:.10g}, {z:.10g}\n" for i, (x, y, z) in enumerate(m.nos.tolist(), 1))
        a.write("*ELEMENT, TYPE=C3D10, ELSET=PECA\n")
        a.writelines(f"{i}, {', '.join(map(str, e))}\n" for i, e in enumerate((m.tets + 1).tolist(), 1))
        a.write(f"*MATERIAL, NAME=M\n*ELASTIC\n{material.E_MPa:.10g}, {material.nu:.10g}\n*SOLID SECTION, ELSET=PECA, MATERIAL=M\n")
        a.write("*NSET, NSET=PRESOS\n" + _em_linhas(n + 1 for n in sorted(presas)))
        a.write(_condicoes(presas))
        a.write("*STEP\n*STATIC, SOLVER=SPOOLES\n*CLOAD\n")
        a.writelines(f"{i + 1}, {d + 1}, {forcas[i, d]:.12g}\n" for i, d in zip(*np.nonzero(forcas), strict=True))
        a.write("*NODE FILE\nU\n*EL FILE\nS\n*NODE PRINT, NSET=PRESOS\nRF\n*END STEP\n")


def _bloco(texto: bytes, nome: bytes, colunas: int, n: int) -> Vetor:
    """Um campo do ``.frd``: colunas fixas, com o nó em 3-13 e os valores de 12 em 12."""
    inicio = texto.rfind(b"\n -4  " + nome)
    primeira = texto.find(b"\n -1", inicio) + 1
    fim = texto.find(b"\n -3", primeira) + 1
    if inicio < 0 or not 0 < primeira < fim:
        raise Parou("resultadoIncompleto", campo=nome.decode())
    largura = texto.find(b"\n", primeira) + 1 - primeira
    if (fim - primeira) != n * largura:
        raise Parou("resultadoIncompleto", campo=nome.decode())
    linhas = np.frombuffer(texto, dtype=np.uint8, count=n * largura, offset=primeira).reshape(n, largura)

    def coluna(de: int, ate: int) -> Vetor:
        return np.ascontiguousarray(linhas[:, de:ate]).view(f"S{ate - de}").ravel().astype(np.float64)

    valores = np.full((n, colunas), np.nan)
    valores[coluna(3, 13).astype(np.int64) - 1] = np.column_stack([coluna(13 + 12 * i, 25 + 12 * i) for i in range(colunas)])
    if not np.isfinite(valores).all():
        raise Parou("resultadoIncompleto", campo=nome.decode())
    return valores


def _reacoes(arquivo: Path) -> tuple[Inteiros, Vetor]:
    linhas = [p for x in arquivo.read_text(errors="replace").splitlines() if len(p := x.split()) == 4 and p[0].isdigit()]
    return np.array([int(p[0]) - 1 for p in linhas], dtype=np.int64), np.array([[float(x) for x in p[1:]] for p in linhas]).reshape(-1, 3)


def rodar(programa: Path, pasta: Path, m: Malha, material: MaterialDaPeca, presas: Travas, forcas: Vetor) -> Resposta:
    gravar(pasta / "m.inp", m, material, presas, forcas)
    comeco = time.perf_counter()
    with (pasta / "m.log").open("w", encoding="utf-8") as registro:
        codigo = subprocess.run([str(programa), "m"], cwd=pasta, stdout=registro, stderr=subprocess.STDOUT, check=False,
                                env={**os.environ, **UM_NUCLEO, "TEMP": str(pasta), "TMP": str(pasta)}).returncode
    tempo = time.perf_counter() - comeco
    texto = (pasta / "m.log").read_text(encoding="utf-8", errors="replace")
    if codigo or "Job finished" not in texto:
        erros = [x.strip() for x in texto.splitlines() if "*ERROR" in x]
        # Sem mensagem, o programa foi encerrado: quase sempre por passar do limite de memória.
        raise Parou("calculixFalhou", detalhe=erros[0][:300]) if erros else Parou("calculixEncerrado", saida=codigo)
    campos, n = (pasta / "m.frd").read_bytes(), len(m.nos)
    presos, total = _reacoes(pasta / "m.dat")
    if set(presos.tolist()) != set(presas):
        raise Parou("resultadoIncompleto", campo="RF")
    # O CalculiX imprime a força externa total no nó: a reação e também a carga aplicada nele. A reação é o que sobra.
    return Resposta(_bloco(campos, b"DISP", 3, n), _bloco(campos, b"STRESS", 6, n), presos, total - forcas[presos], tempo)
