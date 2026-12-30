"""Memorial dos resultados do SolidWorks: Word completo, CSV e registro técnico do projeto.

Tudo sai do mesmo ``ResultadoFea`` da tela. As figuras usam os pontos brutos; a interpolação só colore a peça.
"""

from __future__ import annotations

import csv
import hashlib
from base64 import b64encode
from collections.abc import Sequence
from datetime import date
from io import BytesIO, StringIO
from typing import Any, cast

import numpy as np
from docx import Document

from app.calculo.fea import (
    METODO,
    VERSAO_DO_MOTOR,
    analise,
    campos,
    cena,
    criterios,
    desenho,
    historico,
    inventario,
    leitura,
    malha,
    solver,
)
from app.calculo.fea import fadiga as fadiga_do_solid
from app.calculo.fea.analise import Campo, Carregar, Conteudo
from app.calculo.fea.interpretacao import lugar
from app.calculo.fea.leitura import ESCALA_DE_TELA, MENOR_E_PIOR, ROTULOS, Vetor
from app.calculo.fea.verificacoes import deformacao_de_escoamento, num, pct, razao_teorica, uso
from app.calculo.registros import criar_registro_tecnico
from app.schemas import resultados_fea as s
from core.memorial_word import gerar_memorial_word_padrao

Bloco = dict[str, Any]

_SITUACAO = {"PASS": "Atende", "FAIL": "Não atende", "NOT_APPLICABLE": "Não se aplica", "NOT_EVALUATED": "Não avaliado"}
_TOM = {"PASS": "ok", "FAIL": "erro", "NOT_APPLICABLE": "neutro", "NOT_EVALUATED": "atencao"}
_TOM_DA_CONCLUSAO = {"APROVADO": "ok", "REPROVADO": "erro", "INCOMPLETO": "atencao", "BLOQUEADO": "erro"}
_ANALISE = {"linear": "Linear", "nao_linear": "Não linear"}
_VAZIO = "Não informado"
#: Na largura da página, mais triângulos que isso não mudam a figura e só atrasam o Word.
_TRIANGULOS = 60_000


def situacao(v: s.VerificacaoFea) -> str:
    """Item informativo que não atende é alerta: não decide a conclusão."""
    return "Alerta" if v.status == "FAIL" and not v.obrigatoria else _SITUACAO[v.status]


def _casas(grandeza: str) -> int:
    if grandeza.startswith(("tensao", "pressao")):
        return 1
    return 2 if grandeza in ("fos", "fadiga_fator") else 1 if grandeza == "fadiga_dano" else 3


# --------------------------------------------------------------------------- blocos


def _p(texto: str) -> Bloco:
    return {"tipo": "paragrafo", "texto": texto}


def _tabela(legenda: str, cabecalhos: list[str], linhas: list[list[Any]], larguras: list[int] | None = None,
            fonte: float = 8.5) -> Bloco:
    return {"tipo": "tabela", "legenda": legenda, "cabecalhos": cabecalhos, "linhas": linhas,
            "larguras": larguras or [1] * len(cabecalhos), "fonte": fonte}


def _imagem(png: bytes, legenda: str) -> Bloco:
    return {"tipo": "imagem", "png": png, "legenda": legenda, "largura_pol": 6.4}


def _ponto(p: s.Ponto) -> str:
    return "; ".join(num(x, 2) for x in p)


#: Campos que o leitor procura. As seis componentes do tensor ficam no capítulo do ponto crítico.
_PRINCIPAIS = ("tensao_vm", "tensao_int", "tensao_p1", "tensao_p3", "pressao_contato", "deformacao_total", "deformacao_plastica", "fos", "ures")


def _sem_tensor(grandezas: Sequence[str]) -> list[str]:
    """Só os campos principais; se nenhum deles veio, todos. O deslocamento por eixo só entra sem o resultante."""
    ficam = [g for g in grandezas if g in _PRINCIPAIS or (g in {"ux", "uy", "uz"} and "ures" not in grandezas)]
    return ficam or list(grandezas)


def _etapa(etapa: int | None) -> str:
    return "única" if etapa is None else str(etapa)


# --------------------------------------------------------------------------- figuras


class _Figuras:
    """Vistas e gráficos de uma rodada. A cor da peça é calculada uma vez por campo."""

    def __init__(self, estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, carregar: Carregar) -> None:
        self.r = r
        self.rodada = rodada
        self.unidade = rodada.unidade_da_carga
        self.fy = estudo.material.fy_MPa or r.fy_deduzido_MPa
        self.material = estudo.material
        self.conteudo: Conteudo = analise.abrir(rodada, carregar)
        self._direcoes: dict[tuple[str, ...], Vetor] = {}
        self._superficies: dict[tuple[str, ...], tuple[malha.Superficie, Vetor]] = {}
        self.completa = cena.superficie_completa(self.conteudo)
        self.pecas = analise.verificadas(rodada)
        #: Peça do ponto crítico, para a vista dela sozinha. Vazio quando o modelo é de uma peça só.
        self.critica = r.pico.componente if r.pico is not None and len(rodada.pecas) > 1 else ""

    def campo(self, grandeza: str, pecas: list[str] | None = None) -> Campo | None:
        return analise.so_das_pecas(self.conteudo.campo(grandeza, self.r.etapa_avaliada), pecas or self.pecas)

    def superficie(self, pecas: list[str] | None) -> tuple[malha.Superficie, Vetor] | None:
        """Superfície das peças da vista e o contorno das faces dela."""
        inteira = self.conteudo.superficie
        if inteira is None:
            return None
        chave = tuple(pecas or ())
        if chave not in self._superficies:
            por_no = next((c for c in self.conteudo.campos if c.tabela.local == "no"), None)
            sup = cena.recortar(inteira, por_no.tabela, list(chave)) if chave and por_no is not None else inteira
            self._superficies[chave] = (sup, malha.contorno(sup, malha.faces_da_superficie(sup)[0]))
        return self._superficies[chave]

    def _da_vista(self, grandeza: str, pecas: list[str] | None = None) -> Campo | None:
        """Se o pico só aparece no FOS, a figura da tensão mostra também os nós deduzidos dele."""
        c = self.campo(grandeza, pecas)
        if grandeza == "tensao_vm" and self.r.tensao_maxima_origem == "fos":
            fy = analise.fy_do_estudo(self.conteudo, self.r.etapa_avaliada, self.fy)
            return cena.completar_pelo_fos(c, self.campo("fos"), fy)
        return c

    def vista(self, grandeza: str, titulo: str, *, detalhe: float | None = None, limite: float | None = None,
              so_acima: bool = False, teto: float | None = None, pecas: list[str] | None = None) -> bytes | None:
        pecas = pecas or self.pecas
        c = self._da_vista(grandeza, pecas)
        if c is None:
            return None
        logaritmica = c.grandeza == "fadiga_vida"
        v = np.log10(np.maximum(c.valores, 1e-3)) if logaritmica else c.valores * ESCALA_DE_TELA[c.grandeza]
        sup, cor, contorno = None, v, None
        if cena.superficie_serve(self.conteudo, c.tabela) and (base := self.superficie(pecas)) is not None:
            sup, cor, _ = malha.superficie_colorida(base[0], c.tabela.xyz, v, _TRIANGULOS, completa=self.completa)
            contorno = base[1]
        chave = tuple(pecas or ())
        if chave not in self._direcoes:
            self._direcoes[chave] = desenho.melhor_direcao(sup, cor, c.tabela.xyz, v)
        i = int(np.argmin(v)) if c.grandeza in MENOR_E_PIOR else int(np.argmax(np.abs(v)))
        baixo = float(v.min()) if c.grandeza in {*MENOR_E_PIOR, "ux", "uy", "uz"} or v.min() < 0 else 0.0
        return desenho.vista(
            titulo=titulo, unidade=leitura.UNIDADES[c.grandeza], valores=cor, pontos=c.tabela.xyz, pontos_valor=v, sup=sup,
            contorno=contorno, limite=limite, casas=_casas(c.grandeza),
            pico=campos.medido(c.tabela, v, i), direcao=self._direcoes[chave], raio_do_detalhe=detalhe,
            faixa=(baixo, teto or float(v.max())), so_acima=so_acima, marca="fy" if grandeza == "tensao_vm" else "lim",
            ponto="nó" if c.tabela.local == "no" else "elemento", logaritmica=logaritmica,
            paleta="invertida" if grandeza in MENOR_E_PIOR else "sequencial")

    def regime(self) -> bytes | None:
        """A peça pintada pelo regime de cada ponto ao repetir a mesma carga."""
        c = analise.so_das_pecas(historico.derivados(self.rodada, self.material, self.conteudo)[0].get("regime"), self.pecas)
        if c is None:
            return None
        sup, cor, contorno = None, c.valores, None
        if cena.superficie_serve(self.conteudo, c.tabela) and (base := self.superficie(self.pecas)) is not None:
            fina, cor, _ = malha.superficie_colorida(base[0], c.tabela.xyz, c.valores, _TRIANGULOS, completa=self.completa)
            sup, cor = malha.em_classes(fina, cor, c.tabela.xyz, c.valores)
            contorno = base[1]
        return desenho.vista(
            titulo="Regime de cada ponto ao repetir a carga", unidade="", valores=cor, pontos=c.tabela.xyz, pontos_valor=c.valores, sup=sup,
            contorno=contorno, direcao=desenho.melhor_direcao(sup, cor, c.tabela.xyz, c.valores), faixa=(0.0, 3.0), paleta="regime",
            classes=historico.REGIMES)

    def curva_sn(self, x: s.FadigaDoSolid) -> bytes | None:
        """A curva S-N do ponto crítico, com o ponto pela vida lida e pela tensão do estudo associado."""
        material = next((p.material.nome for p in self.rodada.pecas if x.vida and p.nome == x.vida.componente), self.material.nome)
        curva = fadiga_do_solid.curva_do_ponto(x.curvas, material, x.eventos[0].R if len(x.eventos) == 1 else None)
        if curva is None:
            return None
        series = [desenho.Serie("curva S-N", curva.ciclos, curva.tensao_MPa)]
        if (c := x.conferencia) is not None and np.isfinite(c.vida_pela_curva):
            series.append(desenho.Serie("ponto crítico: tensão do estudo na curva", [c.vida_pela_curva], [c.sigma_eq_MPa], desenho.LARANJA, "destaque"))
        return desenho.grafico(f"Curva S-N{f' de {curva.material}' if curva.material else ''}", "ciclos", "tensão alternada [MPa]", series,
                               verticais=[("exigidos", x.vida_exigida)] if x.vida_exigida and x.unidade_da_vida == "ciclos" else [], logaritmico=True)

    def tamanho(self) -> float:
        sup = self.conteudo.superficie
        xyz = sup.vertices if sup is not None else self.conteudo.campos[0].tabela.xyz
        return float(np.ptp(xyz, axis=0).max())

    def distribuicao(self) -> bytes | None:
        """Curva acumulada: quanto da amostra fica abaixo de cada tensão."""
        c = self.campo("tensao_vm")
        if c is None:
            return None
        v = np.sort(c.valores)
        quais = np.unique(np.linspace(0, len(v) - 1, min(400, len(v))).astype(int))
        return desenho.grafico(
            "Distribuição acumulada da tensão de von Mises", "σvM [MPa]", "nós abaixo [%]",
            [desenho.Serie("acumulada", v[quais].tolist(), (100 * (quais + 1) / len(v)).tolist())],
            verticais=[("fy", self.fy)] if self.fy and self.fy < float(v[-1]) * 1.3 else [])

    def perfis(self) -> bytes | None:
        """Tensão ao longo do eixo mais comprido, nas faces mais carregadas."""
        c = self.campo("tensao_vm")
        if c is None or not self.r.faces:
            return None
        eixo = int(np.argmax(np.ptp(c.tabela.xyz, axis=0)))
        faces = {f.id: f for f in analise.faces_da_rodada(self.conteudo, c.tabela)[0]}
        piores = sorted((f for f in self.r.faces if not f.sem_carga and f.id in faces and len(faces[f.id].indices) >= 10),
                        key=lambda f: -f.estatistica.maximo)[:3]
        series = []
        for cor, f in zip(desenho.SERIES, piores, strict=False):
            i = faces[f.id].indices
            series.append(desenho.Serie(f.nome, c.tabela.xyz[i, eixo].tolist(), c.valores[i].tolist(), cor, "pontos"))
        if not series:
            return None
        nome = campos.EIXOS[eixo]
        return desenho.grafico(f"Tensão ao longo de {nome}, nas faces mais carregadas", f"{nome} [mm]", "σvM [MPa]", series,
                               horizontais=[("fy", self.fy)] if self.fy else [])

    def queda(self) -> bytes | None:
        if len(self.r.decaimento) < 2:
            return None
        x = [d.raio_mm for d in self.r.decaimento]
        return desenho.grafico("Queda da tensão a partir do pico", "raio em volta do pico [mm]", "σvM [MPa]", [
            desenho.Serie("média no raio", x, [d.media for d in self.r.decaimento]),
            desenho.Serie("mínimo no raio", x, [d.minimo for d in self.r.decaimento], desenho.CINZA),
        ], horizontais=[("fy", self.fy)] if self.fy else [])

    def lei(self) -> bytes | None:
        lei = self.r.lei
        if lei is None or not lei.tensao:
            return None
        series = [desenho.Serie("pontos da rodada", lei.deformacao, lei.tensao, desenho.AZUL, "pontos")]
        fim = max(lei.deformacao) * 1.05
        for curva, cor in ((lei.curva_elastica, desenho.CINZA), (lei.curva_bilinear, desenho.LARANJA)):
            if curva is not None:
                x = np.unique(np.r_[[a for a in curva.x if a <= fim], min(fim, curva.x[-1])])
                series.append(desenho.Serie(curva.rotulo, x.tolist(), np.interp(x, curva.x, curva.y).tolist(), cor, "tracejada"))
        return desenho.grafico("Tensão contra deformação nos pontos comuns", "ESTRN [%]", "σvM [MPa]", series,
                               horizontais=[("fy", self.fy)] if self.fy else [])

    def evolucao(self, grandeza: str = "tensao_vm") -> bytes | None:
        pontos = [e for e in self.r.evolucao if grandeza in e.valores]
        if len(pontos) < 2:
            return None
        x, eixo = self.ao_longo([e.etapa for e in pontos])
        unidade = leitura.UNIDADES[grandeza]
        return desenho.grafico(
            f"{leitura.ROTULOS[grandeza]}: {'menor' if grandeza == 'fos' else 'maior'} valor por etapa",
            eixo, unidade or "valor",
            [desenho.Serie("pior valor", x, [e.valores[grandeza] for e in pontos])],
            horizontais=[("fy", self.fy)] if self.fy and grandeza == "tensao_vm" else [])

    def ao_longo(self, etapas: list[int | None]) -> tuple[list[float], str]:
        """Eixo dos gráficos por etapa: a carga, se ela só sobe; com ciclos, o tempo."""
        dados = {e.etapa: e for e in self.r.evolucao}
        cargas = [dados[e].carga for e in etapas if e in dados]
        tempos = [dados[e].tempo_s for e in etapas if e in dados]
        ciclos = any(dados[e].fase == "alivio" for e in etapas if e in dados)
        if not ciclos and all(x is not None for x in cargas):
            return [cast(float, x) for x in cargas], f"carga [{self.unidade}]"
        if all(x is not None for x in tempos):
            return [cast(float, x) for x in tempos], "tempo [s]"
        return [float(e or 0) for e in etapas], "etapa"

    def carga_no_tempo(self) -> bytes | None:
        """A curva de tempo da carga, com as etapas exportadas em cima."""
        com = [e for e in self.r.evolucao if e.carga is not None and e.tempo_s is not None]
        if len(com) < 2:
            return None
        x, y = [cast(float, e.tempo_s) for e in com], [cast(float, e.carga) for e in com]
        series = [desenho.Serie("etapas exportadas", x, y, desenho.AZUL, "pontos")]
        principal = [c for c in self.r.solver.cargas if len(c.curva) > 1]
        maior = max((abs(b) for c in principal[:1] for _, b in c.curva), default=0.0)
        if len(principal) == 1 and maior:
            fator = max(abs(v) for v in y) / maior
            series.insert(0, desenho.Serie("curva do estudo", [a for a, _ in principal[0].curva], [b * fator for _, b in principal[0].curva], desenho.CINZA))
        return desenho.grafico("Carga ao longo do tempo", "tempo [s]", f"carga [{self.unidade}]", series)

    def carga_contra(self, p: s.PecaLida, medida: str) -> bytes | None:
        """Carga contra o deslocamento ou a deformação da peça, na ordem em que as etapas acontecem."""
        valores, eixo = (p.deslocamento_mm, "deslocamento máximo [mm]") if medida == "deslocamento" else (p.deformacao_pct, "ESTRN máxima [%]")
        dados = {e.etapa: e for e in self.r.evolucao}
        com = [(v, cast(float, dados[e].carga)) for e, v in zip(p.etapas, valores, strict=True) if v is not None and dados[e].carga is not None]
        if len(com) < 3:
            return None
        com = [(0.0, 0.0), *com]
        quem = f" em {p.nome}" if p.nome else ""
        nome = "deslocamento" if medida == "deslocamento" else "deformação"
        return desenho.grafico(f"Carga contra {nome}{quem}", eixo, f"carga [{self.unidade}]", [
            desenho.Serie("caminho da carga", [a for a, _ in com], [b for _, b in com])])

    def por_peca(self) -> bytes | None:
        """Tensão máxima de cada peça verificada, etapa a etapa, em % do fy dela."""
        series = [(p.nome, p.etapas, [100 * (x or 0.0) / (p.fy_MPa or 1.0) for x in p.tensao_MPa])
                  for p in self.r.pecas if p.verificada and p.fy_MPa and all(x is not None for x in p.tensao_MPa)]
        series.sort(key=lambda x: -max(x[2]))
        return self.por_etapa("Tensão máxima de cada peça, em relação ao fy dela", "σvM / fy [%]", series[:len(desenho.SERIES)])

    def por_etapa(self, titulo: str, eixo: str, series: list[tuple[str, list[int | None], list[float]]]) -> bytes | None:
        """Séries por etapa, contra a carga ou o tempo."""
        uteis = [x for x in series if len(x[1]) >= 2]
        if not uteis:
            return None
        return desenho.grafico(titulo, self.ao_longo([e for _, etapas, _ in uteis for e in etapas])[1], eixo, [
            desenho.Serie(nome, self.ao_longo(etapas)[0], valores, cor)
            for (nome, etapas, valores), cor in zip(uteis, desenho.SERIES, strict=False)])

    def deformada(self) -> tuple[bytes, float, float] | None:
        """A peça com o deslocamento ampliado, colorida por ele. Devolve também a ampliação e o máximo em mm."""
        lido = solver.deslocamento(self.conteudo, self.r.etapa_avaliada)
        if lido is None:
            return None
        base, u = lido
        if self.pecas is not None:
            m = historico.da_peca(base.tabela, self.pecas)
            if not m.any():
                return None
            base, u = cast(Campo, analise.so_das_pecas(base, self.pecas)), u[m]
        v = np.linalg.norm(u, axis=1)
        maior = float(v.max())
        if maior <= 0:
            return None
        fator = desenho.redondo(0.08 * self.tamanho() / maior)
        pontos = base.tabela.xyz + fator * u
        sup, cor, contorno = None, v, None

        def mover(xyz: Vetor) -> Vetor:
            return np.asarray(xyz + fator * np.column_stack(
                [campos.na_posicao(base.tabela, u[:, k], xyz, np.inf)[0] for k in range(3)]), dtype=np.float64)

        if cena.superficie_serve(self.conteudo, base.tabela) and (inteira := self.superficie(self.pecas)) is not None:
            original, linhas = inteira
            fina, cor, _ = malha.superficie_colorida(original, base.tabela.xyz, v, _TRIANGULOS, completa=self.completa)
            sup = malha.Superficie(mover(fina.vertices), fina.triangulos)
            contorno = mover(linhas.reshape(-1, 3)).reshape(linhas.shape)
        i = int(np.argmax(v))
        movida = leitura.Tabela(base.tabela.ids, pontos, {}, base.tabela.componentes, base.tabela.componente, "no")
        png = desenho.vista(
            titulo=f"Deformada ampliada {num(fator, 0 if fator >= 1 else 2)} vezes", unidade="mm", valores=cor, pontos=pontos, pontos_valor=v,
            sup=sup, contorno=contorno, casas=3, pico=campos.medido(movida, v, i), direcao=self._direcoes.get(tuple(self.pecas or ())), faixa=(0.0, maior))
        return png, fator, maior


# --------------------------------------------------------------------------- tabelas


def tabela_dos_campos(r: s.ResultadoDaRodada) -> Bloco:
    """Os campos da etapa avaliada. As outras etapas estão na evolução."""
    desta = [c for c in r.campos if c.etapa == r.etapa_avaliada and not c.grandeza.startswith("fadiga_")]
    ficam = _sem_tensor([c.grandeza for c in desta])
    return _tabela(
        "Resumo dos campos na etapa avaliada",
        ["Campo", "Etapa", "Pontos", "Média", "P95", "Mínimo", "Máximo", "Local do extremo"],
        [[f"{c.rotulo}" + (f" [{c.unidade}]" if c.unidade else ""), _etapa(c.etapa), num(c.estatistica.n, 0),
          *(num(x, _casas(c.grandeza)) for x in (c.estatistica.media, c.estatistica.p95, c.estatistica.minimo, c.estatistica.maximo)),
          (f"{'nó' if c.local == 'no' else 'elem.'} {p.id}" if (p := c.minimo if c.grandeza == "fos" else c.maximo) else "")]
         for c in desta if c.grandeza in ficam],
        [2300, 600, 850, 950, 950, 950, 950, 1400], 8)


def faces_principais(r: s.ResultadoDaRodada, por_peca: int = 5, total: int = 24) -> list[s.FaceLida]:
    """As faces mais tensionadas de cada peça, da pior para a melhor. Poucas faces saem todas, na ordem da tela."""
    if len(r.faces) <= total:
        return r.faces
    contagem: dict[str, int] = {}
    ficam = []
    for f in sorted(r.faces, key=lambda f: -f.estatistica.maximo):
        peca = f.id.partition("@")[2]
        contagem[peca] = contagem.get(peca, 0) + 1
        if contagem[peca] <= (por_peca if peca else total):
            ficam.append(f)
    return ficam[:total]


def tabela_das_faces(r: s.ResultadoDaRodada) -> Bloco:
    principais = faces_principais(r)
    return _tabela(
        "Tensão de von Mises por face [MPa]" + (f": as {len(principais)} principais de {len(r.faces)}" if len(principais) < len(r.faces) else ""), ["Face", "Nós", "Média", "P95", "Máximo", "> fy", "Pico em (x; y; z) mm"],
        [[f.nome + (" (sem carga)" if f.sem_carga else ""), num(f.estatistica.n, 0), num(f.estatistica.media, 1), num(f.estatistica.p95, 1),
          num(f.estatistica.maximo, 1), pct(f.acima_fy_pct, 1), _ponto(f.pico.ponto)] for f in principais],
        [2700, 700, 950, 950, 950, 800, 2310], 8)


def tabela_das_zonas(r: s.ResultadoDaRodada) -> Bloco:
    oque = "nós" if r.zonas_grandeza == "tensao_vm" else "elementos"
    unidade = leitura.UNIDADES[r.zonas_grandeza or "tensao_vm"]
    return _tabela(
        f"Zonas acima de {num(r.zonas_limite, 3 if unidade == '%' else 0)} {unidade}",
        ["Zona", oque.capitalize(), "Centro (x; y; z) mm", "Tamanho (x × y × z) mm", f"Máximo [{unidade}]"],
        [[str(i), num(z.n, 0), _ponto(z.centro), " × ".join(num(x, 1) for x in z.caixa_mm), num(z.maximo, 3 if unidade == "%" else 1)]
         for i, z in enumerate(r.zonas[:15], 1)], [700, 1000, 3000, 3000, 1660], 8)


NATUREZAS = {"normativo": "normativo", "projeto": "requisito de projeto", "analogia": "analogia", "exploratorio": "indicador",
             "controle": "controle dos dados"}


def papel(v: s.VerificacaoFea) -> str:
    """Como a verificação pesa no parecer: obrigatória ou informativa, e de que natureza é a regra."""
    return ("obrigatória" if v.obrigatoria else "informativa") + f", {NATUREZAS[v.natureza]}"


def quadro_das_verificacoes(r: s.ResultadoDaRodada) -> Bloco:
    return _tabela(
        "Quadro das verificações", ["Regra", "Verificação", "Papel no parecer", "Valor", "Limite", "Uso", "Situação"],
        [[v.regra or "—", v.titulo, papel(v), _medida(v.demanda, v.unidade), _medida(v.capacidade, v.unidade),
          uso(v.utilizacao), situacao(v)] for v in r.verificacoes],
        [900, 2700, 1700, 1100, 1100, 760, 1100], 8)


def _escopo(estudo: s.EstudoFea, rodada: s.Rodada, resultado: s.ResultadoFea) -> list[Bloco]:
    """O que o engenheiro definiu antes do parecer, e a revisão das regras que o produziu."""
    e = estudo.escopo
    modos = {"elastico": "resposta elástica exigida", "plastico": "deformação plástica excessiva", "local": "falha local",
             "fadiga": "fadiga", "deslocamento": "deslocamento"}
    linhas = [["Peça", e.peca or "não definida"], ["Uso previsto", e.uso or "não definido"],
              ["Combinações de carga", e.combinacoes or "—"],
              ["Modos de falha verificados", "; ".join(modos[m] for m in e.modos) or "não definidos"],
              ["Limite plástico como decisório", e.justificativa_plastica or "não: aparece só como referência, por analogia"],
              ["Responsável pela aceitação", e.responsavel or "—"],
              ["Revisão das regras", resultado.revisao_das_regras]]
    r = next(x for x in resultado.rodadas if x.chave == rodada.chave)
    if "fadiga" in e.modos and (e.fadiga != "pendente" or not r.fadigas):
        linhas.append(["Fadiga", {"pendente": "pendente", "atende": "atende", "nao_atende": "não atende"}[e.fadiga]
                       + (f": {e.evidencia_da_fadiga}" if e.evidencia_da_fadiga else "")])
    if r.fadigas:
        c = estudo.criterios
        linhas.append(["Fadiga pelo SolidWorks", "estudo " + ", ".join(f"“{x.estudo}”" for x in r.fadigas)
                       + (f"; {num(c.ciclos_exigidos, 0)} ciclos exigidos" if c.ciclos_exigidos else "; ciclos exigidos: os do evento")
                       + f"; limite de dano {pct(c.limite_de_dano_pct, 0)}"
                       + (f"; fator de carga ≥ {num(c.fator_de_fadiga_requerido, 2)}" if c.fator_de_fadiga_requerido else "")])
        if e.justificativa_da_fadiga:
            linhas.append(["Ressalvas da fadiga aceitas por", e.justificativa_da_fadiga])
    blocos: list[Bloco] = [
        _p("O parecer considera obrigatórias só as verificações que o escopo pede. Analogias e indicadores aparecem como referência. "
           "Sem escopo, nenhum requisito obrigatório existe e o parecer fica INCOMPLETO."),
        _tabela("Escopo do estudo", ["Item", "Definição"], linhas, [3000, 6360]),
    ]
    if estudo.modelo is not None:
        mod = estudo.modelo
        nome = f"{mod.nome} {mod.revisao}".strip()
        mudou = resultado.mudancas_do_modelo
        blocos.append(_p(f"Escopo e critérios aplicados do modelo “{nome}”."
                         + (" O estudo mudou os itens abaixo em relação ao modelo." if mudou else " O estudo não mudou nenhum item do modelo.")))
        if mudou:
            blocos.append(_tabela("Mudanças em relação ao modelo", ["Item", "No modelo", "Neste estudo"],
                                  [list(x) for x in mudou], [3400, 2980, 2980]))
    fora = [p for p in rodada.pecas if not p.verificar]
    if fora:
        blocos.append(_tabela("Peças fora da verificação", ["Peça", "Justificativa e papel no caminho da carga"],
                              [[p.nome, p.justificativa or "sem justificativa"] for p in fora], [3000, 6360]))
    if rodada.vinculos_declarados:
        intencao = {"montagem": "montagem", "operacao": "operação", "erro": "erro do modelo"}
        blocos.append(_tabela("Vínculos com deslocamento imposto", ["Vínculo", "Representa", "Justificativa"],
                              [[d.nome, intencao[d.intencao], d.justificativa or "—"] for d in rodada.vinculos_declarados], [3000, 1800, 4560]))
    return blocos


def _medida(valor: float | None, unidade: str) -> str:
    if valor is None:
        return "—"
    casas = 0 if abs(valor) >= 1000 else 1 if abs(valor) >= 100 else 3 if unidade == "%" and abs(valor) < 10 else 2
    return f"{num(valor, casas)} {unidade}".strip()


# --------------------------------------------------------------------------- capítulos


def _arquivos(rodada: s.Rodada, carregar: Carregar) -> Bloco:
    """Um arquivo por linha; acima de 12, uma linha por tipo, com o hash do conjunto."""
    itens = []
    for a in rodada.arquivos:
        meta = leitura.ler_uma_vez(a.sha256, *carregar(a.sha256)).meta
        itens.append((a, meta, a.etapa if a.etapa is not None else meta.etapa))
    legenda = "Arquivos lidos"
    if len(itens) <= 12:
        linhas = [[a.nome or meta.nome, meta.plotagem or ", ".join(c.rotulo for c in meta.colunas), _etapa(etapa),
                   "—" if meta.tipo == "estudo" else f"{num(meta.n, 0)} {'nós' if meta.local == 'no' else 'elementos'}", meta.data or "—", a.sha256[:12]]
                  for a, meta, etapa in itens]
    else:
        legenda += ". Nos grupos, o SHA-256 é o do conjunto, na ordem das etapas"
        grupos: dict[tuple[str, str], list[Any]] = {}
        for item in itens:
            meta = item[1]
            oque = "Dados do estudo" if meta.tipo == "estudo" else ", ".join(c.rotulo for c in meta.colunas if c.grandeza in _PRINCIPAIS) or meta.plotagem
            grupos.setdefault((oque, meta.local or ""), []).append(item)
        linhas = []
        for (oque, local), do_grupo in grupos.items():
            do_grupo.sort(key=lambda k: -1 if k[2] is None else k[2])
            ns = [m.n for _, m, _ in do_grupo]
            n = num(ns[0], 0) if min(ns) == max(ns) else f"{num(min(ns), 0)} a {num(max(ns), 0)}"
            soma = hashlib.sha256("".join(a.sha256 for a, _, _ in do_grupo).encode()).hexdigest()
            um = len(do_grupo) == 1
            linhas.append([
                (do_grupo[0][0].nome or do_grupo[0][1].nome) if um else f"{len(do_grupo)} arquivos: {do_grupo[0][0].nome or do_grupo[0][1].nome} e as outras etapas",
                oque, "—" if not local else "; ".join(_etapa(e) for _, _, e in do_grupo), "—" if not local else f"{n} {'nós' if local == 'no' else 'elementos'}",
                do_grupo[0][1].data or "—", do_grupo[0][0].sha256[:12] if um else soma[:12]])
    if rodada.stl:
        linhas.append([rodada.stl_nome or "modelo.stl", "Geometria (STL)", "—", "—", "—", rodada.stl[:12]])
    return _tabela(legenda, ["Arquivo", "Conteúdo", "Etapa", "Pontos", "Data", "SHA-256 (início)"], linhas, [2500, 2200, 1100, 1300, 1060, 1200], 7.5)


def _dados(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, carregar: Carregar) -> list[Bloco]:
    da_etapa = analise.dados_da_etapa(rodada, r.etapa_avaliada, analise.abrir(rodada, carregar))
    u = rodada.unidade_da_carga

    def carga(x: float | None) -> str:
        return f"{num(x, 2)} {u}" if x is not None else _VAZIO

    dados = [
        ["Modelo", rodada.modelo or _VAZIO], ["Estudo", rodada.estudo or _VAZIO], ["Tipo de análise", _ANALISE[rodada.analise]],
        ["Etapa avaliada", _etapa(r.etapa_avaliada)], ["Carga aplicada", rodada.descricao_da_carga or _VAZIO],
        ["Carga na etapa", carga(da_etapa.carga)], ["Carga nominal", carga(rodada.carga_nominal)],
        ["Carga de verificação", carga(rodada.carga_de_verificacao)], ["Reação na etapa", carga(da_etapa.reacao)],
        ["Vínculos", rodada.vinculos or _VAZIO], ["Contato", rodada.contato or _VAZIO], ["Malha", rodada.malha or _VAZIO],
        ["Tamanho do elemento", f"{num(rodada.tamanho_do_elemento_mm, 2)} mm" if rodada.tamanho_do_elemento_mm else _VAZIO],
    ]
    faltam = [nome for nome, valor in dados if valor == _VAZIO]
    informados = [[nome, valor] for nome, valor in dados if valor != _VAZIO]
    if faltam:
        informados.append(["Não informado", "; ".join(faltam)])
    return [
        _tabela("Rodada analisada", ["Dado", "Valor"], cast(list[list[Any]], informados), [2600, 6760]),
        _arquivos(rodada, carregar),
        *_unidades_e_cobertura(r),
    ]


def _unidades_e_cobertura(r: s.ResultadoDaRodada) -> list[Bloco]:
    """De onde veio cada unidade e o que a rodada cobre: o que se precisa para confiar nos números."""
    blocos: list[Bloco] = []
    linhas = [[x.arquivo + (" (corrigido)" if x.corrigido else ""),
               inventario.familias(x.grandezas, x.unidades) or ("superfície (STL)" if x.tipo == "stl" else _VAZIO), x.coordenadas or _VAZIO]
              for x in r.inventario if x.unidades or x.coordenadas]
    if linhas:
        if len(linhas) > 14:
            vistas: dict[tuple[str, str], int] = {}
            for linha in linhas:
                vistas[linha[1], linha[2]] = vistas.get((linha[1], linha[2]), 0) + 1
            linhas = [[f"{n} arquivos" if n > 1 else "1 arquivo", *chave] for chave, n in vistas.items()]
        blocos.append(_tabela("Unidades: como veio no arquivo e como foi usada", ["Arquivo", "Grandezas e unidade", "Coordenadas"],
                              linhas, [2600, 5160, 1600], 7.5))
    c = r.cobertura
    principais = [(g, linha) for g, linha in zip(c.grandezas, c.pontos, strict=True) if g in inventario.PRINCIPAIS] if c else []
    if c is not None and principais and len(c.etapas) > 1:
        blocos.append(_tabela(
            "Pontos por grandeza e etapa (— é falta)", ["Grandeza", *[f"Etapa {e}" if e is not None else "Única" for e in c.etapas]],
            [[ROTULOS.get(g, g), *[num(n, 0) if n else "—" for n in linha]] for g, linha in principais],
            [2400, *[max(500, 6960 // len(c.etapas))] * len(c.etapas)], 7))
    if c is not None:
        cobre = (f"O CSV de tensão cobre {pct(c.superficie_coberta_pct, 0)} da superfície da peça."
                 if c.superficie_coberta_pct is not None else "")
        texto = " ".join(x for x in (cobre, *c.avisos[1 if cobre and c.avisos and c.avisos[0].startswith("O CSV") else 0:]) if x)
        if texto:
            blocos.append(_p(texto))
    return blocos


def _material(estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> list[Bloco]:
    m = estudo.material
    rodada = next(x for x in estudo.rodadas if x.chave == r.chave)
    fy = m.fy_MPa or r.fy_deduzido_MPa
    linhas = [
        ["Material", m.nome or _VAZIO], ["Módulo de elasticidade E", f"{num(m.E_MPa, 0)} MPa"], ["Coeficiente de Poisson ν", num(m.nu, 2)],
        ["Escoamento fy", f"{num(m.fy_MPa, 0)} MPa" if m.fy_MPa else _VAZIO],
        ["Ruptura fu", f"{num(m.fu_MPa, 0)} MPa" if m.fu_MPa else _VAZIO],
        ["Módulo tangente Et", f"{num(m.Et_MPa, 0)} MPa" if m.Et_MPa is not None else _VAZIO], ["Origem dos dados", m.origem or _VAZIO],
    ]
    if r.fy_deduzido_MPa:
        linhas.append(["fy que o estudo usou (σvM · FOS)", f"{num(r.fy_deduzido_MPa, 1)} MPa, em {r.fy_deduzido_n} nós"])
    blocos = [_tabela("Material", ["Propriedade", "Valor"], cast(list[list[Any]], linhas), [4000, 5360])]
    if len(rodada.pecas) > 1:
        blocos.append(_tabela(
            "Material de cada peça", ["Peça", "Material", "E [MPa]", "fy [MPa]", "fu [MPa]", "Modelo", "Entra na verificação"],
            [[p.nome, p.material.nome or "—", num(p.material.E_MPa, 0), num(p.material.fy_MPa, 0), num(p.material.fu_MPa, 0),
              "elástico linear" if p.elastica or rodada.analise == "linear" else "com plasticidade", "sim" if p.verificar else "não"] for p in rodada.pecas],
            [1800, 2460, 900, 800, 800, 1400, 1200], 8))
    if fy:
        blocos += [{"tipo": "formula", "texto": x} for x in (
            f"σvM / ESTRN = 3E / [2(1 + ν)] = 3 · {num(m.E_MPa, 0)} / [2(1 + {num(m.nu, 2)})] = {num(razao_teorica(m), 0)} MPa",
            f"ESTRN no escoamento = fy / {num(razao_teorica(m), 0)} = {pct(100 * deformacao_de_escoamento(m, fy), 4)}",
        )]
    return blocos


def _tensao(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    blocos = [tabela_dos_campos(r)]
    limite = f.fy
    if (png := f.vista("tensao_vm", "Tensão de von Mises", limite=limite)) is not None:
        legenda = ("Tensão de von Mises na peça. Onde não há nó exportado, a superfície fica cinza." if f.conteudo.superficie is not None
                   else "Tensão de von Mises nos pontos exportados.")
        if r.tensao_maxima_origem == "fos":
            legenda += " Nos nós que só vieram no fator de segurança, a tensão é fy/FOS."
        if f.pecas is not None:
            legenda += " Aparecem só as peças verificadas."
        blocos.append(_imagem(png, legenda))
        sozinha = [f.critica] if f.critica else None
        if sozinha and (png_ := f.vista("tensao_vm", f"Tensão de von Mises em {f.critica}", limite=limite, pecas=sozinha)) is not None:
            blocos.append(_imagem(png_, f"{f.critica}, a peça do ponto crítico, sem as outras."))
        raio = max(4 * campos.espacamento(cast(Campo, f._da_vista("tensao_vm")).tabela.xyz), 0.12 * f.tamanho())
        detalhe = f.vista("tensao_vm", "Detalhe do pico", limite=limite, detalhe=raio, pecas=sozinha)
        blocos.append(_imagem(cast(bytes, detalhe), "Detalhe da região do pico."))
    if (png := f.distribuicao()) is not None:
        blocos.append(_imagem(png, "Fração dos nós abaixo de cada tensão."))
    if (png := f.queda()) is not None:
        blocos.append(_imagem(png, "Tensão média e mínima dos nós em volta do pico."))
    vm = next((c for c in r.campos if c.grandeza == "tensao_vm" and c.etapa == r.etapa_avaliada), None)
    if vm is not None:
        blocos.append(_tabela("Os 20 nós mais solicitados", ["Nó", "σvM [MPa]", "X [mm]", "Y [mm]", "Z [mm]", "Componente"],
                              [[str(p.id), num(p.valor, 1), *(num(x, 2) for x in p.ponto), p.componente or "—"] for p in vm.piores],
                              [1200, 1400, 1500, 1500, 1500, 2260], 8))
    return blocos


def _faces(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    blocos = [tabela_das_faces(r)]
    if (png := f.perfis()) is not None:
        blocos.append(_imagem(png, "Cada ponto é um nó exportado."))
    if r.simetria:
        blocos.append(_tabela(
            "Simetria da distribuição", ["Plano", "Pares de nós", "Diferença mediana", "90 % dos pares abaixo de"],
            [[f"{x.eixo} = {num(x.plano_mm, 2)} mm", num(x.pares, 0), pct(x.diferenca_mediana_pct, 1), pct(x.diferenca_p90_pct, 1)]
             for x in r.simetria]))
    if r.medidas:
        blocos.append(_tabela(
            "Dimensões medidas nos pontos", ["Medida", "De [mm]", "Até [mm]", "Distância [mm]"],
            [[x.nome, num(x.de_mm, 2), num(x.ate_mm, 2), num(x.valor_mm, 2)]
             for x in [*[x for x in r.medidas if x.tipo == "planos"][:12], *[x for x in r.medidas if x.tipo != "planos"]]], [4800, 1500, 1500, 1560]))
    return blocos


def _escoamento(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    if r.zonas_grandeza is None:
        return []
    if not r.zonas:
        return [_p("Nenhum ponto dos arquivos passa do limite de escoamento.")]
    blocos = [_p(f"{num(r.zonas_n, 0)} de {num(r.zonas_total, 0)} pontos ({pct(100 * r.zonas_n / r.zonas_total, 1)}) passam do limite. "
                 "Pontos vizinhos acima do limite formam uma zona."), tabela_das_zonas(r)]
    if (png := f.vista(r.zonas_grandeza, "Pontos acima do limite de escoamento", limite=r.zonas_limite, so_acima=True)) is not None:
        blocos.append(_imagem(png, "Em vermelho, os pontos acima do limite, visíveis também através da peça."))
    return blocos


def _outros(f: _Figuras) -> list[Bloco]:
    textos = {
        "deformacao_total": "Deformação total equivalente", "deformacao_plastica": "Deformação plástica equivalente", "fos": "Fator de segurança",
        "ures": "Deslocamento resultante", "ux": "Deslocamento em X", "uy": "Deslocamento em Y", "uz": "Deslocamento em Z",
        "tensao_p1": "Tensão principal P1", "tensao_p3": "Tensão principal P3", "pressao_contato": "Pressão de contato",
    }
    blocos = []
    ficam = _sem_tensor([g for g in textos if f.campo(g) is not None])
    for grandeza, nome in textos.items():
        if grandeza in ficam and (png := f.vista(grandeza, nome)) is not None:
            blocos.append(_imagem(png, f"{nome} na etapa {_etapa(f.r.etapa_avaliada)}."))
    return blocos


def _lei(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    if r.lei is None or not r.lei.tensao:
        return []
    blocos = [_p(f"Fonte: {r.lei.fonte}.")]
    if (png := f.lei()) is not None:
        blocos.append(_imagem(png, "Pontos medidos contra a lei elástica e a lei bilinear do material informado."))
    v = next((x for x in r.verificacoes if x.codigo == "lei"), None)
    if v is not None:
        blocos.append(_p(f"Razão σvM / ESTRN: {v.substituicao}. {v.texto}"))
    return blocos


_PRIORIDADE = {"bloqueia": "Bloqueia", "obrigatoria": "Exigido", "complementa": "Completa"}


def _roteiro(r: s.ResultadoDaRodada) -> list[Bloco]:
    """Os passos em ordem: primeiro o que bloqueia, depois o que o escopo exige, por fim o que completa os dados."""
    if not r.roteiro:
        return []
    return [
        _p("Cada passo diz o que falta, como resolver e onde. Os passos que bloqueiam vêm primeiro: enquanto houver um, "
           "o parecer não sai. Os exigidos são os que o escopo torna obrigatórios; os demais completam os dados."),
        _tabela("Passos para fechar o estudo", ["Nº", "Peso", "O que falta", "Como resolver", "Onde"],
                [[str(i), _PRIORIDADE[x.prioridade], x.titulo, x.acao or "—", x.onde] for i, x in enumerate(r.roteiro, 1)],
                [500, 1000, 2700, 3460, 1700]),
    ]


def _verificacoes(r: s.ResultadoDaRodada) -> list[Bloco]:
    blocos = [quadro_das_verificacoes(r)]
    for v in r.verificacoes:
        if v.status == "NOT_APPLICABLE":
            continue
        tom = "atencao" if v.status == "FAIL" and not v.obrigatoria else _TOM[v.status]
        blocos.append({"tipo": "subtitulo", "texto": v.titulo, "tom": tom})
        if v.equacao:
            blocos.append({"tipo": "formula", "texto": v.equacao})
        texto = " ".join(x for x in (f"{v.substituicao}." if v.substituicao else "", v.texto, f"Referência: {v.referencia}." if v.referencia else "") if x)
        blocos.append({"tipo": "destaque", "rotulo": f"{situacao(v)}.", "texto": texto or "—", "tom": tom})
        rastro = [f"Regra {v.regra} ({papel(v)}), revisão {v.revisao}" if v.regra else "", f"etapa {v.etapa}" if v.etapa is not None else "",
                  f"dados: {v.evidencia}" if v.evidencia else ""]
        if any(rastro):
            blocos.append(_p("; ".join(x for x in rastro if x) + "."))
        if v.proxima_acao:
            blocos.append(_p(f"Próxima ação: {v.proxima_acao}"))
    return blocos


def _exigencia(codigo: str, p: s.CriteriosDoProjeto, alvo: float | None, unidade: str) -> str:
    return {
        "c1": f"|Δa₂ − Δa₁| ≤ {num(p.acomodacao_mm, 2)} mm", "c2": f"Δa residual ≤ {num(p.abertura_residual_mm, 2)} mm",
        "c3": f"sem cruzar a reta TES até {num(alvo, 2)} {unidade}" if alvo else "sem cruzar a reta TES", "c4": "taxas ≤ 1,00",
        "c5": f"índice ≥ {num(p.engajamento_minimo, 1)}", "c6": "ensaio sem dano", "c7": f"desvio ≤ {pct(p.equilibrio_pct, 1)}",
    }[codigo]


def _medido(v: s.VerificacaoFea, r: s.ResultadoDaRodada, unidade: str) -> str:
    if v.status in ("NOT_EVALUATED", "NOT_APPLICABLE") and v.codigo != "c6":
        return "—"
    if v.codigo in ("c1", "c2"):
        return f"{num(v.demanda, 3)} mm"
    if v.codigo == "c3":
        tes = r.tes
        if tes is not None and tes.carga_tes is not None:
            return f"cruza em {num(tes.carga_tes, 2)} {unidade}"
        return f"sem cruzar até {num(v.capacidade, 2)} {unidade}"
    if v.codigo == "c4":
        return num(v.demanda, 2)
    if v.codigo == "c5":
        return num(v.capacidade, 2)
    if v.codigo == "c6":
        return {"PASS": "atende", "FAIL": "não atende"}.get(v.status, "pendente")
    return pct(v.demanda, 2)


def _criterios(f: _Figuras, estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada) -> list[Bloco]:
    """C1 a C7 do projeto: o quadro, a abertura da boca, a curva do método TES, os pinos e o giro livre da porca."""
    p = estudo.projeto
    if not p.usar:
        return []
    u = f.unidade
    alvo = p.sobrecarga or rodada.carga_de_verificacao
    dos = [v for v in r.verificacoes if v.codigo in criterios.TITULOS]
    blocos: list[Bloco] = [
        _p("Critérios propostos no memorial da ferramenta (Rev. C). Os limites são de projeto e precisam da aprovação do responsável técnico. "
           "A abertura da boca é a variação da distância entre dois nós frente a frente: Δa = ‖(r_D + u_D) − (r_E + u_E)‖ − ‖r_D − r_E‖."),
        _tabela("Critérios do projeto", ["Critério", "Exigência", "Medido", "Situação"],
                [[v.titulo, _exigencia(v.codigo, p, alvo, u), _medido(v, r, u), situacao(v)] for v in dos], [2600, 3000, 2160, 1600]),
    ]
    if r.aberturas_da_boca:
        blocos.append(_tabela("Pares de nós da boca", ["Par", "Nó E", "Nó D", "Distância inicial [mm]"],
                              [[a.nome, str(a.e), str(a.d), num(a.distancia_mm, 3)] for a in r.aberturas_da_boca], [3000, 1800, 1800, 2760]))
        etapas = list(dict.fromkeys(e for a in r.aberturas_da_boca for e in a.etapas))
        dados = {e.etapa: e for e in r.evolucao}
        blocos.append(_tabela(
            "Abertura da boca em cada etapa [mm]", ["Etapa", f"Carga [{u}]", "Fase", *(a.nome for a in r.aberturas_da_boca)],
            [[_etapa(e), num(dados[e].carga, 2) if e in dados else "—", "alívio" if e in dados and dados[e].fase == "alivio" else "carga",
              *(num(a.abertura_mm[a.etapas.index(e)], 3) if e in a.etapas else "—" for a in r.aberturas_da_boca)] for e in etapas]))
        if (png := f.por_etapa("Abertura da boca em cada etapa", "Δa [mm]",
                               [(a.nome, a.etapas, a.abertura_mm) for a in r.aberturas_da_boca])) is not None:
            blocos.append(_imagem(png, "Se a abertura cresce nos alívios, a boca não volta: ou acumula deformação, ou um vínculo a empurra."))
    if (tes := r.tes) is not None:
        fim = max(tes.abertura_mm)
        reta_x = [tes.origem_mm, tes.origem_mm + 2 * max(tes.carga) / tes.rigidez]
        reta_x[1] = min(reta_x[1], max(fim, tes.abertura_tes_mm or 0.0) * 1.15)
        series = [desenho.Serie(f"primeira subida, {tes.par}", tes.abertura_mm, tes.carga),
                  desenho.Serie("T = ½·k₀·(Δa − Δa₀)", reta_x, [0.5 * tes.rigidez * (x - tes.origem_mm) for x in reta_x], desenho.VERMELHO, "tracejada")]
        if tes.carga_tes is not None and tes.abertura_tes_mm is not None:
            series.append(desenho.Serie("cruzamento", [tes.abertura_tes_mm], [tes.carga_tes], desenho.LARANJA, "pontos"))
        blocos.append(_imagem(
            desenho.grafico("Carga contra abertura da boca (método TES)", "Δa [mm]", f"carga [{u}]", series,
                            horizontais=[(f"sobrecarga {num(alvo, 2)} {u}", alvo)] if alvo else ()),
            f"k₀ = {num(tes.rigidez, 2)} {u}/mm no trecho elástico. A carga TES é a do primeiro cruzamento com a reta de metade dessa rigidez."))
    if r.pinos:
        blocos.append(_tabela(
            f"Pinos Ø{num(p.pino_diametro_mm, 0)} mm: esforços de cálculo e taxas",
            ["Conector", "Etapa", f"Carga [{u}]", "Fator", "V [kN]", "N [kN]", "M [kN·m]", "M/MRd", "V/VRd", "σ*VM / (fy/γa1)"],
            [[x.nome, str(x.etapa), num(x.carga, 2), num(x.fator, 2), num(x.cortante_kN, 2), num(x.axial_kN, 2), num(x.fletor_kNm, 3),
              num(x.flexao, 2), num(x.cisalhamento, 2), num(x.combinada, 2)] for x in r.pinos],
            [1500, 650, 850, 700, 850, 850, 950, 900, 900, 1210], 8))
        blocos.append(_p(f"Os esforços vêm dos conectores do Simulation, levados à carga de cálculo: γq = {num(p.gama_q, 2)} sobre a nominal, "
                         "e a sobrecarga sem majorar de novo. σ* = |N|/A + |M|/W e τ* = 4V/(3A) somam os máximos de pontos diferentes da seção: "
                         "é um envelope conservador. Não cobre orelhas, retenção, rasgamento, borda, barra nem encaixe."))
    if p.entre_cantos_mm and p.boca_inicial_mm and p.boca_inicial_mm < p.entre_cantos_mm:
        d, b0 = p.entre_cantos_mm, p.boca_inicial_mm
        bocas = [(b0, "Geometria inicial"), (b0 + p.abertura_residual_mm, "Limite residual do C2")]
        if (c5 := next((v for v in dos if v.codigo == "c5" and v.capacidade), None)) is not None:
            bocas.insert(1, (b0 + (d - b0) / (c5.capacidade or 1.0), "Sob a carga nominal (pior par)"))
        bocas.append((b0 + (d - b0) / p.engajamento_minimo, "Limite do C5"))
        blocos.append(_tabela(f"Giro livre da porca, φ = 30° − arccos(b / {num(d, 1)})", ["Boca b [mm]", "Giro livre φ", "Situação"],
                              [[num(b, 2), f"{num(criterios.giro_livre(b, d), 2)}°", texto] for b, texto in sorted(bocas)], [2500, 2500, 4360]))
    return blocos


def _linearizacao(r: s.ResultadoDaRodada) -> list[Bloco]:
    """Cada linha na espessura: as parcelas e a tensão ao longo dela contra a reta de membrana mais flexão."""
    if not r.linearizacoes:
        return []
    blocos: list[Bloco] = [
        _p("A tensão é lida ao longo de uma linha que atravessa a espessura e separada em membrana (a média), flexão (a parte linear, só "
           "no plano perpendicular à linha) e pico (o que sobra). Os três se comparam em von Mises. Pico alto com membrana e flexão baixas "
           "é concentração local: pesa na fadiga, não no colapso."),
        _tabela("Linearização na espessura", ["Linha", "Nós", "Etapa", "t [mm]", "Cobertura", "σm [MPa]", "σb [MPa]", "σm+b [MPa]", "Pico [MPa]", "Total [MPa]"],
                [[x.nome, f"{x.inicio} → {x.fim}", _etapa(x.etapa), num(x.espessura_mm, 2), pct(x.cobertura_pct, 0),
                  *(num(v, 1) for v in (x.membrana_MPa, x.flexao_MPa, x.membrana_flexao_MPa, x.pico_MPa, x.total_max_MPa))]
                 for x in r.linearizacoes], [1300, 1300, 650, 750, 950, 850, 850, 950, 850, 910], 8),
    ]
    blocos += [_p(f"{x.nome}: {x.motivo}") for x in r.linearizacoes if not x.avaliada]
    for x in [x for x in r.linearizacoes if x.avaliada][:4]:
        png = desenho.grafico(f"Tensão ao longo de {x.nome}", "posição na linha [mm]", "σvM [MPa]", [
            desenho.Serie("total", x.s_mm, x.total_MPa),
            desenho.Serie("membrana + flexão", x.s_mm, x.linear_MPa, desenho.LARANJA, "tracejada"),
            desenho.Serie("membrana", [0.0, x.espessura_mm], [x.membrana_MPa or 0.0] * 2, desenho.CINZA, "tracejada")])
        blocos.append(_imagem(png, f"{x.nome}, do nó {x.inicio} ao {x.fim}, na etapa {_etapa(x.etapa)}. A distância entre a curva e a reta é o pico."))
    return blocos


def _etapas(f: _Figuras, rodada: s.Rodada, r: s.ResultadoDaRodada) -> list[Bloco]:
    if len(r.evolucao) < 2:
        return []
    grandezas = _sem_tensor(list(dict.fromkeys(g for e in r.evolucao for g in e.valores)))[:6]
    blocos = [_tabela(
        "Pior valor de cada campo por etapa",
        ["Etapa", "Tempo [s]", f"Carga [{rodada.unidade_da_carga}]", "Fase",
         *(leitura.ROTULOS[g] + (f" [{leitura.UNIDADES[g]}]" if leitura.UNIDADES[g] else "") for g in grandezas)],
        [[_etapa(e.etapa), num(e.tempo_s, 2), num(e.carga, 2), "alívio" if e.fase == "alivio" else "carga",
          *(num(e.valores.get(g), _casas(g)) for g in grandezas)] for e in r.evolucao], [600, 750, 850, 650, *[6510 // max(len(grandezas), 1)] * len(grandezas)], 7.5)]
    for grandeza in ("tensao_vm", "deformacao_plastica", "deformacao_total", "ures"):
        if (png := f.evolucao(grandeza)) is not None:
            blocos.append(_imagem(png, f"{leitura.ROTULOS[grandeza]} em cada etapa exportada."))
    return blocos


def _pecas(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    """Quadro por peça na etapa avaliada. A plástica é a pior de todas as etapas."""
    if len(r.pecas) < 2:
        return []
    i = r.pecas[0].etapas.index(r.etapa_avaliada)

    def plastica(p: s.PecaLida) -> str:
        pares = [(a, b) for a, b in zip(p.plastica_min_pct, p.plastica_max_pct, strict=True) if a is not None and b is not None]
        if p.elastica or not pares:
            return "—"
        a, b = max(pares, key=lambda x: x[1])
        return pct(b, 2) if p.plastica_lida or b - a < 0.005 else f"{num(a, 2)} a {pct(b, 2)}"

    blocos = [_tabela(
        "Resultado de cada peça na etapa avaliada", ["Peça", "fy [MPa]", "σvM,máx [MPa]", "σvM / fy", "ESTRN,máx", "εp (pior etapa)", "δmáx [mm]", "Entra na verificação"],
        [[p.nome, num(p.fy_MPa, 0), num(p.tensao_MPa[i], 1), pct(100 * (p.tensao_MPa[i] or 0) / p.fy_MPa, 0) if p.fy_MPa and p.tensao_MPa[i] else "—",
          pct(p.deformacao_pct[i], 3), plastica(p), num(p.deslocamento_mm[i], 3), "sim" if p.verificada else "não"] for p in r.pecas],
        [1800, 750, 1150, 900, 1050, 1510, 1000, 1200], 8)]
    if any(p.elastica for p in r.pecas):
        blocos.append(_p("Peça com material elástico linear não escoa no modelo: acima do fy, a tensão dela é só um número de cálculo."))
    if (png := f.por_peca()) is not None:
        blocos.append(_imagem(png, "Acima de 100 % a peça escoa no ponto mais solicitado."))
    return blocos


def _ciclos(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    """A carga no tempo, a resposta da peça que mais deforma e o que sobra depois de cada alívio."""
    blocos: list[Bloco] = []
    if (png := f.carga_no_tempo()) is not None:
        blocos.append(_imagem(png, "Curva de tempo da carga e as etapas que foram exportadas."))
    dona = next((p for p in r.pecas if p.nome == r.peca_dos_ciclos), None)
    if dona is None:
        return blocos
    for medida in ("deslocamento", "deformacao"):
        if (png := f.carga_contra(dona, medida)) is not None:
            blocos.append(_imagem(png, "Linha reta é resposta elástica. O que sobra com carga zero é permanente."))
    if any(c.alivio is not None for c in r.ciclos):
        blocos.append(_tabela(
            "Picos e alívios" + (f" em {dona.nome}" if dona.nome else ""),
            ["Pico → alívio", f"Carga [{f.unidade}]", "ε no pico", "ε que sobra", "δ no pico [mm]", "δ que sobra [mm]", "Δσ [MPa]", "Δε", "N estimado"],
            [[f"{c.pico} → {_etapa(c.alivio) if c.alivio is not None else '—'}", num(c.carga_do_pico, 2), pct(c.deformacao_no_pico_pct, 2),
              pct(c.deformacao_residual_pct, 2), num(c.deslocamento_no_pico_mm, 3), num(c.deslocamento_residual_mm, 3), num(c.faixa_de_tensao_MPa, 0),
              pct(c.faixa_de_deformacao_pct, 2), "—" if c.vida_em_ciclos is None else "> 1.000.000" if c.vida_em_ciclos >= 1e6
              else num(float(f"{c.vida_em_ciclos:.2g}"), 0)] for c in r.ciclos],
            [1160, 1000, 1000, 1050, 1050, 1150, 950, 900, 1100], 8))
        blocos.append(_p("Δσ e Δε são as faixas equivalentes entre o pico e o alívio, calculadas ponto a ponto pela diferença das componentes. "
                         "N é uma estimativa para o aço sem solda e sem corrosão."))
    if com := [c for c in r.ciclos if c.ponto is not None]:
        blocos.append(_tabela(
            "O que voltou e o que ficou no ponto mais deformado" + (f" de {dona.nome}" if dona.nome else ""),
            ["Pico → alívio", f"Carga [{f.unidade}]", "Elemento", "ε no pico", "ε que voltou", "ε que ficou"],
            [[f"{c.pico} → {c.alivio}", num(c.carga_do_pico, 2), str(c.ponto), pct(c.ponto_no_pico_pct, 3),
              "não voltou" if (c.ponto_ficou_pct or 0) > (c.ponto_no_pico_pct or 0) else pct(c.ponto_voltou_pct, 3),
              pct(c.ponto_ficou_pct, 3)] for c in com]))
        blocos.append(_p("Cada valor é a deformação equivalente: do pico, da diferença entre o pico e o alívio, e do alívio. Como são equivalentes de "
                         "tensores, voltou mais ficou não dá exatamente o total. Não voltou: a deformação cresceu no alívio. O que ficou é a parte plástica mais a pequena parte elástica presa "
                         "pelas tensões residuais."))
    if r.regime is not None:
        x = r.regime
        blocos.append(_tabela(
            f"Regime ao repetir {num(x.carga, 2)} {f.unidade}: etapas {x.picos[0]} → {x.alivios[0]} contra {x.picos[1]} → {x.alivios[1]}",
            ["Peça", "Elementos", "Sempre elástico", "Acomodou", "Escoa nos dois sentidos", "Soma deformação", "Maior acréscimo"],
            [[p.nome or "modelo", num(p.n, 0), pct(p.elastico_pct, 1), pct(p.acomodou_pct, 1), pct(p.alterna_pct, 1), pct(p.acumula_pct, 1),
              pct(p.somada_max_pct, 3)] for p in x.pecas], [1700, 1100, 1250, 1150, 1500, 1350, 1310], 8))
        if (png := f.regime()) is not None:
            blocos.append(_imagem(png, "Acomodou: escoou na primeira carga e depois responde em regime elástico."))
        blocos.append(_p("O regime vale para os elementos exportados. Somar deformação é mudar mais de 0,02 % entre os dois picos ou entre os dois "
                         "alívios; escoar nos dois sentidos é variar mais de 2·fy/(3G), com folga de 10 %, entre o pico e o alívio."))
    return blocos


def _ponto_critico(r: s.ResultadoDaRodada) -> list[Bloco]:
    m = r.mohr
    if m is None:
        return []
    estado = {"tracao": "O ponto trabalha em tração: é onde uma trinca pode abrir.",
              "compressao": "O ponto trabalha em compressão: a fadiga e a ruptura frágil são menos prováveis ali.",
              "misto": "O ponto combina tração e compressão da mesma ordem: predomina o cisalhamento."}[m.estado]
    linhas = [[nome, num(v, 1)] for nome, v in (
        ("SX", m.sx), ("SY", m.sy), ("SZ", m.sz), ("TXY", m.txy), ("TYZ", m.tyz), ("TXZ", m.txz)) if v is not None]
    linhas += [["P1", num(m.p1, 1)], ["P2", num(m.p2, 1)], ["P3", num(m.p3, 1)], ["Cisalhamento máximo (P1 − P3)/2", num(m.cisalhamento_maximo, 1)],
               ["von Mises pelas principais", num(m.von_mises, 1)], ["von Mises do arquivo", num(m.von_mises_do_arquivo, 1)]]
    if m.triaxialidade is not None:
        linhas.append(["Triaxialidade σm/σvM (sem unidade)", num(m.triaxialidade, 2)])
    return [
        _p(f"{estado} Nó {m.no}, em ({_ponto(m.ponto)}) mm."),
        _tabela("Estado de tensão no ponto crítico", ["Componente", "Valor [MPa]"], cast(list[list[Any]], linhas), [5400, 3960]),
        _imagem(desenho.circulos_de_mohr(m), "Círculos de Mohr das três tensões principais."),
    ]


def _deslocamento(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    blocos: list[Bloco] = []
    if (feita := f.deformada()) is not None:
        png, _, maior = feita
        blocos.append(_imagem(png, f"Peça deformada, com o deslocamento ampliado para ficar visível. O máximo real é {num(maior, 3)} mm."))
    if r.aberturas:
        fase = {e.etapa: e.fase for e in r.evolucao}
        linhas = [[a.nome, num(a.distancia_mm, 2), _etapa(e), "alívio" if fase.get(e) == "alivio" else "carga", num(v, 4)]
                  for a in r.aberturas for e, v in zip(a.etapas, a.variacao_mm, strict=True)
                  if len(a.etapas) <= 4 or e == r.etapa_avaliada or e == a.etapas[-1]]
        blocos += [
            _p("Variação média da distância entre faces planas frente a frente. Positivo afasta, negativo aproxima. "
               "Na etapa de alívio, o valor é a deformação residual."),
            _tabela("Abertura entre faces", ["Par de faces", "Distância [mm]", "Etapa", "Fase", "Variação [mm]"], linhas, [4200, 1400, 900, 1100, 1760], 8)]
        if (png_ := f.por_etapa("Abertura entre faces por etapa", "mm", [(a.nome, a.etapas, a.variacao_mm) for a in r.aberturas[:3]])) is not None:
            blocos.append(_imagem(png_, "Abertura em cada etapa exportada."))
    return blocos


def _forcas(f: _Figuras, r: s.ResultadoDaRodada) -> list[Bloco]:
    """Reações, apoios, contato e conectores do arquivo de dados do estudo."""
    d = r.solver
    # Com muitas etapas, o contato e os conectores saem só na avaliada; os gráficos mostram as outras.
    muitas = len({c.etapa for c in d.contatos} | {c.etapa for c in d.conectores}) > 4
    blocos: list[Bloco] = []
    if d.reacoes:
        # Malha sólida não tem momento nodal: a soma vem zerada e só ocuparia a página.
        com_momento = any(x.momento_total_Nm for x in d.reacoes)
        na_carga = {e.etapa: e.reacao for e in r.evolucao} if any(x.na_carga is not None for x in d.reacoes) else {}
        blocos.append(_tabela(
            "Reação do modelo inteiro", ["Etapa", "Fx [kN]", "Fy [kN]", "Fz [kN]", "F [kN]",
                                         *(["Mx [kN·m]", "My [kN·m]", "Mz [kN·m]", "M [kN·m]"] if com_momento else []),
                                         *([f"Na direção da carga [{f.unidade}]"] if na_carga else [])],
            [[_etapa(x.etapa), *(num(v / 1000, 3) for v in (*x.forca_N, x.forca_total_N, *((*x.momento_Nm, x.momento_total_Nm) if com_momento else ()))),
              *([num(na_carga.get(x.etapa), 3)] if na_carga else [])] for x in d.reacoes], fonte=8))
        if com_momento:
            blocos.append(_p("Os momentos da reação são em torno da origem do modelo."))
        if any(c.tipo == "torque" for c in d.cargas) and na_carga:
            blocos.append(_p("Na direção da carga está o momento das forças de reação em torno do eixo do torque."))
    avaliados = [a for a in d.apoios if a.etapa == r.etapa_avaliada]
    if avaliados:
        blocos.append(_tabela(
            "Divisão da reação entre os apoios, na etapa avaliada",
            ["Apoio", "Nós", "Centro X; Y; Z [mm]", "Fx [kN]", "Fy [kN]", "Fz [kN]", "F [kN]", "Parte"],
            [[str(i), str(a.n), _ponto(a.centro), *(num(v / 1000, 3) for v in (*a.forca_N, a.forca_total_N)), pct(a.parte_pct, 1)]
             for i, a in enumerate(avaliados[:12], 1)], [700, 700, 2500, 1100, 1100, 1100, 1100, 1060], 8))
    if d.contatos:
        blocos.append(_tabela(
            "Força de contato por face", ["Etapa", "Face", "Normal [kN]", "Atrito [kN]", "Parte da normal"],
            [[_etapa(c.etapa), c.nome, num(c.normal_N / 1000, 3), num(c.atrito_N / 1000, 3) if c.atrito_N is not None else "—", pct(c.parte_pct, 1)]
             for c in d.contatos if not muitas or c.etapa == r.etapa_avaliada], [900, 3900, 1500, 1500, 1560], 8))
    if d.conectores:
        blocos.append(_tabela(
            "Esforços nos conectores", ["Etapa", "Conector", "Cortante [kN]", "Axial [kN]", "Fletor [N·m]", "Torque [N·m]"],
            [[_etapa(c.etapa), c.nome, num(c.cortante_N / 1000, 3), num(c.axial_N / 1000, 3), num(c.fletor_Nm, 1), num(c.torque_Nm, 1)]
             for c in d.conectores if not muitas or c.etapa == r.etapa_avaliada], [800, 3400, 1300, 1300, 1280, 1280], 8))
        piores = sorted({c.nome for c in d.conectores}, key=lambda n: -max(c.cortante_N for c in d.conectores if c.nome == n))[:3]
        for titulo, eixo, atributo, escala in (("Cortante nos conectores", "kN", "cortante_N", 1e-3),
                                               ("Momento fletor nos conectores", "N·m", "fletor_Nm", 1.0)):
            series = [(n, [c.etapa for c in d.conectores if c.nome == n],
                       [float(getattr(c, atributo)) * escala for c in d.conectores if c.nome == n]) for n in piores]
            if (png := f.por_etapa(titulo + " por etapa", eixo, series)) is not None:
                blocos.append(_imagem(png, f"{titulo}: os {len(piores)} mais solicitados." if len(piores) > 1 else f"{titulo} por etapa."))
    com = [e for e in r.evolucao if e.reacao is not None and e.carga is not None]
    if len(com) >= 2:
        blocos.append(_imagem(desenho.grafico(
            "Reação contra carga aplicada", f"carga [{f.unidade}]", f"reação [{f.unidade}]",
            [desenho.Serie("reação", [cast(float, e.carga) for e in com], [cast(float, e.reacao) for e in com]),
             desenho.Serie("equilíbrio", [0.0, max(abs(cast(float, e.carga)) for e in com)], [0.0, max(abs(cast(float, e.carga)) for e in com)],
                           desenho.CINZA, "tracejada")]), "Com equilíbrio, os pontos caem na reta tracejada."))
    return blocos


_COMPORTAMENTO = {"monotona": "converge", "oscilante": "oscila", "diverge": "não converge", "insuficiente": "faltam malhas"}


def _convergencia_da_malha(resultado: s.ResultadoFea) -> list[Bloco]:
    """Richardson e GCI por região: o máximo decide, a média mostra se é singularidade."""
    c = resultado.convergencia
    if c is None or len(c.malhas) < 2 or not c.resultados:
        return []
    blocos: list[Bloco] = [
        {"tipo": "subtitulo", "texto": "Convergência de malha"},
        _p("Malhas comparáveis, da mais fina para a mais grossa: " + "; ".join(f"{m.nome} (h = {num(m.h_mm, 2)} mm)" for m in c.malhas)
           + ". Em cada região, o máximo e a média de von Mises dos nós dentro da esfera; com três malhas, a extrapolação de Richardson "
           "e o índice de convergência (GCI) da malha fina, pelo procedimento de Celik et al. (2008)."),
        _tabela("Convergência por região", ["Região", "Medida", *[f"h = {num(m.h_mm, 2)}" for m in c.malhas], "p", "h → 0", "GCI", "Situação"],
                [[x.regiao, "máximo" if x.grandeza == "maximo" else "média", *[num(v, 1) for v in x.valores],
                  num(x.ordem_p, 2), num(x.extrapolado, 1), pct(x.gci_fino_pct, 2), _COMPORTAMENTO[x.comportamento]]
                 for x in c.resultados],
                [1500, 900, *[max(700, 3800 // len(c.malhas))] * len(c.malhas), 600, 900, 800, 1100], 7.5),
    ]
    for x in c.resultados:
        if x.grandeza == "maximo" and len(x.valores) >= 2:
            series = [desenho.Serie(f"{x.regiao}: máximo", x.h_mm, x.valores)]
            media = next((y for y in c.resultados if y.regiao == x.regiao and y.grandeza == "media"), None)
            if media is not None:
                series.append(desenho.Serie(f"{x.regiao}: média", media.h_mm, media.valores, cor=desenho.LARANJA))
            if x.extrapolado is not None:
                series.append(desenho.Serie("extrapolado (h → 0)", [0.0, x.h_mm[0]], [x.extrapolado, x.valores[0]], tipo="tracejada"))
            png = desenho.grafico(f"Convergência: {x.regiao}", "tamanho do elemento h [mm]", "σvM [MPa]", series, zero=False)
            blocos.append(_imagem(png, f"{x.regiao}: valor em cada malha. A convergência aparece quando a curva achata perto de h = 0."))
    blocos += [_p(a) for a in [*c.avisos, *{a for x in c.resultados for a in x.avisos}]]
    return blocos


def _comparacao(resultado: s.ResultadoFea) -> list[Bloco]:
    if not resultado.comparacao:
        return []
    return [
        _tabela("Rodadas enviadas", ["Rodada", "Etapa", "Carga", "Nós", "Média [MPa]", "σ máx. [MPa]", "FOS mín.", "Diferença", "Comparável"],
                [[x.nome, _etapa(x.etapa), f"{num(x.carga, 2)} {x.unidade_da_carga}" if x.carga is not None else "—", num(x.n, 0),
                  num(x.media, 1), num(x.tensao_maxima_MPa, 1), num(x.fos_minimo, 3), pct(x.diferenca_pct if x.comparavel else None, 1),
                  "sim" if x.comparavel else x.motivo] for x in resultado.comparacao],
                [2300, 600, 1150, 750, 900, 950, 800, 850, 1060], 7.5),
        _p("Só são comparadas rodadas com o mesmo modelo, o mesmo tipo de análise e a mesma carga."),
        *([_imagem(png, "Se a malha já convergiu, o pico muda pouco entre os dois menores elementos.")]
          if (png := _convergencia(resultado)) and not (resultado.convergencia and len(resultado.convergencia.malhas) >= 3) else []),
        *_convergencia_da_malha(resultado),
    ]


def _convergencia(resultado: s.ResultadoFea) -> bytes | None:
    """Pico contra tamanho do elemento, só entre rodadas comparáveis."""
    linhas = sorted((x.tamanho_do_elemento_mm, x.tensao_maxima_MPa) for x in resultado.comparacao
                    if (x.comparavel or x.chave == resultado.principal) and x.tamanho_do_elemento_mm and x.tensao_maxima_MPa)
    if len({a for a, _ in linhas}) < 2:
        return None
    return desenho.grafico("Convergência da malha", "tamanho do elemento [mm]", "σvM,máx [MPa]",
                           [desenho.Serie("pico", [a for a, _ in linhas], [b for _, b in linhas])])


def _outra_rodada(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, carregar: Carregar) -> list[Bloco]:
    """Rodada que não decide a conclusão: dados, campos, vista e quadro, num capítulo só."""
    blocos = [{"tipo": "destaque", "rotulo": f"{r.conclusao}.", "texto": r.resumo, "tom": _TOM_DA_CONCLUSAO[r.conclusao]},
              *_dados(estudo, rodada, r, carregar)]
    if not r.campos:
        return blocos
    f = _Figuras(estudo, rodada, r, carregar)
    blocos.append(tabela_dos_campos(r))
    for grandeza, nome in (("tensao_vm", "Tensão de von Mises"), ("fos", "Fator de segurança")):
        if (png := f.vista(grandeza, nome, limite=f.fy if grandeza == "tensao_vm" else None)) is not None:
            blocos.append(_imagem(png, f"{nome}: {r.nome}."))
    if r.faces:
        blocos.append(tabela_das_faces(r))
    return [*blocos, quadro_das_verificacoes(r)]


def _aceite(aceite: s.Aceite | None, revisao: int, anteriores: list[s.RevisaoAnterior]) -> list[Bloco]:
    """Quem aceitou, quando e o que aceitou; e as revisões anteriores do mesmo estudo."""
    blocos: list[Bloco] = []
    if aceite is not None:
        blocos += [
            _p("O estudo foi aceito e travado: o que está neste memorial não muda mais. Uma mudança gera uma revisão nova, "
               "que não apaga esta."),
            _tabela("Aceite técnico", ["Item", "Registro"], [
                ["Aceito por", aceite.nome + (f", {aceite.funcao}" if aceite.funcao else "")],
                ["Registro profissional", aceite.registro or "—"],
                ["Data e hora (UTC)", aceite.em.strftime("%d/%m/%Y %H:%M")],
                ["Revisão do estudo", f"Rev. {revisao}"],
                ["Conclusão aceita", aceite.conclusao],
                ["Revisão das regras", aceite.revisao_das_regras],
                ["Versão do programa", aceite.versao_do_motor],
                ["Impressão dos dados de entrada", f"SHA-256 {aceite.hash_entrada}"],
                ["Observação", aceite.observacao or "—"],
            ], [3000, 6360]),
        ]
    if anteriores:
        blocos.append(_tabela("Revisões anteriores do estudo", ["Revisão", "Conclusão", "Aceite"], [
            [f"Rev. {x.revisao}", x.conclusao or "—",
             f"{x.aceite.nome}, {x.aceite.em.strftime('%d/%m/%Y')}" if x.aceite else "não aceita"] for x in anteriores
        ], [1600, 2400, 5360]))
    return blocos


def _ligacoes(e: s.EscopoDoEstudo, r: s.ResultadoDaRodada) -> list[Bloco]:
    """O que o estudo entrega à Análise de fadiga e às Juntas aparafusadas."""
    blocos: list[Bloco] = []
    if r.para_fadiga:
        blocos += [
            _p("Ponto de cada peça que governa a fadiga. Com pico e alívio, σa = vM(σ_pico − σ_alívio)/2 e "
               "σm = vM((σ_pico + σ_alívio)/2), no ponto de maior tensão alternada equivalente de Goodman. Só com o pico, a carga "
               "vai de zero a ele (R = 0) e σa = σm = σmáx/2. A tensão do modelo já inclui a concentração de tensão."
               + (" Onde aparece o nome de um evento, o ponto, o ciclo e a tensão (von Mises, P1 − P3 ou principal) são os do estudo de fadiga do SolidWorks."
                  if any(x.metodo == "evento" for x in r.para_fadiga) else "")),
            _tabela("Ponto para a Análise de fadiga", ["Peça", "Nó", "Etapas", "σa (MPa)", "σm (MPa)", "σmáx (MPa)", "Observação"], [
                [x.peca or "—", str(x.no), f"{x.pico} → {x.alivio}" if x.metodo == "ciclo" else x.evento if x.metodo == "evento" else f"0 → {x.pico if x.pico is not None else 'carga'}",
                 num(x.sigma_a_MPa, 1), num(x.sigma_m_MPa, 1), num(x.sigma_max_MPa, 1),
                 "passa do fy: fadiga de baixo ciclo" if x.escoa else "—"] for x in r.para_fadiga
            ], [1700, 900, 1100, 1100, 1100, 1200, 2260]),
        ]
        if (lig := e.fadiga_ligada) is not None:
            blocos.append(_p(f"Análise de fadiga usada no parecer: “{lig.nome}”, versão {lig.versao}" + (f", peça {lig.peca}" if lig.peca else "")
                             + f": {lig.status}" + (f", n = {num(lig.fator, 2)}" if lig.fator is not None else "")
                             + (f", {lig.vida}" if lig.vida else "") + "."))
    if r.para_juntas:
        blocos.append(_tabela("Parafusos para as Juntas aparafusadas", ["Parafuso", "Etapas", "Axial máx. (kN)", "Cortante máx. (kN)",
                                                                       "Fletor máx. (N·m)", "Torque máx. (N·m)"], [
            [x.nome, str(len(x.casos)), num(max(abs(c.axial_N) for c in x.casos) / 1e3, 2), num(max(abs(c.cortante_N) for c in x.casos) / 1e3, 2),
             num(max(abs(c.fletor_Nm) for c in x.casos), 1), num(max(abs(c.torque_Nm) for c in x.casos), 1)] for x in r.para_juntas
        ], [2400, 900, 1500, 1600, 1480, 1480]))
    return blocos


def _fadiga(f: _Figuras, estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> list[Bloco]:
    """O estudo de fadiga do SolidWorks: como foi calculado, o que deu e o que falta para aceitar."""
    blocos: list[Bloco] = []
    for k, x in enumerate(r.fadigas):
        onde = x.unidade_da_vida
        blocos.append(_p(f"O estudo “{x.estudo}” foi calculado no SolidWorks Simulation: {fadiga_do_solid.descrever_metodo(x)}. O programa não refaz "
                         "a fadiga: ele compara a vida e o dano lidos com a exigência e confere o ponto crítico na curva S-N."))
        if x.eventos:
            blocos.append(_tabela("Eventos de fadiga", ["Evento", "Carga", "R", "Ciclos", "Estudo, etapa e escala"], [
                [ev.nome, fadiga_do_solid.EVENTO.get(ev.tipo or "", "—"), num(ev.R, 2), num(ev.ciclos, 0) if ev.ciclos else
                 f"{num(ev.repeticoes, 0)} repetições" if ev.repeticoes else "—",
                 "; ".join(f"“{e.estudo}”" + (f", etapa {e.etapa}" if e.etapa else "") + (f", × {num(e.escala, 2)}" if e.escala else "") for e in ev.estudos) or "—"]
                for ev in x.eventos], [1900, 2400, 700, 1500, 2860]))

        def linha(nome: str, p: s.ExtremoDaFadiga | None, valor: str) -> list[list[str]]:
            return [[nome, valor, str(p.no), p.componente or "—", _ponto(p.ponto) if p.ponto else "fora dos arquivos"]] if p is not None else []

        quadro = [
            *linha(f"Vida mínima [{onde}]", x.vida, ("≥ " if x.vida_no_teto else "") + num(x.vida.valor if x.vida else None, 0)),
            *linha("Dano máximo nos ciclos do estudo [%]", x.dano, num(x.dano.valor if x.dano else None, 1)),
            *linha("Fator de carga mínimo", x.fator, num(x.fator.valor if x.fator else None, 2))]
        if quadro:
            blocos.append(_tabela("Resultado da fadiga", ["Grandeza", "Valor", "Nó", "Peça", "X; Y; Z (mm)"], quadro, [3000, 1700, 900, 1700, 2060]))
        if x.unidade_do_dano == "ajuda":
            blocos.append(_p("O arquivo não traz a unidade do dano: foi lido como porcentagem da vida, como a ajuda do SolidWorks define."))
        blocos.append(_p(f"{_SITUACAO[x.status]}: {x.substituicao}. {x.texto}"))
        if k == 0:
            for grandeza, nome in (("fadiga_vida", "Vida à fadiga"), ("fadiga_dano", "Dano de fadiga")):
                if f.campo(grandeza) is not None and (png := f.vista(grandeza, f"{nome}, estudo “{x.estudo}”")) is not None:
                    blocos.append(_imagem(png, f"{nome} em cada ponto" + (", em escala logarítmica." if grandeza == "fadiga_vida" else ", nos ciclos do estudo.")))
                    break
        if (png := f.curva_sn(x)) is not None:
            blocos.append(_imagem(png, "Curva S-N usada no estudo de fadiga."))
        for curva in x.curvas:
            if curva.origem and not curva.ciclos:
                blocos.append(_p(f"Curva S-N de {curva.material}: {fadiga_do_solid.CURVA[curva.origem]}. O SolidWorks não exporta os pontos dela."))
            elif curva.ciclos:
                blocos.append(_tabela(f"Pontos da curva S-N de {curva.material or 'material do estudo'}" + (f", R = {num(curva.R, 2)}" if curva.R is not None else ""),
                                      ["Ciclos", "Tensão alternada (MPa)"], [[num(a, 0), num(b, 1)] for a, b in zip(curva.ciclos, curva.tensao_MPa, strict=True)][:40],
                                      [4680, 4680]))
        if (c := x.conferencia) is not None:
            blocos.append(_tabela("Conferência do ponto crítico pela tensão do estudo associado", ["σa (MPa)", "σm (MPa)", "σ na curva (MPa)", "σ que a vida pede (MPa)",
                                                                                                    "Vida pela curva", "Situação"], [
                [num(c.sigma_a_MPa, 1), num(c.sigma_m_MPa, 1), num(c.sigma_eq_MPa, 1), num(c.sigma_da_curva_MPa, 1), num(c.vida_pela_curva, 0),
                 "confere" if c.confere else "não confere"]], [1400, 1400, 1700, 1900, 1660, 1300]))
        elif x.sem_conferencia:
            blocos.append(_p(f"A tensão do ponto crítico não foi conferida na curva S-N: {x.sem_conferencia}."))
        if x.ressalvas:
            blocos += [_p("Ressalvas do método:"), {"tipo": "bullets", "itens": [y.texto for y in x.ressalvas]}]
            if porque := estudo.escopo.justificativa_da_fadiga.strip():
                blocos.append(_p(f"Justificativa do responsável: {porque}"))
    return blocos


def capitulos(estudo: s.EstudoFea, resultado: s.ResultadoFea, carregar: Carregar, *, aceite: s.Aceite | None = None,
              revisao: int = 0, anteriores: list[s.RevisaoAnterior] | None = None) -> list[tuple[str, list[Bloco]]]:
    """Os capítulos na ordem do documento. Os vazios não saem."""
    r = next(x for x in resultado.rodadas if x.chave == resultado.principal)
    rodada = next(x for x in estudo.rodadas if x.chave == r.chave)
    f = _Figuras(estudo, rodada, r, carregar)
    objeto = [_p(x) for x in (estudo.identificacao.observacoes.strip(),) if x]
    lista: list[tuple[str, list[Bloco]]] = [
        ("Escopo do estudo", _escopo(estudo, rodada, resultado)),
        ("Objeto, carga e rastreabilidade", [*objeto, *_dados(estudo, rodada, r, carregar)]),
        ("Material", _material(estudo, r)),
        ("Leitura dos resultados", [_p(x) for x in resultado.interpretacao]),
        ("Resultado por peça", _pecas(f, r)),
        ("Tensões", _tensao(f, r)),
        ("Estado de tensão no ponto crítico", _ponto_critico(r)),
        ("Linearização na espessura", _linearizacao(r)),
        ("Distribuição por face", _faces(f, r) if r.faces else []),
        ("Região acima do escoamento", _escoamento(f, r)),
        ("Deformação, segurança e deslocamento", _outros(f)),
        ("Deformada e abertura entre faces", _deslocamento(f, r)),
        ("Reações, contato e conectores", _forcas(f, r)),
        ("Lei do material nos pontos", _lei(f, r)),
        ("Subida da carga e ciclos", _ciclos(f, r)),
        ("Fadiga pelo SolidWorks", _fadiga(f, estudo, r)),
        ("Critérios do projeto", _criterios(f, estudo, rodada, r)),
        ("Evolução por etapa", _etapas(f, rodada, r)),
        ("Verificações", _verificacoes(r)),
        ("Ligação com outras análises", _ligacoes(estudo.escopo, r)),
    ]
    lista += [(f"Outra rodada: {x.nome}", _outra_rodada(estudo, next(e for e in estudo.rodadas if e.chave == x.chave), x, carregar))
              for x in resultado.rodadas if x.chave != r.chave]
    lista += [
        ("Comparação entre rodadas", _comparacao(resultado)),
        ("Hipóteses e limitações", [{"tipo": "bullets", "itens": [*resultado.hipoteses, *r.avisos]}]),
        ("Roteiro para fechar o estudo", _roteiro(r)),
        ("Conclusão", [
            {"tipo": "destaque", "rotulo": f"{resultado.conclusao}.", "texto": resultado.resumo, "tom": _TOM_DA_CONCLUSAO[resultado.conclusao]},
            *([{"tipo": "bullets", "itens": r.bloqueios[1:]}] if len(r.bloqueios) > 1 else []),
            _p("A conclusão segue regras fixas aplicadas aos dados enviados. A aprovação é do responsável técnico."),
        ]),
        ("Aceite e revisões", _aceite(aceite, revisao, anteriores or [])),
        ("Verificação do programa", _casos_do_gbcad() if rodada.programa == "gbcad" else _verificacao_do_programa()),
        ("Referências", [{"tipo": "bullets", "itens": resultado.referencias}]),
    ]
    return [(titulo, blocos) for titulo, blocos in lista if blocos]


def _casos_do_gbcad() -> list[Bloco]:
    """As peças com conta fechada calculadas pela cadeia inteira do GB CAD: conferem a malha e o cálculo, e não só a leitura."""
    from app.calculo.gbcad import parecer as do_gbcad

    c = do_gbcad.casos_do_motor()
    return [
        _p(f"O cálculo do GB CAD foi conferido em {len(c['casos'])} peças com conta fechada, do desenho à tensão, com o Netgen "
           f"{c['programas']['netgen']} e o CalculiX {c['programas']['calculix']}. O teste automático do programa repete estes casos."),
        _tabela("Peças com conta fechada", ["Peça", "O que se confere", "Conta fechada", "GB CAD", "Diferença"],
                do_gbcad.linhas_dos_casos(), [2700, 2700, 1300, 1300, 960], 7.5),
    ]


def _verificacao_do_programa() -> list[Bloco]:
    """Os casos com resposta exata, rodados por esta versão: diz com que programa o memorial foi feito."""
    from app.calculo.fea import referencia

    v = referencia.verificar_programa()
    if not v.casos:
        return []
    fora = [c for c in v.casos if not c.atende]
    sinteticos = all(c.origem == "sintetico" for c in v.casos)
    blocos: list[Bloco] = [
        _p(f"Esta versão do programa (regras {v.revisao_das_regras}, motor {VERSAO_DO_MOTOR}) foi rodada em {len(v.casos)} casos com "
           "resposta exata, nos formatos que o SolidWorks e a macro gravam. "
           + ("Todos deram os números esperados, dentro da tolerância." if not fora else
              f"{len(fora)} caso(s) não deram o esperado: " + "; ".join(c.nome for c in fora) + ". Não use este memorial antes de corrigir.")),
        _tabela("Casos de referência", ["Caso", "O que se confere", "Esperado", "Obtido", "Tolerância", "Situação"],
                [[c.nome if j == 0 else "", x.o_que, x.esperado, x.obtido, x.tolerancia or "igual", "atende" if x.atende else "não atende"]
                 for c in v.casos for j, x in enumerate(c.itens)] + [[c.nome, c.erro, "", "", "", "não atende"] for c in v.casos if c.erro],
                [1900, 2300, 1350, 1350, 1060, 1000], 7.5),
        {"tipo": "bullets", "itens": [f"{c.nome}: {c.referencia}" for c in v.casos if c.referencia]},
    ]
    if sinteticos:
        blocos.append(_p("Os arquivos dos casos são fabricados a partir das fórmulas, no formato exato do SolidWorks: conferem a leitura, "
                         "as unidades e as contas do programa, não o solver. Os mesmos casos rodados no SolidWorks entram no lugar deles."))
    return blocos


def _legendas_com_as_figuras(documento: bytes) -> bytes:
    """Cada figura fica na mesma página da legenda dela."""
    doc = Document(BytesIO(documento))
    for p in doc.paragraphs:
        if p._p.xpath(".//w:drawing"):
            p.paragraph_format.keep_with_next = True
    saida = BytesIO()
    doc.save(saida)
    return saida.getvalue()


def word(estudo: s.EstudoFea, resultado: s.ResultadoFea, carregar: Carregar, *, aceite: s.Aceite | None = None,
         revisao: int = 0, anteriores: list[s.RevisaoAnterior] | None = None) -> bytes:
    r = next(x for x in resultado.rodadas if x.chave == resultado.principal)
    i, m = estudo.identificacao, estudo.material
    fy = m.fy_MPa or r.fy_deduzido_MPa
    do_gbcad = next(x for x in estudo.rodadas if x.chave == r.chave).programa == "gbcad"
    titulo = i.componente or estudo.nome or "Resultados do SolidWorks"
    metadata = {
        "titulo": titulo, "subtitulo": "Análise por elementos finitos no GB CAD" if do_gbcad else "Verificação dos resultados do SolidWorks Simulation", "projeto": i.equipamento or estudo.nome,
        "codigo": i.desenho or "MC-FEA", "revisao": i.revisao or f"{revisao:02d}",
        "situacao": f"Aceito ({resultado.conclusao.lower()})" if aceite else resultado.conclusao.capitalize(),
        "emissao": (aceite.em.date() if aceite else date.today()).strftime("%d/%m/%Y"),
        "responsavel": i.elaborado_por, "verificador": aceite.nome if aceite else i.verificado_por,
    }
    governa = max((v for v in r.verificacoes if v.obrigatoria and v.utilizacao is not None), key=lambda v: v.utilizacao or 0, default=None)
    origem = " (deduzida do FOS)" if r.tensao_maxima_origem == "fos" else ""
    resumo = [
        {"rotulo": "Conclusão", "valor": resultado.conclusao},
        {"rotulo": "σvM máxima", "valor": f"{num(r.tensao_maxima_MPa, 0)} MPa" if r.tensao_maxima_MPa else "—"},
        {"rotulo": "fy", "valor": f"{num(fy, 0)} MPa" if fy else _VAZIO},
        {"rotulo": "Maior utilização", "valor": uso(governa.utilizacao) if governa else "—"},
    ]
    linhas = [{"item": v.titulo, "valor": situacao(v), "leitura": v.substituicao or v.texto or "—"}
              for v in r.verificacoes if v.status != "NOT_APPLICABLE"]
    if r.pico is not None:
        linhas.insert(0, {"item": "Ponto crítico", "valor": f"{num(r.pico.valor, 1)} MPa{origem}", "leitura": f"Nó {r.pico.id}, em {lugar(r.pico)}."})
    veredito = {"APROVADO": "Atende", "REPROVADO": "Não atende", "INCOMPLETO": "Falta avaliar", "BLOQUEADO": "Sem conclusão possível"}
    secoes = [{"titulo": f"{n}. {nome}", "nivel": 1, "blocos": blocos}
              for n, (nome, blocos) in enumerate(capitulos(estudo, resultado, carregar, aceite=aceite, revisao=revisao,
                                                           anteriores=anteriores), 3)]
    return _legendas_com_as_figuras(gerar_memorial_word_padrao(
        metadata=metadata, resumo=resumo, resumo_executivo={"linhas": linhas}, secoes=secoes,
        status=(veredito[resultado.conclusao], _TOM_DA_CONCLUSAO[resultado.conclusao], resultado.resumo)))


# --------------------------------------------------------------------------- registro e CSV


def _para_registro(b: Bloco) -> Bloco:
    return {k: b[k] for k in ("legenda", "cabecalhos", "linhas", "larguras", "fonte")}


def registro(estudo: s.EstudoFea, resultado: s.ResultadoFea, carregar: Carregar) -> dict[str, Any]:
    """Registro técnico da rodada principal, para o memorial geral do projeto."""
    r = next(x for x in resultado.rodadas if x.chave == resultado.principal)
    rodada = next(x for x in estudo.rodadas if x.chave == r.chave)
    m, c = estudo.material, estudo.criterios
    estado = {"PASS": "OK", "FAIL": "Não OK", "NOT_APPLICABLE": "N/A", "NOT_EVALUATED": "Alerta"}
    tabelas = [tabela_dos_campos(r)] if r.campos else []
    tabelas += [tabela_das_faces(r)] if r.faces else []
    tabelas += [tabela_das_zonas(r)] if r.zonas else []
    reg = criar_registro_tecnico(
        "pecas.resultados_solidworks", modulo="pecas", id_tecnico="resultados_solidworks",
        titulo_do_modulo="Análise de peças", titulo=estudo.nome or r.nome,
        status="Calculado" if resultado.conclusao in ("APROVADO", "REPROVADO") else "Pendente", resumo=resultado.resumo,
        entradas={
            "Modelo e estudo": r.nome, "Tipo de análise": _ANALISE[r.analise], "Etapa avaliada": _etapa(r.etapa_avaliada),
            "Material": f"{m.nome or _VAZIO}; E = {num(m.E_MPa, 0)} MPa; ν = {num(m.nu, 2)}; fy = "
                        + (f"{num(m.fy_MPa, 0)} MPa" if m.fy_MPa else _VAZIO.lower()),
            "Critério": f"FS ≥ {num(c.fs_requerido, 2)}" if r.analise == "linear" else f"εp ≤ {pct(c.limite_plastico_pct, 1)} na carga de verificação",
            "Carga": rodada.descricao_da_carga or _VAZIO, "Vínculos": rodada.vinculos or _VAZIO, "Malha": rodada.malha or _VAZIO,
            "Arquivos": "; ".join(f"{a.nome} ({a.sha256[:8]})" for a in rodada.arquivos),
        },
        resultados={
            "conclusão": resultado.conclusao, "tensão máxima [MPa]": num(r.tensao_maxima_MPa, 1),
            "ponto crítico": f"nó {r.pico.id}, em {lugar(r.pico)}" if r.pico else "—",
            "verificações": [{
                "nome": v.titulo, "solicitante": v.demanda, "resistente": v.capacidade, "unidade": v.unidade,
                "aproveitamento_pct": None if v.utilizacao is None else 100 * v.utilizacao,
                "status": "Alerta" if situacao(v) == "Alerta" else "Info" if v.status == "NOT_EVALUATED" and not v.obrigatoria else estado[v.status],
                "fórmula": "; ".join(x for x in (v.substituicao, v.texto) if x), "referência": v.referencia,
                "equações": [v.equacao] if v.equacao else [],
            } for v in r.verificacoes],
            "tabelas_memorial": [_para_registro(t) for t in tabelas],
        },
        premissas=[*resultado.hipoteses, *resultado.interpretacao],
        alertas=[*r.bloqueios, *r.avisos, *(x.texto for x in r.pendencias)], referencias=resultado.referencias,
        conclusao=f"{resultado.conclusao}: {resultado.resumo}", equacoes=[v.equacao for v in r.verificacoes if v.equacao and v.obrigatoria],
    )
    reg["metodo"], reg["metodo_versao"] = METODO, VERSAO_DO_MOTOR
    reg["titulo_do_documento"] = s.NOMES[s.FEA_STUDY]
    if r.campos:
        f = _Figuras(estudo, rodada, r, carregar)
        png = f.vista("tensao_vm", "Tensão de von Mises", limite=f.fy) or f.vista(r.campos[0].grandeza, r.campos[0].rotulo)
        if png is not None:
            reg["figura_studio"] = b64encode(png).decode("ascii")
            reg["figura_studio_legenda"] = "Campo lido do SolidWorks Simulation, com o pico marcado."
    return reg


def csv_do_resultado(resultado: s.ResultadoFea) -> bytes:
    """Planilha para o Excel em português: ponto e vírgula e vírgula decimal."""
    arquivo = StringIO(newline="")
    w = csv.writer(arquivo, delimiter=";")

    def n(x: float | None) -> str:
        return "" if x is None else f"{x:.6g}".replace(".", ",")

    w.writerows([["Conclusão", resultado.conclusao], ["Resumo", resultado.resumo]])
    for r in resultado.rodadas:
        w.writerows([[], ["Rodada", r.nome, _ANALISE[r.analise], r.conclusao], [],
                     ["Verificação", "Situação", "Demanda", "Limite", "Unidade", "Utilização", "Equação", "Substituição"]])
        w.writerows([v.titulo, situacao(v), n(v.demanda), n(v.capacidade), v.unidade, n(v.utilizacao), v.equacao, v.substituicao]
                    for v in r.verificacoes)
        w.writerows([[], ["Campo", "Unidade", "Etapa", "Pontos", "Média", "Mediana", "P95", "P99", "Mínimo", "Máximo"]])
        w.writerows([c.rotulo, c.unidade, c.etapa, c.estatistica.n, *(n(x) for x in (
            c.estatistica.media, c.estatistica.mediana, c.estatistica.p95, c.estatistica.p99, c.estatistica.minimo, c.estatistica.maximo))]
            for c in r.campos)
        if r.faces:
            w.writerows([[], ["Face", "Nós", "Média MPa", "P95 MPa", "Máximo MPa", "Acima do fy %", "Nó do pico", "X mm", "Y mm", "Z mm"]])
            w.writerows([f.nome, f.estatistica.n, n(f.estatistica.media), n(f.estatistica.p95), n(f.estatistica.maximo), n(f.acima_fy_pct),
                         f.pico.id, *(n(x) for x in f.pico.ponto)] for f in r.faces)
        if any(p.nome for p in r.pecas):
            w.writerows([[], ["Peça", "Etapa", "fy MPa", "von Mises MPa", "ESTRN %", "Plástica mín. %", "Plástica máx. %", "Deslocamento mm"]])
            w.writerows([p.nome, e, n(p.fy_MPa), n(p.tensao_MPa[k]), n(p.deformacao_pct[k]), n(p.plastica_min_pct[k]), n(p.plastica_max_pct[k]),
                         n(p.deslocamento_mm[k])] for p in r.pecas for k, e in enumerate(p.etapas))
        if r.fadigas:
            w.writerows([[], ["Estudo de fadiga", "Situação", "Vida mínima", "Unidade", "Dano máximo %", "Fator de carga", "Vida exigida", "Parte da vida %", "Leitura"]])
            w.writerows([x.estudo, _SITUACAO[x.status], n(x.vida.valor if x.vida else None), x.unidade_da_vida, n(x.dano.valor if x.dano else None),
                         n(x.fator.valor if x.fator else None), n(x.vida_exigida), n(x.dano_exigido_pct), x.substituicao] for x in r.fadigas)
        if r.ciclos:
            w.writerows([[], ["Ciclo: pico", "Alívio", "Carga", "ESTRN no pico %", "ESTRN que sobra %", "Faixa de tensão MPa", "Faixa de deformação %", "Ciclos estimados"]])
            w.writerows([c.pico, c.alivio, n(c.carga_do_pico), n(c.deformacao_no_pico_pct), n(c.deformacao_residual_pct), n(c.faixa_de_tensao_MPa),
                         n(c.faixa_de_deformacao_pct), n(c.vida_em_ciclos)] for c in r.ciclos)
        d = r.solver
        if d.reacoes:
            w.writerows([[], ["Reação: etapa", "Fx N", "Fy N", "Fz N", "F N", "Mx N·m", "My N·m", "Mz N·m", "M N·m"]])
            w.writerows([e.etapa, *(n(x) for x in (*e.forca_N, e.forca_total_N, *e.momento_Nm, e.momento_total_Nm))] for e in d.reacoes)
        if d.contatos:
            w.writerows([[], ["Contato: etapa", "Face", "Normal N", "Atrito N", "Parte %"]])
            w.writerows([c.etapa, c.nome, n(c.normal_N), n(c.atrito_N), n(c.parte_pct)] for c in d.contatos)
        if d.conectores:
            w.writerows([[], ["Conector: etapa", "Nome", "Cortante N", "Axial N", "Fletor N·m", "Torque N·m"]])
            w.writerows([c.etapa, c.nome, n(c.cortante_N), n(c.axial_N), n(c.fletor_Nm), n(c.torque_Nm)] for c in d.conectores)
        if r.aberturas:
            w.writerows([[], ["Abertura: par de faces", "Distância mm", "Etapa", "Variação mm"]])
            w.writerows([a.nome, n(a.distancia_mm), e, n(v)] for a in r.aberturas for e, v in zip(a.etapas, a.variacao_mm, strict=True))
    return arquivo.getvalue().encode("utf-8-sig")
