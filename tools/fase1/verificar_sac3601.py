"""Comprueba puente/sac3601.py contra capturas USBPcap reales (solo lee archivos).

Uso:  python verificar_sac3601.py ../../datos/capturas/L5-upload-TEST3.pcap [más.pcap ...]

Para cada petición de lectura (PC → lector) reconstruye la trama con el código del
puente y exige que sea idéntica byte a byte; para cada respuesta exige suma correcta.
Las capturas nunca se suben: este script solo las lee desde datos/.
"""

from __future__ import annotations

import struct
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
sys.path.insert(0, str(AQUI.parent.parent / "bridge"))

import analizar  # noqa: E402
from puente import sac3601 as p  # noqa: E402


def verificar(ruta: Path) -> bool:
    ok = True
    peticiones = respuestas = bloques = 0
    for m in analizar.mensajes_usbpcap(ruta):
        datos = m.datos
        if m.direccion == "PC → lector":
            if len(datos) == p.LARGO_TRAMA:
                t = p.leer_trama(datos)  # suma correcta
                peticiones += 1
                if t.orden in p.ORDENES_DE_LECTURA:
                    if t.orden == p.ORD_LEER_HUELLA:
                        uid, dedo = struct.unpack("<IB", t.datos[2:7])
                        rehecha = p.construir_peticion(t.lector, t.orden, p.argumentos_leer_huella(uid, dedo))
                    else:
                        rehecha = p.construir_peticion(t.lector, t.orden, t.datos)
                    if rehecha != datos:
                        ok = False
                        print(f"  #{m.n}: petición 0x{t.orden:04x} distinta de la capturada")
            elif len(datos) > p.LARGO_TRAMA:
                p.leer_bloque(datos) if len(datos) == 514 else None  # envío de huella (2 bloques de 256 + 2)
        else:
            resto = datos
            if len(resto) >= p.LARGO_TRAMA:
                c = p.interpretar_confirmacion(p.leer_trama(resto[:p.LARGO_TRAMA]))
                respuestas += 1
                resto = resto[p.LARGO_TRAMA:]
            if resto:
                b = p.leer_bloque(resto)
                bloques += 1
    print(f"{ruta.name}: {peticiones} peticiones, {respuestas} confirmaciones, {bloques} bloques — {'TODO COINCIDE' if ok else 'HAY DIFERENCIAS'}")
    return ok


if __name__ == "__main__":
    resultados = [verificar(Path(a)) for a in sys.argv[1:]]
    sys.exit(0 if all(resultados) else 1)
