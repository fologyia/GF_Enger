"""Roda as quatro peças pelos dois formatos de arquivo e grava `resultados/cadeia.json`."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cadeia as c

sys.stdout.reconfigure(encoding="utf-8")
saida = [c.rodar(p, f, e) for p, e in (("viga", .7), ("placa", .5), ("tubo", .8), ("suporte", 1)) for f in ("step", "brep")]
for r in saida:
    print(r["peca"], r["formato"], r["elementos"], r["equacoes"], "ordem", r["mesma_ordem_de_faces"], "faltam", r["faces_que_faltam"], "reação", f'{r["reacao_menos_carga_%"]:.1e}',
          {n: v["diferenca_%"] for n, v in r.get("comparacao", {}).items()}, r["malha_s"], r["calculix_s"], r["pico_mb"])
(c.AQUI / "resultados").mkdir(exist_ok=True)
(c.AQUI / "resultados/cadeia.json").write_text(json.dumps(saida, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
