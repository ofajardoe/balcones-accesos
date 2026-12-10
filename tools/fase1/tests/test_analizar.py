"""Pruebas del analizador con capturas sintéticas (pcap y pcapng armados aquí)."""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import analizar  # noqa: E402

PC, APARATO = "10.0.0.5", "10.0.0.9"
PUERTO = 8000


def _ip(a: str) -> bytes:
    return bytes(int(x) for x in a.split("."))


def trama_tcp(src: str, dst: str, sport: int, dport: int, seq: int, datos: bytes) -> bytes:
    tcp = struct.pack(">HHIIBBHHH", sport, dport, seq, 0, 5 << 4, 0x18, 65535, 0, 0) + datos
    ip = struct.pack(">BBHHHBBH4s4s", 0x45, 0, 20 + len(tcp), 1, 0, 64, 6, 0, _ip(src), _ip(dst)) + tcp
    eth = b"\x00\x11\x22\x33\x44\x55" + b"\x66\x77\x88\x99\xaa\xbb" + b"\x08\x00"
    return eth + ip + b"\x00" * 4  # relleno Ethernet al final: debe ignorarse


def conversacion() -> list[tuple[float, bytes]]:
    """PC pide (en dos segmentos), hay una retransmisión, el aparato responde."""
    return [
        (1.000, trama_tcp(PC, APARATO, 50000, PUERTO, 100, b"\x02\x10\x0f")),
        (1.001, trama_tcp(PC, APARATO, 50000, PUERTO, 103, b"\x9b\x03")),
        (1.002, trama_tcp(PC, APARATO, 50000, PUERTO, 103, b"\x9b\x03")),  # retransmisión
        (1.050, trama_tcp(APARATO, PC, PUERTO, 50000, 900, b"\x02\x90\x00\x0f\x9b\x00\x01\x03")),
        (1.100, trama_tcp(PC, APARATO, 50001, 443, 1, b"otra cosa")),  # otro puerto
    ]


def escribir_pcap(ruta: Path, paquetes) -> None:
    with ruta.open("wb") as f:
        f.write(struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1))
        for t, trama in paquetes:
            f.write(struct.pack("<IIII", int(t), int(round((t % 1) * 1e6)), len(trama), len(trama)))
            f.write(trama)


def _bloque(tipo: int, cuerpo: bytes) -> bytes:
    cuerpo += b"\x00" * ((4 - len(cuerpo) % 4) % 4)
    largo = 12 + len(cuerpo)
    return struct.pack("<II", tipo, largo) + cuerpo + struct.pack("<I", largo)


def escribir_pcapng(ruta: Path, paquetes) -> None:
    shb = _bloque(0x0A0D0D0A, struct.pack("<IHHq", 0x1A2B3C4D, 1, 0, -1))
    # Resolución de nanosegundos (if_tsresol = 9) para probar las opciones.
    opciones = struct.pack("<HHB3x", 9, 1, 9) + struct.pack("<HH", 0, 0)
    idb = _bloque(1, struct.pack("<HHI", 1, 0, 65535) + opciones)
    epbs = b""
    for t, trama in paquetes:
        ts = int(round(t * 1e9))
        epbs += _bloque(6, struct.pack("<IIIII", 0, ts >> 32, ts & 0xFFFFFFFF, len(trama), len(trama)) + trama)
    ruta.write_bytes(shb + idb + epbs)


def _comprobar(mensajes):
    assert [m.direccion for m in mensajes] == ["PC → aparato", "aparato → PC"]
    assert mensajes[0].datos == b"\x02\x10\x0f\x9b\x03"  # dos segmentos unidos, sin la retransmisión
    assert mensajes[0].segmentos == 2
    assert mensajes[1].datos == b"\x02\x90\x00\x0f\x9b\x00\x01\x03"
    assert abs(mensajes[1].t - 0.050) < 1e-6


def test_pcap(tmp_path):
    ruta = tmp_path / "c.pcap"
    escribir_pcap(ruta, conversacion())
    _comprobar(analizar.mensajes_tcp(ruta, PUERTO))


def test_pcapng(tmp_path):
    ruta = tmp_path / "c.pcapng"
    escribir_pcapng(ruta, conversacion())
    _comprobar(analizar.mensajes_tcp(ruta, PUERTO))


def test_sin_filtro_de_puerto_incluye_todo(tmp_path):
    ruta = tmp_path / "c.pcap"
    escribir_pcap(ruta, conversacion())
    assert len(analizar.mensajes_tcp(ruta)) == 3


def test_codificaciones():
    formas = dict(analizar.codificaciones(3993))
    assert formas["u16 BE"] == b"\x0f\x99"
    assert formas["u16 LE"] == b"\x99\x0f"
    assert formas["BCD"] == b"\x39\x93"
    assert formas["texto"] == b"3993"


def test_buscar_encuentra_user_id(tmp_path, capsys):
    ruta = tmp_path / "c.pcap"
    escribir_pcap(ruta, conversacion())
    serial = tmp_path / "s.jsonl"
    serial.write_text(
        json.dumps({"meta": {}}) + "\n" + json.dumps({"n": 1, "ms": 5.0, "len": 4, "hex": "aa 39 93 55"}) + "\n"
    )
    # 0x0f9b = 3995 en u16 BE: aparece en la pregunta y en la respuesta; en la
    # respuesta va precedido de 00, así que también coincide como u24 BE.
    assert analizar.buscar([tmp_path], 3995, PUERTO) == 3
    assert analizar.buscar([serial], 3993, None) == 1  # BCD en la línea serial
    assert "BCD" in capsys.readouterr().out


def test_comparar(tmp_path, capsys):
    a, b = tmp_path / "a.pcap", tmp_path / "b.pcap"
    escribir_pcap(a, conversacion())
    otra = conversacion()
    otra[3] = (1.05, trama_tcp(APARATO, PC, PUERTO, 50000, 900, b"\x02\x90\x00\x0f\x9b\x00\x07\x03"))
    escribir_pcap(b, otra)
    analizar.comparar(a, b, PUERTO)
    salida = capsys.readouterr().out
    assert "#1 PC → aparato [5]: idénticos" in salida
    assert "6: 01→07" in salida


# ---------------------------------------------------------------- USBPcap


def _paquete_usb(t: float, endpoint: int, info: int, datos: bytes, transferencia: int = 3) -> bytes:
    cab = struct.pack("<HQIHBHHBBI", 27, 1, 0, 0, info, 1, 1, endpoint, transferencia, len(datos))
    cuerpo = cab + datos
    seg = int(t)
    return struct.pack("<IIII", seg, int((t - seg) * 1e6), len(cuerpo), len(cuerpo)) + cuerpo


def _trama(origen: bytes, disp: int, orden: int, datos: bytes = b"") -> bytes:
    cuerpo = origen + struct.pack("<HH", disp, orden) + datos.ljust(18, b"\x00")
    return cuerpo + struct.pack("<H", sum(cuerpo) & 0xFFFF)


def test_usbpcap_agrupa_respuesta_y_comprueba_suma(tmp_path):
    peticion = _trama(b"\x55\xaa", 1, 0x0251)
    respuesta = _trama(b"\xaa\x55", 1, 0x0251, b"\x04")
    cabecera = b"\xd4\xc3\xb2\xa1" + struct.pack("<HHiIII", 2, 4, 0, 0, 65535, analizar.ENLACE_USBPCAP)
    paquetes = [
        _paquete_usb(1.0, 0x02, 0, peticion),             # el PC envía la petición
        _paquete_usb(1.0, 0x02, 1, b""),                  # su confirmación: sin datos, se ignora
        _paquete_usb(1.1, 0x83, 1, b""),                  # sondeo vacío del adaptador
        _paquete_usb(1.2, 0x83, 1, respuesta[:1]),        # la respuesta llega byte a byte
        _paquete_usb(1.2, 0x83, 1, respuesta[1:]),
        _paquete_usb(1.3, 0x00, 1, b"\x01\x02", 2),       # transferencia de control: se ignora
    ]
    archivo = tmp_path / "usb.pcap"
    archivo.write_bytes(cabecera + b"".join(paquetes))

    mensajes = analizar.mensajes_usbpcap(archivo)
    assert [m.direccion for m in mensajes] == ["PC → lector", "lector → PC"]
    assert mensajes[0].datos == peticion
    assert mensajes[1].datos == respuesta
    assert "suma ok" in analizar.descripcion_trama(mensajes[1].datos)
    assert "orden=0x0251" in analizar.descripcion_trama(mensajes[0].datos)
    # cargar() reconoce el formato por su tipo de enlace
    assert analizar.cargar(archivo, None)[0].datos == peticion


def test_usbpcap_detecta_suma_mala():
    trama = bytearray(_trama(b"\x55\xaa", 1, 0x0251))
    trama[-1] ^= 0xFF
    assert "SUMA MAL" in analizar.descripcion_trama(bytes(trama))
