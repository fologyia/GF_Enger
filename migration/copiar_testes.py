"""Copia para ``backend/tests/`` os testes do programa original que exercitam o núcleo copiado.

Cada módulo de ``tests/`` do original (testes e auxiliares) cai num de três casos:

* **copiado sem alteração** — não depende de nada que ficou fora da cópia;
* **derivado** — o arquivo mistura testes do núcleo com testes da interface Streamlit ou da
  estrutura do repositório antigo. Os trechos que dependem do que ficou fora (``streamlit``,
  ``components``, ``AppTest``, módulos do ``core`` não copiados, arquivos de páginas, macros,
  README, testes de JS em Node, fixtures de gestão, nomes de outros testes que também saíram)
  são **removidos por inteiro**, definição por definição, e o resto do texto fica idêntico.
  Nenhum teste é editado: ou ele vem como estava, ou não vem;
* **não copiado** — não sobra nada do núcleo.

Os testes ficam em ``backend/tests/`` — com o mesmo nome de pasta e um nível abaixo da raiz do
backend, como estavam no original — para que ``from tests.test_x import ...`` e caminhos do tipo
``Path(__file__).parent.parent / "data"`` continuem valendo. Os testes novos do Studio ficam em
``backend/tests_studio/``.

O resultado (com cada teste removido e o motivo) vai para ``migration/manifesto_testes.json``.
Os testes de interface que ficaram de fora são a especificação dos testes de ponta a ponta do
Studio.

Uso (da raiz do GF_Enger)::

    python migration/copiar_testes.py --origem ../fologyia/engenering
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import json
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "backend" / "tests"
MANIFESTO_NUCLEO = RAIZ / "migration" / "manifesto_nucleo.json"
MANIFESTO_TESTES = RAIZ / "migration" / "manifesto_testes.json"

# Pastas de dados dos testes, copiadas inteiras.
PASTAS_DE_DADOS = ("fixtures",)

# Pacotes que ficaram fora da cópia (além dos módulos do core não copiados).
# pyarrow: só o transporte das tabelas do Streamlit para o navegador.
_PACOTES_FORA = {"streamlit", "components", "pyarrow"}

# Fixtures do conftest original que não existem no conftest derivado.
_FIXTURES_FORA = {"banco_com_projeto"}

# Trechos que indicam dependência de algo que não foi copiado.
_TRECHOS_FORA = [
    (
        re.compile(
            r"""["'](?:app\.py|app_pages|components|docs|scripts|assets|"""
            r"""normas_pdf|README\.md|\.streamlit|requirements[\w-]*\.txt|pyproject\.toml|"""
            r"""\.github)["'/]"""
        ),
        "lê arquivo do repositório antigo fora do núcleo copiado",
    ),
    (re.compile(r"""["']node["']"""), "teste de JS em Node"),
]


def _sha256(caminho: Path) -> str:
    return hashlib.sha256(caminho.read_bytes()).hexdigest()


@dataclass
class Contexto:
    copiados: set[str]  # módulos core.* copiados
    locais: set[str]  # módulos de tests/ do original
    exportados: dict[str, set[str] | None]  # o que cada módulo local manteve (None: saiu)

    def nome_local(self, modulo: str) -> str | None:
        if modulo.startswith("tests."):
            modulo = modulo[len("tests.") :]
        return modulo if modulo in self.locais else None

    def modulo_fora(self, modulo: str) -> bool:
        topo = modulo.split(".")[0]
        if topo in _PACOTES_FORA:
            return True
        if topo == "core":
            return modulo != "core" and modulo not in self.copiados
        local = self.nome_local(modulo)
        return local is not None and self.exportados.get(local) is None

    def nomes_fora(self, no: ast.ImportFrom) -> list[ast.alias]:
        """Os nomes de um ``from ... import`` que ficaram fora da cópia."""
        modulo = no.module or ""
        if self.modulo_fora(modulo):
            return list(no.names)
        if modulo == "core":
            return [a for a in no.names if f"core.{a.name}" not in self.copiados]
        if modulo == "tests":
            return [a for a in no.names if self.exportados.get(a.name) is None]
        local = self.nome_local(modulo)
        if local is not None:
            mantidos = self.exportados.get(local) or set()
            return [a for a in no.names if a.name != "*" and a.name not in mantidos]
        return []


def _atributos_fora(no: ast.AST, apelidos: dict[str, str], ctx: Contexto) -> str | None:
    """``te.NODE`` quando ``te`` é outro módulo de teste e ``NODE`` saiu dele."""
    for sub in ast.walk(no):
        if (
            isinstance(sub, ast.Attribute)
            and isinstance(sub.value, ast.Name)
            and sub.value.id in apelidos
        ):
            mantidos = ctx.exportados.get(apelidos[sub.value.id]) or set()
            if sub.attr not in mantidos:
                return f"usa {sub.value.id}.{sub.attr}"
    return None


def _nomes_usados(no: ast.AST) -> set[str]:
    usados: set[str] = set()
    for sub in ast.walk(no):
        if isinstance(sub, ast.Name):
            usados.add(sub.id)
        elif isinstance(sub, ast.arg):
            usados.add(sub.arg)  # fixtures pedidas como parâmetro
    return usados


def _import_de_dentro_fora(no: ast.AST, ctx: Contexto) -> str | None:
    for sub in ast.walk(no):
        if isinstance(sub, ast.Import):
            for a in sub.names:
                if ctx.modulo_fora(a.name):
                    return f"importa {a.name}"
        elif isinstance(sub, ast.ImportFrom) and sub.module and sub.level == 0:
            ruins = ctx.nomes_fora(sub)
            if ruins:
                return f"importa {sub.module}.{ruins[0].name}"
    return None


def _definidos(no: ast.stmt) -> set[str]:
    if isinstance(no, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
        return {no.name}
    if isinstance(no, ast.Import):
        return {(a.asname or a.name).split(".")[0] for a in no.names}
    if isinstance(no, ast.ImportFrom):
        return {a.asname or a.name for a in no.names}
    nomes: set[str] = set()
    alvos: list[ast.expr] = []
    if isinstance(no, ast.Assign):
        alvos = list(no.targets)
    elif isinstance(no, ast.AnnAssign | ast.AugAssign):
        alvos = [no.target]
    for alvo in alvos:
        nomes |= {n.id for n in ast.walk(alvo) if isinstance(n, ast.Name)}
    return nomes


def _e_teste(no: ast.stmt) -> bool:
    if isinstance(no, ast.FunctionDef | ast.AsyncFunctionDef):
        return no.name.startswith("test")
    return isinstance(no, ast.ClassDef) and no.name.startswith("Test")


def _texto_do_import(no: ast.Import | ast.ImportFrom, bons: list[ast.alias]) -> str:
    nomes = ", ".join(a.name + (f" as {a.asname}" if a.asname else "") for a in bons)
    if isinstance(no, ast.Import):
        return f"import {nomes}"
    return f"from {no.module} import {nomes}"


@dataclass
class Derivacao:
    texto: str
    removidos: list[dict[str, str]] = field(default_factory=list)
    exportados: set[str] = field(default_factory=set)
    alterado: bool = False
    testes_mantidos: int = 0
    vazio: bool = False  # nada sobrou


def derivar(texto: str, ctx: Contexto) -> Derivacao:
    arvore = ast.parse(texto)
    linhas = texto.splitlines(keepends=True)
    fora: set[str] = set(_FIXTURES_FORA)
    remover: dict[int, str] = {}
    substituir: dict[int, str] = {}

    # 1) Imports de módulos que ficaram fora: os nomes que eles trazem também ficam fora.
    for i, no in enumerate(arvore.body):
        if isinstance(no, ast.Import):
            ruins = [a for a in no.names if ctx.modulo_fora(a.name)]
        elif isinstance(no, ast.ImportFrom) and no.module and no.level == 0:
            ruins = ctx.nomes_fora(no)
        else:
            continue
        if not ruins:
            continue
        for a in ruins:
            fora.add((a.asname or a.name).split(".")[0])
        bons = [a for a in no.names if a not in ruins]
        if bons:
            substituir[i] = _texto_do_import(no, bons)
        else:
            remover[i] = f"importa {getattr(no, 'module', None) or ruins[0].name}"

    # Módulos de teste importados inteiros (``from tests import test_x as te``).
    apelidos: dict[str, str] = {}
    for no in arvore.body:
        if isinstance(no, ast.ImportFrom) and no.module == "tests":
            for a in no.names:
                if a.name in ctx.locais:
                    apelidos[a.asname or a.name] = a.name
        elif isinstance(no, ast.Import):
            for a in no.names:
                local = ctx.nome_local(a.name)
                if local is not None and a.asname:
                    apelidos[a.asname] = local

    # 2) Ponto fixo: quem usa algo que ficou fora também fica fora.
    mudou = True
    while mudou:
        mudou = False
        for i, no in enumerate(arvore.body):
            if i in remover or isinstance(no, ast.Import | ast.ImportFrom):
                continue
            usados = _nomes_usados(no)
            motivo = None
            if usados & fora:
                motivo = "usa " + ", ".join(sorted(usados & fora)[:3])
            else:
                motivo = _import_de_dentro_fora(no, ctx) or _atributos_fora(no, apelidos, ctx)
                if motivo is None:
                    trecho = ast.get_source_segment(texto, no) or ""
                    for padrao, descricao in _TRECHOS_FORA:
                        if padrao.search(trecho):
                            motivo = descricao
                            break
            if motivo:
                remover[i] = motivo
                fora |= _definidos(no)
                mudou = True

    removidos = [
        {"teste": no.name, "motivo": remover[i]}  # type: ignore[attr-defined]
        for i, no in enumerate(arvore.body)
        if i in remover and _e_teste(no)
    ]
    mantidos_nos = [no for i, no in enumerate(arvore.body) if i not in remover]
    exportados: set[str] = set()
    for i, no in enumerate(arvore.body):
        if i in remover:
            continue
        if i in substituir:
            exportados |= _definidos(no) - fora
        else:
            exportados |= _definidos(no)
    mantidos = sum(1 for no in mantidos_nos if _e_teste(no))
    definicoes = [n for n in mantidos_nos if not isinstance(n, ast.Import | ast.ImportFrom | ast.Expr)]
    if not remover and not substituir:
        return Derivacao(texto=texto, exportados=exportados, testes_mantidos=mantidos)
    vazio = not definicoes

    apagar: set[int] = set()
    trocas: dict[int, str] = {}
    for i, no in enumerate(arvore.body):
        inicio = min([no.lineno] + [d.lineno for d in getattr(no, "decorator_list", [])]) - 1
        fim = no.end_lineno or no.lineno
        if i in remover:
            apagar.update(range(inicio, fim))
        elif i in substituir:
            apagar.update(range(inicio + 1, fim))
            trocas[inicio] = substituir[i] + "\n"
    saida = [trocas.get(n, linha) for n, linha in enumerate(linhas) if n not in apagar or n in trocas]
    return Derivacao(
        texto="".join(saida),
        removidos=removidos,
        exportados=exportados,
        alterado=True,
        testes_mantidos=mantidos,
        vazio=vazio,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, required=True)
    args = parser.parse_args(argv)
    origem = args.origem.resolve()
    pasta = origem / "tests"

    nucleo = json.loads(MANIFESTO_NUCLEO.read_text(encoding="utf-8"))
    commit = nucleo["origem"]["commit"]
    copiados = {
        a["arquivo"][:-3].replace("/", ".")
        for a in nucleo["arquivos"]
        if a["arquivo"].startswith("core/") and a["arquivo"].endswith(".py")
    }
    modulos = {
        arquivo.stem: arquivo.read_text(encoding="utf-8")
        for arquivo in sorted(pasta.glob("*.py"))
        if arquivo.name != "conftest.py"
    }
    ctx = Contexto(copiados=copiados, locais=set(modulos), exportados={})
    # Ponto fixo entre os módulos: um teste que importa um nome que saiu de outro também sai.
    for nome in modulos:
        ctx.exportados[nome] = set()
    resultados: dict[str, Derivacao] = {}
    for _ in range(20):
        anteriores = dict(ctx.exportados)
        for nome, texto in modulos.items():
            resultado = derivar(texto, ctx)
            resultados[nome] = resultado
            e_teste = nome.startswith("test_")
            sobrou = resultado.testes_mantidos > 0 if e_teste else not resultado.vazio
            ctx.exportados[nome] = resultado.exportados if sobrou else None
        if ctx.exportados == anteriores:
            break
    else:
        raise SystemExit("A derivação dos testes não convergiu.")

    if DESTINO.exists():
        shutil.rmtree(DESTINO)
    DESTINO.mkdir(parents=True)
    integrais, derivados, recusados = [], [], []
    for nome, resultado in sorted(resultados.items()):
        arquivo = pasta / f"{nome}.py"
        if ctx.exportados[nome] is None:
            motivos = sorted({r["motivo"] for r in resultado.removidos}) or ["nada do núcleo"]
            recusados.append({"arquivo": arquivo.name, "motivos": motivos[:5]})
            continue
        if resultado.alterado:
            cabecalho = (
                f"# Derivado de tests/{arquivo.name} (fologyia/engenering@{commit[:7]}) por "
                "migration/copiar_testes.py:\n"
                f"# {len(resultado.removidos)} teste(s) que dependem do que ficou fora da cópia "
                "foram removidos; a lista está em migration/manifesto_testes.json.\n"
            )
            (DESTINO / arquivo.name).write_text(cabecalho + resultado.texto, encoding="utf-8")
            derivados.append(
                {
                    "arquivo": arquivo.name,
                    "sha256_original": _sha256(arquivo),
                    "testes_mantidos": resultado.testes_mantidos,
                    "testes_removidos": resultado.removidos,
                }
            )
        else:
            shutil.copy2(arquivo, DESTINO / arquivo.name)
            integrais.append(
                {
                    "arquivo": arquivo.name,
                    "sha256": _sha256(arquivo),
                    "testes": resultado.testes_mantidos,
                }
            )
    for dados in PASTAS_DE_DADOS:
        shutil.copytree(pasta / dados, DESTINO / dados)
    # O conftest derivado é mantido à mão (migration/conftest_legado.py) e copiado daqui.
    shutil.copy2(RAIZ / "migration" / "conftest_legado.py", DESTINO / "conftest.py")

    MANIFESTO_TESTES.write_text(
        json.dumps(
            {
                "formato": "gbenger-studio/manifesto-testes/v1",
                "origem_commit": commit,
                "integrais": integrais,
                "derivados": derivados,
                "nao_copiados": recusados,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    removidos = sum(len(d["testes_removidos"]) for d in derivados)
    print(
        f"{len(integrais)} arquivos copiados sem alteração, {len(derivados)} derivados "
        f"({removidos} testes removidos) e {len(recusados)} sem nada do núcleo."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
