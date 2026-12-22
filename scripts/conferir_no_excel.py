"""Recalcula no Excel de verdade a planilha de prova dos Cálculos e compara com os valores do caderno.

Só no Windows, com o Excel instalado. Rode depois de mexer em ``frontend/src/lib/calculo/excel/formula.ts``:

    backend/.venv/Scripts/python.exe scripts/conferir_no_excel.py
"""

import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "backend"))

#: Abre sem mostrar, recalcula tudo e escreve cada célula com fórmula. Fecha só o Excel que abriu.
LER = r"""
param([string]$arquivo, [string]$saida)
$antes = @(Get-Process EXCEL -ErrorAction SilentlyContinue | ForEach-Object Id)
$excel = New-Object -ComObject Excel.Application
try {
  $excel.Visible = $false; $excel.DisplayAlerts = $false
  $livro = $excel.Workbooks.Open($arquivo, 0, $true)
  $excel.CalculateFullRebuild()
  $linhas = New-Object System.Collections.Generic.List[string]
  foreach ($aba in $livro.Worksheets) {
    $usada = $aba.UsedRange
    for ($l = 1; $l -le $usada.Rows.Count; $l++) { for ($c = 1; $c -le $usada.Columns.Count; $c++) {
      $cel = $aba.Cells.Item($l, $c)
      if (-not $cel.HasFormula) { continue }
      $v = $cel.Value2
      $t = if ($v -is [double]) { $v.ToString("R", [Globalization.CultureInfo]::InvariantCulture) } elseif ($v -is [bool]) { "$v".ToUpper() } `
        elseif ($v -is [int]) { "ERRO " + $cel.Text } else { "T:" + [string]$v }
      $linhas.Add(($aba.Name, $l, ($c - 1), $t, $cel.Formula) -join "`t")
    } }
  }
  [IO.File]::WriteAllLines($saida, $linhas, (New-Object Text.UTF8Encoding $false))
  $livro.Close($false)
} finally {
  $excel.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel); [GC]::Collect(); [GC]::WaitForPendingFinalizers()
  Start-Sleep -Milliseconds 800
  Get-Process EXCEL -ErrorAction SilentlyContinue | Where-Object { $antes -notcontains $_.Id } | Stop-Process -Force -ErrorAction SilentlyContinue
}
"""


def _igual(esperado: object, lido: str) -> bool:
    if isinstance(esperado, bool):
        return lido == str(esperado).upper()
    if isinstance(esperado, int | float):
        try:
            return math.isclose(float(lido), esperado, rel_tol=1e-9, abs_tol=1e-9)
        except ValueError:
            return False
    return lido == f"T:{esperado or ''}"


def main() -> int:
    from app.modules.calculos import excel
    from app.schemas.cadernos import PlanilhaDoCaderno

    with tempfile.TemporaryDirectory(prefix="gbenger-excel-") as nome:
        pasta = Path(nome)
        pedido, planilha, saida, roteiro = pasta / "p.json", pasta / "prova.xlsx", pasta / "saida.txt", pasta / "ler.ps1"
        subprocess.run(["node", "node_modules/vitest/vitest.mjs", "run", "tests/unit/excel-do-caderno.test.ts"], check=True,  # noqa: S607
                       cwd=RAIZ / "frontend", env={**os.environ, "PLANILHA_DE_PROVA": str(pedido)}, stdout=subprocess.DEVNULL)
        prova = PlanilhaDoCaderno.model_validate_json(pedido.read_text(encoding="utf-8"))
        planilha.write_bytes(excel.montar(prova))
        roteiro.write_text(LER, encoding="utf-8-sig")
        subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(roteiro), str(planilha), str(saida)], check=True)  # noqa: S603, S607
        lidas = [linha.split("\t", 4) for linha in saida.read_text(encoding="utf-8").splitlines()]
    esperadas = {(f["nome"], c["l"], c["c"]): c["v"] for f in json.loads(prova.model_dump_json())["folhas"] for c in f["celulas"] if c["f"]}
    ruins = [(aba, l, c, esperadas.get((aba, int(l), int(c))), v, f) for aba, l, c, v, f in lidas if not _igual(esperadas.pop((aba, int(l), int(c)), "?"), v)]
    for ruim in ruins:
        print("DIFERENTE", *ruim)
    print(f"{len(lidas) - len(ruins)} de {len(lidas) + len(esperadas)} fórmulas iguais às do Excel")
    return 1 if ruins or esperadas else 0


if __name__ == "__main__":
    raise SystemExit(main())
