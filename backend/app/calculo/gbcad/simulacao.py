"""Uma simulação do começo ao fim: malha, cargas, CalculiX e conferências. Roda dentro do processo do trabalhador."""

from __future__ import annotations

import json
import subprocess
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np

from app.calculo.gbcad import calculix, conferencia, malha, programas, resultado
from app.calculo.gbcad.malha import Malha, Parou, Vetor
from app.schemas import gbcad as g

#: Sobra aceita entre as cargas e as reações, contra a soma das forças aplicadas. O CalculiX grava com seis algarismos.
DESEQUILIBRIO_PCT = 0.1


def _tres(v: Vetor) -> tuple[float, float, float]:
    return float(v[0]), float(v[1]), float(v[2])


def conferir_pedido(estudo: g.EstudoGbCad, pedido: g.PedidoDeSimulacao) -> None:
    """O que falta no estudo, antes de gastar tempo com a malha."""
    for i in (i for lista in pedido.escolhidas.values() for i in lista):
        if i >= len(pedido.faces):
            raise Parou("faceForaDaMalha", face=i)
    itens: list[g.ApoioDaPeca | g.Carga | g.Refino] = [*estudo.malha.refinos]
    if not pedido.so_malha:
        itens += [*estudo.apoios, *estudo.cargas]
        if not estudo.apoios:
            raise Parou("semApoio")
        if estudo.peso_proprio == "nao" and not any(any(c.forca_N) if c.tipo == "forca" else c.pressao_MPa for c in estudo.cargas):
            raise Parou("semCarga")
    for item in itens:
        if not pedido.escolhidas.get(item.id):
            raise Parou("itemSemFace", item=item.id)
        if isinstance(item, g.ApoioDaPeca) and item.tipo == "direcoes" and not any(item.direcoes):
            raise Parou("apoioSemDirecao", item=item.id)


def _malhar(pasta: Path, prog: programas.Programas, pedido: g.PedidoDeSimulacao, finas: list[tuple[int, float]]) -> Malha:
    (pasta / "pedido.json").write_text(json.dumps({
        "volume_mm3": pedido.volume_mm3, "tamanho_mm": pedido.tamanho_mm, "finas": finas,
        "faces": [{"area_mm2": f.area_mm2, "centro": f.centro} for f in pedido.faces]}), encoding="utf-8")
    script = Path(__file__).with_name("externo") / "malhar.py"
    with (pasta / "malha.log").open("w", encoding="utf-8") as registro:
        codigo = subprocess.run([str(prog.python_do_malhador), "-I", str(script), str(pasta)], cwd=pasta, stdin=subprocess.DEVNULL,
                                stdout=registro, stderr=subprocess.STDOUT, check=False).returncode
    if not (pasta / "malha.json").is_file():
        linhas = (pasta / "malha.log").read_text(encoding="utf-8", errors="replace").strip().splitlines()
        raise Parou("malhadorEncerrado", saida=codigo, detalhe=linhas[-1][:300] if linhas else "")
    if falha := json.loads((pasta / "malha.json").read_text(encoding="utf-8")).get("falha"):
        raise Parou(falha["codigo"], **falha["dados"])
    with np.load(pasta / "malha.npz", allow_pickle=False) as z:
        return malha.montar(z["nos"], z["tets"].astype(np.int64), z["triangulos"].astype(np.int64), z["donos"].astype(np.int64))


def _resumir(m: Malha, pedido: g.PedidoDeSimulacao, razoes: Vetor, volume_pct: float, travados: int, tempo: float) -> g.ResumoDaMalha:
    pior, equacoes = int(np.argmax(razoes)), 3 * len(m.nos) - travados
    return g.ResumoDaMalha(
        nos=len(m.nos), elementos=len(m.tets), equacoes=equacoes, tamanho_mm=pedido.tamanho_mm, ate_3_pct=float(100 * (razoes < 3).mean()),
        acima_de_10_pct=float(100 * (razoes > 10).mean()), pior_razao=float(razoes[pior]), pior_ponto=_tres(m.nos[m.tets[pior, :4]].mean(axis=0)),
        pior_jacobiano=malha.pior_jacobiano(m), endireitados=m.endireitados, volume_pct=volume_pct,
        memoria_prevista_MB=programas.memoria_prevista_mb(equacoes), tempo_s=tempo)


def _na_tela(m: Malha, razoes: Vetor) -> dict[str, Any]:
    """A casca com os cantos dos elementos e a razão de aspecto do elemento de cada triângulo."""
    cantos = m.triangulos[:, :3]
    faces = np.sort(np.vstack([m.tets[:, list(f)] for f in ((0, 1, 2), (0, 1, 3), (0, 2, 3), (1, 2, 3))]), axis=1)
    chave = (faces[:, 0] * len(m.nos) + faces[:, 1]) * len(m.nos) + faces[:, 2]
    ordem, c = np.argsort(chave), np.sort(cantos, axis=1)
    onde = ordem[np.searchsorted(chave, (c[:, 0] * len(m.nos) + c[:, 1]) * len(m.nos) + c[:, 2], sorter=ordem)] % len(m.tets)
    usados, novos = np.unique(cantos, return_inverse=True)
    return {"vertices": m.nos[usados].astype("<f4"), "triangulos": novos.reshape(-1, 3).astype("<u4"), "razao": razoes[onde].astype("<f4")}


def _cabecalho(peca: str, estudo: g.EstudoGbCad, resumo: g.ResumoDaMalha, pedido: g.PedidoDeSimulacao) -> dict[str, Any]:
    imposto = {"fixo": ([0.0, 0.0, 0.0], "engaste"), "deslizante": ([], "apoio deslizante na face")}
    vinculos = []
    for a in estudo.apoios:
        valores, tipo = imposto.get(a.tipo, ([0.0 if d else None for d in a.direcoes], "direções " + ", ".join(e for e, d in zip("XYZ", a.direcoes, strict=True) if d)))
        vinculos.append({"nome": a.nome or a.id, "tipo": tipo, "imposto_mm": valores, "pecas": peca})
    cargas: list[dict[str, Any]] = []
    for c in estudo.cargas:
        modulo = float(np.linalg.norm(c.forca_N))
        cargas.append({"nome": c.nome or c.id, "tipo": "forca", "valor": modulo, "direcao": c.forca_N if modulo else None, "pecas": peca}
                      if c.tipo == "forca" else {"nome": c.nome or c.id, "tipo": "pressao", "valor": 1e6 * c.pressao_MPa, "pecas": peca})
    if estudo.peso_proprio != "nao":
        cargas.append({"nome": "Peso próprio", "tipo": "gravidade", "valor": 9.80665, "pecas": peca})
    return {
        "peca": peca, "material": resultado.material(estudo.material).model_dump(mode="json"), "nos": resumo.nos, "elementos": resumo.elementos,
        "tamanho_mm": pedido.tamanho_mm, "vinculos": vinculos, "cargas": cargas,
        "qualidade": {"ate_3_pct": resumo.ate_3_pct, "acima_de_10_pct": resumo.acima_de_10_pct, "pior_razao": resumo.pior_razao,
                      "pior_ponto": resumo.pior_ponto, "pior_jacobiano": resumo.pior_jacobiano}}


def rodar(pasta: Path, peca: str, estudo: g.EstudoGbCad, pedido: g.PedidoDeSimulacao, avisar: Callable[[g.FaseDaSimulacao], None]) -> None:
    """Lê ``peca.step`` e grava ``malha_na_tela.npz`` e ``malha_resumo.json``; com a conta, também ``campo.npz``, ``casca.stl`` e ``resumo.json``."""
    pasta, prog = pasta.resolve(), programas.achar()
    if prog is None:
        raise Parou("semProgramas")
    conferir_pedido(estudo, pedido)
    comeco = time.perf_counter()
    avisar("malha")
    finas = [(i, r.tamanho_mm) for r in estudo.malha.refinos for i in pedido.escolhidas[r.id]]
    m = _malhar(pasta, prog, pedido, finas)
    volume_pct = malha.conferir(m, pedido, finas)
    razoes = malha.razoes(m)
    presos = {} if pedido.so_malha else malha.dos_apoios(m, estudo.apoios, pedido.escolhidas)
    travas = malha.travas(presos)
    resumo = _resumir(m, pedido, razoes, volume_pct, sum(len(v) for v in travas.values()), time.perf_counter() - comeco)
    np.savez(pasta / "malha_na_tela.npz", **_na_tela(m, razoes))
    (pasta / "malha_resumo.json").write_text(resumo.model_dump_json(), encoding="utf-8")
    if pedido.so_malha:
        return
    avisar("cargas")
    malha.conferir_apoios(m, travas)
    limite = programas.limite_de_memoria_mb()
    if resumo.memoria_prevista_MB > limite:
        raise Parou("naoCabe", previsto=resumo.memoria_prevista_MB, livre=limite, equacoes=resumo.equacoes)
    forcas = malha.forcas(m, estudo, pedido.escolhidas)
    avisar("calculo")
    r = calculix.rodar(prog.calculix, pasta, m, estudo.material, travas, forcas)
    avisar("leitura")
    carga, reacao = forcas.sum(axis=0), r.reacao.sum(axis=0)
    sobra = 100 * float(np.linalg.norm(carga + reacao)) / float(np.linalg.norm(forcas, axis=1).sum())
    if sobra > DESEQUILIBRIO_PCT:
        raise Parou("semEquilibrio", pct=sobra)
    conferida = conferencia.conferir(m, r, estudo.material, travas, forcas)
    vm, u = resultado.mises(r.s), np.linalg.norm(r.u, axis=1)
    apoios = [g.ReacaoNoApoio(id=i, forca_N=_tres(f)) for i, f in malha.repartir(presos, r.presos, r.reacao).items()]
    (pasta / "campo.npz").write_bytes(resultado.gravar(m, r, _cabecalho(peca, estudo, resumo, pedido)))
    (pasta / "casca.stl").write_bytes(resultado.stl(m))
    (pasta / "resumo.json").write_text(g.ResumoDaSimulacao(
        malha=resumo, tensao_maxima_MPa=float(vm.max()), ponto_da_tensao=_tres(m.nos[int(np.argmax(vm))]), deslocamento_maximo_mm=float(u.max()),
        carga_N=_tres(carga), reacao_N=_tres(reacao), desequilibrio_pct=sobra, energia_pct=conferida.energia_pct,
        forcas_pct=conferida.forcas_pct, tensoes_pct=conferida.tensoes_pct, apoios=apoios, memoria_MB=0,
        tempo_s=time.perf_counter() - comeco).model_dump_json(), encoding="utf-8")
