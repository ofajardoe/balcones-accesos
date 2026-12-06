"""Interfaz que deben cumplir los aparatos, reales o simulados.

El simulador (simulador.py) implementa esta interfaz hoy. En las fases 2 y 3
se agregan los drivers reales con la misma interfaz, sin cambiar el servidor
ni la app.

Ninguna operación borra todo: solo existen bajas de un User ID a la vez.
"""

from __future__ import annotations

from datetime import datetime
from typing import Protocol, TypedDict


class InfoLector(TypedDict):
    device_id: int
    usuarios: int
    huellas: int
    tarjetas: int


class UsuarioLector(TypedDict):
    user_id: int
    huellas: int
    tarjeta: str | None


class EstadoControladora(TypedDict):
    serie: str
    en_linea: bool
    hora: str  # ISO 8601
    puertas: list[dict]  # [{"numero": 1, "abierta": False}, ...]


class Titular(TypedDict):
    user_id: int
    puertas: list[int]
    horario: str


class Evento(TypedDict):
    ocurrido_el: str  # ISO 8601
    puerta: int | None
    numero_recibido: int | None
    tipo: str


class Lectores(Protocol):
    def ids(self) -> list[int]: ...
    async def info(self, lector: int) -> InfoLector: ...
    async def usuarios(self, lector: int) -> list[UsuarioLector]: ...
    async def enrolar(self, lector: int, user_id: int, huellas: int, tarjeta: bool) -> UsuarioLector: ...
    async def copiar(self, origen: int, destino: int, user_id: int) -> None: ...
    async def borrar(self, lector: int, user_id: int) -> bool: ...  # True si existía


class Controladoras(Protocol):
    def series(self) -> list[str]: ...
    async def estado(self, serie: str) -> EstadoControladora: ...
    async def titulares(self, serie: str) -> list[Titular]: ...
    async def agregar_titular(self, serie: str, user_id: int, puertas: list[int], horario: str) -> None: ...
    async def borrar_titular(self, serie: str, user_id: int) -> bool: ...  # True si existía
    async def eventos(self, serie: str, desde: datetime | None) -> list[Evento]: ...
    async def poner_hora(self, serie: str, hora: datetime) -> str: ...
