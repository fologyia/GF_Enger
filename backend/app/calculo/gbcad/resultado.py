"""O resultado da simulação num formato só, com versão, e a porta dele para a Bancada da Análise de peças.

O arquivo é um NPZ sem objetos do Python: um cabeçalho em JSON e os valores por nó, em mm, N e MPa. A Bancada o lê como lê os
arquivos do SolidWorks, e daí em diante as verificações, o 3D e o memorial são os mesmos.
"""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from typing import Any

import numpy as np

from app.calculo.fea.leitura import ROTULOS, UNIDADES, ArquivoIlegivel, DadosDoEstudo, Lido, Tabela
from app.calculo.gbcad.calculix import Resposta
from app.calculo.gbcad.malha import Inteiros, Malha, Vetor
from app.schemas import gbcad as g
from app.schemas import resultados_fea as s

FORMATO = "gbcad/resultado/v1"
TENSOES = ("tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_tyz", "tensao_txz")
DESLOCAMENTOS = ("ux", "uy", "uz")


def mises(t: Vetor) -> Vetor:
    x, y, z, xy, yz, zx = t.T
    return np.asarray(np.sqrt(((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 3 * (xy**2 + yz**2 + zx**2)), dtype=np.float64)


def principais(t: Vetor) -> Vetor:
    """P1, P2 e P3, da maior para a menor."""
    x, y, z, xy, yz, zx = t.T
    matrizes = np.stack([np.stack([x, xy, zx], -1), np.stack([xy, y, yz], -1), np.stack([zx, yz, z], -1)], -2)
    return np.asarray(np.linalg.eigvalsh(matrizes)[:, ::-1], dtype=np.float64)


def nos_guardados(m: Malha, vm: Vetor) -> Inteiros:
    """Todos os nós da casca e, de dentro, os de maior tensão: o pico nunca fica de fora, e a casca segue sendo a maioria."""
    casca = np.unique(m.triangulos)
    dentro = np.setdiff1d(np.arange(len(m.nos)), casca)
    return np.sort(np.concatenate([casca, dentro[np.argsort(-vm[dentro])[: len(casca) // 3]]]))


def gravar(m: Malha, r: Resposta, cabecalho: dict[str, Any]) -> bytes:
    guardados = nos_guardados(m, mises(r.s))
    saida = io.BytesIO()
    np.savez_compressed(
        saida, cabecalho=np.frombuffer(json.dumps({"formato": FORMATO, **cabecalho}, ensure_ascii=False).encode(), dtype=np.uint8),
        ids=(guardados + 1).astype("<u4"), xyz=m.nos[guardados].astype("<f8"), u=r.u[guardados].astype("<f8"), s=r.s[guardados].astype("<f4"),
        presos=(r.presos + 1).astype("<u4"), presos_xyz=m.nos[r.presos].astype("<f8"), reacao=r.reacao.astype("<f8"))
    return saida.getvalue()


def stl(m: Malha) -> bytes:
    """A casca com cada triângulo de 6 nós aberto em quatro: todos os nós dela aparecem no 3D."""
    t = m.triangulos
    quatro = np.concatenate([t[:, c] for c in ([0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5])])
    registro = np.zeros(len(quatro), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    cantos = m.nos[quatro]
    n = np.cross(cantos[:, 1] - cantos[:, 0], cantos[:, 2] - cantos[:, 0])
    registro["n"], registro["v"] = n / np.maximum(np.linalg.norm(n, axis=1), 1e-30)[:, None], cantos
    return b"GB CAD".ljust(80, b" ") + len(quatro).to_bytes(4, "little") + registro.tobytes()


def e_do_gbcad(dados: bytes) -> bool:
    if dados[:4] != b"PK\x03\x04":
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(dados)) as z:
            return {"cabecalho.npy", "ids.npy", "u.npy", "s.npy"} <= set(z.namelist())
    except zipfile.BadZipFile:
        return False


def ler(nome: str, dados: bytes) -> Lido:
    try:
        with np.load(io.BytesIO(dados), allow_pickle=False) as z:
            cab = json.loads(z["cabecalho"].tobytes())
            ids, xyz, u, t = z["ids"].astype(np.int64), z["xyz"], z["u"], z["s"].astype(np.float64)
            presos_xyz, reacao = z["presos_xyz"], z["reacao"]
    except (ValueError, KeyError, zipfile.BadZipFile) as erro:
        raise ArquivoIlegivel("O resultado do GB CAD está danificado. Calcule de novo.") from erro
    if cab.get("formato") != FORMATO:
        raise ArquivoIlegivel("Este resultado é de outra versão do GB CAD. Calcule de novo.")
    p = principais(t)
    colunas = {"tensao_vm": mises(t), **{f"tensao_p{i + 1}": p[:, i] for i in range(3)}, **{c: t[:, i] for i, c in enumerate(TENSOES)},
               "ures": np.linalg.norm(u, axis=1), **{c: u[:, i] for i, c in enumerate(DESLOCAMENTOS)}}
    peca = str(cab["peca"])
    soma, momento = reacao.sum(axis=0), np.cross(presos_xyz, reacao).sum(axis=0) / 1000
    estudo = DadosDoEstudo(
        materiais=[s.Material.model_validate(cab["material"])], nos=cab["nos"], elementos=cab["elementos"], tamanho_mm=cab["tamanho_mm"],
        reacoes=[s.ReacaoDoEstudo(etapa=None, forca_N=_tres(soma), forca_total_N=float(np.linalg.norm(soma)), momento_Nm=_tres(momento),
                                  momento_total_Nm=float(np.linalg.norm(momento)))],
        cargas=[s.CargaDoEstudo.model_validate(c) for c in cab["cargas"]], vinculos=[s.VinculoDoEstudo.model_validate(v) for v in cab["vinculos"]],
        qualidade=s.QualidadeDaMalha.model_validate(cab["qualidade"]), por_no={0: np.hstack([presos_xyz, reacao])})
    return Lido(
        meta=s.ArquivoFea(
            sha256=hashlib.sha256(dados).hexdigest(), nome=nome, tamanho=len(dados), tipo="campo", modelo=peca, estudo="Estática linear",
            analise="linear", plotagem="Resultado do GB CAD", local="no", n=len(ids), componentes=[peca], unidade_das_coordenadas="mm",
            colunas=[s.ColunaLida(grandeza=c, rotulo=ROTULOS[c], unidade=UNIDADES[c], minimo=float(v.min()), maximo=float(v.max()),  # type: ignore[arg-type]
                                  unidade_original=UNIDADES[c]) for c, v in colunas.items()]),
        tabela=Tabela(ids, xyz, colunas, [peca], np.zeros(len(ids), dtype=np.int64), "no"), estudo=estudo)


def _tres(v: Vetor) -> tuple[float, float, float]:
    return float(v[0]), float(v[1]), float(v[2])


def material(m: g.MaterialDaPeca) -> s.Material:
    return s.Material(nome=m.nome, E_MPa=m.E_MPa, nu=m.nu, fy_MPa=m.fy_MPa, fu_MPa=m.fu_MPa, origem=m.origem)


def _n(x: float, casas: int = 1) -> str:
    return f"{x:,.{casas}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def _vinculos(e: g.EstudoGbCad) -> str:
    como = {"fixo": "engaste, sem deslocamento", "deslizante": "não sai da face nem entra nela, e desliza"}
    return "; ".join(f"{a.nome or a.id} ({como.get(a.tipo) or 'preso em ' + ', '.join(x for x, d in zip('XYZ', a.direcoes, strict=True) if d)}; "
                     f"{len(a.faces)} face{'s' if len(a.faces) != 1 else ''})" for a in e.apoios) + "."


def _cargas(e: g.EstudoGbCad) -> str:
    partes = [f"{c.nome or c.id}: " + (f"pressão de {_n(c.pressao_MPa, 3)} MPa" if c.tipo == "pressao" else
                                       "força de (" + "; ".join(_n(x) for x in c.forca_N) + ") N em X, Y e Z") for c in e.cargas]
    if e.peso_proprio != "nao":
        partes.append(f"peso próprio em {e.peso_proprio.upper()}, com {_n(e.material.densidade_kg_m3, 0)} kg/m³")
    return "; ".join(partes) + "."


def para_a_bancada(nome: str, versao: int, estudo: g.EstudoGbCad, r: g.ResumoDaSimulacao, campo: str, casca: str,
                   programas: dict[str, str]) -> s.EstudoFea:
    """O estudo no formato da Análise de peças: daqui em diante as contas são as dela."""
    v, m = estudo.verificacao, r.malha
    modos: list[s.ModoDeFalha] = ["elastico", *(["deslocamento"] if v.limite_deslocamento_mm else [])]  # type: ignore[list-item]
    resultante, reacao = float(np.linalg.norm(r.carga_N)), float(np.linalg.norm(r.reacao_N))
    return s.EstudoFea(
        nome=nome, material=material(estudo.material), principal="gbcad",
        identificacao=s.Identificacao(componente=nome, revisao=str(versao), elaborado_por=v.responsavel),
        criterios=s.Criterios(fs_requerido=v.fs_requerido, limite_deslocamento_mm=v.limite_deslocamento_mm),
        escopo=s.EscopoDoEstudo(peca=nome, uso=v.uso, combinacoes=v.combinacoes, responsavel=v.responsavel, modos=modos, convergencia=True),
        rodadas=[s.Rodada(
            chave="gbcad", programa="gbcad", nome="Estática linear", modelo=nome, estudo="Estática linear", analise="linear",
            arquivos=[s.ArquivoDoEstudo(sha256=campo, nome="campo.npz")], stl=casca, stl_nome="casca.stl",
            etapas=[s.Etapa(carga=resultante, reacao=reacao)], carga_nominal=resultante or None, carga_de_verificacao=resultante or None,
            unidade_da_carga="N", descricao_da_carga=_cargas(estudo), vinculos=_vinculos(estudo), contato="Não há: a peça é um corpo só.", tamanho_do_elemento_mm=m.tamanho_mm,
            malha=f"{_n(m.elementos, 0)} tetraedros de 10 nós, {_n(m.nos, 0)} nós, {_n(m.equacoes, 0)} equações; tamanho de {_n(m.tamanho_mm, 2)} mm"
                  + "".join(f", com {_n(x.tamanho_mm, 2)} mm em {len(x.faces)} face(s)" for x in estudo.malha.refinos)
                  + f". Malha: Netgen {programas['netgen']}. Cálculo: CalculiX {programas['calculix']}.")])
