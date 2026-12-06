"""Emparejamiento entre la app y el puente.

Al abrirse, el puente muestra un código de 6 dígitos. La primera vez, la app lo
pide y lo envía; el puente responde con un token que la app guarda. Las
siguientes veces la app se autentica con ese token.

Del token solo se guarda su hash. Tras 5 códigos incorrectos se genera un
código nuevo (hay que volver a mirarlo en la pantalla del portátil).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from pathlib import Path
from typing import Callable

INTENTOS_MAX = 5


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Emparejamiento:
    def __init__(self, archivo: Path, al_cambiar_codigo: Callable[[str], None] = lambda c: None):
        self.archivo = archivo
        self.al_cambiar_codigo = al_cambiar_codigo
        self._fallidos = 0
        self._hashes: set[str] = set()
        if archivo.exists():
            self._hashes = set(json.loads(archivo.read_text(encoding="utf-8")).get("tokens", []))
        self.codigo = ""
        self.nuevo_codigo()

    def nuevo_codigo(self) -> str:
        self.codigo = f"{secrets.randbelow(1_000_000):06d}"
        self._fallidos = 0
        self.al_cambiar_codigo(self.codigo)
        return self.codigo

    def emparejar(self, codigo: object) -> str | None:
        """Devuelve un token nuevo si el código es correcto; si no, None."""
        if not isinstance(codigo, str) or not hmac.compare_digest(codigo, self.codigo):
            self._fallidos += 1
            if self._fallidos >= INTENTOS_MAX:
                self.nuevo_codigo()
            return None
        token = secrets.token_urlsafe(32)
        self._hashes.add(_hash(token))
        self._guardar()
        # El código se usa una sola vez.
        self.nuevo_codigo()
        return token

    def autenticar(self, token: object) -> bool:
        if not isinstance(token, str) or len(token) > 200:
            return False
        h = _hash(token)
        return any(hmac.compare_digest(h, x) for x in self._hashes)

    def olvidar_todos(self) -> None:
        self._hashes.clear()
        self._guardar()

    def _guardar(self) -> None:
        self.archivo.parent.mkdir(parents=True, exist_ok=True)
        self.archivo.write_text(json.dumps({"tokens": sorted(self._hashes)}), encoding="utf-8")
