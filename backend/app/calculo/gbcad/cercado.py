"""Limite de memória e encerramento em bloco de um processo e de tudo o que ele abrir.

No Windows é um Job Object: o limite vale para a soma, e fechar o cercado encerra todos. Nos outros sistemas, o limite vale por
processo (``RLIMIT_AS``, herdado) e o grupo inteiro é encerrado pelo sinal.
"""

from __future__ import annotations

import ctypes
import os
import signal
import subprocess
import sys
from typing import Any


class _Basico(ctypes.Structure):
    _fields_ = [("a", ctypes.c_int64), ("b", ctypes.c_int64), ("LimitFlags", ctypes.c_uint32), ("c", ctypes.c_size_t), ("d", ctypes.c_size_t),
                ("e", ctypes.c_uint32), ("f", ctypes.c_size_t), ("g", ctypes.c_uint32), ("h", ctypes.c_uint32)]


class _Estendido(ctypes.Structure):
    _fields_ = [("Basico", _Basico), ("io", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]


_ESTENDIDO, _MEMORIA_DO_JOB, _MATAR_AO_FECHAR = 9, 0x200, 0x2000


def _kernel() -> Any:
    k = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined,unused-ignore]
    k.CreateJobObjectW.restype = ctypes.c_void_p
    ponteiro, inteiro = ctypes.c_void_p, ctypes.c_uint32
    assinaturas: dict[str, list[Any]] = {
        "CreateJobObjectW": [ponteiro, ctypes.c_wchar_p], "CloseHandle": [ponteiro], "AssignProcessToJobObject": [ponteiro, ponteiro],
        "TerminateJobObject": [ponteiro, inteiro], "SetInformationJobObject": [ponteiro, ctypes.c_int, ponteiro, inteiro],
        "QueryInformationJobObject": [ponteiro, ctypes.c_int, ponteiro, inteiro, ponteiro]}
    for nome, argumentos in assinaturas.items():
        getattr(k, nome).argtypes = argumentos
    return k


class Cercado:
    def __init__(self, comando: list[str], limite_mb: float, **opcoes: Any) -> None:
        """Abre o processo já limitado. Ele não pode abrir outros antes de ler o stdin: até lá, ainda está entrando no cercado."""
        self._job: Any = None
        limite = int(limite_mb * 2**20)
        if sys.platform == "win32":
            self._k = _kernel()
            self._job = self._k.CreateJobObjectW(None, None)
            info = _Estendido()
            info.Basico.LimitFlags, info.JobMemoryLimit = _MEMORIA_DO_JOB | _MATAR_AO_FECHAR, limite
            if not self._job or not self._k.SetInformationJobObject(self._job, _ESTENDIDO, ctypes.byref(info), ctypes.sizeof(info)):
                raise OSError("não foi possível limitar a memória da simulação")
        else:
            def limitar() -> None:
                import resource

                resource.setrlimit(resource.RLIMIT_AS, (limite, limite))

            opcoes |= {"start_new_session": True, "preexec_fn": limitar}
        self.processo: subprocess.Popen[str] = subprocess.Popen(comando, **opcoes)
        if self._job and not self._k.AssignProcessToJobObject(self._job, int(self.processo._handle)):  # type: ignore[attr-defined,unused-ignore]
            self.processo.kill()
            raise OSError("não foi possível limitar a memória da simulação")

    def pico_mb(self) -> float:
        """A maior memória somada até agora. Fora do Windows, a do maior processo já terminado."""
        if self._job:
            info = _Estendido()
            self._k.QueryInformationJobObject(self._job, _ESTENDIDO, ctypes.byref(info), ctypes.sizeof(info), None)
            return float(info.PeakJobMemoryUsed) / 2**20
        if sys.platform != "win32":
            import resource

            return resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024
        return 0.0

    def encerrar(self) -> None:
        if self._job:
            self._k.TerminateJobObject(self._job, 1)
        elif sys.platform != "win32" and self.processo.poll() is None:
            os.killpg(self.processo.pid, signal.SIGKILL)

    def fechar(self) -> None:
        if self._job:
            self._k.CloseHandle(self._job)
            self._job = None
