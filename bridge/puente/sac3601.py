"""Protocolo de los lectores SIERA SAC 3601 por RS485 (descifrado en la fase 1).

Este módulo no abre ningún puerto: solo arma y lee tramas. La parte que habla con
el cable está en `lector_serial.py`.

Línea serial: 9600 baudios, 8 bits, sin paridad, 1 bit de parada, DTR y RTS activos.
RS485 es maestro/esclavos: solo habla el PC y el lector contesta, así que SAC 3601
(u otro programa) no puede estar abierto a la vez.

Tramas de 26 bytes (peticiones y confirmaciones):

    marca(2)  lector(2, LE)  orden(2, LE)  datos(18)  suma(2, LE)

    marca: 55 AA el PC pide · AA 55 el lector contesta
    suma:  suma de los 24 bytes anteriores, en 16 bits

La confirmación del lector trae en `datos` un largo u32 y luego ese contenido; para
algunas órdenes (0x020C, 0x0206) le sigue un bloque con datos:

    marca(2)  lector(2)  orden(2)  largo(2)  datos(largo)  suma(2)

    marca: A5 5A el lector envía · 5A A5 el PC envía
    suma:  suma de todos los bytes anteriores del bloque

Órdenes conocidas (las de lectura están comprobadas contra capturas; ver
docs/fase1-capturas.md). Lo que no aparece aquí no se ha visto todavía y no se
envía: el puente rechaza cualquier orden fuera de ORDENES_DE_LECTURA.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass

MARCA_PETICION = b"\x55\xaa"
MARCA_RESPUESTA = b"\xaa\x55"
MARCA_BLOQUE_LECTOR = b"\xa5\x5a"
MARCA_BLOQUE_PC = b"\x5a\xa5"

LARGO_TRAMA = 26
LARGO_DATOS_TRAMA = 18
LARGO_CABECERA_BLOQUE = 8

# Órdenes de solo lectura, vistas en las capturas L0, L1, L3 y L5.
ORD_ESCANEO_1 = 0x0251
ORD_PARAMETRO = 0x0215  # con dato 0x0E devuelve un número (0x74 en los lectores vistos)
ORD_INFO_DISPOSITIVO = 0x020C  # sigue un bloque de 24 bytes
ORD_CONTADORES = 0x0205
ORD_LEER_HUELLA = 0x0206  # sigue un bloque con el registro de huella
ORD_0112 = 0x0112
ORD_010D = 0x010D

ORDENES_DE_LECTURA = frozenset(
    {ORD_ESCANEO_1, ORD_PARAMETRO, ORD_INFO_DISPOSITIVO, ORD_CONTADORES, ORD_LEER_HUELLA, ORD_0112, ORD_010D}
)
ORDENES_CON_BLOQUE = frozenset({ORD_INFO_DISPOSITIVO, ORD_LEER_HUELLA})

# Vistas pero que modifican el lector: no se envían hasta tener todo el flujo
# verificado con TEST3 (ver docs/fase1-capturas.md).
ORD_CREAR_USUARIO = 0x0200
ORD_ESCRIBIR_HUELLA = 0x0207
ORD_ENVIAR_HORA = 0x020B


class ErrorProtocolo(Exception):
    """Trama mal formada, suma incorrecta o respuesta inesperada."""


class OrdenNoPermitida(ErrorProtocolo):
    """Se intentó enviar una orden que no es de solo lectura."""


def suma(datos: bytes) -> int:
    return sum(datos) & 0xFFFF


@dataclass(frozen=True)
class Trama:
    marca: bytes
    lector: int
    orden: int
    datos: bytes  # siempre 18 bytes


def construir_peticion(lector: int, orden: int, datos: bytes = b"") -> bytes:
    if len(datos) > LARGO_DATOS_TRAMA:
        raise ErrorProtocolo("los datos de una trama caben en 18 bytes")
    cuerpo = MARCA_PETICION + struct.pack("<HH", lector, orden) + datos.ljust(LARGO_DATOS_TRAMA, b"\x00")
    return cuerpo + struct.pack("<H", suma(cuerpo))


def leer_trama(crudo: bytes) -> Trama:
    if len(crudo) != LARGO_TRAMA:
        raise ErrorProtocolo(f"una trama mide {LARGO_TRAMA} bytes, llegaron {len(crudo)}")
    if crudo[:2] not in (MARCA_PETICION, MARCA_RESPUESTA):
        raise ErrorProtocolo(f"marca de trama desconocida: {crudo[:2].hex()}")
    esperada = suma(crudo[:-2])
    recibida = struct.unpack("<H", crudo[-2:])[0]
    if esperada != recibida:
        raise ErrorProtocolo(f"suma de control incorrecta (esperada {esperada:04x}, recibida {recibida:04x})")
    lector, orden = struct.unpack("<HH", crudo[2:6])
    return Trama(crudo[:2], lector, orden, crudo[6:-2])


def argumentos_leer_huella(user_id: int, dedo: int) -> bytes:
    """Datos de la petición 0x0206: largo de argumentos (5), User ID (u32) y dedo (0 o 1)."""
    if not 0 <= user_id <= 0xFFFFFFFF:
        raise ErrorProtocolo("User ID fuera de rango")
    if dedo not in (0, 1):
        raise ErrorProtocolo("el dedo es 0 (FP0) o 1 (FP1)")
    return struct.pack("<HIB", 5, user_id, dedo)


@dataclass(frozen=True)
class Confirmacion:
    lector: int
    orden: int
    contenido: bytes  # lo que el lector declara en su confirmación

    @property
    def valor(self) -> int:
        """Primer número (u32) del contenido; 0 si no lo hay."""
        return int.from_bytes(self.contenido[:4], "little") if len(self.contenido) >= 4 else 0


def interpretar_confirmacion(trama: Trama) -> Confirmacion:
    if trama.marca != MARCA_RESPUESTA:
        raise ErrorProtocolo("se esperaba una respuesta del lector (AA 55)")
    largo = struct.unpack("<I", trama.datos[:4])[0]
    if largo > LARGO_DATOS_TRAMA - 4:
        raise ErrorProtocolo(f"largo de contenido imposible: {largo}")
    return Confirmacion(trama.lector, trama.orden, trama.datos[4:4 + largo])


@dataclass(frozen=True)
class Bloque:
    marca: bytes
    lector: int
    orden: int
    datos: bytes


def leer_cabecera_bloque(cabecera: bytes) -> tuple[bytes, int, int, int]:
    if len(cabecera) != LARGO_CABECERA_BLOQUE:
        raise ErrorProtocolo("la cabecera de un bloque mide 8 bytes")
    if cabecera[:2] not in (MARCA_BLOQUE_LECTOR, MARCA_BLOQUE_PC):
        raise ErrorProtocolo(f"marca de bloque desconocida: {cabecera[:2].hex()}")
    lector, orden, largo = struct.unpack("<HHH", cabecera[2:8])
    return cabecera[:2], lector, orden, largo


def leer_bloque(crudo: bytes) -> Bloque:
    marca, lector, orden, largo = leer_cabecera_bloque(crudo[:LARGO_CABECERA_BLOQUE])
    total = LARGO_CABECERA_BLOQUE + largo + 2
    if len(crudo) != total:
        raise ErrorProtocolo(f"el bloque debía medir {total} bytes y mide {len(crudo)}")
    esperada = suma(crudo[:-2])
    recibida = struct.unpack("<H", crudo[-2:])[0]
    if esperada != recibida:
        raise ErrorProtocolo(f"suma del bloque incorrecta (esperada {esperada:04x}, recibida {recibida:04x})")
    return Bloque(marca, lector, orden, crudo[LARGO_CABECERA_BLOQUE:-2])


def construir_bloque(lector: int, orden: int, datos: bytes, marca: bytes = MARCA_BLOQUE_PC) -> bytes:
    cuerpo = marca + struct.pack("<HHH", lector, orden, len(datos)) + datos
    return cuerpo + struct.pack("<H", suma(cuerpo))


@dataclass(frozen=True)
class RegistroHuella:
    """Respuesta de 0x0206: 502 bytes = 4 (ranura de User ID, en cero al leer) + 498 de huella."""

    lector: int
    datos: bytes

    @property
    def plantilla(self) -> bytes:
        return self.datos[4:]
