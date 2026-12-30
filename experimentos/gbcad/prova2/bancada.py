"""Entrega os resultados de `exportar.py` à Bancada do programa, sem mudar nada nela.

Uso, na pasta backend: .venv/Scripts/python.exe ../experimentos/gbcad/prova2/bancada.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))
from app.calculo.fea import analise, referencia  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
AQUI, saida = Path(__file__).resolve().parent, []
for pasta in sorted((AQUI / ".tmp/bancada").iterdir()):
    caso = referencia.rodar(pasta)
    print(f"{pasta.name}: {'atende' if caso.atende else 'NÃO ATENDE'} {caso.erro or ''}")
    for i in caso.itens:
        print(f"   {i.o_que}: esperado {i.esperado} {i.tolerancia}, obtido {i.obtido}" + (f" ({i.desvio_pct:+.2f} %)" if i.desvio_pct is not None else ""))
    estudo, carregar, _ = referencia.montar(pasta)
    conv = analise.analisar(estudo, carregar).convergencia
    for r in conv.resultados if conv else []:
        print("   convergência:", r.grandeza, r.comportamento, "extrapolado", r.extrapolado, "ordem", r.ordem_p, "GCI", getattr(r, "gci_fino_pct", None))
    saida.append(caso.model_dump(mode="json"))
(AQUI / "resultados").mkdir(exist_ok=True)
(AQUI / "resultados/bancada.json").write_text(json.dumps(saida, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
