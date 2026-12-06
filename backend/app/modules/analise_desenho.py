"""Ponte entre as marcas da prancheta e o motor copiado de Análise sobre desenho."""

from binascii import Error as ErroDeBase64
from collections.abc import Iterator
from dataclasses import asdict
from typing import cast

from PIL import UnidentifiedImageError

from app.engines import nucleo
from app.schemas import analise_desenho as s
from core import analise_desenho as ad


def _campos(marca: ad.Marca, medidas: set[str]) -> list[s.CampoDaMarca]:
    if marca.analise == ad.NOTA:
        return []
    u = ad.UNIDADES
    montagem = ad.montagem_da_analise(marca.analise)
    return [
        s.CampoDaMarca(
            chave=g.chave,
            texto=g.texto,
            nome=g.nome,
            unidade=u.rotulo(g.dimensao),
            valor=u.da_base(g.dimensao, marca.valores[g.chave])
            if g.chave in marca.valores
            else None,
            fator=u.fator(g.dimensao),
            deslocamento=u.deslocamento(g.dimensao),
            medivel=g.dimensao in ad.DE_COMPRIMENTO,
            ligada=marca.ligacoes.get(g.chave) if marca.ligacoes.get(g.chave) in medidas else None,
        )
        for g in montagem.grandezas
        if g.chave != marca.alvo or marca.conferir
    ]


def _calcular(
    pedido: s.PedidoDeAnalise,
) -> Iterator[tuple[ad.Marca, ad.Marca, ad.ResultadoDaMarca]]:
    fundo = pedido.fundo.model_dump() if pedido.fundo else None
    ids: set[str] = set()
    for item in pedido.marcas:
        if item.id in ids:
            raise ad.ErroDeDesenho(f"A marca {item.id} está repetida.")
        ids.add(item.id)
        if item.analise is None:
            marca = ad.marca_nova(item.id, item.x, item.y)
        elif item.analise not in ad.ANALISES:
            raise ad.ErroDeDesenho(f"Análise desconhecida: {item.analise}.")
        elif not item.alvo and item.analise != ad.NOTA:
            marca = ad.trocar_analise(ad.marca_de_dicionario(item.model_dump()), item.analise)
        else:
            marca = ad.marca_de_dicionario(item.model_dump())
        efetiva = ad.valores_da_marca(marca, fundo)
        yield marca, efetiva, ad.calcular(efetiva)


def analisar(pedido: s.PedidoDeAnalise) -> list[s.MarcaAnalisada]:
    with nucleo.TRAVA:
        nucleo.preparar()
        saida = []
        medidas = (
            {m.nome for m in pedido.fundo.medidas}
            if pedido.fundo and pedido.fundo.tipo == "esboco"
            else set()
        )
        for i, (marca, efetiva, resultado) in enumerate(_calcular(pedido), 1):
            nome = marca.nome or (
                "nota" if marca.analise == ad.NOTA else marca.analise.split(":")[0]
            )
            saida.append(
                s.MarcaAnalisada(
                    marca=s.Marca.model_validate(marca.como_dicionario()),
                    resultado=s.ResultadoDaMarca.model_validate(asdict(resultado)),
                    rotulo=f"{i} · {nome} — {resultado.resumo}",
                    campos=_campos(efetiva, medidas),
                )
            )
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


def _fundo_importado(
    fundo: ad.Fundo, paginas: int = 0, pagina: int | None = None
) -> s.FundoImportado:
    return s.FundoImportado(
        fundo=s.Fundo.model_validate(fundo.como_dicionario()),
        escala=1.0 if fundo.tipo in ("dxf", "esboco") else None,
        paginas=paginas,
        pagina=pagina,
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
        return s.FontesDeAnalise(analises=ad.ANALISES, esbocos=ad.esbocos_salvos(), nota=ad.NOTA)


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
            letra=resultado.letra,
            texto=resultado.texto,
            seguro=ad.redondo(resultado.valor, resultado.sentido)
            if resultado.valor is not None
            else None,
        )


def relatorio(pedido: s.PedidoDeAnalise) -> bytes:
    with nucleo.TRAVA:
        nucleo.preparar()
        calculos = list(_calcular(pedido))
        fundo = pedido.fundo.model_dump() if pedido.fundo else None
        try:
            return cast(
                bytes,
                ad.word_da_analise(
                    fundo,
                    [m for _, m, _ in calculos],
                    [r for _, _, r in calculos],
                    pedido.escala,
                ),
            )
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
            return s.MarcaNoMontador(
                modelo=efetiva.analise, valores=valores, alvo=efetiva.alvo, adotado=adotado
            )
    raise ad.ErroDeDesenho(f"A marca {marca_id} não está no desenho.")
