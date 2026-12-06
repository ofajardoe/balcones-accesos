"""Arranque del puente:  python -m puente [--simulador] [--config ruta] ...

Por defecto usa config.local.json junto a la carpeta bridge/, o
config.ejemplo.json si no existe (solo tiene sentido con --simulador).
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path

from . import VERSION, config as cfg, simulador
from .bitacora import Bitacora
from .emparejamiento import Emparejamiento
from .ordenes import Contexto, Ordenes
from .servidor import Puente

RAIZ = Path(__file__).resolve().parent.parent
PUERTO = 8765


def carpeta_datos() -> Path:
    """Carpeta local del puente (tokens y bitácora), fuera del repositorio."""
    if os.name == "nt":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home()))
    else:
        base = Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local" / "state"))
    return base / "balcones-puente"


def argumentos(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="puente", description="Puente de accesos Balcones")
    p.add_argument("--simulador", action="store_true", help="usar aparatos simulados")
    p.add_argument("--config", type=Path, help="archivo de configuración")
    p.add_argument("--puerto", type=int, default=PUERTO)
    p.add_argument("--desarrollo", action="store_true", help="aceptar también la app en localhost:5173")
    p.add_argument("--retardo", type=float, default=0.4, help="simulador: segundos por operación")
    p.add_argument("--fallos", type=float, default=0.0, help="simulador: probabilidad de fallo (0 a 1)")
    p.add_argument("--olvidar", action="store_true", help="desemparejar todas las apps y salir")
    return p.parse_args(argv)


def mostrar_codigo(codigo: str) -> None:
    print(f"\n  Código de emparejamiento:  {codigo[:3]} {codigo[3:]}\n", flush=True)


async def principal(args: argparse.Namespace) -> None:
    ruta = args.config or (RAIZ / "config.local.json")
    if not ruta.exists():
        ruta = RAIZ / "config.ejemplo.json"
    conf = cfg.cargar(ruta)

    if not args.simulador:
        sys.exit(
            "Los drivers reales todavía no existen (fases 2 y 3).\n"
            "Usa --simulador mientras tanto."
        )
    lectores, controladoras = simulador.crear(
        list(conf.lectores), [c.serie for c in conf.controladoras],
        retardo=args.retardo, fallos=args.fallos,
    )
    modo = "simulador"

    datos = carpeta_datos()
    emparejamiento = Emparejamiento(datos / "tokens.json")
    ordenes = Ordenes(Contexto(lectores, controladoras, modo, conf.permite_escribir))
    origenes = [cfg.ORIGEN_APP, *(cfg.ORIGENES_DESARROLLO if args.desarrollo else ())]
    puente = Puente(ordenes, emparejamiento, Bitacora(datos / "bitacora"), origenes, modo)

    servidor = await puente.iniciar(args.puerto)
    print(f"Puente Balcones {VERSION} · modo {modo} · ws://127.0.0.1:{args.puerto}")
    print(f"Configuración: {ruta.name} · {len(conf.lectores)} lectores · {len(conf.controladoras)} controladoras")
    print(f"Acepta: {', '.join(origenes)}")
    print(f"Bitácora y tokens en: {datos}")
    mostrar_codigo(emparejamiento.codigo)
    emparejamiento.al_cambiar_codigo = mostrar_codigo  # tras usarlo o tras 5 intentos fallidos
    print("Deja esta ventana abierta mientras usas la app. Ctrl+C para cerrar.", flush=True)
    await servidor.serve_forever()


def main(argv: list[str] | None = None) -> None:
    args = argumentos(argv)
    if args.olvidar:
        Emparejamiento(carpeta_datos() / "tokens.json").olvidar_todos()
        print("Listo: ninguna app queda emparejada.")
        return
    try:
        asyncio.run(principal(args))
    except KeyboardInterrupt:
        print("\nPuente cerrado.")


if __name__ == "__main__":
    main()
