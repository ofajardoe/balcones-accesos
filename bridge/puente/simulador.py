"""Simulador de lectores y controladoras, en memoria.

Permite desarrollar y probar la app de punta a punta sin aparatos. Arranca
con residentes de ejemplo y algunos "desconfigurados" a propósito (personas que
faltan en uno o más aparatos). El estado se pierde al cerrar el puente.

Opciones:
  retardo: segundos base por operación (enrolar tarda 3× para simular el dedo).
  fallos:  probabilidad (0 a 1) de que una operación falle, para probar la app.
"""

from __future__ import annotations

import asyncio
import random
from datetime import datetime, timedelta

from .aparatos import EstadoControladora, Evento, InfoLector, Titular, UsuarioLector
from .errores import ErrorPuente

APARTAMENTOS = [p * 100 + a for p in range(2, 6) for a in range(1, 4)]  # 201…503


class _Base:
    def __init__(self, retardo: float, fallos: float, azar: random.Random):
        self.retardo = retardo
        self.fallos = fallos
        self.azar = azar

    async def _esperar(self, factor: float = 1.0) -> None:
        if self.retardo:
            await asyncio.sleep(self.retardo * factor)
        if self.fallos and self.azar.random() < self.fallos:
            raise ErrorPuente("sin_respuesta", "El aparato no respondió (fallo simulado)")


class LectoresSimulados(_Base):
    def __init__(self, ids: list[int], retardo: float, fallos: float, azar: random.Random):
        super().__init__(retardo, fallos, azar)
        self._memoria: dict[int, dict[int, UsuarioLector]] = {d: {} for d in ids}

    def ids(self) -> list[int]:
        return list(self._memoria)

    def sembrar(self, usuario: UsuarioLector, en: list[int]) -> None:
        for d in en:
            self._memoria[d][usuario["user_id"]] = dict(usuario)  # type: ignore[assignment]

    async def info(self, lector: int) -> InfoLector:
        await self._esperar()
        usuarios = self._memoria[lector].values()
        return {
            "device_id": lector,
            "usuarios": len(usuarios),
            "huellas": sum(u["huellas"] for u in usuarios),
            "tarjetas": sum(1 for u in usuarios if u["tarjeta"]),
        }

    async def usuarios(self, lector: int) -> list[UsuarioLector]:
        await self._esperar()
        return sorted((dict(u) for u in self._memoria[lector].values()), key=lambda u: u["user_id"])  # type: ignore[return-value]

    async def enrolar(self, lector: int, user_id: int, huellas: int, tarjeta: bool) -> UsuarioLector:
        if user_id in self._memoria[lector]:
            raise ErrorPuente("ya_existe", f"El User ID {user_id} ya está en el lector {lector}")
        await self._esperar(3)  # la persona pone los dedos y acerca la tarjeta
        usuario: UsuarioLector = {
            "user_id": user_id,
            "huellas": huellas,
            "tarjeta": f"{self.azar.randrange(10**9, 10**10)}" if tarjeta else None,
        }
        self._memoria[lector][user_id] = usuario
        return dict(usuario)  # type: ignore[return-value]

    async def copiar(self, origen: int, destino: int, user_id: int) -> None:
        usuario = self._memoria[origen].get(user_id)
        if usuario is None:
            raise ErrorPuente("no_encontrado", f"El User ID {user_id} no está en el lector {origen}")
        await self._esperar()
        self._memoria[destino][user_id] = dict(usuario)  # type: ignore[assignment]

    async def borrar(self, lector: int, user_id: int) -> bool:
        await self._esperar()
        return self._memoria[lector].pop(user_id, None) is not None


class ControladorasSimuladas(_Base):
    def __init__(self, series: list[str], retardo: float, fallos: float, azar: random.Random):
        super().__init__(retardo, fallos, azar)
        self._titulares: dict[str, dict[int, Titular]] = {s: {} for s in series}
        self._eventos: dict[str, list[Evento]] = {s: [] for s in series}
        self._desfase: dict[str, timedelta] = {s: timedelta(minutes=azar.randint(-7, 7)) for s in series}
        self._ultimo: dict[str, datetime] = {s: datetime.now().astimezone() - timedelta(days=2) for s in series}

    def series(self) -> list[str]:
        return list(self._titulares)

    def sembrar(self, user_id: int, puertas: list[int], en: list[str]) -> None:
        for s in en:
            self._titulares[s][user_id] = {"user_id": user_id, "puertas": puertas, "horario": "siempre"}

    def _hora(self, serie: str) -> datetime:
        return datetime.now().astimezone() + self._desfase[serie]

    async def estado(self, serie: str) -> EstadoControladora:
        await self._esperar()
        return {
            "serie": serie,
            "en_linea": True,
            "hora": self._hora(serie).isoformat(timespec="seconds"),
            "puertas": [{"numero": n, "abierta": False} for n in range(1, 5)],
        }

    async def titulares(self, serie: str) -> list[Titular]:
        await self._esperar()
        return [dict(t) for t in sorted(self._titulares[serie].values(), key=lambda t: t["user_id"])]  # type: ignore[misc]

    async def agregar_titular(self, serie: str, user_id: int, puertas: list[int], horario: str) -> None:
        await self._esperar()
        self._titulares[serie][user_id] = {"user_id": user_id, "puertas": puertas, "horario": horario}

    async def borrar_titular(self, serie: str, user_id: int) -> bool:
        await self._esperar()
        return self._titulares[serie].pop(user_id, None) is not None

    async def eventos(self, serie: str, desde: datetime | None) -> list[Evento]:
        await self._esperar()
        self._generar_eventos(serie)
        lista = self._eventos[serie]
        if desde is not None:
            if desde.tzinfo is None:
                desde = desde.astimezone()
            lista = [e for e in lista if datetime.fromisoformat(e["ocurrido_el"]) > desde]
        return [dict(e) for e in lista]  # type: ignore[misc]

    async def poner_hora(self, serie: str, hora: datetime) -> str:
        await self._esperar()
        self._desfase[serie] = hora - datetime.now().astimezone()
        return self._hora(serie).isoformat(timespec="seconds")

    def _generar_eventos(self, serie: str) -> None:
        """Simula accesos ocurridos desde la última descarga."""
        ahora = self._hora(serie)
        inicio = self._ultimo[serie]
        segundos = max(0, int((ahora - inicio).total_seconds()))
        cantidad = min(40, segundos // 1800 + self.azar.randint(0, 2))
        titulares = list(self._titulares[serie].values())
        nuevos: list[Evento] = []
        for _ in range(cantidad):
            momento = inicio + timedelta(seconds=self.azar.randint(0, max(1, segundos)))
            if titulares and self.azar.random() < 0.9:
                t = self.azar.choice(titulares)
                nuevos.append({
                    "ocurrido_el": momento.isoformat(timespec="seconds"),
                    "puerta": self.azar.choice(t["puertas"]),
                    "numero_recibido": t["user_id"],
                    "tipo": "acceso_concedido",
                })
            else:
                nuevos.append({
                    "ocurrido_el": momento.isoformat(timespec="seconds"),
                    "puerta": self.azar.randint(1, 4),
                    "numero_recibido": self.azar.randint(1000, 9999),
                    "tipo": "acceso_denegado",
                })
        self._eventos[serie].extend(sorted(nuevos, key=lambda e: e["ocurrido_el"]))
        self._ultimo[serie] = ahora


def crear(
    lectores: list[int],
    controladoras: list[str],
    retardo: float = 0.4,
    fallos: float = 0.0,
    semilla: int | None = 2026,
    sembrar: bool = True,
) -> tuple[LectoresSimulados, ControladorasSimuladas]:
    azar = random.Random(semilla)
    ls = LectoresSimulados(lectores, retardo, fallos, azar)
    cs = ControladorasSimuladas(controladoras, retardo, fallos, azar)
    if sembrar:
        _sembrar(ls, cs, azar)
    return ls, cs


def _sembrar(ls: LectoresSimulados, cs: ControladorasSimuladas, azar: random.Random) -> None:
    """Residentes de ejemplo: User ID = 3 dígitos del apartamento + 1 del usuario.

    La mayoría está en todos los aparatos; unos pocos faltan en alguno para
    que la app tenga desconfigurados que mostrar.
    """
    lectores, series = ls.ids(), cs.series()
    for apto in APARTAMENTOS:
        for n in range(1, azar.randint(1, 3) + 1):
            user_id = apto * 10 + n
            usuario: UsuarioLector = {
                "user_id": user_id,
                "huellas": azar.choice([1, 2, 2, 2]),
                "tarjeta": f"{azar.randrange(10**9, 10**10)}" if azar.random() < 0.7 else None,
            }
            en_lectores = list(lectores)
            en_series = list(series)
            if azar.random() < 0.2 and len(en_lectores) > 1:
                for d in azar.sample(en_lectores, azar.randint(1, 2)):
                    en_lectores.remove(d)
            if azar.random() < 0.1 and en_series:
                en_series.remove(azar.choice(en_series))
            ls.sembrar(usuario, en_lectores)
            cs.sembrar(user_id, [1, 2], en_series)
