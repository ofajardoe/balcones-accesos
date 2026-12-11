"""Lee de un lector SAC 3601 sin modificar nada.

    python -m puente.leer_lector --puerto COM3 --lector 4
    python -m puente.leer_lector --puerto COM3 --lector 4 --user-id 9003 --dedo 0

Con --user-id lee el registro de huella de ese usuario y muestra su tamaño y su
huella digital SHA-256 (para compararla con la del programa original). No guarda la
huella en ningún archivo ni la imprime.
"""

from __future__ import annotations

import argparse
import hashlib
import sys

from .lector_serial import ClienteLector, PuertoSerial


def principal(argv: list[str] | None = None) -> int:
    a = argparse.ArgumentParser(description="Lectura de solo lectura de un lector SAC 3601")
    a.add_argument("--puerto", required=True, help="COM3 en Windows, /dev/ttyUSB0 en Linux")
    a.add_argument("--lector", type=int, required=True, help="número del lector (Device ID)")
    a.add_argument("--user-id", type=int)
    a.add_argument("--dedo", type=int, default=0, choices=(0, 1))
    args = a.parse_args(argv)

    puerto = PuertoSerial(args.puerto)
    try:
        cliente = ClienteLector(puerto)
        print("Cierra SAC 3601 antes de usar esto (solo puede haber un maestro en la línea).")
        r = cliente.escanear(args.lector)
        print(f"Lector {r['lector']}: escaneo={r['escaneo']}  parámetro 0x0E={r['parametro_0e']}")
        print(f"  info: {r['info_hex']}")
        if args.user_id is not None:
            huella = cliente.leer_huella(args.lector, args.user_id, args.dedo)
            print(f"User ID {args.user_id}, dedo {args.dedo}: registro de {len(huella.datos)} bytes")
            print(f"  sha256 = {hashlib.sha256(huella.datos).hexdigest()}")
    finally:
        puerto.cerrar()
    return 0


if __name__ == "__main__":
    sys.exit(principal())
