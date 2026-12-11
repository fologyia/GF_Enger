"""Ponte entre as marcas da prancheta e o motor copiado de Análise sobre desenho."""

import math
from binascii import Error as ErroDeBase64
from collections.abc import Iterator
from dataclasses import asdict
from typing import Literal, cast

from PIL import UnidentifiedImageError

from app.calculo import nucleo
from app.calculo import pecas_da_analise as pa
from app.schemas import analise_desenho as s
from core import analise_desenho as ad
from core import montador as mt
from core import montador_grandezas as gr
from core.analise_desenho import ErroDeDesenho as ErroDeDesenho
from core.esboco_dxf import MAX_CURVAS as MAX_CURVAS

type TipoDoCampo = Literal["forca", "momento", "comprimento", "outro"]


def _tipo(dimensao: str) -> TipoDoCampo:
    if dimensao == gr.FORCA:
        return "forca"
    if dimensao == gr.MOMENTO:
        return "momento"
    return "comprimento" if dimensao in ad.DE_COMPRIMENTO else "outro"


def marca_da_variante(id_: str, x: float, y: float, variante: pa.Variante) -> ad.Marca:
    """A marca nova da variante: o modelo dela, com os números que ela ajusta (o K da coluna) e a
    letra principal refeita com eles, arredondada para o lado seguro."""
    marca = ad.marca_nova(id_, x, y, variante.modelo)
    if variante.valores:
        marca.valores.update(variante.valores)
        marca.valores.pop(marca.alvo, None)
        try:
            resposta = mt.isolar(ad.montagem_da_analise(marca.analise), marca.alvo, marca.valores)
        except mt.ErroDeMontagem:
            resposta = None
        if resposta is not None and resposta.valor is not None and math.isfinite(resposta.valor):
            marca.valores[marca.alvo] = ad.redondo(resposta.valor, resposta.sentido)
    return marca


def _campos(marca: ad.Marca, medidas: set[str]) -> list[s.CampoDaMarca]:
    if marca.analise == ad.NOTA:
        return []
    u = ad.UNIDADES
    montagem = ad.montagem_da_analise(marca.analise)
    return [
        s.CampoDaMarca(
            chave=g.chave, texto=g.texto, nome=g.nome, unidade=u.rotulo(g.dimensao),
            valor=u.da_base(g.dimensao, marca.valores[g.chave]) if g.chave in marca.valores else None,
            fator=u.fator(g.dimensao), deslocamento=u.deslocamento(g.dimensao),
            medivel=g.dimensao in ad.DE_COMPRIMENTO,
            ligada=marca.ligacoes.get(g.chave) if marca.ligacoes.get(g.chave) in medidas else None,
            tipo=_tipo(g.dimensao),
        )
        for g in montagem.grandezas if g.chave != marca.alvo or marca.conferir
    ]


def _calcular(
    pedido: s.PedidoDeAnalise,
) -> Iterator[tuple[ad.Marca, ad.Marca, ad.ResultadoDaMarca]]:
    for _item, marca, efetiva, resultado in _calcular_com_itens(pedido):
        yield marca, efetiva, resultado


def _calcular_com_itens(
    pedido: s.PedidoDeAnalise,
) -> Iterator[tuple[s.Marca, ad.Marca, ad.Marca, ad.ResultadoDaMarca]]:
    fundo = pedido.fundo.model_dump() if pedido.fundo else None
    ids: set[str] = set()
    for item in pedido.marcas:
        if item.id in ids:
            raise ad.ErroDeDesenho(f"A marca {item.id} está repetida.")
        ids.add(item.id)
        variante = pa.POR_ID.get(item.variante)
        if item.variante and variante is None:
            raise ad.ErroDeDesenho(f"Peça desconhecida: {item.variante}.")
        if variante is not None and not item.alvo and item.analise in (None, variante.modelo):
            # Peça escolhida agora em "O que é isto?": a marca nasce do modelo da variante.
            marca = marca_da_variante(item.id, item.x, item.y, variante)
            marca.nome = item.nome
            marca.nota = item.nota
        elif item.analise is None:
            marca = ad.marca_nova(item.id, item.x, item.y)
        elif item.analise not in ad.ANALISES:
            raise ad.ErroDeDesenho(f"Análise desconhecida: {item.analise}.")
        elif not item.alvo and item.analise != ad.NOTA:
            marca = ad.trocar_analise(ad.marca_de_dicionario(item.model_dump()), item.analise)
        else:
            marca = ad.marca_de_dicionario(item.model_dump())
        efetiva = ad.valores_da_marca(marca, fundo)
        yield item, marca, efetiva, ad.calcular(efetiva)


def _rotulo_da_marca(marca: ad.Marca, variante: str) -> str:
    if marca.nome:
        return str(marca.nome)
    if marca.analise == ad.NOTA:
        return "nota"
    peca = pa.POR_ID.get(variante)
    if peca is not None and peca.modelo == marca.analise:
        return f"{pa.FAMILIA_DA_VARIANTE[peca.id].nome} · {peca.nome.lower()}"
    return str(marca.analise).split(":")[0]


def analisar(pedido: s.PedidoDeAnalise) -> list[s.MarcaAnalisada]:
    with nucleo.TRAVA:
        nucleo.preparar()
        saida = []
        medidas = {m.nome for m in pedido.fundo.medidas} if pedido.fundo and pedido.fundo.tipo == "esboco" else set()
        for i, (item, marca, efetiva, resultado) in enumerate(_calcular_com_itens(pedido), 1):
            # A variante vale enquanto a marca usa o modelo dela; trocada a análise à mão, sai.
            peca = pa.POR_ID.get(item.variante)
            variante = item.variante if peca is not None and peca.modelo == marca.analise else ""
            nome = _rotulo_da_marca(marca, variante)
            saida.append(s.MarcaAnalisada(
                marca=s.Marca.model_validate({
                    **marca.como_dicionario(), "variante": variante,
                    "vinculos": item.vinculos, "origens": item.origens,
                }),
                resultado=s.ResultadoDaMarca.model_validate(asdict(resultado)),
                rotulo=f"{i} · {nome} — {resultado.resumo}",
                campos=_campos(efetiva, medidas),
            ))
        return saida


def importar(
    nome: str, conteudo: bytes, pagina: int, camadas: list[str] | None = None
) -> s.FundoImportado:
    with nucleo.TRAVA:
        nucleo.preparar()
        paginas = ad.paginas_do_pdf(conteudo) if nome.lower().endswith(".pdf") else 0
        if paginas and pagina > paginas:
            raise ad.ErroDeDesenho(f"O PDF tem {paginas} página(s). Escolha uma página válida.")
        fundo = ad.fundo_do_arquivo(nome, conteudo, pagina, camadas or None)
        importado = _fundo_importado(fundo, paginas, pagina if paginas else None)
        if fundo.tipo == "dxf":
            importado.camadas = list(camadas_do_dxf(conteudo))
            importado.usadas = list(camadas) if camadas else importado.camadas
        return importado


def camadas_do_dxf(conteudo: bytes) -> tuple[str, ...]:
    """As camadas com geometria, para escolher quais entram (defeito 7, parte 3)."""
    from core import esboco_dxf as ed

    try:
        return tuple(ed.camadas(conteudo))
    except ed.ErroDeDxf as erro:
        raise ad.ErroDeDesenho(str(erro)) from erro


def _fundo_importado(fundo: ad.Fundo, paginas: int = 0, pagina: int | None = None) -> s.FundoImportado:
    return s.FundoImportado(
        fundo=s.Fundo.model_validate(fundo.como_dicionario()),
        escala=1.0 if fundo.tipo in ("dxf", "esboco") else None,
        paginas=paginas, pagina=pagina,
    )


def colar(imagem: str) -> s.FundoImportado:
    return _fundo_importado(ad.fundo_colado(imagem))


def esboco(nome: str, letras: dict[str, float]) -> s.FundoImportado:
    with nucleo.TRAVA:
        nucleo.preparar()
        return _fundo_importado(ad.fundo_de_esboco(nome, letras))


def fontes() -> s.FontesDeAnalise:
    with nucleo.TRAVA:
        nucleo.preparar()
        return s.FontesDeAnalise(
            analises=ad.ANALISES, esbocos=ad.esbocos_salvos(), nota=ad.NOTA,
            familias=[
                s.FamiliaDePeca(
                    id=f.id, nome=f.nome, descricao=f.descricao,
                    variantes=[
                        s.VarianteDaPeca(
                            id=v.id, nome=v.nome, descricao=v.descricao, modelo=v.modelo,
                            alvos=[s.AlvoDaVariante(chave=a.chave, texto=a.texto) for a in v.alvos],
                        )
                        for v in f.variantes
                    ],
                )
                for f in pa.FAMILIAS
            ],
        )


def limite(pedido: s.PedidoDeLimiteDoEsboco) -> s.LimiteDoEsboco:
    with nucleo.TRAVA:
        nucleo.preparar()
        if pedido.marca.analise not in ad.ANALISES or pedido.marca.analise == ad.NOTA:
            raise ad.ErroDeDesenho("Escolha uma marca com análise antes de buscar o limite.")
        marca = ad.marca_de_dicionario(pedido.marca.model_dump())
        if pedido.letra not in marca.ligacoes.values():
            raise ad.ErroDeDesenho("Ligue a letra do esboço a um valor da marca.")
        resultado = ad.limite_pelo_esboco(marca, pedido.secao, pedido.letras, pedido.letra)
        return s.LimiteDoEsboco(
            letra=resultado.letra, texto=resultado.texto,
            seguro=ad.redondo(resultado.valor, resultado.sentido) if resultado.valor is not None else None,
        )


def relatorio(pedido: s.PedidoDeAnalise) -> bytes:
    with nucleo.TRAVA:
        nucleo.preparar()
        calculos = list(_calcular(pedido))
        fundo = pedido.fundo.model_dump() if pedido.fundo else None
        try:
            return cast(bytes, ad.word_da_analise(
                fundo, [m for _, m, _ in calculos], [r for _, _, r in calculos], pedido.escala,
            ))
        except (ErroDeBase64, UnidentifiedImageError) as erro:
            raise ad.ErroDeDesenho("A imagem de fundo não é válida.") from erro


def para_o_montador(pedido: s.PedidoDeAnalise, marca_id: str) -> s.MarcaNoMontador:
    """``_abrir_no_montador`` (linha 392): o modelo, os valores, a letra pedida e o adotado."""
    with nucleo.TRAVA:
        nucleo.preparar()
        for _marca, efetiva, _resultado in _calcular(pedido):
            if efetiva.id != marca_id:
                continue
            if efetiva.analise == ad.NOTA:
                raise ad.ErroDeDesenho("Uma nota não tem conta para levar ao Montador.")
            adotado = efetiva.valores.get(efetiva.alvo) if efetiva.conferir else None
            valores = {k: v for k, v in efetiva.valores.items() if k != efetiva.alvo}
            return s.MarcaNoMontador(modelo=efetiva.analise, valores=valores, alvo=efetiva.alvo, adotado=adotado)
    raise ad.ErroDeDesenho(f"A marca {marca_id} não está no desenho.")


def _br(valor: float) -> str:
    return f"{valor:.3g}".replace(".", ",")


def esforcos_da_estrutura(pedido: s.PedidoDeEsforcos) -> s.EsforcosDaEstrutura:
    """Os números de uma estrutura resolvida que servem a uma marca: a força que passa por cada
    pino, as reações dos apoios e os esforços máximos de cada peça, num caso de carga."""
    from pydantic import ValidationError

    from app.calculo.estrutura import resolver
    from app.schemas import portico as pt

    try:
        portico = pt.Portico.model_validate(pedido.portico)
    except ValidationError as erro:
        raise ad.ErroDeDesenho("A estrutura salva não abriu: confira o documento.") from erro
    with nucleo.TRAVA:
        nucleo.preparar()
        resultado = resolver(portico)
    casos = [c for c in [*resultado.casos, *resultado.combinacoes]]
    if not casos:
        raise ad.ErroDeDesenho(
            f"A estrutura não tem resultado ({resultado.estado}): resolva-a em Estruturas antes."
        )
    caso = next((c for c in casos if c.caso == pedido.caso), casos[0])
    nomes = {pc.id: pc.nome or pc.id for pc in portico.pecas}
    esforcos: list[s.EsforcoDaEstrutura] = []
    nos = sorted({f.no for r in caso.pecas for f in r.forcas_nas_ligacoes} | {r.no for r in caso.reacoes})
    for no in nos:
        forcas = [math.hypot(f.fx, f.fy) for r in caso.pecas for f in r.forcas_nas_ligacoes if f.no == no]
        reacoes = [r for r in caso.reacoes if r.no == no]
        grupo = f"Nó {no}"
        maior = max(forcas + [math.hypot(r.rx, r.ry) for r in reacoes], default=0.0)
        if maior > 0:
            esforcos.append(s.EsforcoDaEstrutura(
                item=f"no:{no}:forca", grupo=grupo, tipo="forca", valor=maior,
                rotulo=f"Força que passa pelo pino do nó {no}: {_br(maior / 1e3)} kN",
            ))
        for reacao in reacoes:
            if abs(reacao.mz) > 1e-6:
                esforcos.append(s.EsforcoDaEstrutura(
                    item=f"no:{no}:momento", grupo=grupo, tipo="momento", valor=abs(reacao.mz),
                    rotulo=f"Momento no apoio do nó {no}: {_br(abs(reacao.mz) / 1e6)} kN·m",
                ))
    for peca in caso.pecas:
        grupo = f"Peça {nomes.get(peca.peca, peca.peca)}"
        normais = [ponto.N for ponto in peca.pontos] or [0.0]
        tracao, compressao = max(normais), -min(normais)
        candidatos: list[tuple[str, Literal["forca", "momento", "comprimento"], float, str]] = [
            ("M", "momento", abs(peca.M_max), f"Momento máximo: {_br(abs(peca.M_max) / 1e6)} kN·m"),
            ("V", "forca", abs(peca.V_max), f"Cortante máxima: {_br(abs(peca.V_max) / 1e3)} kN"),
            ("Nt", "forca", tracao, f"Tração máxima: {_br(tracao / 1e3)} kN"),
            ("Nc", "forca", compressao, f"Compressão máxima: {_br(compressao / 1e3)} kN"),
            ("L", "comprimento", peca.comprimento, f"Comprimento: {_br(peca.comprimento)} mm"),
        ]
        for chave, tipo, valor, rotulo in candidatos:
            if valor > 1e-6:
                esforcos.append(s.EsforcoDaEstrutura(
                    item=f"peca:{peca.peca}:{chave}", grupo=grupo, tipo=tipo, valor=valor, rotulo=rotulo,
                ))
    return s.EsforcosDaEstrutura(casos=[c.caso for c in casos], caso=caso.caso, esforcos=esforcos)
