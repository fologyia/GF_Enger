"""Lê no Netgen as peças gravadas por `nomes_na_malha.mjs` e confere nome, área e volume depois da malha.

Uso: python -I nomes_na_malha.py [parte de quantas]     (0 4 = primeira de quatro partes)
"""
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cadeia as c

sys.stdout.reconfigure(encoding="utf-8")
parte, quantas = map(int, sys.argv[1:3]) if len(sys.argv) > 2 else (0, 1)
conta, problemas, pior = Counter(), [], 0.0
for item in json.loads((c.TMP / "casos/lista.json").read_text(encoding="utf-8"))[parte::quantas]:
    try:
        geo, ficha, mesma_ordem = c.abrir(item["nome"])
        repetidos = [n for n, q in Counter(f["nome"] for f in ficha["faces"]).items() if q > 1]
        malha = c.malhar(geo, (ficha["volume"] ** (1 / 3)) / 4)
        esperadas = Counter()
        for f in ficha["faces"]:
            esperadas[f["nome"]] += f["area"]
        if set(esperadas) != set(malha["faces"]):
            raise c.CadeiaQuebrada(f"faces diferentes: {set(esperadas) ^ set(malha['faces'])}")
        erro = max(abs(c.na_face(malha, n, (0, 0, 0))[1] / a - 1) for n, a in esperadas.items())
        volume = abs(c.volume_pela_superficie(malha) / ficha["volume"] - 1)
        pior = max(pior, erro, volume)
        conta.update(pecas=1, faces=len(ficha["faces"]), fora_de_ordem=not mesma_ordem, com_nome_repetido=bool(repetidos))
        if max(erro, volume) > 0.01:
            problemas.append(f"{item['titulo']}: área ou volume a {100 * max(erro, volume):.2f} %")
    except Exception as e:  # cada peça responde por si
        problemas.append(f"{item['titulo']}: {type(e).__name__}: {e}")
print(json.dumps({**conta, "pior_erro_%": round(100 * pior, 3), "problemas": problemas}, ensure_ascii=False))
