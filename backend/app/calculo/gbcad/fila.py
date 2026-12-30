"""A fila das simulações: uma por vez, em processo separado, com limite de memória e de tempo e botão de cancelar."""

from __future__ import annotations

import json
import logging
import os
import shutil
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from uuid import uuid4

from app.calculo.gbcad import programas
from app.calculo.gbcad.cercado import Cercado
from app.calculo.nucleo import RAIZ_DO_BACKEND
from app.config import settings
from app.schemas import gbcad as g

log = logging.getLogger(__name__)

LIMITE_S = 1800
#: Por quanto tempo o trabalho terminado continua à disposição da tela.
GUARDA_S = 900
#: Abaixo disto nem uma peça pequena cabe.
MEMORIA_MINIMA_MB = 600

type Guardar = Callable[[Path, float], None]


class FilaOcupada(RuntimeError):
    """Já há uma simulação rodando."""


class SemMemoria(RuntimeError):
    """O computador não tem memória livre nem para começar."""


@dataclass(slots=True)
class _Trabalho:
    cercado: Cercado
    dados: g.SimulacaoEmAndamento
    dono_id: str
    pasta: Path
    acabou: float | None = None
    motivo_do_corte: g.Motivo | None = None
    trava: threading.Lock = field(default_factory=threading.Lock)


class FilaDeSimulacoes:
    def __init__(self) -> None:
        self._trava = threading.Lock()
        self._trabalhos: dict[str, _Trabalho] = {}
        self._fechada = False

    @staticmethod
    def _raiz() -> Path:
        return settings.obter().data_dir / "gbcad" / "simulacoes"

    def iniciar(self, *, dono_id: str, peca_id: str, nome: str, step: bytes, estudo: g.EstudoGbCad, pedido: g.PedidoDeSimulacao,
                guardar: Guardar) -> g.SimulacaoEmAndamento:
        """``guardar`` recebe a pasta com o resultado e o pico de memória; só é chamada quando a conta termina bem."""
        with self._trava:
            self._limpar()
            if self._fechada or any(t.acabou is None for t in self._trabalhos.values()):
                raise FilaOcupada
            limite = programas.limite_de_memoria_mb()
            if limite < MEMORIA_MINIMA_MB:
                raise SemMemoria
            dados = g.SimulacaoEmAndamento(id=uuid4().hex, peca=peca_id, so_malha=pedido.so_malha, situacao="executando")
            pasta = self._raiz() / dados.id
            pasta.mkdir(parents=True)
            (pasta / "peca.step").write_bytes(step)
            cercado = Cercado(
                [sys.executable, "-m", "app.calculo.gbcad.trabalhador"], limite, cwd=RAIZ_DO_BACKEND, stdin=-1, stdout=-1, encoding="utf-8",
                env={**os.environ, "PYTHONIOENCODING": "utf-8", "GBENGER_DATA_DIR": str(settings.obter().data_dir.resolve())})
            trabalho = _Trabalho(cercado, dados, dono_id, pasta)
            self._trabalhos[dados.id] = trabalho
        entrada = json.dumps({"pasta": str(pasta.resolve()), "peca": nome, "estudo": estudo.model_dump(mode="json"), "pedido": pedido.model_dump(mode="json")})
        relogio = threading.Timer(LIMITE_S, self._cortar, (trabalho, g.Motivo(codigo="passouDoTempo", dados={"minutos": LIMITE_S / 60})))
        relogio.daemon = True
        relogio.start()
        threading.Thread(target=self._acompanhar, args=(trabalho, entrada, guardar, relogio), daemon=True).start()
        return dados.model_copy()

    def _do_dono(self, id_: str, dono_id: str) -> _Trabalho | None:
        with self._trava:
            t = self._trabalhos.get(id_)
        return t if t is not None and t.dono_id == dono_id else None

    def consultar(self, id_: str, *, dono_id: str) -> g.SimulacaoEmAndamento | None:
        if (t := self._do_dono(id_, dono_id)) is None:
            return None
        with t.trava:
            return t.dados.model_copy()

    def em_andamento(self, peca_id: str, *, dono_id: str) -> g.SimulacaoEmAndamento | None:
        """A simulação aberta desta peça, para a tela que foi recarregada no meio da conta."""
        with self._trava:
            t = next((t for t in self._trabalhos.values() if t.acabou is None and t.dono_id == dono_id and t.dados.peca == peca_id), None)
        return t.dados.model_copy() if t else None

    def pasta(self, id_: str, *, dono_id: str) -> Path | None:
        t = self._do_dono(id_, dono_id)
        return t.pasta if t is not None and t.dados.situacao == "concluida" else None

    def cancelar(self, id_: str, *, dono_id: str) -> g.SimulacaoEmAndamento | None:
        if (t := self._do_dono(id_, dono_id)) is None:
            return None
        with t.trava:
            if t.dados.situacao == "executando" and t.dados.fase != "guardando":
                t.dados.situacao = "cancelando"
                t.cercado.encerrar()
            return t.dados.model_copy()

    def fechar(self) -> None:
        with self._trava:
            self._fechada = True
            abertos = [t for t in self._trabalhos.values() if t.acabou is None]
        for t in abertos:
            t.cercado.encerrar()

    def _cortar(self, t: _Trabalho, motivo: g.Motivo) -> None:
        with t.trava:
            if t.dados.situacao == "executando":
                t.motivo_do_corte = motivo
                t.cercado.encerrar()

    def _limpar(self) -> None:
        agora = time.monotonic()
        for id_ in [k for k, t in self._trabalhos.items() if t.acabou is not None and agora - t.acabou > GUARDA_S]:
            shutil.rmtree(self._trabalhos.pop(id_).pasta, ignore_errors=True)
        # Sobra de um programa fechado no meio da conta.
        for pasta in self._raiz().glob("*") if self._raiz().is_dir() else ():
            if pasta.name not in self._trabalhos:
                shutil.rmtree(pasta, ignore_errors=True)

    def _acompanhar(self, t: _Trabalho, entrada: str, guardar: Guardar, relogio: threading.Timer) -> None:
        processo, falha, pronta = t.cercado.processo, None, False
        try:
            assert processo.stdin is not None and processo.stdout is not None
            with processo.stdin:
                processo.stdin.write(entrada)
            with processo.stdout:
                for linha in processo.stdout:
                    evento = json.loads(linha)
                    if "fase" in evento:
                        with t.trava:
                            t.dados.fase = evento["fase"]
                            if evento["fase"] == "cargas":
                                t.dados.malha = self._malha(t.pasta)
                    elif "falha" in evento:
                        falha = g.Motivo.model_validate(evento["falha"])
                    else:
                        pronta = True
        except (ValueError, OSError):
            if t.dados.situacao != "cancelando":
                log.exception("A simulação parou no meio da conversa com o programa.")
            t.cercado.encerrar()
        processo.wait()
        relogio.cancel()
        pico = t.cercado.pico_mb()
        t.cercado.fechar()
        try:
            if pronta and t.dados.situacao == "executando" and not t.dados.so_malha:
                with t.trava:
                    t.dados.fase = "guardando"
                guardar(t.pasta, pico)
        except Exception:
            log.exception("O resultado da simulação não pôde ser guardado.")
            pronta, falha = False, g.Motivo(codigo="naoGuardou")
        with t.trava:
            t.dados.malha = self._malha(t.pasta)
            if t.dados.situacao == "cancelando":
                t.dados.situacao = "cancelada"
            elif pronta:
                t.dados.situacao, t.dados.fase = "concluida", "pronta"
            else:
                t.dados.situacao = "falhou"
                t.dados.falha = t.motivo_do_corte or falha or g.Motivo(codigo="semMemoria")
            t.acabou = time.monotonic()
        # O que a tela ainda pode pedir é a malha; a entrada e a saída do CalculiX são grandes.
        for arquivo in t.pasta.glob("*"):
            if arquivo.name != "malha_na_tela.npz":
                arquivo.unlink(missing_ok=True)

    @staticmethod
    def _malha(pasta: Path) -> g.ResumoDaMalha | None:
        arquivo = pasta / "malha_resumo.json"
        return g.ResumoDaMalha.model_validate_json(arquivo.read_text(encoding="utf-8")) if arquivo.is_file() else None
