"""Lista cerrada de órdenes que la app puede pedir al puente.

Cualquier orden que no esté aquí se rechaza. A propósito NO existen órdenes de
"borrar todo" (ClearAllCard, Device Init, ClearAllCardEvent ni equivalentes).
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Awaitable, Callable

from . import VERSION
from .aparatos import Controladoras, Lectores
from .errores import ErrorPuente

USER_ID_MAX = 99_999_999
HORARIO_MAX = 64


# ---------- validación de parámetros ----------

def _entero(params: dict, nombre: str, minimo: int, maximo: int) -> int:
    valor = params.get(nombre)
    if not isinstance(valor, int) or isinstance(valor, bool) or not minimo <= valor <= maximo:
        raise ErrorPuente("parametros", f"'{nombre}' debe ser un entero entre {minimo} y {maximo}")
    return valor


def _user_id(params: dict) -> int:
    return _entero(params, "user_id", 1, USER_ID_MAX)


def _texto(params: dict, nombre: str, maximo: int, defecto: str | None = None) -> str:
    valor = params.get(nombre, defecto)
    if not isinstance(valor, str) or not valor or len(valor) > maximo:
        raise ErrorPuente("parametros", f"'{nombre}' debe ser un texto de 1 a {maximo} caracteres")
    return valor


def _sin_extras(params: dict, permitidos: set[str]) -> None:
    extras = set(params) - permitidos
    if extras:
        raise ErrorPuente("parametros", f"parámetros no reconocidos: {', '.join(sorted(extras))}")


# ---------- despacho ----------

Manejador = Callable[[dict], Awaitable[Any]]


@dataclass
class Contexto:
    lectores: Lectores
    controladoras: Controladoras
    modo: str  # "simulador" | "real"
    permite_escribir: Callable[[int], bool]


class Ordenes:
    def __init__(self, ctx: Contexto):
        self.ctx = ctx
        # La línea RS485 es una sola: las órdenes a lectores van de una en una.
        self._bus_lectores = asyncio.Lock()
        self._por_controladora = {s: asyncio.Lock() for s in ctx.controladoras.series()}
        self._tabla: dict[str, Manejador] = {
            "puente.estado": self._puente_estado,
            "lector.info": self._lector_info,
            "lector.usuarios": self._lector_usuarios,
            "lector.enrolar": self._lector_enrolar,
            "lector.copiar": self._lector_copiar,
            "lector.borrar": self._lector_borrar,
            "control.estado": self._control_estado,
            "control.titulares": self._control_titulares,
            "control.agregar_titular": self._control_agregar,
            "control.borrar_titular": self._control_borrar,
            "control.eventos": self._control_eventos,
            "control.hora": self._control_hora,
        }

    def nombres(self) -> list[str]:
        return sorted(self._tabla)

    async def ejecutar(self, orden: str, params: Any) -> Any:
        manejador = self._tabla.get(orden)
        if manejador is None:
            raise ErrorPuente("orden_desconocida", f"Orden no permitida: {orden!r}")
        if params is None:
            params = {}
        if not isinstance(params, dict):
            raise ErrorPuente("parametros", "'params' debe ser un objeto")
        return await manejador(params)

    # ----- ayudas -----

    def _lector(self, params: dict, nombre: str = "lector") -> int:
        lector = _entero(params, nombre, 1, 255)
        if lector not in self.ctx.lectores.ids():
            raise ErrorPuente("aparato_desconocido", f"El lector {lector} no está configurado")
        return lector

    def _serie(self, params: dict) -> str:
        serie = params.get("controladora")
        if serie not in self._por_controladora:
            raise ErrorPuente("aparato_desconocido", f"La controladora {serie!r} no está configurada")
        return serie

    def _puede_escribir(self, user_id: int) -> None:
        if self.ctx.modo == "real" and not self.ctx.permite_escribir(user_id):
            raise ErrorPuente(
                "escritura_bloqueada",
                f"El puente no tiene permiso para escribir el User ID {user_id} "
                "(ver escrituras_permitidas en config.local.json)",
            )

    # ----- puente -----

    async def _puente_estado(self, params: dict) -> dict:
        _sin_extras(params, set())
        return {
            "version": VERSION,
            "modo": self.ctx.modo,
            "lectores": self.ctx.lectores.ids(),
            "controladoras": self.ctx.controladoras.series(),
            "ordenes": self.nombres(),
        }

    # ----- lectores -----

    async def _lector_info(self, params: dict) -> dict:
        _sin_extras(params, {"lector"})
        lector = self._lector(params)
        async with self._bus_lectores:
            return dict(await self.ctx.lectores.info(lector))

    async def _lector_usuarios(self, params: dict) -> dict:
        _sin_extras(params, {"lector"})
        lector = self._lector(params)
        async with self._bus_lectores:
            usuarios = await self.ctx.lectores.usuarios(lector)
        return {"lector": lector, "usuarios": [dict(u) for u in usuarios]}

    async def _lector_enrolar(self, params: dict) -> dict:
        _sin_extras(params, {"lector", "user_id", "huellas", "tarjeta"})
        lector = self._lector(params)
        user_id = _user_id(params)
        huellas = _entero(params, "huellas", 0, 2) if "huellas" in params else 2
        tarjeta = params.get("tarjeta", True)
        if not isinstance(tarjeta, bool):
            raise ErrorPuente("parametros", "'tarjeta' debe ser verdadero o falso")
        if huellas == 0 and not tarjeta:
            raise ErrorPuente("parametros", "Hay que enrolar al menos una huella o una tarjeta")
        self._puede_escribir(user_id)
        async with self._bus_lectores:
            return dict(await self.ctx.lectores.enrolar(lector, user_id, huellas, tarjeta))

    async def _lector_copiar(self, params: dict) -> dict:
        _sin_extras(params, {"origen", "destinos", "user_id"})
        origen = self._lector(params, "origen")
        user_id = _user_id(params)
        destinos = params.get("destinos")
        if not isinstance(destinos, list) or not destinos:
            raise ErrorPuente("parametros", "'destinos' debe ser una lista de lectores")
        destinos = [self._lector({"d": d}, "d") for d in destinos]
        if origen in destinos or len(set(destinos)) != len(destinos):
            raise ErrorPuente("parametros", "'destinos' no puede repetir lectores ni incluir el origen")
        self._puede_escribir(user_id)
        resultados = []
        async with self._bus_lectores:
            for destino in destinos:
                try:
                    await self.ctx.lectores.copiar(origen, destino, user_id)
                    resultados.append({"lector": destino, "ok": True})
                except ErrorPuente as e:
                    resultados.append({"lector": destino, "ok": False, "error": e.a_dict()})
        return {"user_id": user_id, "origen": origen, "resultados": resultados}

    async def _lector_borrar(self, params: dict) -> dict:
        _sin_extras(params, {"lector", "user_id"})
        lector = self._lector(params)
        user_id = _user_id(params)
        self._puede_escribir(user_id)
        async with self._bus_lectores:
            existia = await self.ctx.lectores.borrar(lector, user_id)
        return {"lector": lector, "user_id": user_id, "existia": existia}

    # ----- controladoras -----

    async def _control_estado(self, params: dict) -> dict:
        _sin_extras(params, {"controladora"})
        serie = self._serie(params)
        async with self._por_controladora[serie]:
            return dict(await self.ctx.controladoras.estado(serie))

    async def _control_titulares(self, params: dict) -> dict:
        _sin_extras(params, {"controladora"})
        serie = self._serie(params)
        async with self._por_controladora[serie]:
            titulares = await self.ctx.controladoras.titulares(serie)
        return {"controladora": serie, "titulares": [dict(t) for t in titulares]}

    async def _control_agregar(self, params: dict) -> dict:
        _sin_extras(params, {"controladora", "user_id", "puertas", "horario"})
        serie = self._serie(params)
        user_id = _user_id(params)
        puertas = params.get("puertas")
        if (
            not isinstance(puertas, list)
            or not puertas
            or len(set(puertas)) != len(puertas)
            or not all(isinstance(p, int) and not isinstance(p, bool) and 1 <= p <= 4 for p in puertas)
        ):
            raise ErrorPuente("parametros", "'puertas' debe ser una lista de números 1 a 4 sin repetir")
        horario = _texto(params, "horario", HORARIO_MAX, "siempre")
        self._puede_escribir(user_id)
        async with self._por_controladora[serie]:
            await self.ctx.controladoras.agregar_titular(serie, user_id, sorted(puertas), horario)
        return {"controladora": serie, "user_id": user_id, "puertas": sorted(puertas), "horario": horario}

    async def _control_borrar(self, params: dict) -> dict:
        _sin_extras(params, {"controladora", "user_id"})
        serie = self._serie(params)
        user_id = _user_id(params)
        self._puede_escribir(user_id)
        async with self._por_controladora[serie]:
            existia = await self.ctx.controladoras.borrar_titular(serie, user_id)
        return {"controladora": serie, "user_id": user_id, "existia": existia}

    async def _control_eventos(self, params: dict) -> dict:
        _sin_extras(params, {"controladora", "desde"})
        serie = self._serie(params)
        desde = None
        if params.get("desde") is not None:
            try:
                desde = datetime.fromisoformat(params["desde"])
            except (TypeError, ValueError):
                raise ErrorPuente("parametros", "'desde' debe ser una fecha ISO 8601") from None
        async with self._por_controladora[serie]:
            eventos = await self.ctx.controladoras.eventos(serie, desde)
        return {"controladora": serie, "eventos": [dict(e) for e in eventos]}

    async def _control_hora(self, params: dict) -> dict:
        _sin_extras(params, {"controladora"})
        serie = self._serie(params)
        # Siempre la hora del portátil: la app no decide la hora.
        ahora = datetime.now().astimezone()
        async with self._por_controladora[serie]:
            hora = await self.ctx.controladoras.poner_hora(serie, ahora)
        return {"controladora": serie, "hora": hora}
