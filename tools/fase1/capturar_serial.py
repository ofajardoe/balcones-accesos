"""Escucha la línea RS485 de los lectores y guarda cada trama con su hora.

SOLO LEE: nunca escribe en el puerto. Pensado para un adaptador USB-RS485
conectado en paralelo a la línea (ver docs/fase1-capturas.md).

Las tramas se separan por silencios: si pasan más de --hueco-ms sin bytes,
lo recibido hasta ahí es una trama. A 9600 baudios un byte tarda ~1 ms.

Uso:
    python capturar_serial.py --puerto COM5 --salida ..\\..\\datos\\capturas\\L1-info-lector1.jsonl

Compatible con Python 3.8+ (Windows 7). Requiere: pip install pyserial
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime
from pathlib import Path

PARIDADES = {"N": "N", "E": "E", "O": "O"}


def hexa(datos: bytes) -> str:
    return " ".join(f"{b:02x}" for b in datos)


def principal() -> int:
    p = argparse.ArgumentParser(description="Captura pasiva de la línea serial de los lectores")
    p.add_argument("--puerto", required=True, help="COM del adaptador, ej. COM5 o /dev/ttyUSB0")
    p.add_argument("--salida", required=True, type=Path, help="archivo .jsonl (en datos/capturas/)")
    p.add_argument("--baudios", type=int, default=9600)
    p.add_argument("--paridad", choices=sorted(PARIDADES), default="N")
    p.add_argument("--hueco-ms", type=float, default=15.0, help="silencio que separa tramas")
    p.add_argument("--nota", default="", help="texto libre que queda en la cabecera del archivo")
    args = p.parse_args()

    try:
        import serial  # pyserial
    except ImportError:
        print("Falta pyserial: pip install pyserial", file=sys.stderr)
        return 1

    if args.salida.exists():
        print(f"Ya existe {args.salida}: usa otro nombre para no mezclar capturas.", file=sys.stderr)
        return 1
    args.salida.parent.mkdir(parents=True, exist_ok=True)

    puerto = serial.serial_for_url(
        args.puerto, baudrate=args.baudios, bytesize=8, parity=PARIDADES[args.paridad], stopbits=1,
        timeout=0.002,
    )
    # Por si el adaptador maneja la línea de habilitación de transmisión: dejarla en recepción.
    try:
        puerto.rts = False
    except Exception:  # noqa: BLE001
        pass

    hueco = args.hueco_ms / 1000
    inicio = time.monotonic()
    tramas = 0
    total = 0
    buffer = bytearray()
    t_primero = t_ultimo = 0.0

    with args.salida.open("w", encoding="utf-8") as f:
        cabecera = {
            "meta": {
                "inicio": datetime.now().astimezone().isoformat(timespec="milliseconds"),
                "puerto": args.puerto, "baudios": args.baudios, "paridad": args.paridad,
                "hueco_ms": args.hueco_ms, "nota": args.nota,
            }
        }
        f.write(json.dumps(cabecera, ensure_ascii=False) + "\n")
        print(f"Escuchando {args.puerto} a {args.baudios} baudios. Ctrl+C para terminar.\n")

        def cerrar_trama() -> None:
            nonlocal tramas, total
            if not buffer:
                return
            tramas += 1
            total += len(buffer)
            linea = {
                "n": tramas,
                "ms": round((t_primero - inicio) * 1000, 1),
                "dur_ms": round((t_ultimo - t_primero) * 1000, 1),
                "len": len(buffer),
                "hex": hexa(bytes(buffer)),
            }
            f.write(json.dumps(linea) + "\n")
            f.flush()
            print(f"{linea['ms']:>10.1f} ms  [{len(buffer):>3}]  {linea['hex']}")
            buffer.clear()

        try:
            while True:
                datos = puerto.read(puerto.in_waiting or 1)
                ahora = time.monotonic()
                if datos:
                    if buffer and ahora - t_ultimo > hueco:
                        cerrar_trama()
                    if not buffer:
                        t_primero = ahora
                    buffer.extend(datos)
                    t_ultimo = ahora
                elif buffer and ahora - t_ultimo > hueco:
                    cerrar_trama()
        except KeyboardInterrupt:
            cerrar_trama()
        finally:
            puerto.close()

    print(f"\n{tramas} tramas, {total} bytes → {args.salida}")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
