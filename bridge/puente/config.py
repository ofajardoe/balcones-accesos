"""Configuración del puente.

Los datos reales del edificio (puerto serial, IPs, series) van en
config.local.json, que NUNCA se sube al repositorio. config.ejemplo.json
tiene la misma forma con valores de mentira.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

ORIGEN_APP = "https://ofajardoe.github.io"
ORIGENES_DESARROLLO = ("http://localhost:5173", "http://127.0.0.1:5173")


@dataclass(frozen=True)
class ConfigControladora:
    serie: str
    ip: str
    puerto: int = 8000


@dataclass(frozen=True)
class Config:
    lectores: tuple[int, ...]
    controladoras: tuple[ConfigControladora, ...]
    puerto_serial: str | None = None
    # User IDs a los que se permite escribir en aparatos reales.
    # "todas" solo cuando la fase de pruebas termine; por defecto, ninguno.
    escrituras_permitidas: tuple[int, ...] | str = field(default=())

    def permite_escribir(self, user_id: int) -> bool:
        if self.escrituras_permitidas == "todas":
            return True
        return user_id in self.escrituras_permitidas


def cargar(ruta: Path) -> Config:
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    lectores = tuple(int(d) for d in datos["lectores"])
    if len(set(lectores)) != len(lectores) or not all(1 <= d <= 255 for d in lectores):
        raise ValueError("lectores: deben ser device_id distintos entre 1 y 255")
    controladoras = tuple(
        ConfigControladora(str(c["serie"]), str(c["ip"]), int(c.get("puerto", 8000)))
        for c in datos["controladoras"]
    )
    if len({c.serie for c in controladoras}) != len(controladoras):
        raise ValueError("controladoras: series repetidas")
    permitidas = datos.get("escrituras_permitidas", [])
    if permitidas != "todas":
        permitidas = tuple(int(u) for u in permitidas)
    return Config(
        lectores=lectores,
        controladoras=controladoras,
        puerto_serial=datos.get("puerto_serial"),
        escrituras_permitidas=permitidas,
    )
