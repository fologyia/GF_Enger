"""Composição dos registros pelos geradores originais do memorial."""

from base64 import b64decode
from collections.abc import Mapping, Sequence
from functools import lru_cache
from io import BytesIO
from typing import Any, Literal, cast

from PIL import Image

from app.calculo import cargas, nucleo
from core import (
    memorial_do_projeto,
    memorial_estrutura,
    memorial_modelo,
    memorial_trecho,
    memorial_verificacoes,
    placa_base_pilares,
    project_report,
    report_plugins,
)
from core.record_charts import imagens_do_registro
from core.technical_records import normalizar_registro_tecnico


def imagens_do_estudio(registro: Mapping[str, Any]) -> list[dict[str, Any]]:
    """As figuras que o registro guarda: uma (``figura_studio``) ou várias (``figuras_studio``)."""
    gravadas = [f for f in registro.get("figuras_studio") or [] if isinstance(f, Mapping)]
    if isinstance(figura := registro.get("figura_studio"), str):
        gravadas = [{
            "png": figura, "titulo": registro.get("titulo_do_documento") or "Estrutura",
            "legenda": registro.get("figura_studio_legenda") or "Esquema do pórtico da versão registrada.",
        }, *gravadas]
    saida = []
    for f in gravadas:
        png = b64decode(f["png"], validate=True)
        with Image.open(BytesIO(png)) as imagem:
            largura, altura = imagem.size
        saida.append({
            "titulo": str(f.get("titulo") or "Estrutura"), "legenda": str(f.get("legenda") or ""), "png": png,
            "largura_px": largura, "altura_px": altura, "largura_pol": float(f.get("largura_pol") or 6.0),
        })
    return saida


def _esquemas_do_estudio(_projeto: Mapping[str, Any], contexto: Mapping[str, Any]) -> dict[str, Any]:
    imagens = [
        {**figura, "legenda": f"{r.get('titulo_do_documento') or 'Estrutura'}: {figura['titulo']}. {figura['legenda']}"}
        if r.get("figuras_studio") else figura
        for r in contexto["registros"] for figura in imagens_do_estudio(r)
    ]
    return {"imagens": imagens} if imagens else {}


def _avisos_de_registros(projeto: Mapping[str, Any], _contexto: Mapping[str, Any]) -> dict[str, Any]:
    avisos = projeto.get("avisos_de_registros")
    return {"paragrafos": avisos} if avisos else {}


#: Os capítulos que saem do modelo estrutural (Robot ou SolidWorks): o que a estrutura é antes das
#: verificações, com as figuras. O original só os põe no memorial do perfil Anglo; aqui entram no
#: memorial industrial, iguais para as duas origens, e somem quando o projeto não tem modelo. Os
#: casos e as combinações não têm capítulo: a base de projeto do original já os traz (com o modelo).
CAPITULOS_DO_MODELO = (
    ("modelo_materiais", "Materiais do modelo estrutural", "contexto_estrutural", 10, "materiais"),
    ("modelo_geometria", "Geometria da estrutura", "contexto_estrutural", 11, "estrutura"),
    ("modelo_cargas", "Carregamentos do modelo", "contexto_estrutural", 12, "cargas"),
    ("modelo_grupos", "Grupos de barras e aproveitamento", "registros", 15, "grupos"),
    ("modelo_fundacoes", "Plano de bases e forças nos pés", "registros", 16, "fundacoes"),
    ("modelo_deslocamentos", "Deslocamentos do modelo", "registros", 18, "deslocamentos"),
)
#: Quadros dos cálculos do modelo que a base de projeto já mostra (as legendas do perfil Anglo).
LEGENDAS_NA_BASE = ("Casos e combinações do modelo", "Combinações do Autodesk Robot e seus fatores")
#: Os capítulos do último projeto pedido: as sete seções saem de uma conta só (com as figuras).
_CAPITULOS: list[Any] = [None, {}]


def _capitulos(projeto: Mapping[str, Any]) -> dict[str, list[dict[str, Any]]]:
    if _CAPITULOS[0] is not projeto:
        try:
            capitulos = memorial_estrutura.capitulos(projeto)
        except (ArithmeticError, KeyError, TypeError, ValueError):  # como o memorial Anglo do original
            capitulos = {}
        _CAPITULOS[:] = [projeto, capitulos]
    return cast(dict[str, list[dict[str, Any]]], _CAPITULOS[1])


def _figura(png: bytes, legenda: str, largura_cm: float, altura_max_cm: float) -> dict[str, Any]:
    """A figura nos dois geradores: o Word usa a largura em polegadas; o PDF, em mm e a proporção."""
    with Image.open(BytesIO(png)) as imagem:
        largura_px, altura_px = imagem.size
    largura = min(largura_cm, 16.0, altura_max_cm * largura_px / altura_px if altura_px else largura_cm)
    return {"tipo": "imagem", "png": png, "legenda": legenda, "largura_px": largura_px, "altura_px": altura_px,
            "largura_pol": largura / 2.54, "largura_mm": largura * 10}


def _blocos(bloco: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Os blocos de ``memorial_estrutura`` nos tipos do memorial industrial (a galeria vira figuras)."""
    tipo = bloco.get("tipo")
    if tipo == "tabela":
        return [{**bloco, "larguras": bloco.get("larguras")
                 or project_report._larguras_por_conteudo(bloco["cabecalhos"], bloco["linhas"])}]
    if tipo == "imagem":
        return [_figura(bloco["png"], str(bloco.get("legenda") or ""), float(bloco.get("largura_cm", 15.0)),
                        float(bloco.get("altura_max_cm", 17.0)))] if bloco.get("png") else []
    if tipo == "galeria":
        return [_figura(f["png"], str(f.get("legenda") or ""), 12.0, 11.0) for f in bloco.get("figuras", ())
                if f.get("png")]
    return [dict(bloco)]


def _capitulo_do_modelo(chave: str, titulo: str) -> Any:
    def construir(projeto: Mapping[str, Any], _contexto: Mapping[str, Any]) -> dict[str, Any]:
        blocos: list[dict[str, Any]] = []
        for secao in _capitulos(projeto).get(chave, ()):
            # A seção com o nome do capítulo não repete o título logo abaixo dele.
            if secao.get("titulo") and str(secao["titulo"]).strip().casefold() != titulo.casefold():
                blocos.append({"tipo": "subtitulo", "texto": secao["titulo"]})
            for bloco in secao.get("blocos", ()):
                blocos.extend(_blocos(bloco))
        return {"blocos": blocos} if any(b["tipo"] != "subtitulo" for b in blocos) else {}
    return construir


#: A legenda do quadro "pé a pé" da placa padronizada, no registro e na tela da placa de base.
PE_A_PE = "Pé a pé: a mesma placa em cada pé da estrutura"
PLACAS_POR_PE = "placas_de_base_por_pe"


def _pes_da_placa(registro: Mapping[str, Any]) -> list[str]:
    """Os nomes dos pés (como em Reações nas bases) que o registro da placa de base atende."""
    entradas = registro.get("entradas")
    entradas = entradas if isinstance(entradas, Mapping) else {}
    nomes = str(entradas.get("pés_com_esta_placa") or entradas.get("pé") or "")
    return [nome.strip() for nome in nomes.split(";") if nome.strip()]


def _rotulo(nome: str) -> str:
    return nome.split(placa_base_pilares.SEPARADOR_DO_PE, 1)[0].strip()


def _pilar(nome: str) -> str:
    partes = nome.split(placa_base_pilares.SEPARADOR_DO_PE, 1)
    return partes[1].strip().removeprefix("pilar ") if len(partes) > 1 else "—"


def _porcentagem(valor: Any) -> str:
    return f"{100 * valor:.0f} %" if isinstance(valor, (int, float)) and not isinstance(valor, bool) else "—"


def _situacao_por_pe(registro: Mapping[str, Any]) -> dict[str, list[str]]:
    """Situação, aproveitamento e combinação que manda em cada pé: do quadro pé a pé da placa
    padronizada ou, com um pé só, do registro inteiro."""
    resultados = registro.get("resultados")
    resultados = resultados if isinstance(resultados, Mapping) else {}
    for tabela in resultados.get("tabelas_memorial") or ():
        if isinstance(tabela, Mapping) and str(tabela.get("legenda") or "").startswith(PE_A_PE):
            return {str(linha[0]): [str(linha[2]), str(linha[3]), str(linha[4])]
                    for linha in tabela.get("linhas") or () if len(linha) >= 5}
    entradas = registro.get("entradas")
    entradas = entradas if isinstance(entradas, Mapping) else {}
    linha = [str(registro.get("status") or "—"), _porcentagem(resultados.get("utilizacao_maxima")),
             str(entradas.get("combinacao_governante") or "—")]
    return {_rotulo(nome): linha for nome in _pes_da_placa(registro)}


def _placas_por_pe(projeto: Mapping[str, Any], contexto: Mapping[str, Any]) -> dict[str, Any]:
    """Qual placa de base registrada atende cada pé do modelo: o resumo que o original não tem e
    que o memorial de uma estrutura com placa padronizada pede (os tipos de placa e os pés de cada um)."""
    placas = [r for r in contexto.get("registros", ()) if isinstance(r, Mapping)
              and str(r.get("modulo_id") or "").strip().casefold() == "placa_de_base"]
    if not placas:
        return {}
    modelo = {b.pe: b.nome for b in placa_base_pilares.bases_do_projeto(projeto)}
    pes: dict[str, str] = dict(modelo)
    tipos: list[list[str]] = []
    linhas: list[list[str]] = []
    por_pe: dict[str, list[list[str]]] = {}
    for numero, registro in enumerate(placas, start=1):
        rotulo = f"Placa {numero}"
        nomes = _pes_da_placa(registro)
        entradas = registro.get("entradas")
        entradas = entradas if isinstance(entradas, Mapping) else {}
        tipos.append([rotulo, str(entradas.get("perfil") or "—"), str(entradas.get("placa") or "—"),
                      str(entradas.get("chumbadores") or "—"), str(entradas.get("tipo_de_base") or "—"),
                      ", ".join(_rotulo(n) for n in nomes) or "sem pé indicado", str(registro.get("status") or "—")])
        situacoes = _situacao_por_pe(registro)
        for nome in nomes:
            pes.setdefault(_rotulo(nome), nome)
            por_pe.setdefault(_rotulo(nome), []).append([rotulo, *situacoes.get(_rotulo(nome), ["—", "—", "—"])])
    for pe, nome in pes.items():
        for placa in por_pe.get(pe) or [["—", "sem placa registrada", "—", "—"]]:
            linhas.append([pe, _pilar(nome), *placa])
    sem_placa = [pe for pe in modelo if pe not in por_pe]
    repetidos = [pe for pe, lista in por_pe.items() if len(lista) > 1]
    cobertos = sum(1 for pe in modelo if pe in por_pe)
    blocos: list[dict[str, Any]] = [
        {"tipo": "paragrafo", "texto": (
            f"{len(modelo)} pés no modelo, {cobertos} com placa de base registrada, em {len(placas)} "
            f"{'tipo' if len(placas) == 1 else 'tipos'} de placa. A placa padronizada vale para todos os pés do "
            "mesmo perfil de pilar; a situação, o aproveitamento e a combinação que manda são os de cada pé."
            if modelo else
            f"{len(placas)} {'placa registrada' if len(placas) == 1 else 'placas registradas'}, com os pés de cada uma.")},
    ]
    cabecalhos = ["Placa", "Perfil do pilar", "Dimensões", "Chumbadores", "Tipo de base", "Pés", "Situação"]
    blocos.append({"tipo": "tabela", "legenda": "Tipos de placa de base registrados", "cabecalhos": cabecalhos,
                   "linhas": tipos, "larguras": project_report._larguras_por_conteudo(cabecalhos, tipos)})
    cabecalhos = ["Pé", "Pilar", "Placa", "Situação", "Aproveitamento", "Combinação que manda"]
    blocos.append({"tipo": "tabela", "legenda": "Placa de base de cada pé", "cabecalhos": cabecalhos,
                   "linhas": linhas, "larguras": project_report._larguras_por_conteudo(cabecalhos, linhas)})
    if sem_placa:
        blocos.append({"tipo": "nota", "texto": "Pés do modelo sem placa de base registrada: "
                       + ", ".join(sem_placa) + "."})
    if repetidos:
        blocos.append({"tipo": "nota", "texto": "Com mais de uma placa registrada (o quadro mostra cada uma): "
                       + ", ".join(repetidos) + "."})
    return {"blocos": blocos}


@lru_cache
def _registrar_provedores() -> None:
    provedores = (
        *(report_plugins.ProvedorSecaoRelatorio(id_, titulo, apos, ordem, _capitulo_do_modelo(chave, titulo))
          for id_, titulo, apos, ordem, chave in CAPITULOS_DO_MODELO),
        report_plugins.ProvedorSecaoRelatorio(
            PLACAS_POR_PE, "Placas de base por pé", "registros", 17, _placas_por_pe,
        ),
        report_plugins.ProvedorSecaoRelatorio(
            "esquemas_estruturas_studio", "Esquemas das estruturas registradas", "registros", 20, _esquemas_do_estudio,
        ),
        report_plugins.ProvedorSecaoRelatorio(
            "avisos_registros_studio", "Registros a atualizar", "registros", 21, _avisos_de_registros,
        ),
    )
    for provedor in provedores:
        report_plugins.registrar_provedor(provedor)
        # O original monta este catálogo quando importa project_report.
        project_report.SECOES_RELATORIO[provedor.id] = provedor.titulo


#: Item do escopo que reúne os cálculos do modelo inteiro (capacidades ``modelo.*``).
ESTRUTURA_DO_MODELO = "estrutura-do-modelo"
#: Item do escopo que reúne as cargas, o vento e o plano (capacidades ``cargas.*``).
ACOES_NA_ESTRUTURA = "acoes-na-estrutura"
#: As ações abrem a memória de cálculo, nesta ordem: as verificações partem delas. O original não conhece
#: os módulos de cargas do Studio e os deixaria no fim, com os "outros cálculos".
ORDEM_DAS_ACOES = ("cargas.esqueleto", "cargas.vento_aberto", "cargas.vento_edificio", "cargas.plano", "cargas.casos")


def ordem_da_acao(registro: Mapping[str, Any]) -> int:
    capacidade = str(registro.get("capacidade_id") or "")
    return ORDEM_DAS_ACOES.index(capacidade) if capacidade in ORDEM_DAS_ACOES else len(ORDEM_DAS_ACOES)


def componente_do_registro(capacidade: str, documento_id: str, chave: str) -> str:
    """Os cálculos do modelo inteiro (esforços, reações, pilares, fundações…) ficam sob um item só do
    escopo, a estrutura do modelo; as cargas, o vento e o plano, sob outro; os demais, um item por cálculo."""
    if capacidade.startswith("cargas."):
        return ACOES_NA_ESTRUTURA
    return ESTRUTURA_DO_MODELO if capacidade.startswith("modelo.") else f"{documento_id}/{chave}"


def fechar_registro(conteudo: dict[str, Any], versao: int, titulo: str, componente_id: str) -> dict[str, Any]:
    return cast(dict[str, Any], normalizar_registro_tecnico({
        **conteudo,
        "titulo_do_documento": titulo,
        "premissas": [*conteudo.get("premissas", ()), f"Documento {titulo}, versão gravada {versao}."],
        "componentes_ids": conteudo.get("componentes_ids")
        if conteudo.get("origem_calculo") == "manual_externo" and conteudo.get("componentes_ids") else [componente_id],
        "motor": nucleo.procedencia(),
    }))


def restaurar_registro(conteudo: dict[str, Any], id_: str, componente_id: str) -> dict[str, Any]:
    return cast(dict[str, Any], normalizar_registro_tecnico({
        **conteudo, "id": id_,
        "componentes_ids": conteudo.get("componentes_ids") if conteudo.get("origem_calculo") == "manual_externo" else [componente_id],
    }))


def _sem_conta_repetida(registro: Mapping[str, Any]) -> Mapping[str, Any]:
    """A estrutura grava a conta em equações e em texto (o memorial geral só usa o texto); aqui ficam as equações."""
    resultados = registro.get("resultados") or {}
    if registro.get("capacidade_id") != "estruturas.portico" or not resultados.get("verificações"):
        return registro
    itens = [{**x, "fórmula": ""} if x.get("equações") else x for x in resultados["verificações"]]
    return {**registro, "resultados": {**resultados, "verificações": itens}}


def trecho(registro: Mapping[str, Any], *, motivo: str | None = None) -> bytes:
    registro = _sem_conta_repetida(registro)
    with nucleo.TRAVA:
        doc = memorial_trecho.Trecho()
        imagens: list[dict[str, Any]] = []
        if motivo:
            doc.paragrafo(f"Registro superado. Figuras omitidas. {motivo}")
        else:
            imagens, aviso = imagens_do_registro(registro, {})
            imagens += imagens_do_estudio(registro)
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


#: Os perfis da Central de relatórios do original (o Anglo pede o molde Word da Anglo, que não veio).
PERFIS = ("completo", "estrutural", "calculos", "resumo", "outro_documento")
PERFIL_PADRAO = "completo"
#: Sem capa, resumo, controle de revisões nem aprovações; a numeração começa em 1.
PERFIS_SOMENTE_CAPITULOS = frozenset({"outro_documento"})
#: Os textos que o memorial escreve: os da "Concepção e análise estrutural" e os dois que fecham a conclusão.
CONTEXTO = ("sistema", "vinculos", "acoes", "combinacoes", "modelo", "servico", "validacao",
            "conclusao_geral", "recomendacoes")
_DOS_REGISTROS = (PLACAS_POR_PE, "esquemas_estruturas_studio", "avisos_registros_studio")


def catalogo() -> dict[str, str]:
    """As seções do memorial (as do original e as do Studio), na ordem em que saem."""
    _registrar_provedores()
    titulos = project_report.SECOES_RELATORIO
    extensoes = {p.id for p in report_plugins.listar_provedores()}
    ordem: list[str] = []
    for chave in (c for c in titulos if c not in extensoes):
        ordem.append(chave)
        ordem.extend(p.id for p in report_plugins.listar_provedores(apos=chave) if p.id in titulos)
    ordem.extend(c for c in titulos if c not in ordem)
    return {c: titulos[c] for c in ordem}


def secoes_do_perfil(perfil: str) -> list[str]:
    todas = list(catalogo())
    escolha = {
        "completo": [c for c in todas if c != "contexto_estrutural"],
        "estrutural": todas,
        "calculos": ["escopo", "base", "plano_calculo", "registros", "vigas_eixos", "sensibilidade", "conclusao",
                     *_DOS_REGISTROS],
        "resumo": ["escopo", "componentes", "materiais", "plano_calculo", "conclusao"],
        "outro_documento": ["plano_calculo", "registros", "vigas_eixos", "sensibilidade", "conclusao", *_DOS_REGISTROS],
    }[perfil]
    return [c for c in todas if c in escolha]


def _conclusao_sugerida(registros: Sequence[Mapping[str, Any]]) -> str:
    """Só o que os cálculos dizem: o que não atende, ou que atendem e em quais há aviso a conferir."""
    def situacao(r: Mapping[str, Any]) -> str:
        return str(r.get("status") or "").casefold()

    def nomes(lista: Sequence[Mapping[str, Any]]) -> str:
        return "; ".join(str(r.get("titulo") or "cálculo") for r in lista)

    def reprovou(r: Mapping[str, Any]) -> bool:
        contagem = memorial_verificacoes.contagens(r)  # a tabela manda: "Calculado" também pode ter reprovação
        return bool(contagem and contagem["reprovadas"]) or situacao(r).startswith(("não atende", "não ok", "reprovad"))

    if reprovados := [r for r in registros if reprovou(r)]:
        return f"A estrutura não está liberada: não atendem {nomes(reprovados)}."
    incompletos = [r for r in registros if any(str(a).startswith(cargas.FALTAM_CASOS) for a in r.get("alertas") or ())]
    if incompletos:
        return ("A verificação da estrutura não está concluída: faltam resultados de casos do plano de cargas em "
                f"{nomes(incompletos)}.")
    if not any(situacao(r).startswith(("atende", "ok", "aprovad")) for r in registros):
        return ""
    texto = "Com as ações e as combinações deste memorial, as verificações anexadas atendem às normas citadas em cada cálculo."
    com_aviso = [r for r in registros if r.get("alertas") or situacao(r).startswith("aten")]
    return f"{texto} Há avisos a conferir em: {nomes(com_aviso)}." if com_aviso else texto


def sugestoes_de_contexto(projeto: Mapping[str, Any], registros: Sequence[Mapping[str, Any]]) -> dict[str, str]:
    """"Sugerir texto a partir do projeto": as propostas do original (cadastro e cálculos) e, com o modelo
    estrutural, o sistema, os vínculos e o programa que ele descreve."""
    from core import rascunho_memorial

    with nucleo.TRAVA:
        sugestoes = {k: v for k, v in rascunho_memorial.sugerir_contexto(projeto, registros).items() if k in CONTEXTO}
        try:
            premissas = memorial_estrutura.premissas_do_modelo(projeto)
            fonte = memorial_estrutura.fonte_do_projeto(projeto)
        except (ArithmeticError, KeyError, TypeError, ValueError):
            premissas, fonte = {}, None
    # A do original só conta os registros, o que a síntese do memorial já faz.
    sugestoes["conclusao_geral"] = _conclusao_sugerida(registros)
    if fonte is not None:
        casos = [f"{legenda or codigo} ({natureza.casefold()})" if natureza else str(legenda or codigo)
                 for codigo, legenda, _carregamento, natureza in fonte.casos]
        if casos and not sugestoes.get("acoes"):
            sugestoes["acoes"] = f"Casos de carga do modelo ({fonte.programa}): {', '.join(casos)}."
        if fonte.combinacoes and not sugestoes.get("combinacoes"):
            servico = sum(1 for nome, estado, _f in fonte.combinacoes
                          if "ELS" in (estado or nome).upper() or "SERV" in (estado or nome).upper())
            contagem = f"{len(fonte.combinacoes) - servico} combinações de ELU e {servico} de ELS."
            sugestoes["combinacoes"] = " ".join(filter(None, (fonte.texto_das_combinacoes.strip(), contagem)))
    if premissas.get("sistema"):
        sugestoes["sistema"] = "; ".join(filter(None, (sugestoes.get("sistema"), _frase(premissas["sistema"]))))
    estabilidade = [f"direção {d.upper()}: {premissas[f'estabilidade_{d}']}" for d in "xy"
                    if premissas.get(f"estabilidade_{d}")]
    vinculos = [f"Bases {premissas['bases']}" if premissas.get("bases") else "",
                "Estabilidade por " + "; ".join(estabilidade) if estabilidade else ""]
    if any(vinculos):
        sugestoes.setdefault("vinculos", ". ".join(filter(None, vinculos)) + ".")
    if premissas.get("programa"):
        modelo = f"{premissas['programa']}: {premissas.get('modelo') or 'modelo'}, análise {premissas.get('analise') or ''}"
        sugestoes["modelo"] = "; ".join(filter(None, (_frase(modelo.strip(", ")), sugestoes.get("modelo"))))
    return sugestoes


def _sem_quadros_da_base(registro: Mapping[str, Any], legendas: tuple[str, ...]) -> dict[str, Any]:
    """O cálculo sem os quadros de casos e combinações que a base de projeto já traz uma vez."""
    resultados = registro.get("resultados")
    if not isinstance(resultados, Mapping) or not resultados.get("tabelas_memorial"):
        return dict(registro)
    tabelas = [t for t in resultados["tabelas_memorial"]
               if not str((t or {}).get("legenda") or "").startswith(legendas)]
    return {**registro, "resultados": {**resultados, "tabelas_memorial": tabelas}}


def tem_modelo(projeto: Mapping[str, Any]) -> bool:
    with nucleo.TRAVA:
        return bool(memorial_estrutura.tem_modelo(projeto))


def _frase(texto: str) -> str:
    return texto[:1].upper() + texto[1:]


def geral(projeto: Mapping[str, Any], formato: Literal["docx", "pdf"], somente_capitulos: bool = False, *,
          perfil: str | None = None, identificacao: Mapping[str, Any] | None = None,
          contexto: Mapping[str, Any] | None = None, registros: Sequence[str] | None = None) -> bytes:
    """O memorial geral pelo gerador do original, no perfil escolhido (sem perfil: todas as seções menos a
    concepção, como o original faz sem escolha). ``registros``: os ids dos cálculos a incluir."""
    perfil = perfil or ("outro_documento" if somente_capitulos else None)
    with nucleo.TRAVA:
        _registrar_provedores()
        try:
            documento, _superados, ordem = memorial_do_projeto.juntar(projeto)
            secoes = secoes_do_perfil(perfil) if perfil else None
            na_base = memorial_modelo.tabelas_do_modelo(documento) if secoes is None or "base" in secoes else []
            if na_base:
                # As combinações do plano só estão na base com o modelo do SolidWorks; com o do Robot são as dele.
                legendas = LEGENDAS_NA_BASE + ((cargas.COMBINACOES_DO_PLANO,) if any(
                    str(q.get("legenda") or "").startswith(cargas.COMBINACOES_DO_PLANO) for q in na_base) else ())
                documento["registros_tecnicos"] = [
                    _sem_quadros_da_base(r, legendas) for r in documento.get("registros_tecnicos") or [] if isinstance(r, Mapping)]
            acoes = {str(r.get("id")): ordem_da_acao(r) for r in documento.get("registros_tecnicos") or [] if isinstance(r, Mapping)}
            ordem = sorted(ordem, key=lambda i: acoes.get(i, len(ORDEM_DAS_ACOES)))
            if registros is not None:
                escolhidos = set(registros)
                ordem = [i for i in ordem if i in escolhidos]
            extras: dict[str, Any] = {"revisao": documento.get("revisao") or "0"}
            extras.update({k: v for k, v in (identificacao or {}).items() if str(v or "").strip()})
            if contexto is not None:
                extras["contexto_estrutural"] = {k: v for k, v in contexto.items() if k in CONTEXTO}
            gerar = (
                project_report.gerar_relatorio_industrial_word if formato == "docx"
                else project_report.gerar_relatorio_industrial_pdf
            )
            return cast(bytes, gerar(
                documento, registros_ids=ordem, metadata_extra=extras,
                secoes_incluidas=secoes,
                somente_capitulos=perfil in PERFIS_SOMENTE_CAPITULOS if perfil else somente_capitulos,
            ))
        finally:
            _CAPITULOS[:] = [None, {}]
