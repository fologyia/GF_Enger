"""Copia o núcleo de cálculo do GBEnger (repositório ``fologyia/engenering``) para o Studio.

O que é copiado é o **fecho de imports** dos arquivos de interface das páginas migradas: cada
módulo de ``core/`` alcançável a partir delas, seguindo ``import``/``from ... import`` e os
literais de ``importlib.import_module("core....")``. Os arquivos são copiados **sem nenhuma
alteração**; os dados de que eles precisam (``data/*.json``, ``data/*.csv``) vão junto.

O resultado fica registrado em ``migration/manifesto_nucleo.json`` (commit de origem, páginas de
entrada, sha256 e linhas de cada arquivo, dependências externas). ``verificar_nucleo.py`` usa o
manifesto para garantir que ninguém editou o motor copiado.

Uso (da raiz do GF_Enger)::

    python migration/copiar_nucleo.py --origem ../fologyia/engenering

Para incorporar um módulo futuro, acrescente os arquivos de interface dele a ``ENTRADAS`` (ou use
``--entrada``) e rode de novo: os arquivos já copiados são conferidos, os novos são acrescentados.
"""

from __future__ import annotations

import argparse
import ast
import fnmatch
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
DESTINO_PADRAO = RAIZ / "backend"
MANIFESTO = RAIZ / "migration" / "manifesto_nucleo.json"

# Arquivos de interface (Streamlit) das três páginas migradas. Eles NÃO são copiados: servem só de
# ponto de partida para descobrir que módulos do núcleo cada página usa.
ENTRADAS: dict[str, list[str]] = {
    "montador_formulas": [
        "app_pages/montador_formulas.py",
        "components/montador_ui.py",
        "components/montador_eixo_ui.py",
        "components/prancheta_blocos_ui.py",
        "components/repasse_do_montador.py",
    ],
    "analise_sobre_desenho": [
        "app_pages/analise_sobre_desenho.py",
        "components/analise_desenho_ui.py",
    ],
    "desenhar_secao": [
        "app_pages/desenhar_secao.py",
        "components/desenhar_secao_ui.py",
        "components/esboco_ui.py",
        "components/volta_da_secao.py",
    ],
    # Casos de aceite do programa original (inclui os 20 do Montador): não são usados pelas
    # páginas, mas são a régua de regressão do motor copiado.
    "casos_de_aceite": [
        "core/montador_aceite.py",
        "core/casos_de_aceite.py",
    ],
    "inicio": ["app_pages/inicio.py", "components/workspace_ui.py"],
    "gestao_projetos": ["app_pages/gestao_projetos.py"],
    "painel_industrial": ["app_pages/painel_industrial.py", "components/integridade_ui.py"],
    "roteiro_projeto": ["app_pages/roteiro_projeto.py"],
    "base_tecnica": ["app_pages/base_tecnica.py", "components/base_tecnica_ui.py"],
    "central_validacao": ["app_pages/central_validacao.py"],
    "calculos_manuais": ["app_pages/calculos_manuais.py", "components/calculo_externo_ui.py"],
    "catalogo_perfis": ["app_pages/catalogo_perfis.py"],
    "catalogo_materiais": ["app_pages/catalogo_materiais.py"],
    "materiais_tecnicos": ["app_pages/materiais_tecnicos.py"],
    "guia_geral": ["app_pages/guia_geral.py", "components/guia_verificacoes.py"],
    "assistente_projeto": ["app_pages/assistente_projeto.py"],
    "normas_tecnicas": ["app_pages/normas_tecnicas.py"],
    "conversor_unidades": ["app_pages/conversor_unidades.py"],
    "configuracoes": ["app_pages/configuracoes.py"],
    "cargas_esqueleto": ["app_pages/cargas_esqueleto.py"],
    "vento_estrutura_aberta": ["app_pages/vento_estrutura_aberta.py"],
    "vento_nbr6123": ["app_pages/vento_nbr6123.py"],
    "plano_cargas": ["app_pages/plano_cargas.py"],
    "casos_carga": ["app_pages/casos_carga.py"],
    "origem_do_modelo": ["app_pages/origem_do_modelo.py"],
    "enviar_do_robot": ["app_pages/enviar_do_robot.py", "components/robot_ui.py"],
    "esforcos_modelo": ["app_pages/esforcos_modelo.py"],
    "reacoes_nas_bases": ["app_pages/reacoes_nas_bases.py"],
    "nomes_das_barras": ["app_pages/nomes_das_barras.py"],
    "colunas_do_modelo": ["app_pages/colunas_do_modelo.py"],
    "sensores_do_modelo": ["app_pages/sensores_do_modelo.py"],
    "modelo_3d": ["app_pages/modelo_3d.py"],
    "lista_de_material": ["app_pages/lista_de_material.py"],
    "ligacoes_estruturais": ["app_pages/ligacoes_estruturais.py"],
    "projeto_parafusos": ["app_pages/projeto_parafusos.py"],
    "emenda_pilar": ["app_pages/emenda_pilar.py"],
    "ligacao_rigida": ["app_pages/ligacao_rigida.py"],
    "nos_tubulares": ["app_pages/nos_tubulares.py"],
    "ligacao_contraventamento": ["app_pages/ligacao_contraventamento.py"],
    "placa_de_base": ["app_pages/placa_de_base.py"],
    "fadiga_estrutural": ["app_pages/fadiga_estrutural.py"],
    "incendio": ["app_pages/incendio.py"],
    "assistente_cargas": ["app_pages/assistente_cargas.py", "components/assistente_cargas_ui.py"],
    "ajustes_e_tolerancias": ["app_pages/ajustes_e_tolerancias.py"],
    "analise_estatica": ["app_pages/analise_estatica.py"],
    "circulo_mohr": ["app_pages/circulo_mohr.py", "core/failure_criteria.py"],
    "analise_fadiga": ["app_pages/analise_fadiga.py"],
    "analise_sensibilidade": ["app_pages/analise_sensibilidade.py"],
    "viga_de_piso": ["app_pages/viga_de_piso.py"],
    "flambagem_colunas": ["app_pages/flambagem_colunas.py", "components/column_ui.py"],
    "rede_de_tubos": ["app_pages/rede_de_tubos.py", "components/rede_de_tubos_help.py"],
    "tanques_e_linhas": ["app_pages/tanques_e_linhas.py", "components/tanques_e_linhas_help.py"],
    "circuito_fechado": ["app_pages/circuito_fechado.py", "components/circuito_help.py"],
    "calor_no_tempo": ["app_pages/calor_no_tempo.py", "components/calor_no_tempo_help.py"],
    "contencao_lateral": ["app_pages/contencao_lateral.py", "components/contencao_lateral_help.py"],
    "contraventamento_estrutura": ["app_pages/contraventamento_estrutura.py"],
    "degrau_escada": ["app_pages/degrau_escada.py"],
    "escada_marinheiro": ["app_pages/escada_marinheiro.py"],
    "estruturas_aco": ["app_pages/estruturas_aco.py"],
    "forcas_localizadas": ["app_pages/forcas_localizadas.py"],
    "monovia": ["app_pages/monovia.py"],
    "viga_mista": ["app_pages/viga_mista.py"],
    "aberturas_alma": ["app_pages/aberturas_alma.py"],
    "tercas": ["app_pages/tercas.py"],
    "memorial_do_projeto": ["core/memorial_do_projeto.py"],
}

_IMPORT_DINAMICO = re.compile(r"""import_module\(\s*["'](core(?:\.\w+)+)["']""")
_ARQUIVO_DE_DADOS = re.compile(r"""["']([\w*\-]+\.(?:json|csv))["']""")


def _sha256(caminho: Path) -> str:
    return hashlib.sha256(caminho.read_bytes()).hexdigest()


def _linhas(caminho: Path) -> int:
    with caminho.open(encoding="utf-8") as f:
        return sum(1 for _ in f)


def _caminho_do_modulo(origem: Path, modulo: str) -> Path | None:
    arquivo = origem / (modulo.replace(".", "/") + ".py")
    if arquivo.exists():
        return arquivo
    pacote = origem / modulo.replace(".", "/") / "__init__.py"
    return pacote if pacote.exists() else None


def _imports(arquivo: Path) -> tuple[set[str], set[str]]:
    """Módulos internos (core/components) e pacotes externos importados por um arquivo."""
    texto = arquivo.read_text(encoding="utf-8")
    arvore = ast.parse(texto)
    internos: set[str] = set()
    externos: set[str] = set()
    for no in ast.walk(arvore):
        if isinstance(no, ast.Import):
            for nome in no.names:
                topo = nome.name.split(".")[0]
                if topo in ("core", "components"):
                    internos.add(nome.name)
                else:
                    externos.add(topo)
        elif isinstance(no, ast.ImportFrom) and no.module and no.level == 0:
            topo = no.module.split(".")[0]
            if topo in ("core", "components"):
                internos.add(no.module)
                for nome in no.names:
                    internos.add(f"{no.module}.{nome.name}")
            else:
                externos.add(topo)
    internos.update(_IMPORT_DINAMICO.findall(texto))
    return internos, externos


def fecho(origem: Path, entradas: list[str]) -> tuple[list[str], set[str]]:
    """Módulos de ``core`` alcançáveis a partir dos arquivos de entrada e os pacotes externos."""
    vistos: set[str] = set()
    externos: set[str] = set()
    pilha: list[Path] = [origem / e for e in entradas]
    arquivos_vistos: set[Path] = set()
    while pilha:
        arquivo = pilha.pop()
        if arquivo in arquivos_vistos or not arquivo.exists():
            continue
        arquivos_vistos.add(arquivo)
        internos, ext = _imports(arquivo)
        relativo = arquivo.relative_to(origem)
        if relativo.parts[0] == "core":
            externos |= ext
            if arquivo.name != "__init__.py":
                vistos.add(".".join(relativo.with_suffix("").parts))
        for modulo in internos:
            caminho = _caminho_do_modulo(origem, modulo)
            if caminho is None:
                continue
            if modulo.startswith("core.") or modulo == "core":
                if caminho.name != "__init__.py" or modulo == "core":
                    vistos.add(modulo)
            pilha.append(caminho)
    modulos = sorted(m for m in vistos if m.startswith("core."))
    return modulos, externos


def _dados_usados(origem: Path, arquivos: list[Path]) -> list[Path]:
    """Arquivos de ``data/`` citados (pelo nome ou por um padrão com ``*``) no núcleo copiado."""
    padroes: set[str] = set()
    for arquivo in arquivos:
        padroes.update(_ARQUIVO_DE_DADOS.findall(arquivo.read_text(encoding="utf-8")))
    pasta = origem / "data"
    escolhidos = []
    for candidato in sorted(pasta.iterdir()):
        if not candidato.is_file() or "_usuario" in candidato.name:
            continue  # catálogos do usuário são gerados em execução, nunca copiados
        if any(fnmatch.fnmatch(candidato.name, p) for p in padroes):
            escolhidos.append(candidato)
    return escolhidos


# Pastas da raiz do original que nunca são recurso do núcleo (código de interface, testes, docs).
_PASTAS_QUE_NAO_SAO_RECURSO = {
    ".git", ".github", ".claude", ".streamlit", "core", "components", "app_pages", "tests",
    "docs", "scripts", "output", "data", "tmp",
}


def _recursos_usados(origem: Path, arquivos: list[Path]) -> list[Path]:
    """Pastas da raiz (como ``macros_solidworks``) que o núcleo copiado cita pelo nome.

    O núcleo lê esses arquivos em execução (as macros que o programa entrega para o SolidWorks,
    por exemplo); sem eles a função que os serve quebraria.
    """
    textos = "\n".join(a.read_text(encoding="utf-8") for a in arquivos)
    escolhidos: list[Path] = []
    for pasta in sorted(p for p in origem.iterdir() if p.is_dir()):
        if pasta.name in _PASTAS_QUE_NAO_SAO_RECURSO:
            continue
        if re.search(rf"""["']{re.escape(pasta.name)}["'/]""", textos):
            escolhidos.extend(sorted(f for f in pasta.rglob("*") if f.is_file()))
    return escolhidos


def _commit(origem: Path) -> str:
    try:
        return subprocess.run(
            ["git", "-C", str(origem), "rev-parse", "HEAD"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "desconhecido"


def copiar(
    origem: Path, destino: Path, entradas: dict[str, list[str]], *, somente_novos: bool = False
) -> dict:
    todas = [e for lista in entradas.values() for e in lista]
    faltando = [e for e in todas if not (origem / e).exists()]
    if faltando:
        raise SystemExit(f"Arquivos de entrada não encontrados na origem: {faltando}")

    modulos, externos = fecho(origem, todas)
    por_pagina = {pagina: fecho(origem, lista)[0] for pagina, lista in entradas.items()}
    arquivos_core = [origem / "core" / "__init__.py"] + [
        _caminho_do_modulo(origem, m) for m in modulos  # type: ignore[misc]
    ]
    dados = _dados_usados(origem, arquivos_core)
    recursos = _recursos_usados(origem, arquivos_core)

    anteriores = {}
    if somente_novos:
        anterior = json.loads(MANIFESTO.read_text(encoding="utf-8"))
        if anterior["origem"]["commit"] != _commit(origem) or RAIZ / anterior["destino"] != destino:
            raise SystemExit("A cópia incremental exige o commit e o destino do manifesto.")
        anteriores = {r["arquivo"]: r["sha256"] for r in anterior["arquivos"]}
        encontrados = {(a.relative_to(origem)).as_posix(): _sha256(a) for a in arquivos_core + dados + recursos}
        if any(encontrados.get(a) != sha for a, sha in anteriores.items()):
            raise SystemExit("A cópia incremental precisa preservar todos os arquivos do manifesto anterior.")
    registros = []
    for arquivo in arquivos_core + dados + recursos:
        relativo = arquivo.relative_to(origem)
        alvo = destino / relativo
        alvo.parent.mkdir(parents=True, exist_ok=True)
        sha_original = _sha256(arquivo)
        if somente_novos and alvo.exists():
            if anteriores.get(relativo.as_posix()) != sha_original and _sha256(alvo) != sha_original:
                raise SystemExit(f"Arquivo existente com origem diferente: {relativo}")
        else:
            shutil.copy2(arquivo, alvo)
        registros.append(
            {
                "arquivo": relativo.as_posix(),
                "sha256": sha_original,
                "linhas": _linhas(arquivo) if arquivo.suffix in (".py", ".json", ".csv") else None,
            }
        )

    padrao = set(sys.stdlib_module_names) | {"__future__"}
    manifesto = {
        "formato": "gbenger-studio/manifesto-nucleo/v1",
        "origem": {
            "repositorio": "fologyia/engenering",
            "commit": _commit(origem),
        },
        "destino": destino.relative_to(RAIZ).as_posix(),
        "entradas": entradas,
        "modulos_por_pagina": {p: len(m) for p, m in por_pagina.items()},
        "total_modulos": len(modulos),
        "total_linhas_core": sum(r["linhas"] for r in registros if r["arquivo"].endswith(".py")),
        "dependencias_externas": sorted(e for e in externos if e not in padrao),
        "arquivos": registros,
    }
    MANIFESTO.write_text(
        json.dumps(manifesto, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return manifesto


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, required=True, help="clone do fologyia/engenering")
    parser.add_argument("--destino", type=Path, default=DESTINO_PADRAO)
    parser.add_argument("--somente-novos", action="store_true", help="preserva os arquivos já copiados")
    parser.add_argument(
        "--entrada",
        action="append",
        default=[],
        metavar="PAGINA=ARQUIVO",
        help="acrescenta um arquivo de interface como entrada (pode repetir)",
    )
    args = parser.parse_args(argv)
    entradas = {k: list(v) for k, v in ENTRADAS.items()}
    for item in args.entrada:
        pagina, _, arquivo = item.partition("=")
        entradas.setdefault(pagina, []).append(arquivo)
    manifesto = copiar(args.origem.resolve(), args.destino.resolve(), entradas, somente_novos=args.somente_novos)
    print(
        f"{manifesto['total_modulos']} módulos do núcleo "
        f"({manifesto['total_linhas_core']} linhas) e "
        f"{sum(1 for a in manifesto['arquivos'] if a['arquivo'].startswith('data/'))} "
        f"arquivos de dados copiados do commit {manifesto['origem']['commit'][:7]}."
    )
    print("Dependências externas:", ", ".join(manifesto["dependencias_externas"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
