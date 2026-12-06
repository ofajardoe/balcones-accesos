"""Registro local de cada orden y su respuesta, para diagnosticar.

Un archivo JSONL por día en la carpeta de datos del puente (fuera del repositorio).
Nunca se registran plantillas de huella: los aparatos no las devuelven por aquí.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any


class Bitacora:
    def __init__(self, carpeta: Path):
        self.carpeta = carpeta
        self.carpeta.mkdir(parents=True, exist_ok=True)

    def registrar(self, **campos: Any) -> None:
        ahora = datetime.now().astimezone()
        linea = {"ts": ahora.isoformat(timespec="milliseconds"), **campos}
        archivo = self.carpeta / f"puente-{ahora:%Y-%m-%d}.jsonl"
        with archivo.open("a", encoding="utf-8") as f:
            f.write(json.dumps(linea, ensure_ascii=False, default=str) + "\n")
