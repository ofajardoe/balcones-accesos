"""Herramientas para leer las capturas de la fase 1 (sin dependencias externas).

    python analizar.py pcap ARCHIVO.pcapng [--puerto 8000]
    python analizar.py serial ARCHIVO.jsonl
    python analizar.py buscar CARPETA_O_ARCHIVOS... --valor 1234 [--puerto 8000]
    python analizar.py comparar CAPTURA_A CAPTURA_B [--puerto 8000]

Lee pcap y pcapng (Ethernet, loopback, IP crudo, Linux SLL) y las capturas
.jsonl de capturar_serial.py. Une los segmentos TCP seguidos en la misma
dirección en un solo mensaje y descarta retransmisiones.
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterator, List, Optional, Tuple

# ---------------------------------------------------------------- modelo


@dataclass
class Mensaje:
    n: int
    t: float  # segundos desde el primer paquete
    direccion: str
    datos: bytes
    segmentos: int = 1


@dataclass
class Paquete:
    t: float
    src: str
    dst: str
    sport: int
    dport: int
    seq: int
    datos: bytes


# ---------------------------------------------------------------- pcap / pcapng


def _leer_pcap(contenido: bytes) -> Iterator[Tuple[float, int, bytes]]:
    magic = contenido[:4]
    if magic in (b"\xd4\xc3\xb2\xa1", b"\x4d\x3c\xb2\xa1"):
        e = "<"
    elif magic in (b"\xa1\xb2\xc3\xd4", b"\xa1\xb2\x3c\x4d"):
        e = ">"
    else:
        raise ValueError("no es un archivo pcap")
    nanos = magic in (b"\x4d\x3c\xb2\xa1", b"\xa1\xb2\x3c\x4d")
    enlace = struct.unpack(e + "I", contenido[20:24])[0] & 0xFFFF
    pos = 24
    while pos + 16 <= len(contenido):
        seg, frac, incl, _orig = struct.unpack(e + "IIII", contenido[pos:pos + 16])
        pos += 16
        yield seg + frac / (1e9 if nanos else 1e6), enlace, contenido[pos:pos + incl]
        pos += incl


def _leer_pcapng(contenido: bytes) -> Iterator[Tuple[float, int, bytes]]:
    e = "<"
    interfaces: List[Tuple[int, float]] = []  # (enlace, segundos por unidad)
    pos = 0
    while pos + 12 <= len(contenido):
        tipo = struct.unpack(e + "I", contenido[pos:pos + 4])[0]
        if tipo == 0x0A0D0D0A:  # Section Header Block: define el orden de bytes
            bom = contenido[pos + 8:pos + 12]
            e = "<" if bom == b"\x4d\x3c\x2b\x1a" else ">"
            interfaces = []
        largo = struct.unpack(e + "I", contenido[pos + 4:pos + 8])[0]
        if largo < 12:
            raise ValueError("pcapng dañado")
        cuerpo = contenido[pos + 8:pos + largo - 4]
        if tipo == 1:  # Interface Description Block
            enlace = struct.unpack(e + "H", cuerpo[0:2])[0]
            resolucion = 1e-6
            opciones = cuerpo[8:]
            o = 0
            while o + 4 <= len(opciones):
                codigo, olargo = struct.unpack(e + "HH", opciones[o:o + 4])
                if codigo == 0:
                    break
                if codigo == 9 and olargo >= 1:  # if_tsresol
                    v = opciones[o + 4]
                    resolucion = 2.0 ** -(v & 0x7F) if v & 0x80 else 10.0 ** -v
                o += 4 + ((olargo + 3) & ~3)
            interfaces.append((enlace, resolucion))
        elif tipo == 6:  # Enhanced Packet Block
            iface, alto, bajo, cap, _orig = struct.unpack(e + "IIIII", cuerpo[:20])
            enlace, resolucion = interfaces[iface]
            yield ((alto << 32) | bajo) * resolucion, enlace, cuerpo[20:20 + cap]
        elif tipo == 3:  # Simple Packet Block (sin hora)
            enlace = interfaces[0][0] if interfaces else 1
            yield 0.0, enlace, cuerpo[4:]
        pos += largo


def _ip_de_enlace(enlace: int, trama: bytes) -> Optional[bytes]:
    if enlace == 1:  # Ethernet
        tipo, desde = struct.unpack(">H", trama[12:14])[0], 14
        while tipo in (0x8100, 0x88A8):  # VLAN
            tipo, desde = struct.unpack(">H", trama[desde + 2:desde + 4])[0], desde + 4
        return trama[desde:] if tipo == 0x0800 else None
    if enlace in (0, 108):  # loopback BSD / Npcap
        familia = struct.unpack("<I", trama[:4])[0]
        if familia not in (2,):
            familia = struct.unpack(">I", trama[:4])[0]
        return trama[4:] if familia == 2 else None
    if enlace in (101, 228):  # IP crudo
        return trama
    if enlace == 113:  # Linux SLL
        return trama[16:] if struct.unpack(">H", trama[14:16])[0] == 0x0800 else None
    if enlace == 276:  # Linux SLL2
        return trama[20:] if struct.unpack(">H", trama[0:2])[0] == 0x0800 else None
    return None


def _tcp(ip: bytes) -> Optional[Tuple[str, str, int, int, int, bytes]]:
    if len(ip) < 20 or ip[0] >> 4 != 4 or ip[9] != 6:
        return None
    ihl = (ip[0] & 0x0F) * 4
    total = struct.unpack(">H", ip[2:4])[0] or len(ip)
    src = ".".join(str(b) for b in ip[12:16])
    dst = ".".join(str(b) for b in ip[16:20])
    tcp = ip[ihl:total]
    if len(tcp) < 20:
        return None
    sport, dport, seq = struct.unpack(">HHI", tcp[:8])
    desplazamiento = (tcp[12] >> 4) * 4
    return src, dst, sport, dport, seq, tcp[desplazamiento:]


def leer_paquetes(ruta: Path) -> List[Paquete]:
    contenido = ruta.read_bytes()
    lector = _leer_pcapng if contenido[:4] == b"\x0a\x0d\x0d\x0a" else _leer_pcap
    paquetes = []
    t0 = None
    for t, enlace, trama in lector(contenido):
        ip = _ip_de_enlace(enlace, trama)
        if ip is None:
            continue
        r = _tcp(ip)
        if r is None:
            continue
        if t0 is None:
            t0 = t
        src, dst, sport, dport, seq, datos = r
        paquetes.append(Paquete(t - t0, src, dst, sport, dport, seq, datos))
    return paquetes


def mensajes_tcp(ruta: Path, puerto: Optional[int] = None) -> List[Mensaje]:
    vistos = set()
    mensajes: List[Mensaje] = []
    for p in leer_paquetes(ruta):
        if puerto is not None and puerto not in (p.sport, p.dport):
            continue
        if not p.datos:
            continue
        clave = (p.src, p.sport, p.dst, p.dport, p.seq, len(p.datos))
        if clave in vistos:  # retransmisión
            continue
        vistos.add(clave)
        if puerto is not None:
            direccion = "PC → aparato" if p.dport == puerto else "aparato → PC"
        else:
            direccion = f"{p.src}:{p.sport} → {p.dst}:{p.dport}"
        ultimo = mensajes[-1] if mensajes else None
        if ultimo and ultimo.direccion == direccion:
            ultimo.datos += p.datos
            ultimo.segmentos += 1
        else:
            mensajes.append(Mensaje(len(mensajes) + 1, p.t, direccion, p.datos))
    return mensajes


# ---------------------------------------------------------------- serial


def mensajes_serial(ruta: Path) -> List[Mensaje]:
    mensajes = []
    with ruta.open(encoding="utf-8") as f:
        for linea in f:
            d = json.loads(linea)
            if "hex" not in d:
                continue
            mensajes.append(Mensaje(d["n"], d["ms"] / 1000, "línea RS485", bytes.fromhex(d["hex"])))
    return mensajes


def cargar(ruta: Path, puerto: Optional[int]) -> List[Mensaje]:
    if ruta.suffix.lower() == ".jsonl":
        return mensajes_serial(ruta)
    if ruta.suffix.lower() == ".pcap" and _enlace_de(ruta.read_bytes()) == ENLACE_USBPCAP:
        return mensajes_usbpcap(ruta)
    return mensajes_tcp(ruta, puerto)


# ---------------------------------------------------------------- USBPcap (serial por adaptador USB)

ENLACE_USBPCAP = 249
LARGO_TRAMA = 26  # tramas observadas de SAC 3601: 26 bytes en ambos sentidos


def _enlace_de(contenido: bytes) -> Optional[int]:
    if contenido[:4] == b"\x0a\x0d\x0d\x0a":
        return None
    try:
        return next(iter(_leer_pcap(contenido)))[1]
    except (StopIteration, ValueError):
        return None


def mensajes_usbpcap(ruta: Path) -> List[Mensaje]:
    """Bytes que van y vienen por un adaptador USB-serie capturado con USBPcap.

    Solo cuenta transferencias en bloque (bulk) con datos: la salida (endpoint OUT,
    lo que envía el PC) y la entrada (endpoint IN, lo que contesta el aparato). El
    adaptador entrega las respuestas byte a byte, así que se agrupan: todo lo que
    llega entre dos envíos del PC es un solo mensaje.
    """
    mensajes: List[Mensaje] = []
    t0 = None
    for t, enlace, paquete in _leer_pcap(ruta.read_bytes()):
        if enlace != ENLACE_USBPCAP or len(paquete) < 27:
            continue
        cab, _irp, _estado, _funcion, info, _bus, _disp, endpoint, transferencia, _largo = struct.unpack(
            "<HQIHBHHBBI", paquete[:27]
        )
        datos = paquete[cab:]
        if transferencia != 3 or not datos:  # 3 = bulk
            continue
        saliente = not endpoint & 0x80
        # La salida trae los datos en la petición (info 0); la entrada, en la respuesta (info 1).
        if saliente != (info == 0):
            continue
        if t0 is None:
            t0 = t
        direccion = "PC → lector" if saliente else "lector → PC"
        ultimo = mensajes[-1] if mensajes else None
        if not saliente and ultimo and ultimo.direccion == direccion:
            ultimo.datos += datos
            ultimo.segmentos += 1
        else:
            mensajes.append(Mensaje(len(mensajes) + 1, t - t0, direccion, datos))
    return mensajes


def suma_trama(trama: bytes) -> int:
    return sum(trama[:-2]) & 0xFFFF


def tramas_de(datos: bytes) -> List[bytes]:
    """Parte un mensaje en tramas de 26 bytes si cuadra; si no, lo devuelve entero."""
    if len(datos) % LARGO_TRAMA == 0 and datos[:2] in (b"\x55\xaa", b"\xaa\x55"):
        return [datos[i:i + LARGO_TRAMA] for i in range(0, len(datos), LARGO_TRAMA)]
    return [datos]


def descripcion_trama(trama: bytes) -> str:
    if len(trama) != LARGO_TRAMA or trama[:2] not in (b"\x55\xaa", b"\xaa\x55"):
        return "(no tiene la forma de trama de 26 bytes)"
    origen = "petición" if trama[:2] == b"\x55\xaa" else "respuesta"
    disp = struct.unpack("<H", trama[2:4])[0]
    orden = struct.unpack("<H", trama[4:6])[0]
    recibida = struct.unpack("<H", trama[-2:])[0]
    suma = "suma ok" if recibida == suma_trama(trama) else f"SUMA MAL (esperada {suma_trama(trama):04x})"
    return f"{origen}  aparato={disp}  orden=0x{orden:04x}  datos={trama[6:-2].hex(' ')}  {suma}"


def mostrar_usb(mensajes: List[Mensaje]) -> None:
    for m in mensajes:
        extra = f" · {m.segmentos} segmentos" if m.segmentos > 1 else ""
        print(f"#{m.n}  {m.t:9.3f} s  {m.direccion}  [{len(m.datos)} bytes{extra}]")
        for trama in tramas_de(m.datos):
            print("    " + trama.hex(" "))
            print("    → " + descripcion_trama(trama))
    print(f"\n{len(mensajes)} mensajes")


# ---------------------------------------------------------------- presentación


def volcado(datos: bytes, sangria: str = "    ") -> str:
    lineas = []
    for i in range(0, len(datos), 16):
        bloque = datos[i:i + 16]
        hexa = " ".join(f"{b:02x}" for b in bloque)
        texto = "".join(chr(b) if 32 <= b < 127 else "." for b in bloque)
        lineas.append(f"{sangria}{i:04x}  {hexa:<47}  {texto}")
    return "\n".join(lineas)


def mostrar(mensajes: List[Mensaje]) -> None:
    for m in mensajes:
        extra = f" · {m.segmentos} segmentos" if m.segmentos > 1 else ""
        print(f"#{m.n}  {m.t:9.3f} s  {m.direccion}  [{len(m.datos)} bytes{extra}]")
        print(volcado(m.datos))
    print(f"\n{len(mensajes)} mensajes")


# ---------------------------------------------------------------- buscar


def codificaciones(valor: int) -> List[Tuple[str, bytes]]:
    formas: List[Tuple[str, bytes]] = []
    for nombre, fmt, maximo in (("u16 BE", ">H", 0xFFFF), ("u16 LE", "<H", 0xFFFF),
                                ("u32 BE", ">I", 0xFFFFFFFF), ("u32 LE", "<I", 0xFFFFFFFF)):
        if valor <= maximo:
            formas.append((nombre, struct.pack(fmt, valor)))
    if valor <= 0xFFFFFF:
        formas.append(("u24 BE", valor.to_bytes(3, "big")))
        formas.append(("u24 LE", valor.to_bytes(3, "little")))
    digitos = str(valor)
    if len(digitos) % 2:
        digitos = "0" + digitos
    formas.append(("BCD", bytes.fromhex(digitos)))
    formas.append(("texto", str(valor).encode()))
    # Quitar duplicados exactos (p. ej. u16 y u24 iguales no ocurren, pero BCD puede coincidir).
    unicas: List[Tuple[str, bytes]] = []
    for nombre, b in formas:
        if all(b != x for _, x in unicas):
            unicas.append((nombre, b))
    return unicas


def archivos_de(rutas: List[Path]) -> List[Path]:
    salida: List[Path] = []
    for r in rutas:
        if r.is_dir():
            salida += sorted(p for p in r.rglob("*") if p.suffix.lower() in (".pcap", ".pcapng", ".jsonl"))
        else:
            salida.append(r)
    return salida


def buscar(rutas: List[Path], valor: int, puerto: Optional[int]) -> int:
    formas = codificaciones(valor)
    print("Buscando " + ", ".join(f"{n} = {b.hex(' ')}" for n, b in formas) + "\n")
    hallazgos = 0
    for archivo in archivos_de(rutas):
        for m in cargar(archivo, puerto):
            for nombre, patron in formas:
                inicio = m.datos.find(patron)
                while inicio != -1:
                    hallazgos += 1
                    print(f"{archivo.name}  #{m.n} {m.direccion}  posición {inicio} (0x{inicio:x})  {nombre}")
                    desde = max(0, inicio - 8)
                    print(volcado(m.datos[desde:inicio + len(patron) + 8], "      "))
                    inicio = m.datos.find(patron, inicio + 1)
    print(f"\n{hallazgos} coincidencias")
    return hallazgos


# ---------------------------------------------------------------- comparar


def comparar(a: Path, b: Path, puerto: Optional[int]) -> None:
    ma, mb = cargar(a, puerto), cargar(b, puerto)
    print(f"A: {a.name} ({len(ma)} mensajes)   B: {b.name} ({len(mb)} mensajes)\n")
    for i in range(max(len(ma), len(mb))):
        x = ma[i] if i < len(ma) else None
        y = mb[i] if i < len(mb) else None
        if x is None or y is None:
            print(f"#{i + 1}: solo en {'B' if x is None else 'A'}")
            continue
        if x.direccion != y.direccion:
            print(f"#{i + 1}: direcciones distintas ({x.direccion} / {y.direccion}) — las capturas se desalinean aquí")
            break
        if x.datos == y.datos:
            print(f"#{i + 1} {x.direccion} [{len(x.datos)}]: idénticos")
            continue
        if len(x.datos) != len(y.datos):
            print(f"#{i + 1} {x.direccion}: largo distinto ({len(x.datos)} / {len(y.datos)})")
            continue
        difs = [j for j in range(len(x.datos)) if x.datos[j] != y.datos[j]]
        cambios = ", ".join(f"{j}: {x.datos[j]:02x}→{y.datos[j]:02x}" for j in difs[:24])
        if len(difs) > 24:
            cambios += f" … (+{len(difs) - 24})"
        print(f"#{i + 1} {x.direccion} [{len(x.datos)}]: {len(difs)} bytes distintos → {cambios}")


# ---------------------------------------------------------------- línea de comandos


def principal(argv: Optional[List[str]] = None) -> int:
    p = argparse.ArgumentParser(description="Análisis de capturas de la fase 1")
    sub = p.add_subparsers(dest="comando", required=True)

    a = sub.add_parser("pcap", help="mensajes TCP de una captura de Wireshark")
    a.add_argument("archivo", type=Path)
    a.add_argument("--puerto", type=int)

    s = sub.add_parser("serial", help="tramas de una captura de capturar_serial.py")
    s.add_argument("archivo", type=Path)

    u = sub.add_parser("usb", help="bytes de un adaptador USB-serie capturado con USBPcap")
    u.add_argument("archivo", type=Path)

    b = sub.add_parser("buscar", help="dónde aparece un número en las capturas")
    b.add_argument("rutas", type=Path, nargs="+")
    b.add_argument("--valor", type=int, required=True)
    b.add_argument("--puerto", type=int)

    c = sub.add_parser("comparar", help="qué bytes cambian entre dos capturas de la misma acción")
    c.add_argument("a", type=Path)
    c.add_argument("b", type=Path)
    c.add_argument("--puerto", type=int)

    args = p.parse_args(argv)
    if args.comando == "pcap":
        mostrar(mensajes_tcp(args.archivo, args.puerto))
    elif args.comando == "serial":
        mostrar(mensajes_serial(args.archivo))
    elif args.comando == "usb":
        mostrar_usb(mensajes_usbpcap(args.archivo))
    elif args.comando == "buscar":
        buscar(args.rutas, args.valor, args.puerto)
    else:
        comparar(args.a, args.b, args.puerto)
    return 0


if __name__ == "__main__":
    sys.exit(principal())
