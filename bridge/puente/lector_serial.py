"""Cliente de solo lectura para los lectores SAC 3601 por el puerto serial.

Solo puede enviar las órdenes de `sac3601.ORDENES_DE_LECTURA`. Las que modifican el
lector (crear usuario, escribir huella, enviar hora) están descifradas en parte pero
no se envían desde aquí hasta verificarlas con el usuario TEST3.

Cierra SAC 3601 antes de usarlo: en RS485 solo puede haber un maestro.
"""

from __future__ import annotations

from typing import Protocol

from . import sac3601 as p


class SinRespuesta(p.ErrorProtocolo):
    """El lector no contestó, o contestó con menos bytes de los esperados."""


class Transporte(Protocol):
    def escribir(self, datos: bytes) -> None: ...
    def leer(self, cantidad: int) -> bytes: ...  # exactamente `cantidad` bytes o SinRespuesta


class PuertoSerial:
    """Transporte real. Necesita pyserial (`pip install pyserial`)."""

    def __init__(self, nombre: str, tiempo_max: float = 1.5) -> None:
        import serial  # import tardío: las pruebas no lo necesitan

        self._puerto = serial.Serial(
            nombre, baudrate=9600, bytesize=8, parity="N", stopbits=1, timeout=tiempo_max
        )
        # SAC 3601 deja DTR y RTS activos; el conversor RS485 puede usarlos para el sentido.
        self._puerto.dtr = True
        self._puerto.rts = True

    def escribir(self, datos: bytes) -> None:
        self._puerto.reset_input_buffer()
        self._puerto.write(datos)
        self._puerto.flush()

    def leer(self, cantidad: int) -> bytes:
        datos = self._puerto.read(cantidad)
        if len(datos) != cantidad:
            raise SinRespuesta(f"se esperaban {cantidad} bytes y llegaron {len(datos)}")
        return datos

    def cerrar(self) -> None:
        self._puerto.close()


class ClienteLector:
    def __init__(self, transporte: Transporte) -> None:
        self._t = transporte

    def pedir(self, lector: int, orden: int, datos: bytes = b"") -> tuple[p.Confirmacion, p.Bloque | None]:
        if orden not in p.ORDENES_DE_LECTURA:
            raise p.OrdenNoPermitida(f"la orden 0x{orden:04x} no es de solo lectura")
        self._t.escribir(p.construir_peticion(lector, orden, datos))
        trama = p.leer_trama(self._t.leer(p.LARGO_TRAMA))
        if (trama.lector, trama.orden) != (lector, orden):
            raise p.ErrorProtocolo(
                f"contestó el aparato {trama.lector} con la orden 0x{trama.orden:04x}, "
                f"se esperaba el {lector} con 0x{orden:04x}"
            )
        confirmacion = p.interpretar_confirmacion(trama)
        bloque = None
        if orden in p.ORDENES_CON_BLOQUE:
            cabecera = self._t.leer(p.LARGO_CABECERA_BLOQUE)
            _, _, _, largo = p.leer_cabecera_bloque(cabecera)
            bloque = p.leer_bloque(cabecera + self._t.leer(largo + 2))
        return confirmacion, bloque

    def escanear(self, lector: int) -> dict:
        """Lo mismo que hace Device Scan con cada lector: tres órdenes de lectura."""
        c1, _ = self.pedir(lector, p.ORD_ESCANEO_1)
        c2, _ = self.pedir(lector, p.ORD_PARAMETRO, bytes([0x0E, 0x00]))
        c3, info = self.pedir(lector, p.ORD_INFO_DISPOSITIVO)
        return {
            "lector": lector,
            "escaneo": c1.valor,
            "parametro_0e": c2.valor,
            "info_hex": info.datos.hex(" ") if info else "",
        }

    def leer_huella(self, lector: int, user_id: int, dedo: int) -> p.RegistroHuella:
        _, bloque = self.pedir(lector, p.ORD_LEER_HUELLA, p.argumentos_leer_huella(user_id, dedo))
        if bloque is None:
            raise p.ErrorProtocolo("el lector no devolvió el registro de huella")
        return p.RegistroHuella(lector, bloque.datos)
