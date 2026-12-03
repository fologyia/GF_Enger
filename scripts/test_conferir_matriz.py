"""Testes dos critérios essenciais da matriz de equivalência."""

import csv
import tempfile
import unittest
from pathlib import Path

from conferir_matriz import conferir


class TestarMatriz(unittest.TestCase):
    def matriz(self, estado: str, evidencia: str) -> list[str]:
        with tempfile.TemporaryDirectory() as pasta:
            caminho = Path(pasta) / "matriz.csv"
            with caminho.open("w", encoding="utf-8", newline="") as arquivo:
                escritor = csv.writer(arquivo)
                escritor.writerow(["id", "funcionalidade", "situacao", "evidencias", "observacoes"])
                escritor.writerow(["MF-001", "Conta", estado, evidencia, ""])
            return conferir(caminho)

    def test_exige_evidencia_para_migrado(self):
        self.assertTrue(self.matriz("migrado", ""))

    def test_rejeita_funcao_inexistente(self):
        self.assertTrue(self.matriz("migrado", "backend/tests_studio/test_api_montador.py::test_inexistente"))

    def test_aceita_teste_existente(self):
        self.assertEqual([], self.matriz("migrado", "backend/tests_studio/test_api_montador.py::test_motor_informa_a_procedencia"))


if __name__ == "__main__":
    unittest.main()
