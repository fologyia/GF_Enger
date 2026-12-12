"""Captura os capítulos e exemplos do Guia geral no commit original.

O adaptador só recebe as chamadas de apresentação feitas pelo guia. Os exemplos
são calculados pelos motores do clone e as tabelas saem com as linhas originais.
"""

import argparse
import ast
import base64
import json
import subprocess
import sys
from pathlib import Path
from textwrap import dedent
from types import ModuleType
from typing import Any

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "backend/app/calculo/dados/guia_original.json"


class Guia(ModuleType):
    def __init__(self) -> None:
        super().__init__("streamlit")
        self.capitulo = ""
        self.blocos: list[dict[str, Any]] = []

    def __enter__(self):
        return self

    def __exit__(self, *_: Any) -> None:
        pass

    def __getattr__(self, nome: str) -> Any:
        if nome == "query_params":
            return {"modulo": self.capitulo}
        if nome == "column_config":
            return self
        tipos = {
            "header": "titulo", "subheader": "subtitulo", "markdown": "texto", "write": "texto",
            "caption": "nota", "warning": "aviso", "error": "aviso", "info": "nota",
            "success": "nota", "latex": "latex", "code": "codigo", "text": "texto",
        }
        if nome in tipos:
            return lambda texto, *_a, **_kw: self.blocos.append({
                "tipo": tipos[nome], "texto": dedent(str(texto)).strip(),
            })
        return lambda *_a, **_kw: self

    def selectbox(self, _rotulo: str, opcoes: list[str], *, index: int = 0, **_: Any) -> str:
        return opcoes[index]

    def columns(self, valores: int | list, **_: Any) -> list:
        return [self] * (valores if isinstance(valores, int) else len(valores))

    def dataframe(self, tabela: Any, **_: Any) -> None:
        self.blocos.append({
            "tipo": "tabela",
            "colunas": [str(x) for x in tabela.columns],
            "linhas": [[str(v) for v in row] for row in tabela.itertuples(index=False, name=None)],
        })

    def page_link(self, pagina: str, *, label: str, **_: Any) -> None:
        self.blocos.append({"tipo": "atalho", "pagina": pagina, "texto": label})

    def figura(self, figura: Any, *_: Any, **__: Any) -> None:
        if isinstance(figura, str) and figura.lstrip().startswith("<svg"):
            mime, corpo = "image/svg+xml", figura.encode()
        elif isinstance(png := getattr(figura, "png", None), bytes):
            mime, corpo = "image/png", png
        else:
            raise ValueError("O guia retornou uma figura de tipo desconhecido.")
        dados = base64.b64encode(corpo).decode("ascii")
        self.blocos.append({"tipo": "figura", "dados": f"data:{mime};base64,{dados}"})


def _constantes(caminho: Path, nomes: set[str]) -> dict[str, Any]:
    arvore = ast.parse(caminho.read_text(encoding="utf-8"))
    return {
        alvo.id: ast.literal_eval(no.value)
        for no in arvore.body if isinstance(no, ast.Assign)
        for alvo in no.targets if isinstance(alvo, ast.Name) and alvo.id in nomes
    }


def _simular_modulo(nome: str, **campos: Any) -> None:
    modulo = ModuleType(nome)
    vars(modulo).update(campos)
    sys.modules[nome] = modulo


def gerar(origem: Path) -> None:
    sys.path.insert(0, str(origem))
    guia = Guia()
    sys.modules["streamlit"] = guia
    _simular_modulo("components.ui", configurar_pagina=lambda *_a, **_kw: None,
                    cabecalho_pagina=lambda *_a, **_kw: None)
    _simular_modulo("components.figuras", mostrar_figura=guia.figura)
    for nome, campos in (
        ("contraventamento_estrutura_ui", {"PILAR_PADRAO", "VIGA_PADRAO"}),
        ("contraventamento_ui", {"PERFIS_PADRAO"}),
    ):
        _simular_modulo(f"components.{nome}", **_constantes(origem / f"components/{nome}.py", campos))

    caminho = origem / "app_pages/guia_geral.py"
    texto = caminho.read_text(encoding="utf-8")
    arvore = ast.parse(texto, filename=str(caminho))
    capitulos = _constantes(caminho, {"opcoes"})["opcoes"]
    secao = next(
        i for i, instrucao in enumerate(arvore.body) if isinstance(instrucao, ast.If)
        and isinstance(instrucao.test, ast.Compare) and isinstance(instrucao.test.left, ast.Name)
        and instrucao.test.left.id == "modulo"
    )
    # A chamada que antecede a primeira seção é específica da navegação da outra interface.
    arvore.body = [instrucao for instrucao in arvore.body[:secao] if isinstance(instrucao, (ast.Import, ast.ImportFrom,
                  ast.FunctionDef))] + [arvore.body[secao]]
    programa = compile(arvore, str(caminho), "exec")
    resultado = []
    for capitulo in capitulos:
        guia.capitulo = capitulo
        guia.blocos = []
        exec(programa, {"modulo": capitulo, "__file__": str(caminho), "__name__": "__guia_original__"})
        if not guia.blocos:
            raise ValueError(f"Capítulo sem conteúdo: {capitulo}")
        resultado.append({"titulo": capitulo, "blocos": guia.blocos})
    commit = subprocess.check_output(["git", "-C", str(origem), "rev-parse", "HEAD"], text=True).strip()
    DESTINO.parent.mkdir(parents=True, exist_ok=True)
    DESTINO.write_text(json.dumps({"commit": commit, "capitulos": resultado}, ensure_ascii=False, indent=2) + "\n",
                       encoding="utf-8")
    print(f"{len(resultado)} capítulos em {DESTINO}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origem", type=Path, required=True)
    gerar(parser.parse_args().origem.resolve())
