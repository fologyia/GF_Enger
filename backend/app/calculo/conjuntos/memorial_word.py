"""O Word do memorial da estrutura: a capa, o resumo, os capítulos e a conclusão, no modelo de memorial do núcleo.

O documento ``assembly`` guarda dois modelos, e o memorial traz os que tiverem conteúdo:

- a estrutura desenhada (pórtico plano, v2): o desenho cotado das seções, as reações, os diagramas e as
  verificações com a conta escrita (``app.calculo.conjuntos.memorial``);
- o modelo das tabelas (v1): componentes, interfaces, fontes e casos, as reações por interface e a solução
  global da trajetória (``app.calculo.conjuntos.memorial_tabelas``).

As contas são refeitas aqui, pelos mesmos solucionadores da tela: o memorial não copia números guardados no
navegador.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime
from io import BytesIO
from typing import Any

from docx import Document as Word

from app.calculo import nucleo
from app.calculo.conjuntos import memorial as conteudo
from app.calculo.conjuntos import memorial_tabelas
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao
from app.schemas import conjuntos as c
from app.schemas import portico as p
from core.memorial_word import gerar_memorial_word_padrao


def tem_portico(dados: p.Portico | None) -> bool:
    return bool(dados and dados.pecas)


def tem_conjunto(dados: c.Conjunto | None) -> bool:
    return bool(dados and dados.instancias)


def _capa(nome: str, projeto: Mapping[str, Any], situacao: str) -> dict[str, Any]:
    revisao = projeto.get("revisao")
    return {
        "titulo": f"Memorial da estrutura — {nome}", "subtitulo": "Análise e verificação da estrutura desenhada",
        "projeto": projeto.get("nome"), "cliente": projeto.get("cliente"), "codigo": projeto.get("codigo"),
        "revisao": f"{revisao:02d}" if isinstance(revisao, int) else revisao, "situacao": situacao,
        "emissao": datetime.now(UTC).strftime("%d/%m/%Y"), "responsavel": projeto.get("responsavel"),
        "verificador": projeto.get("verificador"), "aprovador": projeto.get("aprovador"),
    }


def _legendas_com_as_figuras(documento: bytes) -> bytes:
    """Cada figura fica na mesma página da legenda dela."""
    doc = Word(BytesIO(documento))
    for paragrafo in doc.paragraphs:
        if paragrafo._p.xpath(".//w:drawing"):
            paragrafo.paragraph_format.keep_with_next = True
    saida = BytesIO()
    doc.save(saida)
    return saida.getvalue()


def gerar(
    nome: str, versao: int | None, dados_portico: p.Portico | None, dados_conjunto: c.Conjunto | None,
    secoes: Mapping[str, FonteDeSecao] | None = None, projeto: Mapping[str, Any] | None = None,
) -> bytes:
    """O Word do memorial. Levanta ``ValueError`` quando nenhum dos dois modelos tem conteúdo.

    ``secoes``: os desenhos dos documentos de seção que as peças citam. ``projeto``: o cadastro, para a capa."""
    if not tem_portico(dados_portico) and not tem_conjunto(dados_conjunto):
        raise ValueError("O conjunto está vazio: desenhe peças ou preencha as tabelas antes do memorial.")
    capitulos: list[tuple[str, list[conteudo.Bloco]]] = []
    postas: list[str] = []
    limites: list[str] = []
    cartoes: list[dict[str, str]] = []
    linhas: list[dict[str, str]] = []
    status = ("Calculado", "neutro", "Reações e critérios do modelo das tabelas.")
    if dados_portico is not None and tem_portico(dados_portico):
        calculo = conteudo.calcular(dados_portico, secoes)
        capitulos += conteudo.capitulos(calculo)
        cartoes, linhas = conteudo.resumo(calculo)
        postas, limites = conteudo.hipoteses(calculo)
        status = calculo.veredito
    if dados_conjunto is not None and tem_conjunto(dados_conjunto):
        blocos, novas, leitura = memorial_tabelas.capitulo(dados_conjunto)
        capitulos.append((f"Modelo das tabelas — {dados_conjunto.nome} (revisão {dados_conjunto.revisao})", blocos))
        limites += novas
        linhas.append({"item": "Modelo das tabelas", "valor": dados_conjunto.nome, "leitura": leitura})
        cartoes = cartoes or [{"rotulo": "Conclusão", "valor": status[0]}]
    motor = nucleo.procedencia()
    capitulos.append(("Hipóteses e limitações", [
        *([conteudo.subtitulo("Hipóteses"), *conteudo.bullets(postas)] if postas else []),
        conteudo.subtitulo("Limitações"), *conteudo.bullets(list(dict.fromkeys(limites))),
    ]))
    capitulos.append(("Conclusão e rastreabilidade", [
        {"tipo": "destaque", "rotulo": status[0], "texto": status[2], "tom": status[1]},
        conteudo.paragrafo(
            f"Versão do documento: {versao if versao is not None else 'não gravada'}. Emitido em "
            f"{datetime.now(UTC).strftime('%d/%m/%Y %H:%M')} (UTC) pelo GBEnger Studio {motor['versao_app']}, núcleo "
            f"{motor['repositorio']} no commit {motor['commit_nucleo']}."),
    ]))
    return _legendas_com_as_figuras(gerar_memorial_word_padrao(
        metadata=_capa(nome, projeto or {}, status[0]), resumo=cartoes, resumo_executivo={"linhas": linhas},
        secoes=[{"titulo": f"{k}. {titulo}", "nivel": 1, "blocos": blocos} for k, (titulo, blocos) in enumerate(capitulos, 3)],
        status=status,
    ))
