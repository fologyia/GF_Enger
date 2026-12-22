"""O croqui é desenhado na tela. Aqui se confere que ele acompanha o catálogo de casos."""

import re
from pathlib import Path

from core import elementos_catalogo as cat

PASTA = Path(__file__).parents[3] / "frontend" / "src" / "modules" / "maquinas" / "croquis"
FONTE = "\n".join(p.read_text(encoding="utf-8") for p in PASTA.glob("*.tsx"))


def test_todo_caso_do_catalogo_tem_croqui() -> None:
    registros = "\n".join(re.findall(r"export const [A-Z_]+: Record<string, Croqui> = \{(.*?)\n\}", FONTE, re.S))
    sem = [id_ for id_ in cat.CASOS if not re.search(rf'(?:^|[\s,{{])"?{re.escape(id_)}"?\s*[:,]', registros)]
    assert sem == []


def test_toda_medida_do_desenho_e_um_campo_do_catalogo() -> None:
    usados = set(re.findall(r'\b(?:medida|carga|dim)\("[^"]+", "([^"|]+)"', FONTE)) | set(re.findall(r'num\((?:v|d\.v), "([^"]+)"', FONTE))
    campos = {c.chave for caso in cat.CASOS.values() for c in caso.campos}
    assert len(usados) > 150
    assert sorted(usados - campos) == []
