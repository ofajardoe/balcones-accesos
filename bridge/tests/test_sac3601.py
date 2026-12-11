"""Pruebas del protocolo SAC 3601 con tramas armadas aquí (ningún dato real)."""

from __future__ import annotations

import struct

import pytest

from puente import sac3601 as p
from puente.lector_serial import ClienteLector, SinRespuesta


def confirmacion(lector: int, orden: int, valor: int | None = None) -> bytes:
    contenido = b"" if valor is None else struct.pack("<I", valor)
    datos = struct.pack("<I", len(contenido)) + contenido
    cuerpo = p.MARCA_RESPUESTA + struct.pack("<HH", lector, orden) + datos.ljust(18, b"\x00")
    return cuerpo + struct.pack("<H", p.suma(cuerpo))


class PuertoFalso:
    """Registra lo que se escribe y entrega lo que se le dio, en orden."""

    def __init__(self, *respuestas: bytes) -> None:
        self.escrito: list[bytes] = []
        self._buzon = b"".join(respuestas)

    def escribir(self, datos: bytes) -> None:
        self.escrito.append(datos)

    def leer(self, cantidad: int) -> bytes:
        if len(self._buzon) < cantidad:
            raise SinRespuesta("sin datos")
        salida, self._buzon = self._buzon[:cantidad], self._buzon[cantidad:]
        return salida


def test_peticion_tiene_26_bytes_y_suma_correcta():
    t = p.construir_peticion(4, p.ORD_ESCANEO_1)
    assert len(t) == 26 and t[:2] == b"\x55\xaa"
    leida = p.leer_trama(t)
    assert (leida.lector, leida.orden) == (4, p.ORD_ESCANEO_1)


def test_suma_mala_se_rechaza():
    t = bytearray(p.construir_peticion(4, p.ORD_ESCANEO_1))
    t[-1] ^= 0xFF
    with pytest.raises(p.ErrorProtocolo, match="suma"):
        p.leer_trama(bytes(t))


def test_argumentos_de_leer_huella():
    # 5 = largo de argumentos, luego el User ID de 4 bytes y el dedo
    assert p.argumentos_leer_huella(9003, 1) == bytes.fromhex("0500 2b230000 01".replace(" ", ""))
    with pytest.raises(p.ErrorProtocolo):
        p.argumentos_leer_huella(1, 2)


def test_bloque_ida_y_vuelta():
    b = p.construir_bloque(3, p.ORD_ESCRIBIR_HUELLA, bytes(range(20)))
    leido = p.leer_bloque(b)
    assert leido.datos == bytes(range(20)) and leido.marca == p.MARCA_BLOQUE_PC


def test_cliente_rechaza_ordenes_que_modifican():
    cliente = ClienteLector(PuertoFalso())
    for orden in (p.ORD_CREAR_USUARIO, p.ORD_ESCRIBIR_HUELLA, p.ORD_ENVIAR_HORA, 0x0201, 0x0208):
        with pytest.raises(p.OrdenNoPermitida):
            cliente.pedir(4, orden)


def test_leer_huella_completa():
    registro = bytes(4) + bytes(range(250)) * 2  # 504 bytes de mentira
    bloque = p.construir_bloque(4, p.ORD_LEER_HUELLA, registro, p.MARCA_BLOQUE_LECTOR)
    puerto = PuertoFalso(confirmacion(4, p.ORD_LEER_HUELLA, 500), bloque)
    huella = ClienteLector(puerto).leer_huella(4, 9003, 0)
    assert huella.datos == registro and huella.plantilla == registro[4:]
    assert puerto.escrito == [p.construir_peticion(4, p.ORD_LEER_HUELLA, p.argumentos_leer_huella(9003, 0))]


def test_respuesta_de_otro_aparato_se_rechaza():
    puerto = PuertoFalso(confirmacion(2, p.ORD_ESCANEO_1, 0))
    with pytest.raises(p.ErrorProtocolo, match="contestó el aparato 2"):
        ClienteLector(puerto).pedir(4, p.ORD_ESCANEO_1)


def test_sin_respuesta():
    with pytest.raises(SinRespuesta):
        ClienteLector(PuertoFalso()).pedir(4, p.ORD_ESCANEO_1)
