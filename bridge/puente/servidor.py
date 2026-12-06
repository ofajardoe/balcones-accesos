"""Servidor WebSocket del puente.

Protocolo (JSON por mensaje):
  app → puente   {"id": 1, "orden": "lector.info", "params": {"lector": 1}}
  puente → app   {"id": 1, "ok": true, "resultado": {...}}
                 {"id": 1, "ok": false, "error": {"codigo": "...", "mensaje": "..."}}
Al conectar, el puente envía {"tipo": "hola", "version": "...", "modo": "..."}.

Antes de cualquier orden, la app debe enviar "emparejar" {"codigo"} (primera vez)
o "autenticar" {"token"}. Solo se aceptan conexiones desde 127.0.0.1 y desde
los orígenes permitidos (la app en GitHub Pages).
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any, Iterable

from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.exceptions import ConnectionClosed

from . import VERSION
from .bitacora import Bitacora
from .emparejamiento import Emparejamiento
from .errores import ErrorPuente
from .ordenes import Ordenes

TAMANO_MAX = 64 * 1024
AUTENTICACIONES_MAX = 5


class Puente:
    def __init__(
        self,
        ordenes: Ordenes,
        emparejamiento: Emparejamiento,
        bitacora: Bitacora,
        origenes: Iterable[str],
        modo: str,
    ):
        self.ordenes = ordenes
        self.emparejamiento = emparejamiento
        self.bitacora = bitacora
        self.origenes = list(origenes)
        self.modo = modo

    async def iniciar(self, puerto: int) -> Server:
        return await serve(
            self._atender,
            "127.0.0.1",  # nunca 0.0.0.0: no acepta conexiones de otros equipos
            puerto,
            origins=self.origenes,
            max_size=TAMANO_MAX,
        )

    async def _atender(self, ws: ServerConnection) -> None:
        sesion = {"autenticado": False, "fallidos": 0}
        tareas: set[asyncio.Task] = set()
        await ws.send(json.dumps({"tipo": "hola", "version": VERSION, "modo": self.modo}))
        self.bitacora.registrar(evento="conexion", origen=ws.request.headers.get("Origin"))
        try:
            async for crudo in ws:
                # Cada mensaje en su propia tarea: una orden lenta (enrolar)
                # no bloquea consultas a otro aparato.
                tarea = asyncio.create_task(self._mensaje(ws, sesion, crudo))
                tareas.add(tarea)
                tarea.add_done_callback(tareas.discard)
        except ConnectionClosed:
            pass
        finally:
            for t in tareas:
                t.cancel()
            self.bitacora.registrar(evento="desconexion")

    async def _mensaje(self, ws: ServerConnection, sesion: dict, crudo: str | bytes) -> None:
        id_msg: Any = None
        inicio = time.monotonic()
        orden = None
        try:
            try:
                msg = json.loads(crudo)
            except (TypeError, ValueError):
                raise ErrorPuente("formato", "El mensaje no es JSON válido") from None
            if not isinstance(msg, dict):
                raise ErrorPuente("formato", "El mensaje debe ser un objeto JSON")
            id_msg = msg.get("id")
            orden = msg.get("orden")
            params = msg.get("params") or {}
            if not isinstance(orden, str):
                raise ErrorPuente("formato", "Falta 'orden'")

            if orden == "emparejar":
                resultado = self._emparejar(sesion, params)
            elif orden == "autenticar":
                resultado = await self._autenticar(ws, sesion, params)
            elif not sesion["autenticado"]:
                raise ErrorPuente("no_autenticado", "Primero hay que emparejar la app con el puente")
            else:
                resultado = await self.ordenes.ejecutar(orden, params)
                self.bitacora.registrar(
                    orden=orden, params=params, ok=True, resultado=resultado,
                    ms=round((time.monotonic() - inicio) * 1000),
                )
            respuesta = {"id": id_msg, "ok": True, "resultado": resultado}
        except ErrorPuente as e:
            if orden not in ("emparejar", "autenticar"):
                self.bitacora.registrar(orden=orden, ok=False, error=e.a_dict())
            respuesta = {"id": id_msg, "ok": False, "error": e.a_dict()}
        except Exception as e:  # noqa: BLE001 — se registra y se informa sin tumbar el puente
            self.bitacora.registrar(orden=orden, ok=False, error={"codigo": "interno", "mensaje": repr(e)})
            respuesta = {"id": id_msg, "ok": False, "error": {"codigo": "interno", "mensaje": "Error interno del puente"}}
        try:
            await ws.send(json.dumps(respuesta, ensure_ascii=False))
        except ConnectionClosed:
            pass

    def _emparejar(self, sesion: dict, params: dict) -> dict:
        token = self.emparejamiento.emparejar(params.get("codigo") if isinstance(params, dict) else None)
        if token is None:
            self.bitacora.registrar(evento="emparejar", ok=False)
            raise ErrorPuente("codigo_incorrecto", "Código incorrecto. Revisa el que muestra el puente.")
        sesion["autenticado"] = True
        self.bitacora.registrar(evento="emparejar", ok=True)
        return {"token": token}

    async def _autenticar(self, ws: ServerConnection, sesion: dict, params: dict) -> dict:
        if self.emparejamiento.autenticar(params.get("token") if isinstance(params, dict) else None):
            sesion["autenticado"] = True
            return {"modo": self.modo}
        sesion["fallidos"] += 1
        if sesion["fallidos"] >= AUTENTICACIONES_MAX:
            await ws.close(code=1008, reason="Demasiados intentos")
        raise ErrorPuente("token_invalido", "La app no está emparejada con este puente")
