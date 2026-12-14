"""Composição dos registros pelos geradores originais do memorial."""

from base64 import b64decode
from collections.abc import Mapping
from functools import lru_cache
from io import BytesIO
from typing import Any, Literal, cast

from PIL import Image

from app.calculo import nucleo
from core import (
    memorial_do_projeto,
    memorial_trecho,
    memorial_verificacoes,
    project_report,
    report_plugins,
)
from core.record_charts import imagens_do_registro
from core.technical_records import normalizar_registro_tecnico


def imagem_do_estudio(registro: Mapping[str, Any]) -> dict[str, Any] | None:
    figura = registro.get("figura_studio")
    if not isinstance(figura, str):
        return None
    png = b64decode(figura, validate=True)
    with Image.open(BytesIO(png)) as imagem:
        largura, altura = imagem.size
    return {
        "titulo": str(registro.get("titulo_do_documento") or "Estrutura"),
        "legenda": "Esquema do pórtico da versão registrada.",
        "png": png,
        "largura_px": largura,
        "altura_px": altura,
        "largura_pol": 6.0,
    }


def _esquemas_do_estudio(_projeto: Mapping[str, Any], contexto: Mapping[str, Any]) -> dict[str, Any]:
    imagens = [figura for r in contexto["registros"] if (figura := imagem_do_estudio(r))]
    return {"imagens": imagens} if imagens else {}


@lru_cache
def _registrar_provedor() -> None:
    id_ = "esquemas_estruturas_studio"
    titulo = "Esquemas das estruturas registradas"
    report_plugins.registrar_provedor(
        report_plugins.ProvedorSecaoRelatorio(id_, titulo, "registros", 20, _esquemas_do_estudio)
    )
    # O original monta este catálogo quando importa project_report. Espelha a extensão instalada.
    project_report.SECOES_RELATORIO[id_] = titulo


def fechar_registro(conteudo: dict[str, Any], versao: int, titulo: str, componente_id: str) -> dict[str, Any]:
    return cast(dict[str, Any], normalizar_registro_tecnico({
        **conteudo,
        "titulo_do_documento": titulo,
        "premissas": [*conteudo.get("premissas", ()), f"Documento {titulo}, versão gravada {versao}."],
        "componentes_ids": [componente_id],
        "motor": nucleo.procedencia(),
    }))


def restaurar_registro(conteudo: dict[str, Any], id_: str, componente_id: str) -> dict[str, Any]:
    return cast(dict[str, Any], normalizar_registro_tecnico({
        **conteudo, "id": id_, "componentes_ids": [componente_id],
    }))


def trecho(registro: Mapping[str, Any], *, motivo: str | None = None) -> bytes:
    with nucleo.TRAVA:
        doc = memorial_trecho.Trecho()
        imagens: list[dict[str, Any]] = []
        if motivo:
            doc.paragrafo(f"Registro superado. Figuras omitidas. {motivo}")
        else:
            imagens, aviso = imagens_do_registro(registro, {})
            if figura := imagem_do_estudio(registro):
                imagens.append(figura)
            if aviso:
                doc.paragrafo(aviso)
        memorial_trecho.escrever_registro(doc, registro, imagens=imagens)
        tabelas = memorial_verificacoes.tabelas_do_registro(registro)
        if tabelas:
            doc.titulo("Resultados registrados", 2)
            for tab in tabelas:
                doc.tabela(tab["cabecalhos"], tab["linhas"], legenda=tab["legenda"])
        else:
            resultados = registro.get("resultados") or {}
            linhas = [
                [nome, project_report._valor(valor)]
                for nome, valor in resultados.items() if isinstance(valor, (float, int, str))
            ]
            if linhas:
                doc.titulo("Resultados registrados", 2)
                doc.tabela(["Grandeza", "Valor"], linhas, legenda="Valores do cálculo registrado")
        return cast(bytes, doc.bytes())


def geral(projeto: Mapping[str, Any], formato: Literal["docx", "pdf"], somente_capitulos: bool) -> bytes:
    with nucleo.TRAVA:
        _registrar_provedor()
        documento, _superados, ordem = memorial_do_projeto.juntar(projeto)
        gerar = (
            project_report.gerar_relatorio_industrial_word if formato == "docx"
            else project_report.gerar_relatorio_industrial_pdf
        )
        return cast(bytes, gerar(
            documento, registros_ids=ordem, somente_capitulos=somente_capitulos,
            metadata_extra={"revisao": documento.get("revisao") or "0"},
        ))
