"""Roda a cadeia em três malhas e grava as pastas que a Bancada do programa lê (`app.calculo.fea.referencia.rodar`)."""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cadeia as c

sys.stdout.reconfigure(encoding="utf-8")
ESCALAS = {"viga": (1, 0.7, 0.5), "placa": (1, 0.7, 0.45), "tubo": (1, 0.8, 0.6)}
CONTA = {
    "viga": ("Viga em balanço 20 × 20 × 200 mm, 1000 N na ponta", [("Deslocamento máximo, na ponta", "deslocamento_maximo", 1.0106, "mm", 2, "√(δ² + (c·θ)²), com δ = P·L³/(3EI) + P·L/(κGA) e θ = P·L²/(2EI)")]),
    "placa": ("Placa de 100 mm com furo de 20 mm, 100 MPa", [("Pico na malha mais fina", "tensao_maxima", 314.0, "MPa", 5, "Heywood: Kt = (2 + (1 − d/W)³)/(1 − d/W)"),
                                                           ("Raio do ponto de pico", "raio_do_pico", 10.0, "mm", 1, "borda do furo"), ("Convergência de malha", "comportamento", "monotona", "", 0, "")]),
    "tubo": ("Tubo de raios 20 e 40 mm, 100 MPa por dentro", [("Pico na malha mais fina", "tensao_maxima", 233.33, "MPa", 5, "Lamé: σθ = 166,67 e σr = −100 → σvM"), ("Raio do ponto de pico", "raio_do_pico", 20.0, "mm", 1, "parede de dentro")]),
}


def csv(arquivo: Path, peca: str, estudo: str, tipo: str, resultado: str, unidade: str, nos, valores) -> None:
    linhas = ["Data:  12:00; quarta-feira; dezembro 30; 2026", f"Nome do modelo: {peca}", f"Nome do estudo: {estudo}(-Valor predeterminado-)",
              f"Tipo de plotagem: Estático {tipo}", f"Tipo de resultado: {resultado}", "", "", f"Nó  ,Valor ({unidade})  ,X (mm)  ,Y (mm)  ,Z (mm)  ,Componentes"]
    linhas += [f"{i}  ,{v:.6e}   ,{x:.8f}  ,{y:.8f}  ,{z:.8f}  ,{peca}-1" for i, (v, (x, y, z)) in enumerate(zip(valores, nos), 1)]
    arquivo.write_text("\n".join(linhas) + "\n", encoding="latin-1")


for peca in sys.argv[1:] or ESCALAS:
    pasta, d = c.TMP / "bancada" / peca, c.PECAS[peca]
    pasta.mkdir(parents=True, exist_ok=True)
    tamanhos = {}
    for i, esc in enumerate(ESCALAS[peca], 1):
        geo, _, _ = c.abrir(peca)
        malha = c.malhar(geo, d["maxh"] * esc, {n: h * esc for n, h in d.get("finas", {}).items()})
        forcas, _ = c.na_face(malha, *d["carga"])
        r = c.calcular(f"banc_{peca}{i}", malha, [(c.nos_da(malha, f), g) for f, gs in d["presos"] for g in gs], forcas)
        csv(pasta / f"{peca}-malha-{i}-tensao.csv", peca, f"Malha {i}", "tensão nodal Tensão1", "von Mises", "N/mm^2 (MPa)", malha["nos"], c.mises(r["s"]))
        csv(pasta / f"{peca}-malha-{i}-deslocamento.csv", peca, f"Malha {i}", "deslocamento Deslocamento1", "URES: Deslocamento resultante", "mm", malha["nos"], np.linalg.norm(r["u"], axis=1))
        tamanhos[f"Malha {i}"] = min(d.get("finas", {"": d["maxh"]}).values()) * esc
    nome, itens = CONTA[peca]
    esperado = [{"o_que": o, "medir": m, "conta": conta, **({"texto": v} if isinstance(v, str) else {"valor": v, "unidade": u, "tolerancia_pct": tol})} for o, m, v, u, tol, conta in itens]
    caso = {"nome": nome, "referencia": "Conta fechada", "esperado": esperado, "rodadas": {"tamanho_do_elemento_mm": tamanhos, "principal": f"Malha {len(tamanhos)}"},
            "estudo": {"material": {"nome": "Aço da prova", "E_MPa": c.E, "nu": c.NU, "fy_MPa": 350.0, "fu_MPa": 450.0, "Et_MPa": 800.0}, "escopo": {"peca": nome, "uso": "Prova 2", "modos": ["elastico"]}, "criterios": {"fs_requerido": 1.5}}}
    (pasta / "caso.json").write_text(json.dumps(caso, ensure_ascii=False, indent=1), encoding="utf-8")
    print(peca, "pronta", tamanhos)
