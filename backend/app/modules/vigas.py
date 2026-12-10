"""Vigas e eixos: a barra reta desenhada vira o modelo em texto do programa original e volta como
reações, diagramas, tensões e verificações.

O desenho (``ModeloDaViga``) é escrito na linguagem de ``core/beam_script.py`` e lido pelo mesmo
interpretador do original: as validações e as mensagens são as dele, e cada linha sabe de que item
veio, para o erro apontar o apoio ou a carga culpada na prancheta. A conta é ``core.beam_analysis``
(rigidez direta com esforços analíticos por trecho, rótulas, molas, axial, torção, segunda ordem e
envoltória de combinações). Nada aqui refaz física: só traduz e organiza.
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from io import BytesIO
from typing import Any

from docx import Document as Word
from docx.shared import Cm

from app.engines import nucleo
from app.schemas import portico as pt
from app.schemas import vigas as v
from core import beam_analysis as vb
from core import beam_script as escrita

#: Atalhos de material da linguagem, com o que cada um traz (E, G, Sy, densidade).
PRONTOS = {
    "aco": "Aço estrutural",
    "aco_inox": "Aço inoxidável",
    "aluminio": "Alumínio",
    "ferro_fundido": "Ferro fundido",
    "cobre": "Cobre",
    "titanio": "Titânio",
    "madeira": "Madeira",
    "concreto": "Concreto",
}
#: O tipo do desenho → o tipo no texto, e o tipo do núcleo → o tipo do desenho.
TIPO_NO_TEXTO = {
    "pino": "pino", "rolete": "rolete", "engaste": "engaste", "deslizante": "deslizante",
    "trava_axial": "trava_axial", "mola": "mola",
}
TIPO_DO_NUCLEO = {
    "pino": "pino", "rolete": "rolete", "engaste": "engaste", "engaste deslizante": "deslizante",
    "apoio horizontal": "trava_axial", "mola": "mola",
}
NOME_DO_APOIO = {
    "pino": "Pino", "rolete": "Rolete", "engaste": "Engaste", "deslizante": "Engaste deslizante",
    "trava_axial": "Trava axial", "mola": "Mola",
}
COMANDO = {"forca": "P", "momento": "M", "distribuida": "q", "axial": "N", "axial_distribuida": "qn", "torque": "T"}
PREFIXO = {"forca": "P", "momento": "M", "distribuida": "q", "axial": "N", "axial_distribuida": "n", "torque": "T"}
TRECHO = {"distribuida", "axial_distribuida"}
NOME_DA_CARGA = {
    "forca": "Força", "momento": "Momento", "distribuida": "Distribuída", "axial": "Axial",
    "axial_distribuida": "Axial distribuída", "torque": "Torque",
}
#: Os extremos que a tela mostra: chave do núcleo → (rótulo, unidade, fator a partir da base).
EXTREMOS = {
    "cortante": ("Cortante |V|", "kN", 1e-3),
    "momento": ("Momento |M|", "kN·m", 1e-6),
    "flecha": ("Flecha", "mm", 1.0),
    "rotacao": ("Rotação", "mrad", 1e3),
    "normal": ("Normal |N|", "kN", 1e-3),
    "torque": ("Torque |T|", "kN·m", 1e-6),
    "giro_torcao": ("Giro de torção", "°", 180.0 / math.pi),
    "tensao_normal": ("Tensão normal σ", "MPa", 1.0),
    "tensao_cisalhamento": ("τ do cortante", "MPa", 1.0),
    "tensao_torcao": ("τ da torção", "MPa", 1.0),
    "von_mises": ("von Mises", "MPa", 1.0),
    "tresca": ("Tresca", "MPa", 1.0),
}
_PREFIXO_DO_ERRO = re.compile(r"^Linha \d+:\s*")
#: Abaixo disto uma reação é ruído numérico (0,5 N e 0,5 N·m).
_ZERO_N = 0.5


def _n(valor: float) -> str:
    return str(escrita.formatar_numero(float(valor)))


def _caso(carga: v.CargaDaViga) -> str:
    caso = carga.caso.strip()
    return "" if not caso or caso == vb.CASO_PADRAO else f" caso={escrita._campo_de_texto(caso)}"


def linha_da_secao(s: v.SecaoDaViga) -> str:
    if s.tipo == "texto":
        return s.linha.strip() or "secao retangular 100 200"
    if s.tipo == "perfil":
        return f"secao perfil {escrita.texto_entre_aspas(s.perfil)} eixo={s.eixo}"
    return f"secao {s.tipo} " + " ".join(_n(m) for m in s.medidas)


def linha_do_material(m: v.MaterialDaViga) -> str:
    if m.tipo == "texto":
        return m.linha.strip() or "material aco"
    extras = "".join(
        f" {chave}={_n(valor)}"
        for chave, valor in (("E", m.E_GPa), ("G", m.G_GPa), ("Sy", m.Sy_MPa), ("densidade", m.densidade_kg_m3))
        if valor is not None
    )
    if m.tipo == "pronto":
        return f"material {m.nome or 'aco'}{extras}"
    if m.tipo == "catalogo":
        return f"material catalogo {escrita.texto_entre_aspas(m.nome)}{extras}"
    nome = f" nome={escrita._campo_de_texto(m.nome)}" if m.nome.strip() else ""
    return f"material{extras}{nome}"


def linhas(modelo: v.ModeloDaViga) -> list[tuple[str, str]]:
    """As linhas do modelo em texto e o item de que cada uma veio."""
    saida: list[tuple[str, str]] = []
    if modelo.nome.strip() and modelo.nome.strip() != "Viga":
        saida.append((f"nome {escrita._campo_de_texto(modelo.nome.strip())}", "barra"))
    saida += [
        (f"viga {_n(modelo.L_m)}", "barra"),
        (linha_da_secao(modelo.secao), "secao"),
        (linha_do_material(modelo.material), "material"),
    ]
    for a in modelo.apoios:
        extras = ""
        if a.tipo == "mola":
            extras += f" kv={_n(a.kv_N_mm)}" if a.kv_N_mm else ""
            extras += f" kr={_n(a.kr_Nmm_rad)}" if a.kr_Nmm_rad else ""
        saida.append((f"apoio {_n(a.x_m)} {TIPO_NO_TEXTO[a.tipo]}{extras}", a.id))
    for r in modelo.rotulas:
        saida.append((f"rotula {_n(r.x_m)}", r.id))
    for c in modelo.cargas:
        comando = COMANDO[c.tipo]
        if c.tipo in TRECHO:
            # O trecho desenhado da direita para a esquerda vira o mesmo trecho com as pontas trocadas.
            fim_x = c.x2_m if c.x2_m is not None else modelo.L_m
            w1, w2 = c.valor, (c.valor2 if c.valor2 is not None else c.valor)
            x1, x2 = c.x_m, fim_x
            if fim_x < c.x_m:
                x1, x2, w1, w2 = fim_x, c.x_m, w2, w1
            final = "" if w2 == w1 else f" {_n(w2)}"
            saida.append((f"{comando} {_n(x1)} {_n(x2)} {_n(w1)}{final}{_caso(c)}", c.id))
        else:
            extra = f" e={_n(c.excentricidade_mm)}" if c.tipo == "axial" and c.excentricidade_mm else ""
            saida.append((f"{comando} {_n(c.x_m)} {_n(c.valor)}{extra}{_caso(c)}", c.id))
    if modelo.peso_proprio:
        saida.append(("peso_proprio", "barra"))
    if modelo.segunda_ordem:
        saida.append(("segunda_ordem", "barra"))
    for comb in modelo.combinacoes:
        # "Peso próprio=1.4" vai inteiro entre aspas (o nome tem espaço); "Permanente=1.4", como está.
        fatores = " ".join(
            f"{caso}={_n(fator)}" if escrita._campo_de_texto(caso) == caso
            else escrita.texto_entre_aspas(f"{caso}={_n(fator)}")
            for caso, fator in comb.fatores.items() if caso.strip()
        )
        saida.append((f"combinacao {comb.nome.strip() or 'Combinação'} {fatores}".rstrip(), f"combinacao:{comb.nome}"))
    return saida


def texto(modelo: v.ModeloDaViga) -> str:
    return "\n".join(linha for linha, _ in linhas(modelo)) + "\n"


def problemas(modelo: v.ModeloDaViga) -> list[tuple[str, str | None]]:
    """O que impede a conta antes de ir ao interpretador, em linguagem simples, com o item."""
    saida: list[tuple[str, str | None]] = []
    if not modelo.apoios:
        saida.append(("Ponha ao menos um apoio na barra (Pino, Rolete ou Engaste).", None))
    folga = 1e-9 * max(modelo.L_m, 1.0)

    def fora(x: float) -> bool:
        return x < -folga or x > modelo.L_m + folga

    for a in modelo.apoios:
        if fora(a.x_m):
            saida.append((f"O apoio {a.id} está fora da barra (x = {_n(a.x_m)} m, L = {_n(modelo.L_m)} m).", a.id))
        if a.tipo == "mola" and not (a.kv_N_mm or a.kr_Nmm_rad):
            saida.append((f"A mola {a.id} precisa da rigidez kv (N/mm) ou kr (N·mm/rad).", a.id))
    for r in modelo.rotulas:
        if fora(r.x_m):
            saida.append((f"A rótula {r.id} está fora da barra.", r.id))
    for c in modelo.cargas:
        if fora(c.x_m) or (c.x2_m is not None and fora(c.x2_m)):
            saida.append((f"A carga {c.id} está fora da barra (L = {_n(modelo.L_m)} m).", c.id))
        if c.tipo in TRECHO and abs((c.x2_m if c.x2_m is not None else modelo.L_m) - c.x_m) < folga:
            saida.append((f"A carga {c.id} começa e termina no mesmo ponto.", c.id))
    return saida


def _erro(mensagem: str) -> str:
    return _PREFIXO_DO_ERRO.sub("", str(mensagem)).split("\n")[0].strip()


def interpretar(modelo: v.ModeloDaViga) -> tuple[vb.Viga, list[vb.CombinacaoCarga], str]:
    """A viga do núcleo e as combinações. Levanta ``ErroDoModelo`` com o item culpado."""
    pares = linhas(modelo)
    escrito = "\n".join(linha for linha, _ in pares) + "\n"
    faltam = problemas(modelo)
    if faltam:
        raise ErroDoModelo(faltam[0][0], faltam[0][1], [m for m, _ in faltam], escrito)
    try:
        with nucleo.TRAVA:
            nucleo.preparar()
            viga = escrita.interpretar(escrito)
            combinacoes = escrita.combinacoes_do_script(escrito)
    except escrita.ErroDeScript as erro:
        item = pares[erro.linha - 1][1] if erro.linha and 0 < erro.linha <= len(pares) else None
        raise ErroDoModelo(_erro(str(erro)), item, [], escrito) from None
    except ValueError as erro:
        raise ErroDoModelo(_erro(str(erro)), None, [], escrito) from None
    return viga, combinacoes, escrito


class ErroDoModelo(ValueError):
    def __init__(self, mensagem: str, item: str | None, faltam: list[str], escrito: str) -> None:
        super().__init__(mensagem)
        self.mensagem, self.item, self.faltam, self.escrito = mensagem, item, faltam, escrito


def _apoio_em(modelo: v.ModeloDaViga, x_mm: float) -> str:
    perto = min(modelo.apoios, key=lambda a: abs(a.x_m * 1000.0 - x_mm), default=None)
    return perto.id if perto else "?"


def _diagramas(resultado: vb.ResultadoViga) -> v.DiagramasDaViga:
    pontos = resultado.pontos

    def serie(f: Any) -> list[float]:
        return [float(f"{float(f(p)):.6g}") for p in pontos]

    return v.DiagramasDaViga(
        x_m=[float(f"{p.x_mm / 1000.0:.9g}") for p in pontos],
        V_kN=serie(lambda p: p.cortante_N / 1e3),
        M_kNm=serie(lambda p: p.momento_Nmm / 1e6),
        N_kN=serie(lambda p: p.normal_N / 1e3),
        T_kNm=serie(lambda p: p.torque_Nmm / 1e6),
        flecha_mm=serie(lambda p: p.deslocamento_mm),
        rotacao_mrad=serie(lambda p: p.rotacao_rad * 1e3),
        giro_graus=serie(lambda p: math.degrees(p.giro_torcao_rad)),
        sigma_sup_MPa=serie(lambda p: p.tensao_normal_superior_MPa),
        sigma_inf_MPa=serie(lambda p: p.tensao_normal_inferior_MPa),
        tau_V_MPa=serie(lambda p: p.tensao_cisalhamento_MPa),
        tau_T_MPa=serie(lambda p: p.tensao_torcao_MPa),
        von_mises_MPa=serie(lambda p: p.von_mises_MPa),
    )


def _envoltoria(env: Any) -> v.EnvoltoriaDaViga:
    conversao = {
        "cortante": (1e-3, "kN"), "momento": (1e-6, "kN·m"), "flecha": (1.0, "mm"),
        "normal": (1e-3, "kN"), "von_mises": (1.0, "MPa"),
    }
    rotulos = {
        "cortante": "Cortante V", "momento": "Momento M", "flecha": "Flecha", "normal": "Normal N",
        "von_mises": "von Mises",
    }
    governantes = []
    for grandeza, (nome, extremo) in env.governantes.items():
        fator, unidade = conversao.get(grandeza, (1.0, extremo.unidade))
        governantes.append(v.GovernanteDaEnvoltoria(
            grandeza=rotulos.get(grandeza, grandeza), combinacao=nome, valor=extremo.valor * fator,
            unidade=unidade, x_m=extremo.x_mm / 1000.0,
        ))
    p = env.pontos
    return v.EnvoltoriaDaViga(
        combinacoes=[v.CombinacaoDaViga(nome=c.nome, fatores=dict(c.fatores)) for c in env.combinacoes],
        casos=list(vb.casos_declarados(env.viga)),
        x_m=[x.x_mm / 1000.0 for x in p],
        V_max_kN=[x.cortante_max_N / 1e3 for x in p], V_min_kN=[x.cortante_min_N / 1e3 for x in p],
        M_max_kNm=[x.momento_max_Nmm / 1e6 for x in p], M_min_kNm=[x.momento_min_Nmm / 1e6 for x in p],
        flecha_max_mm=[x.flecha_max_mm for x in p], flecha_min_mm=[x.flecha_min_mm for x in p],
        governantes=governantes,
    )


def analisar(modelo: v.ModeloDaViga) -> tuple[vb.ResultadoViga, Any, str]:
    viga, combinacoes, escrito = interpretar(modelo)
    try:
        resultado = vb.analisar_viga(viga)
        envoltoria = vb.analisar_envoltoria(viga, combinacoes) if combinacoes else None
    except ValueError as erro:
        raise ErroDoModelo(f"A barra não fica de pé: {_erro(str(erro))}", None, [], escrito) from None
    return resultado, envoltoria, escrito


def resolver(modelo: v.ModeloDaViga) -> v.ResultadoDaViga:
    try:
        resultado, envoltoria, escrito = analisar(modelo)
    except ErroDoModelo as erro:
        return v.ResultadoDaViga(erro=erro.mensagem, item=erro.item, faltam=erro.faltam, texto=erro.escrito)
    viga = resultado.viga
    secao, material = viga.secao, viga.material
    reacoes = [
        v.ReacaoDaViga(
            apoio=_apoio_em(modelo, r.x_mm), x_m=r.x_mm / 1000.0, tipo=r.tipo,
            fy_kN=r.fy_N / 1e3 if abs(r.fy_N) >= _ZERO_N else 0.0,
            fx_kN=r.fx_N / 1e3 if abs(r.fx_N) >= _ZERO_N else 0.0,
            mz_kNm=r.mz_Nmm / 1e6 if abs(r.mz_Nmm) >= _ZERO_N * 1e3 else 0.0,
            mt_kNm=r.mt_Nmm / 1e6 if abs(r.mt_Nmm) >= _ZERO_N * 1e3 else 0.0,
        )
        for r in resultado.reacoes
    ]
    extremos = [
        v.ExtremoDaViga(
            grandeza=chave, rotulo=rotulo, unidade=unidade, x_m=resultado.extremos[chave].x_mm / 1000.0,
            valor=resultado.extremos[chave].valor * fator,
        )
        for chave, (rotulo, unidade, fator) in EXTREMOS.items()
        if chave in resultado.extremos
    ]
    flecha = vb.verificar_flecha(resultado, limite_vao=modelo.limite_flecha)
    critico = max(resultado.pontos, key=lambda p: p.von_mises_MPa)
    sigma, tau = vb.estado_no_ponto_critico(critico)
    fs = resultado.fator_seguranca_escoamento
    return v.ResultadoDaViga(
        texto=escrito,
        grau_hiperestaticidade=resultado.grau_hiperestaticidade,
        reacoes=reacoes,
        equilibrio={k: float(x) for k, x in vb.conferir_equilibrio(resultado).items()},
        extremos=extremos,
        diagramas=_diagramas(resultado),
        secao=v.PropriedadesDaSecaoDaViga(
            nome=secao.nome, descricao=secao.descricao, area_mm2=secao.area_mm2, inercia_mm4=secao.inercia_mm4,
            c_superior_mm=secao.c_superior_mm, c_inferior_mm=secao.c_inferior_mm,
            W_mm3=secao.inercia_mm4 / max(secao.c_superior_mm, secao.c_inferior_mm),
            modulo_torcao_mm3=secao.modulo_torcao_mm3,
        ),
        material=v.MaterialUsado(
            nome=material.nome, E_GPa=material.modulo_elasticidade_MPa / 1e3,
            G_GPa=material.modulo_cisalhamento_MPa / 1e3, Sy_MPa=material.escoamento_MPa,
            densidade_kg_m3=material.densidade_kg_m3, fonte=material.fonte,
        ),
        flecha=v.VerificacaoDaFlecha(
            vao_m=float(flecha["vao_mm"]) / 1000.0, criterio=str(flecha["criterio"]),
            flecha_mm=float(flecha["flecha_mm"]), admissivel_mm=float(flecha["flecha_admissivel_mm"]),
            utilizacao=float(flecha["utilizacao"]), atende=bool(flecha["atende"]),
        ),
        fator_seguranca=None if fs is None or math.isinf(fs) else fs,
        critica=v.SecaoCritica(
            x_m=critico.x_mm / 1000.0, ponto=critico.ponto_critico, sigma_MPa=sigma, tau_MPa=tau,
            von_mises_MPa=critico.von_mises_MPa,
        ),
        fator_carga_critica=resultado.fator_carga_critica,
        fator_carga_critica_transversal=resultado.fator_carga_critica_transversal,
        segunda_ordem=resultado.segunda_ordem,
        numero_elementos=resultado.numero_elementos,
        avisos=list(resultado.avisos),
        notaveis={nome: x / 1000.0 for nome, x in vb.secoes_notaveis(resultado).items()},
        envoltoria=_envoltoria(envoltoria) if envoltoria is not None else None,
    )


# ----------------------------------------------------------------------------- consulta em x


def _no_montador(nome: str, trocas: dict[str, float], rotulo: str, explicacao: str) -> pt.VerificacaoNoMontador | None:
    from core.montador_modelos import POR_NOME

    modelo = POR_NOME.get(nome)
    if modelo is None:
        return None
    valores = {k: float(x) for k, x in dict(modelo.valores).items()}
    valores.update({k: x for k, x in trocas.items() if k in valores})
    return pt.VerificacaoNoMontador(modelo=nome, rotulo=rotulo, explicacao=explicacao, valores=valores, alvo=str(modelo.alvo))


def _sem_ruido(valor: float, limite: float) -> float:
    """O resto numérico de uma conta que devia dar zero (1e-14 kN) vira zero."""
    return 0.0 if abs(valor) < limite else valor


def _br(valor: float) -> str:
    return f"{valor:.3g}".replace(".", ",")


def secao_em(pedido: v.PedidoDeSecaoNaViga) -> v.SecaoNaViga:
    """Esforços, tensões e fadiga numa seção, e as contas do Montador que ela preenche."""
    resultado, _, _ = analisar(pedido.modelo)
    x_mm = min(max(pedido.x_m, 0.0), pedido.modelo.L_m) * 1000.0
    ponto = vb.ponto_em(resultado, x_mm)
    estado = vb.estado_plano_da_secao(resultado, x_mm)
    fadiga = vb.amplitudes_de_fadiga(resultado, x_mm, eixo_girante=pedido.eixo_girante)
    # Força abaixo de 0,5 N e momento abaixo de 0,5 N·m são resto de conta, como nas reações.
    M, V = _sem_ruido(ponto.momento_Nmm, 500.0), _sem_ruido(ponto.cortante_N, 0.5)
    T, N = _sem_ruido(ponto.torque_Nmm, 500.0), _sem_ruido(ponto.normal_N, 0.5)
    m, vv, t, n = abs(M), abs(V), abs(T), N
    sy = resultado.viga.material.escoamento_MPa
    com_sy = {"S_y": sy} if sy else {}
    onde = f"em x = {_br(x_mm / 1000.0)} m"
    opcoes = [
        _no_montador("Base conhecida: achar a altura", {"M_x": m, "V_y": vv, **com_sy},
                     "Barra retangular: achar a altura", f"M = {_br(m / 1e6)} kN·m e V = {_br(vv / 1e3)} kN {onde}."),
        _no_montador("Eixo com flexão e torção", {"M_x": m, "T": t, **com_sy},
                     "Eixo: achar o diâmetro (estático)", f"M = {_br(m / 1e6)} kN·m e T = {_br(t / 1e6)} kN·m {onde}."),
    ]
    if pedido.eixo_girante:
        opcoes.append(_no_montador(
            "Eixo em fadiga", {"M_a": m, "M_m": 0.0, "T_a": 0.0, "T_m": t},
            "Eixo girando: fadiga", f"Eixo girante: Ma = {_br(m / 1e6)} kN·m (alternado) e Tm = {_br(t / 1e6)} kN·m {onde}.",
        ))
    if n < 0:
        opcoes.append(_no_montador(
            "Coluna em compressão", {"N": -n, "L": pedido.modelo.L_m * 1000.0},
            "Coluna: flambagem", f"N = {_br(-n / 1e3)} kN de compressão, L = {_br(pedido.modelo.L_m)} m.",
        ))
    return v.SecaoNaViga(
        x_m=ponto.x_mm / 1000.0, N_kN=N / 1e3, V_kN=V / 1e3,
        M_kNm=M / 1e6, T_kNm=T / 1e6, flecha_mm=ponto.deslocamento_mm,
        sigma_MPa=estado.sigma_x, tau_MPa=estado.tau_xy, von_mises_MPa=ponto.von_mises_MPa,
        ponto=ponto.ponto_critico, sigma_alternada_MPa=float(fadiga["sigma_alternada_MPa"]),
        sigma_media_MPa=float(fadiga["sigma_media_MPa"]), tau_torcao_MPa=float(fadiga["tensao_torcao_MPa"]),
        montador=[o for o in opcoes if o is not None],
    )


# ----------------------------------------------------------------------------- texto → desenho


def _tokens(linha: str) -> tuple[list[str], dict[str, str]]:
    tokens = escrita._tokenizar(linha)
    return escrita._separar_nomeados(tokens[1:]) if tokens else ([], {})


def _secao_do_texto(linha: str) -> v.SecaoDaViga:
    pos, nom = _tokens(linha)
    tipo = escrita._chave(pos[0]) if pos else ""
    if tipo in escrita._SECOES_POSICIONAIS:
        try:
            medidas = [escrita._numero(x, campo="medida", linha=0, texto=linha) for x in pos[1:]]
        except escrita.ErroDeScript:
            return v.SecaoDaViga(tipo="texto", linha=linha.strip())
        return v.SecaoDaViga(tipo=tipo, medidas=medidas)  # type: ignore[arg-type]
    if tipo in {"perfil", "catalogo"} and len(pos) > 1:
        eixo = nom.get("eixo", "x")
        return v.SecaoDaViga(tipo="perfil", perfil=" ".join(pos[1:]), eixo="y" if eixo == "y" else "x")
    return v.SecaoDaViga(tipo="texto", linha=linha.strip())


def _material_do_texto(linha: str) -> v.MaterialDaViga:
    pos, nom = _tokens(linha)
    numeros: dict[str, float | None] = {}
    for campo, chaves in (("E_GPa", ("e", "modulo", "young")), ("G_GPa", ("g", "cisalhamento")),
                          ("Sy_MPa", ("sy", "escoamento", "fy")), ("densidade_kg_m3", ("densidade", "rho"))):
        chave = next((c for c in chaves if c in nom), None)
        try:
            numeros[campo] = escrita._numero(nom[chave], campo=campo, linha=0, texto=linha) if chave else None
        except escrita.ErroDeScript:
            return v.MaterialDaViga(tipo="texto", linha=linha.strip())
    primeiro = escrita._chave(pos[0]) if pos else ""
    valores = {
        "E_GPa": numeros["E_GPa"], "G_GPa": numeros["G_GPa"], "Sy_MPa": numeros["Sy_MPa"],
        "densidade_kg_m3": numeros["densidade_kg_m3"],
    }
    if primeiro in PRONTOS:
        return v.MaterialDaViga.model_validate({"tipo": "pronto", "nome": primeiro, **valores})
    if primeiro in {"catalogo", "catalogo_referencia"} and len(pos) > 1:
        return v.MaterialDaViga.model_validate({"tipo": "catalogo", "nome": " ".join(pos[1:]), **valores})
    if not pos and numeros["E_GPa"]:
        return v.MaterialDaViga.model_validate({"tipo": "proprio", "nome": str(nom.get("nome") or ""), **valores})
    return v.MaterialDaViga(tipo="texto", linha=linha.strip())


def do_texto(escrito: str) -> v.ModeloDaViga:
    """O desenho de um modelo em texto. Levanta ``ErroDoModelo`` com a linha que não deu."""
    try:
        with nucleo.TRAVA:
            nucleo.preparar()
            viga = escrita.interpretar(escrito)
            combinacoes = escrita.combinacoes_do_script(escrito)
    except escrita.ErroDeScript as erro:
        raise ErroDoModelo(str(erro), None, [], escrito) from None
    secao, material = v.SecaoDaViga(), v.MaterialDaViga()
    for linha in str(escrito).lstrip("﻿").splitlines():
        tokens = escrita._tokenizar(linha)
        comando = escrita._chave(tokens[0]) if tokens else ""
        if comando in {"secao", "seccao"}:
            secao = _secao_do_texto(linha.split("#")[0] if '"' not in linha else linha)
        elif comando in {"material", "mat"}:
            material = _material_do_texto(linha.split("#")[0] if '"' not in linha else linha)
    letras = [chr(65 + k) for k in range(26)]
    apoios = [
        v.ApoioDaViga(
            id=letras[k % 26] + ("" if k < 26 else str(k // 26)), tipo=TIPO_DO_NUCLEO.get(a.tipo, "pino"),  # type: ignore[arg-type]
            x_m=a.x_mm / 1000.0, kv_N_mm=a.rigidez_vertical_N_mm or None, kr_Nmm_rad=a.rigidez_rotacional_Nmm_rad or None,
        )
        for k, a in enumerate(viga.apoios)
        if a.tipo in TIPO_DO_NUCLEO
    ]
    rotulas = [v.RotulaDaViga(id=f"R{k + 1}", x_m=r.x_mm / 1000.0) for k, r in enumerate(viga.rotulas)]
    cargas: list[v.CargaDaViga] = []

    def nova(tipo: str, carga: Any, **campos: Any) -> None:
        caso = str(getattr(carga, "caso", "") or "")
        cargas.append(v.CargaDaViga(
            id=f"{PREFIXO[tipo]}{sum(1 for c in cargas if c.tipo == tipo) + 1}", tipo=tipo,  # type: ignore[arg-type]
            caso="" if caso == vb.CASO_PADRAO else caso, **campos,
        ))

    for p in viga.cargas_pontuais:
        nova("forca", p, x_m=p.x_mm / 1000.0, valor=p.fy_N / 1e3)
    for m in viga.momentos:
        nova("momento", m, x_m=m.x_mm / 1000.0, valor=m.mz_Nmm / 1e6)
    for q in viga.cargas_distribuidas:
        nova("distribuida", q, x_m=q.x_inicial_mm / 1000.0, x2_m=q.x_final_mm / 1000.0, valor=q.w_inicial_N_mm,
             valor2=q.w_final if q.w_final != q.w_inicial_N_mm else None)
    for n in viga.cargas_axiais:
        nova("axial", n, x_m=n.x_mm / 1000.0, valor=n.fx_N / 1e3)
    for a in viga.cargas_axiais_distribuidas:
        nova("axial_distribuida", a, x_m=a.x_inicial_mm / 1000.0, x2_m=a.x_final_mm / 1000.0, valor=a.a_inicial_N_mm,
             valor2=a.a_final if a.a_final != a.a_inicial_N_mm else None)
    for t in viga.torques:
        nova("torque", t, x_m=t.x_mm / 1000.0, valor=t.t_Nmm / 1e6)
    return v.ModeloDaViga(
        nome=viga.nome if viga.nome != "Viga" else "Viga", L_m=viga.comprimento_mm / 1000.0, secao=secao,
        material=material, apoios=apoios, rotulas=rotulas, cargas=cargas,
        combinacoes=[v.CombinacaoDaViga(nome=c.nome, fatores=dict(c.fatores)) for c in combinacoes],
        peso_proprio=viga.considerar_peso_proprio, segunda_ordem=viga.considerar_segunda_ordem,
    )


def modelos_prontos() -> list[v.ModeloDeViga]:
    """Os exemplos do programa original, já no desenho."""
    saida = []
    for nome, escrito in escrita.EXEMPLOS.items():
        descricao = next((linha.lstrip("# ").strip() for linha in escrito.splitlines() if linha.startswith("#")), "")
        try:
            saida.append(v.ModeloDeViga(nome=nome, descricao=descricao, modelo=do_texto(escrito)))
        except ErroDoModelo:  # pragma: no cover - os exemplos do original são lidos nos testes
            continue
    return saida


def opcoes() -> v.OpcoesDaViga:
    from core import materials as base
    from core import section_catalog as catalogo

    with nucleo.TRAVA:
        nucleo.preparar()
        perfis = list(catalogo.listar_perfis())
        try:
            materiais = list(base.listar_nomes())
        except (ValueError, FileNotFoundError):  # pragma: no cover
            materiais = []
    prontos = {
        nome: f"{rotulo} (E {_n(e)} GPa, Sy {_n(sy)} MPa)"
        for nome, rotulo in PRONTOS.items()
        for e, _, sy, _ in [escrita._MATERIAIS_PRONTOS[nome]]
    }
    return v.OpcoesDaViga(materiais_prontos=prontos, materiais_do_catalogo=materiais, perfis=perfis)


# ----------------------------------------------------------------------------- memorial


def _tabela(word: Any, cabecalho: Sequence[str], linhas_: Sequence[Sequence[str]]) -> None:
    tabela = word.add_table(rows=1, cols=len(cabecalho))
    tabela.style = "Table Grid"
    for celula, texto_ in zip(tabela.rows[0].cells, cabecalho, strict=True):
        celula.text = texto_
    for linha in linhas_:
        for celula, texto_ in zip(tabela.add_row().cells, linha, strict=True):
            celula.text = texto_


def _br2(valor: float | None, casas: int = 3) -> str:
    if valor is None:
        return "—"
    return f"{valor:.{casas}g}".replace(".", ",") if abs(valor) < 1e5 else f"{valor:.4g}".replace(".", ",")


def memorial(nome: str, modelo: v.ModeloDaViga) -> bytes:
    """O memorial da barra em Word: esquema, reações, extremos, verificações, diagramas e o texto."""
    word = Word()
    word.add_heading(nome, 0)
    escrever_barra(word, modelo, nivel=1)
    saida = BytesIO()
    word.save(saida)
    return saida.getvalue()


def escrever_barra(word: Any, modelo: v.ModeloDaViga, nivel: int = 1) -> None:
    """A barra reta pelo núcleo do original, dentro de um Word já aberto (títulos a partir de ``nivel``)."""
    from core.beam_charts import imagens_do_resultado
    from core.desenho_da_viga import figura_da_viga

    resultado, envoltoria, escrito = analisar(modelo)
    r = resolver(modelo)
    s, mat = r.secao, r.material
    assert s is not None and mat is not None
    word.add_paragraph(
        f"Barra reta de {_br2(modelo.L_m, 4)} m, seção {s.nome} (A = {_br2(s.area_mm2, 4)} mm², "
        f"I = {_br2(s.inercia_mm4, 4)} mm⁴), material {mat.nome} (E = {_br2(mat.E_GPa, 4)} GPa"
        + (f", Sy = {_br2(mat.Sy_MPa, 4)} MPa" if mat.Sy_MPa else "") + "). "
        f"Grau de hiperestaticidade: {r.grau_hiperestaticidade}. Rigidez direta com elementos de "
        f"Euler-Bernoulli ({r.numero_elementos} elementos) e esforços analíticos em cada trecho."
    )
    with nucleo.TRAVA:
        figura = figura_da_viga(resultado.viga)
        imagens = imagens_do_resultado(resultado, envoltoria=envoltoria)
    word.add_picture(BytesIO(figura.png), width=Cm(16))
    word.add_heading("Reações de apoio", nivel)
    _tabela(word, ("Apoio", "x (m)", "Tipo", "Fy (kN)", "Fx (kN)", "Mz (kN·m)", "Mt (kN·m)"), [
        (x.apoio, _br2(x.x_m, 4), NOME_DO_APOIO.get(TIPO_DO_NUCLEO.get(x.tipo, ""), x.tipo), _br2(x.fy_kN, 4),
         _br2(x.fx_kN, 4), _br2(x.mz_kNm, 4), _br2(x.mt_kNm, 4))
        for x in r.reacoes
    ])
    eq = r.equilibrio
    word.add_paragraph(
        "Conferência do equilíbrio global (deve ser ~0): "
        f"ΣFy = {eq.get('residuo_fy_N', 0):.2e} N, ΣFx = {eq.get('residuo_fx_N', 0):.2e} N, "
        f"ΣM = {eq.get('residuo_mz_Nmm', 0):.2e} N·mm."
    )
    word.add_heading("Valores extremos", nivel)
    _tabela(word, ("Grandeza", "Valor", "Unidade", "x (m)"),
            [(e.rotulo, _br2(e.valor, 4), e.unidade, _br2(e.x_m, 4)) for e in r.extremos])
    word.add_heading("Verificações", nivel)
    if r.fator_seguranca is not None:
        word.add_paragraph(
            f"Fator de segurança ao escoamento (von Mises, Sy = {_br2(mat.Sy_MPa, 4)} MPa): "
            f"n = {_br2(r.fator_seguranca)}."
        )
    if r.flecha is not None:
        f = r.flecha
        word.add_paragraph(
            f"Flecha: {_br2(f.flecha_mm)} mm para o admissível {f.criterio} = {_br2(f.admissivel_mm)} mm "
            f"(vão {_br2(f.vao_m, 4)} m): utilização {f.utilizacao * 100:.0f} % — "
            + ("atende." if f.atende else "NÃO atende.")
        )
    if r.critica is not None:
        c = r.critica
        word.add_paragraph(
            f"Seção mais solicitada: x = {_br2(c.x_m, 4)} m, {c.ponto.lower()}: σ = {_br2(c.sigma_MPa)} MPa, "
            f"τ = {_br2(c.tau_MPa)} MPa, σ_VM = {_br2(c.von_mises_MPa)} MPa."
        )
    if r.fator_carga_critica is not None:
        word.add_paragraph(f"Fator de carga crítica (flambagem no plano): {_br2(r.fator_carga_critica)}.")
    for aviso in r.avisos:
        word.add_paragraph(aviso, style="List Bullet")
    if r.envoltoria is not None:
        word.add_heading("Envoltória das combinações", nivel)
        _tabela(word, ("Grandeza", "Combinação", "Valor", "Unidade", "x (m)"), [
            (g.grandeza, g.combinacao, _br2(g.valor, 4), g.unidade, _br2(g.x_m, 4)) for g in r.envoltoria.governantes
        ])
    word.add_heading("Diagramas", nivel)
    for imagem in imagens:
        word.add_picture(BytesIO(imagem.png), width=Cm(16))
        if imagem.legenda:
            word.add_paragraph(imagem.legenda)
    word.add_heading("Modelo em texto", nivel)
    word.add_paragraph(escrito)


def de_conteudo(conteudo: dict[str, Any] | None) -> v.ModeloDaViga | None:
    bruto = (conteudo or {}).get("modelo")
    if not isinstance(bruto, dict):
        return None
    try:
        return v.ModeloDaViga.model_validate(bruto)
    except ValueError:
        return None
