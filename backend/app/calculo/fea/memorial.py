"""Memorial dos resultados do SolidWorks: Word completo, CSV e registro técnico do projeto.

Tudo sai do mesmo ``ResultadoFea`` da tela. As figuras usam os pontos brutos; a interpolação só colore a peça.
"""

from __future__ import annotations

import csv
from base64 import b64encode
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
    desenho,
    leitura,
    malha,
    solver,
)
from app.calculo.fea.analise import Campo, Carregar, Conteudo
from app.calculo.fea.interpretacao import lugar
from app.calculo.fea.leitura import ESCALA_DE_TELA, Vetor
from app.calculo.fea.verificacoes import deformacao_de_escoamento, num, pct, razao_teorica
from app.calculo.registros import criar_registro_tecnico
from app.schemas import resultados_fea as s
from core.memorial_word import gerar_memorial_word_padrao

Bloco = dict[str, Any]

_SITUACAO = {"PASS": "Atende", "FAIL": "Não atende", "NOT_APPLICABLE": "Não se aplica", "NOT_EVALUATED": "Não avaliado"}
_TOM = {"PASS": "ok", "FAIL": "erro", "NOT_APPLICABLE": "neutro", "NOT_EVALUATED": "atencao"}
_TOM_DA_CONCLUSAO = {"APROVADO": "ok", "REPROVADO": "erro", "INCOMPLETO": "atencao", "BLOQUEADO": "erro"}
_ANALISE = {"linear": "Linear", "nao_linear": "Não linear"}
_VAZIO = "Não informado"


def situacao(v: s.VerificacaoFea) -> str:
    """Item informativo que não atende é alerta: não decide a conclusão."""
    return "Alerta" if v.status == "FAIL" and not v.obrigatoria else _SITUACAO[v.status]


def _casas(grandeza: str) -> int:
    if grandeza.startswith(("tensao", "pressao")):
        return 1
    return 2 if grandeza == "fos" else 3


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


def _etapa(etapa: int | None) -> str:
    return "única" if etapa is None else str(etapa)


# --------------------------------------------------------------------------- figuras


class _Figuras:
    """Vistas e gráficos de uma rodada. A cor da peça é calculada uma vez por campo."""

    def __init__(self, estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, carregar: Carregar) -> None:
        self.r = r
        self.unidade = rodada.unidade_da_carga
        self.fy = estudo.material.fy_MPa or r.fy_deduzido_MPa
        self.material = estudo.material
        self.conteudo: Conteudo = analise.abrir(rodada, carregar)
        self._direcao: Vetor | None = None
        self._contorno: Vetor | None = None

    def campo(self, grandeza: str) -> Campo | None:
        return self.conteudo.campo(grandeza, self.r.etapa_avaliada)

    def _da_vista(self, grandeza: str) -> Campo | None:
        """Se o pico só aparece no FOS, a figura da tensão mostra também os nós deduzidos dele."""
        c = self.campo(grandeza)
        if grandeza == "tensao_vm" and self.r.tensao_maxima_origem == "fos":
            fy = analise.fy_do_estudo(self.conteudo, self.r.etapa_avaliada, self.fy)
            return cena.completar_pelo_fos(c, self.campo("fos"), fy)
        return c

    def vista(self, grandeza: str, titulo: str, *, detalhe: float | None = None, limite: float | None = None,
              so_acima: bool = False, teto: float | None = None) -> bytes | None:
        c = self._da_vista(grandeza)
        if c is None:
            return None
        v = c.valores * ESCALA_DE_TELA[c.grandeza]
        sup, cor = None, v
        if self.conteudo.superficie is not None and cena.superficie_serve(self.conteudo, c.tabela):
            sup, cor, _ = malha.superficie_colorida(self.conteudo.superficie, c.tabela.xyz, v)
            if self._contorno is None:
                self._contorno = malha.contorno(self.conteudo.superficie, malha.faces_da_superficie(self.conteudo.superficie)[0])
        if self._direcao is None:
            self._direcao = desenho.melhor_direcao(sup, cor, c.tabela.xyz, v)
        i = int(np.argmin(v)) if c.grandeza == "fos" else int(np.argmax(np.abs(v)))
        baixo = float(v.min()) if c.grandeza in {"fos", "ux", "uy", "uz"} or v.min() < 0 else 0.0
        return desenho.vista(
            titulo=titulo, unidade=leitura.UNIDADES[c.grandeza], valores=cor, pontos=c.tabela.xyz, pontos_valor=v, sup=sup,
            contorno=self._contorno if sup is not None else None, limite=limite, casas=_casas(c.grandeza),
            pico=campos.medido(c.tabela, v, i), direcao=self._direcao, raio_do_detalhe=detalhe,
            faixa=(baixo, teto or float(v.max())), so_acima=so_acima, marca="fy" if grandeza == "tensao_vm" else "lim",
            ponto="nó" if c.tabela.local == "no" else "elemento", paleta="invertida" if grandeza == "fos" else "sequencial")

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
        usa_carga = all(e.carga is not None for e in pontos)
        x = [float(e.carga if usa_carga else e.etapa or 0) for e in pontos]  # type: ignore[arg-type]
        unidade = leitura.UNIDADES[grandeza]
        return desenho.grafico(
            f"{leitura.ROTULOS[grandeza]}: {'menor' if grandeza == 'fos' else 'maior'} valor por etapa",
            f"carga [{self.unidade}]" if usa_carga else "etapa", unidade or "valor",
            [desenho.Serie("pior valor", x, [e.valores[grandeza] for e in pontos])],
            horizontais=[("fy", self.fy)] if self.fy and grandeza == "tensao_vm" else [])

    def por_etapa(self, titulo: str, eixo: str, series: list[tuple[str, list[int | None], list[float]]]) -> bytes | None:
        """Séries por etapa, contra a carga quando ela foi informada em todas."""
        uteis = [x for x in series if len(x[1]) >= 2]
        if not uteis:
            return None
        carga = {e.etapa: e.carga for e in self.r.evolucao}
        usa_carga = all(carga.get(e) is not None for _, etapas, _ in uteis for e in etapas)
        return desenho.grafico(titulo, f"carga [{self.unidade}]" if usa_carga else "etapa", eixo, [
            desenho.Serie(nome, [float(carga[e] if usa_carga else e or 0) for e in etapas], valores, cor)  # type: ignore[arg-type]
            for (nome, etapas, valores), cor in zip(uteis, desenho.SERIES, strict=False)])

    def deformada(self) -> tuple[bytes, float, float] | None:
        """A peça com o deslocamento ampliado, colorida por ele. Devolve também a ampliação e o máximo em mm."""
        lido = solver.deslocamento(self.conteudo, self.r.etapa_avaliada)
        if lido is None:
            return None
        base, u = lido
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

        if self.conteudo.superficie is not None and cena.superficie_serve(self.conteudo, base.tabela):
            original = self.conteudo.superficie
            fina, cor, _ = malha.superficie_colorida(original, base.tabela.xyz, v)
            sup = malha.Superficie(mover(fina.vertices), fina.triangulos)
            linhas = malha.contorno(original, malha.faces_da_superficie(original)[0])
            contorno = mover(linhas.reshape(-1, 3)).reshape(linhas.shape)
        i = int(np.argmax(v))
        movida = leitura.Tabela(base.tabela.ids, pontos, {}, base.tabela.componentes, base.tabela.componente, "no")
        png = desenho.vista(
            titulo=f"Deformada ampliada {num(fator, 0 if fator >= 1 else 2)} vezes", unidade="mm", valores=cor, pontos=pontos, pontos_valor=v,
            sup=sup, contorno=contorno, casas=3, pico=campos.medido(movida, v, i), direcao=self._direcao, faixa=(0.0, maior))
        return png, fator, maior


# --------------------------------------------------------------------------- tabelas


def tabela_dos_campos(r: s.ResultadoDaRodada) -> Bloco:
    return _tabela(
        "Resumo dos campos lidos",
        ["Campo", "Etapa", "Pontos", "Média", "P95", "Mínimo", "Máximo", "Local do extremo"],
        [[f"{c.rotulo}" + (f" [{c.unidade}]" if c.unidade else ""), _etapa(c.etapa), num(c.estatistica.n, 0),
          *(num(x, _casas(c.grandeza)) for x in (c.estatistica.media, c.estatistica.p95, c.estatistica.minimo, c.estatistica.maximo)),
          (f"{'nó' if c.local == 'no' else 'elem.'} {p.id}" if (p := c.minimo if c.grandeza == "fos" else c.maximo) else "")]
         for c in r.campos],
        [2300, 600, 850, 950, 950, 950, 950, 1400], 8)


def tabela_das_faces(r: s.ResultadoDaRodada) -> Bloco:
    return _tabela(
        "Tensão de von Mises por face [MPa]", ["Face", "Nós", "Média", "P95", "Máximo", "> fy", "Pico em (x; y; z) mm"],
        [[f.nome + (" (sem carga)" if f.sem_carga else ""), num(f.estatistica.n, 0), num(f.estatistica.media, 1), num(f.estatistica.p95, 1),
          num(f.estatistica.maximo, 1), pct(f.acima_fy_pct, 1), _ponto(f.pico.ponto)] for f in r.faces],
        [2700, 700, 950, 950, 950, 800, 2310], 8)


def tabela_das_zonas(r: s.ResultadoDaRodada) -> Bloco:
    oque = "nós" if r.zonas_grandeza == "tensao_vm" else "elementos"
    unidade = leitura.UNIDADES[r.zonas_grandeza or "tensao_vm"]
    return _tabela(
        f"Zonas acima de {num(r.zonas_limite, 3 if unidade == '%' else 0)} {unidade}",
        ["Zona", oque.capitalize(), "Centro (x; y; z) mm", "Tamanho (x × y × z) mm", f"Máximo [{unidade}]"],
        [[str(i), num(z.n, 0), _ponto(z.centro), " × ".join(num(x, 1) for x in z.caixa_mm), num(z.maximo, 3 if unidade == "%" else 1)]
         for i, z in enumerate(r.zonas[:15], 1)], [700, 1000, 3000, 3000, 1660], 8)


def quadro_das_verificacoes(r: s.ResultadoDaRodada) -> Bloco:
    return _tabela(
        "Quadro das verificações", ["Verificação", "Valor", "Limite ou referência", "Utilização", "Situação"],
        [[v.titulo + ("" if v.obrigatoria else " (informativa)"), _medida(v.demanda, v.unidade), _medida(v.capacidade, v.unidade),
          pct(100 * v.utilizacao, 1) if v.utilizacao is not None else "—", situacao(v)] for v in r.verificacoes],
        [3900, 1500, 1500, 1160, 1300])


def _medida(valor: float | None, unidade: str) -> str:
    if valor is None:
        return "—"
    casas = 0 if abs(valor) >= 1000 else 1 if abs(valor) >= 100 else 3 if unidade == "%" and abs(valor) < 10 else 2
    return f"{num(valor, casas)} {unidade}".strip()


# --------------------------------------------------------------------------- capítulos


def _dados(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, carregar: Carregar) -> list[Bloco]:
    linhas = []
    for a in rodada.arquivos:
        meta = leitura.ler_uma_vez(a.sha256, *carregar(a.sha256)).meta
        etapa = a.etapa if a.etapa is not None else meta.etapa
        linhas.append([a.nome or meta.nome, meta.plotagem or ", ".join(c.rotulo for c in meta.colunas), _etapa(etapa),
                       "—" if meta.tipo == "estudo" else f"{num(meta.n, 0)} {'nós' if meta.local == 'no' else 'elementos'}", meta.data or "—", a.sha256[:12]])
    if rodada.stl:
        linhas.append([rodada.stl_nome or "modelo.stl", "Geometria (STL)", "—", "—", "—", rodada.stl[:12]])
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
        _tabela("Arquivos lidos", ["Arquivo", "Plotagem", "Etapa", "Pontos", "Data", "SHA-256 (início)"], linhas,
                [2700, 2200, 700, 1400, 1160, 1200], 7.5),
    ]


def _material(estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> list[Bloco]:
    m = estudo.material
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
        blocos.append(_imagem(png, legenda))
        raio = max(4 * campos.espacamento(cast(Campo, f._da_vista("tensao_vm")).tabela.xyz), 0.12 * f.tamanho())
        detalhe = f.vista("tensao_vm", "Detalhe do pico", limite=limite, detalhe=raio)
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
            [[x.nome, num(x.de_mm, 2), num(x.ate_mm, 2), num(x.valor_mm, 2)] for x in r.medidas], [4800, 1500, 1500, 1560]))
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
    for grandeza, nome in textos.items():
        if (png := f.vista(grandeza, nome)) is not None:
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
    return blocos


def _etapas(f: _Figuras, rodada: s.Rodada, r: s.ResultadoDaRodada) -> list[Bloco]:
    if len(r.evolucao) < 2:
        return []
    grandezas = list(dict.fromkeys(g for e in r.evolucao for g in e.valores))[:6]
    blocos = [_tabela(
        "Pior valor de cada campo por etapa",
        ["Etapa", "Tempo [s]", f"Carga [{rodada.unidade_da_carga}]", "Fase",
         *(leitura.ROTULOS[g] + (f" [{leitura.UNIDADES[g]}]" if leitura.UNIDADES[g] else "") for g in grandezas)],
        [[_etapa(e.etapa), num(e.tempo_s, 2), num(e.carga, 2), "alívio" if e.fase == "alivio" else "carga",
          *(num(e.valores.get(g), _casas(g)) for g in grandezas)] for e in r.evolucao], fonte=8)]
    for grandeza in ("tensao_vm", "deformacao_plastica", "deformacao_total", "ures"):
        if (png := f.evolucao(grandeza)) is not None:
            blocos.append(_imagem(png, f"{leitura.ROTULOS[grandeza]} em cada etapa exportada."))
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
                  for a in r.aberturas for e, v in zip(a.etapas, a.variacao_mm, strict=True)]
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
    blocos: list[Bloco] = []
    if d.reacoes:
        blocos.append(_tabela(
            "Reação do modelo inteiro", ["Etapa", "Fx [kN]", "Fy [kN]", "Fz [kN]", "F [kN]", "Mx [kN·m]", "My [kN·m]", "Mz [kN·m]", "M [kN·m]"],
            [[_etapa(x.etapa), *(num(v / 1000, 3) for v in (*x.forca_N, x.forca_total_N, *x.momento_Nm, x.momento_total_Nm))] for x in d.reacoes],
            fonte=8))
        blocos.append(_p("Os momentos da reação são em torno da origem do modelo."))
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
             for c in d.contatos], [900, 3900, 1500, 1500, 1560], 8))
    if d.conectores:
        blocos.append(_tabela(
            "Esforços nos conectores", ["Etapa", "Conector", "Cortante [kN]", "Axial [kN]", "Fletor [N·m]", "Torque [N·m]"],
            [[_etapa(c.etapa), c.nome, num(c.cortante_N / 1000, 3), num(c.axial_N / 1000, 3), num(c.fletor_Nm, 1), num(c.torque_Nm, 1)]
             for c in d.conectores], [800, 3400, 1300, 1300, 1280, 1280], 8))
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
        *([_imagem(png, "Se a malha já convergiu, o pico muda pouco entre os dois menores elementos.")] if (png := _convergencia(resultado)) else []),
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


def capitulos(estudo: s.EstudoFea, resultado: s.ResultadoFea, carregar: Carregar) -> list[tuple[str, list[Bloco]]]:
    """Os capítulos na ordem do documento. Os vazios não saem."""
    r = next(x for x in resultado.rodadas if x.chave == resultado.principal)
    rodada = next(x for x in estudo.rodadas if x.chave == r.chave)
    f = _Figuras(estudo, rodada, r, carregar)
    objeto = [_p(x) for x in (estudo.identificacao.observacoes.strip(),) if x]
    lista: list[tuple[str, list[Bloco]]] = [
        ("Objeto, carga e rastreabilidade", [*objeto, *_dados(estudo, rodada, r, carregar)]),
        ("Material", _material(estudo, r)),
        ("Leitura dos resultados", [_p(x) for x in resultado.interpretacao]),
        ("Tensões", _tensao(f, r)),
        ("Estado de tensão no ponto crítico", _ponto_critico(r)),
        ("Distribuição por face", _faces(f, r) if r.faces else []),
        ("Região acima do escoamento", _escoamento(f, r)),
        ("Deformação, segurança e deslocamento", _outros(f)),
        ("Deformada e abertura entre faces", _deslocamento(f, r)),
        ("Reações, contato e conectores", _forcas(f, r)),
        ("Lei do material nos pontos", _lei(f, r)),
        ("Evolução por etapa", _etapas(f, rodada, r)),
        ("Verificações", _verificacoes(r)),
    ]
    lista += [(f"Outra rodada: {x.nome}", _outra_rodada(estudo, next(e for e in estudo.rodadas if e.chave == x.chave), x, carregar))
              for x in resultado.rodadas if x.chave != r.chave]
    lista += [
        ("Comparação entre rodadas", _comparacao(resultado)),
        ("Hipóteses e limitações", [{"tipo": "bullets", "itens": [*resultado.hipoteses, *r.avisos]}]),
        ("Pendências", [_tabela("O que falta para fechar a análise", ["Pendência", "Como conseguir"],
                                [[x.texto, x.como or "—"] for x in r.pendencias], [4000, 5360])] if r.pendencias else []),
        ("Conclusão", [
            {"tipo": "destaque", "rotulo": f"{resultado.conclusao}.", "texto": resultado.resumo, "tom": _TOM_DA_CONCLUSAO[resultado.conclusao]},
            *([{"tipo": "bullets", "itens": r.bloqueios[1:]}] if len(r.bloqueios) > 1 else []),
            _p("A conclusão segue regras fixas aplicadas aos dados enviados. A aprovação é do responsável técnico."),
        ]),
        ("Referências", [{"tipo": "bullets", "itens": resultado.referencias}]),
    ]
    return [(titulo, blocos) for titulo, blocos in lista if blocos]


def _legendas_com_as_figuras(documento: bytes) -> bytes:
    """Cada figura fica na mesma página da legenda dela."""
    doc = Document(BytesIO(documento))
    for p in doc.paragraphs:
        if p._p.xpath(".//w:drawing"):
            p.paragraph_format.keep_with_next = True
    saida = BytesIO()
    doc.save(saida)
    return saida.getvalue()


def word(estudo: s.EstudoFea, resultado: s.ResultadoFea, carregar: Carregar) -> bytes:
    r = next(x for x in resultado.rodadas if x.chave == resultado.principal)
    i, m = estudo.identificacao, estudo.material
    fy = m.fy_MPa or r.fy_deduzido_MPa
    titulo = i.componente or estudo.nome or "Resultados do SolidWorks"
    metadata = {
        "titulo": titulo, "subtitulo": "Verificação dos resultados do SolidWorks Simulation", "projeto": i.equipamento or estudo.nome,
        "codigo": i.desenho or "MC-FEA", "revisao": i.revisao or "00", "situacao": resultado.conclusao.capitalize(),
        "emissao": date.today().strftime("%d/%m/%Y"), "responsavel": i.elaborado_por, "verificador": i.verificado_por,
    }
    governa = max((v for v in r.verificacoes if v.obrigatoria and v.utilizacao is not None), key=lambda v: v.utilizacao or 0, default=None)
    origem = " (deduzida do FOS)" if r.tensao_maxima_origem == "fos" else ""
    resumo = [
        {"rotulo": "Conclusão", "valor": resultado.conclusao},
        {"rotulo": "σvM máxima", "valor": f"{num(r.tensao_maxima_MPa, 0)} MPa" if r.tensao_maxima_MPa else "—"},
        {"rotulo": "fy", "valor": f"{num(fy, 0)} MPa" if fy else _VAZIO},
        {"rotulo": "Maior utilização", "valor": pct(100 * (governa.utilizacao or 0), 1) if governa else "—"},
    ]
    linhas = [{"item": v.titulo, "valor": situacao(v), "leitura": v.substituicao or v.texto or "—"}
              for v in r.verificacoes if v.status != "NOT_APPLICABLE"]
    if r.pico is not None:
        linhas.insert(0, {"item": "Ponto crítico", "valor": f"{num(r.pico.valor, 1)} MPa{origem}", "leitura": f"Nó {r.pico.id}, em {lugar(r.pico)}."})
    veredito = {"APROVADO": "Atende", "REPROVADO": "Não atende", "INCOMPLETO": "Falta avaliar", "BLOQUEADO": "Sem conclusão possível"}
    secoes = [{"titulo": f"{n}. {nome}", "nivel": 1, "blocos": blocos}
              for n, (nome, blocos) in enumerate(capitulos(estudo, resultado, carregar), 3)]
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
        "analises.resultados_solidworks", modulo="analises", id_tecnico="resultados_solidworks",
        titulo_do_modulo="Análises avançadas", titulo=estudo.nome or r.nome,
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
