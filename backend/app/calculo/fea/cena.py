"""Dados do 3D: superfície colorida, pontos, contorno e zonas, prontos para o three.js."""

from __future__ import annotations

from base64 import b64encode
from typing import Any

import numpy as np
from numpy.typing import NDArray
from scipy.spatial import cKDTree

from app.calculo.fea import analise, campos, malha, solver, verificacoes
from app.calculo.fea.analise import Campo, Carregar, Conteudo
from app.calculo.fea.leitura import ESCALA_DE_TELA, ROTULOS, UNIDADES, Tabela, Vetor
from app.schemas import resultados_fea as s


def b64(a: NDArray[Any], tipo: str = "<f4") -> str:
    return b64encode(np.ascontiguousarray(a, dtype=tipo).tobytes()).decode("ascii")


def superficie_serve(conteudo: Conteudo, t: Tabela) -> bool:
    """O STL é da mesma peça e posição: os nós caem nele; os centros de elemento ficam dentro da caixa."""
    sup = conteudo.superficie
    if sup is None:
        return False
    if t.local == "no":
        return malha.encaixa(sup, t.xyz) >= 0.9
    folga = 0.01 * float(np.ptp(sup.vertices, axis=0).max())
    dentro = ((t.xyz >= sup.vertices.min(axis=0) - folga) & (t.xyz <= sup.vertices.max(axis=0) + folga)).all(axis=1)
    return float(dentro.mean()) >= 0.98


def completar_pelo_fos(vm: Campo | None, fos: Campo | None, fy: float | None) -> Campo | None:
    """Tensão de von Mises com os nós que só estão no FOS, pelo valor fy/FOS. O nó no teto fica de fora."""
    if fos is None or fy is None:
        return vm
    teto = float(fos.valores.max())
    usar = fos.valores < teto * 0.999 if (fos.valores >= teto * (1 - 1e-6)).sum() > 1 else np.ones(len(fos.valores), dtype=bool)
    if vm is not None:
        usar &= ~np.isin(fos.tabela.ids, vm.tabela.ids)
    t = fos.tabela
    extra = Tabela(t.ids[usar], t.xyz[usar], {}, t.componentes, t.componente[usar], "no")
    v = fy / np.maximum(fos.valores[usar], 1e-9)
    if vm is None:
        return Campo("tensao_vm", fos.etapa, fos.tempo, extra, v, fos.arquivos, fos.sha) if len(v) else None
    return analise.juntar_campos(vm, extra, v, fos.arquivos[0]) if len(v) else vm


def descontar(campo: Campo, outro: Campo) -> tuple[Campo, int]:
    """Campo menos o outro, na posição de cada ponto. Onde o outro não tem dado por perto, o ponto sai."""
    raio = 1.5 * max(campos.espacamento(campo.tabela.xyz), campos.espacamento(outro.tabela.xyz))
    menos, _ = campos.na_posicao(outro.tabela, outro.valores, campo.tabela.xyz, raio)
    # Nó na mesma posição (mesma malha): vale o valor dele, sem média com os vizinhos.
    d, i = cKDTree(outro.tabela.xyz).query(campo.tabela.xyz)
    menos = np.where(d < 0.01, outro.valores[i], menos)
    tem = np.isfinite(menos)
    if not tem.any():
        raise ValueError("As duas rodadas não têm pontos na mesma posição. A diferença só vale para a mesma peça, no mesmo lugar.")
    t = campo.tabela
    tabela = Tabela(t.ids[tem], t.xyz[tem], {}, t.componentes, t.componente[tem], t.local)
    return Campo(campo.grandeza, campo.etapa, campo.tempo, tabela, campo.valores[tem] - menos[tem], campo.arquivos, campo.sha), int((~tem).sum())


def montar(pedido: s.PedidoDeCampo, carregar: Carregar) -> s.CampoNaPeca:
    estudo = pedido.estudo
    rodada = next((r for r in estudo.rodadas if r.chave == pedido.rodada), None)
    if rodada is None:
        raise ValueError("A rodada pedida não está no estudo.")
    conteudo = analise.abrir(rodada, carregar)
    campo = conteudo.campo(pedido.grandeza, pedido.etapa)
    fy = estudo.material.fy_MPa or analise.fy_do_estudo(conteudo, pedido.etapa, None)
    if pedido.grandeza == "tensao_vm" and pedido.completar_pelo_fos and pedido.comparar is None:
        campo = completar_pelo_fos(campo, conteudo.campo("fos", pedido.etapa),
                                   analise.fy_do_estudo(conteudo, pedido.etapa, fy))
    if campo is None:
        raise ValueError("Este campo não foi enviado nesta etapa.")
    diferenca_de, sem_par = "", 0
    if pedido.comparar is not None:
        ref = next((r for r in estudo.rodadas if r.chave == pedido.comparar.rodada), None)
        outro = analise.abrir(ref, carregar).campo(pedido.grandeza, pedido.comparar.etapa) if ref is not None else None
        if ref is None or outro is None:
            raise ValueError("A rodada de comparação não tem este campo nesta etapa.")
        campo, sem_par = descontar(campo, outro)
        diferenca_de = (ref.nome or ref.chave) + (f", etapa {outro.etapa}" if outro.etapa is not None else "")
    t, escala = campo.tabela, ESCALA_DE_TELA[campo.grandeza]
    v: Vetor = campo.valores * escala
    i = int(np.argmin(v)) if campo.grandeza == "fos" and not diferenca_de else int(np.argmax(np.abs(v)))
    saida = s.CampoNaPeca(
        grandeza=pedido.grandeza, rotulo=ROTULOS[pedido.grandeza], unidade=UNIDADES[pedido.grandeza], etapa=pedido.etapa,
        local=t.local,  # type: ignore[arg-type]
        minimo=float(v.min()), maximo=float(v.max()), superficie="pontos", pontos=b64(t.xyz), pontos_valor=b64(v),
        pontos_id=b64(t.ids, "<u4"), caixa_min=campos.ponto(t.xyz.min(axis=0)), caixa_max=campos.ponto(t.xyz.max(axis=0)),
        espacamento_mm=campos.espacamento(t.xyz), pico=campos.medido(t, v, i), diferenca_de=diferenca_de, sem_par=sem_par,
        apoios=[a for a in conteudo.solver.apoios if a.etapa == pedido.etapa],
    )
    nomes = analise.nomes_da_rodada(estudo, rodada.chave)
    if t.local == "no":
        dos_nos, _ = analise.faces_da_rodada(conteudo, t)
        dona = np.zeros(len(t.ids), dtype=np.int64)
        for j, f in enumerate(dos_nos):
            dona[f.indices] = j
        saida.pontos_face = b64(dona, "<u4")
        saida.faces_dos_pontos = [s.FaceDoPonto(id=f.id, nome=nomes.get(f.id) or campos.nome_da_face(f)) for f in dos_nos]
    sup = conteudo.superficie
    if sup is not None and superficie_serve(conteudo, t):
        fina, cor, pai = malha.superficie_colorida(sup, t.xyz, v)
        do_triangulo, faces = malha.faces_da_superficie(sup)
        saida.superficie = "stl"
        saida.vertices, saida.triangulos, saida.valores = b64(fina.vertices), b64(fina.triangulos, "<u4"), b64(cor)
        saida.faces = b64(do_triangulo[pai], "<u4")
        saida.nomes_das_faces = [nomes.get(f.id) or campos.nome_da_face(f) for f in faces]
        linhas = malha.contorno(sup, do_triangulo)
        saida.contorno = b64(linhas)
        saida.caixa_min, saida.caixa_max = campos.ponto(sup.vertices.min(axis=0)), campos.ponto(sup.vertices.max(axis=0))
    elif sup is not None:
        saida.aviso = "stl_fora_de_posicao"
    else:
        saida.aviso = "sem_stl"
    if (lido := solver.deslocamento(conteudo, pedido.etapa)) is not None:
        base, u = lido

        def mover(xyz: Vetor) -> Vetor:
            return np.column_stack([campos.na_posicao(base.tabela, u[:, k], xyz, np.inf)[0] for k in range(3)])

        saida.pontos_deslocamento = b64(mover(t.xyz))
        if saida.superficie == "stl":
            saida.deslocamento, saida.contorno_deslocamento = b64(mover(fina.vertices)), b64(mover(linhas.reshape(-1, 3)))
        saida.deslocamento_maximo_mm = float(np.linalg.norm(u, axis=1).max())
    if fy and not diferenca_de and campo.grandeza in {"tensao_vm", "deformacao_total", "deformacao_plastica"}:
        limite = {"tensao_vm": fy, "deformacao_total": 100 * verificacoes.deformacao_de_escoamento(estudo.material, fy),
                  "deformacao_plastica": 0.001}[campo.grandeza]
        saida.limite = limite
        saida.zonas = campos.zonas(t, v, limite, 2.4 * campos.espacamento(t.xyz))[0][:40]
    return saida
