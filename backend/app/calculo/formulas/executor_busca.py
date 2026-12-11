"""Acompanha buscas em processos separados e encerra o processo ao cancelar."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from uuid import uuid4

from pydantic import TypeAdapter

from app.calculo.nucleo import RAIZ_DO_BACKEND
from app.config import settings
from app.schemas import buscas as s

log = logging.getLogger(__name__)
_pedido = TypeAdapter(s.PedidoDeBusca)
_resultado = TypeAdapter(s.ResultadoDaBusca)


class FilaOcupada(RuntimeError):
    """Todos os processos disponíveis já estão em uso."""


@dataclass
class _Trabalho:
    processo: subprocess.Popen[str]
    dados: s.BuscaEmAndamento
    dono_id: str
    acabou: float | None = None


class ExecutorDeBuscas:
    def __init__(self) -> None:
        self._trava = threading.Lock()
        self._trabalhos: dict[str, _Trabalho] = {}
        self._fechado = False

    def iniciar(self, pedido: s.PedidoDeBusca, *, dono_id: str) -> s.BuscaEmAndamento:
        entrada = _pedido.dump_json(pedido).decode()
        with self._trava:
            agora = time.monotonic()
            self._trabalhos = {
                k: v
                for k, v in self._trabalhos.items()
                if v.acabou is None or agora - v.acabou < 900
            }
            if self._fechado or sum(v.acabou is None for v in self._trabalhos.values()) >= 2:
                raise FilaOcupada("Aguarde ou cancele uma das buscas em andamento.")
            processo = subprocess.Popen(
                [sys.executable, "-m", "app.calculo.formulas.worker_busca"],
                cwd=RAIZ_DO_BACKEND,
                env={
                    **os.environ,
                    "PYTHONIOENCODING": "utf-8",
                    "GBENGER_DATA_DIR": str(settings.obter().data_dir.resolve()),
                },
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                encoding="utf-8",
            )
            dados = s.BuscaEmAndamento(
                id=uuid4().hex,
                situacao="executando",
                fase="Preparando a montagem",
            )
            trabalho = _Trabalho(processo, dados, dono_id)
            self._trabalhos[dados.id] = trabalho
            threading.Thread(target=self._acompanhar, args=(trabalho, entrada), daemon=True).start()
            return dados.model_copy()

    def consultar(self, id_: str, *, dono_id: str) -> s.BuscaEmAndamento | None:
        with self._trava:
            trabalho = self._trabalhos.get(id_)
            return trabalho.dados.model_copy() if trabalho and trabalho.dono_id == dono_id else None

    def cancelar(self, id_: str, *, dono_id: str) -> s.BuscaEmAndamento | None:
        with self._trava:
            trabalho = self._trabalhos.get(id_)
            if trabalho is None or trabalho.dono_id != dono_id:
                return None
            if trabalho.dados.situacao == "executando":
                trabalho.dados.situacao = "cancelando"
                trabalho.dados.fase = "Encerrando o processo"
                trabalho.processo.terminate()
            return trabalho.dados.model_copy()

    def fechar(self) -> None:
        with self._trava:
            self._fechado = True
            ids = [(k, t.dono_id) for k, t in self._trabalhos.items() if t.acabou is None]
        for id_, dono_id in ids:
            self.cancelar(id_, dono_id=dono_id)

    def _acompanhar(self, trabalho: _Trabalho, entrada: str) -> None:
        processo = trabalho.processo
        resultado = None
        erro = None
        try:
            assert processo.stdin is not None and processo.stdout is not None
            with processo.stdin:
                processo.stdin.write(entrada)
            with processo.stdout:
                for linha in processo.stdout:
                    evento = json.loads(linha)
                    if "fase" in evento:
                        with self._trava:
                            if trabalho.dados.situacao == "executando":
                                trabalho.dados.fase = str(evento["fase"])
                    elif "resultado" in evento:
                        resultado = _resultado.validate_python(evento["resultado"])
                    elif "erro" in evento:
                        erro = str(evento["erro"])
        except (ValueError, OSError):
            with self._trava:
                if trabalho.dados.situacao != "cancelando":
                    log.exception("Não foi possível receber o resultado da busca.")
            processo.terminate()
        codigo = processo.wait()
        with self._trava:
            trabalho.acabou = time.monotonic()
            dados = trabalho.dados
            if dados.situacao == "cancelando":
                dados.situacao, dados.fase = "cancelada", "Busca cancelada"
            elif codigo == 0 and resultado is not None:
                dados.situacao, dados.fase = "concluida", "Busca concluída"
                dados.resultado = resultado
            else:
                dados.situacao, dados.fase = "falhou", "Busca interrompida"
                dados.erro = erro or "O processo terminou sem devolver o resultado da busca."
